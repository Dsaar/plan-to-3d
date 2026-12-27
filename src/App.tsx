import { lazy, Suspense, useEffect, useState } from 'react';
import type { Stroke } from './dwg/flatten';
import type { Point } from './dwg/transform';
import { addOpening, dragItem, removeOpening, removeWall } from './edit/edits';
import { allWalls, findWall, startModel } from './edit/model';
import { useEditor } from './edit/useEditor';
import { Ask, type Question } from './panel/Ask';
import type { ReadDrawing, Shown } from './panel/Drawing';
import { Icon } from './panel/Icon';
import { Legend } from './panel/Legend';
import { Panel } from './panel/Panel';
import { Start } from './panel/Start';
import { TopBar, type Views } from './panel/TopBar';
import { warningsFor } from './panel/sortWarnings';
import { useFileDrop } from './panel/useFileDrop';
import { SHEET, SMALL, useMedia } from './panel/useMedia';
import type { Choices } from './plan/recognise';
import { local } from './plan/walls';
import { readFile } from './readFile';
import type { Picked } from './space/stage';
import { COLOURS, gripOf } from './view/draw';
import { pickAt } from './view/pick';
import { PlanView } from './view/PlanView';
import { wallAt } from './view/wallAt';

/** The 3D part is the biggest, so the page starts without it. If it cannot be loaded, the plan has to keep working. */
const loadSpace = () => import('./space/SpaceView').catch(() => ({
  default: () => <p className="no-space">The 3D part could not be loaded. Check the connection and refresh the page.</p>,
}));
const SpaceView = lazy(loadSpace);

const NO_STROKES: Stroke[] = [];
const ARROWS: Record<string, Point> = {
  ArrowUp: { x: 0, y: 1 }, ArrowDown: { x: 0, y: -1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

/** Holds everything together: the open plan, what is shown of it, and what a click or a key does. */
export function App() {
  const editor = useEditor();
  const [drawing, setDrawing] = useState<ReadDrawing | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The name of the file that is being read. */
  const [reading, setReading] = useState<string | null>(null);
  /** What we ask before going on. Null = nothing. */
  const [question, setQuestion] = useState<Question | null>(null);
  const [shown, setShown] = useState<Shown>({ lines: true, dimensions: true, layer: null });
  /** What the next click on a wall adds. */
  const [placing, setPlacing] = useState<'door' | 'window' | null>(null);
  const isSmall = useMedia(SMALL);
  const isSheet = useMedia(SHEET);
  /** On a phone: a tab of the panel is open. */
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [chosenViews, setViews] = useState<Views>('both');
  // On a phone, two views would both be too small.
  const views = isSmall && chosenViews === 'both' ? 'plan' : chosenViews;
  /** Once opened, the 3D view stays, so it is still at the same spot when a phone switches back to it. */
  const [usesSpace, setUsesSpace] = useState(views !== 'plan');
  useEffect(() => {
    if (views !== 'plan') setUsesSpace(true);
  }, [views]);
  const { opened, model, selection } = editor;
  const busy = reading !== null;
  const openFile = (file: File) => read(file, {});
  // Only on the start page. With a plan open, a file dropped by accident should not replace it.
  const isOver = useFileDrop(opened || busy ? null : openFile);

  function read(file: File, choices: Choices) {
    if (!editor.isChanged) {
      void readNow(file, choices);
      return;
    }
    setQuestion({
      title: 'Discard your changes?',
      text: 'Reading a drawing starts from the beginning. Your changes to this plan will be gone, and undo cannot bring them back.',
      action: 'Discard my changes',
      onYes: () => void readNow(file, choices),
    });
  }

  async function readNow(file: File, choices: Choices) {
    setReading(file.name);
    setError(null);
    // Fetch the 3D part while the drawing is being read.
    void loadSpace();
    const reply = await readFile(file, choices);
    setReading(null);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    const original = startModel(reply.plan);
    editor.open({ fileName: file.name, warnings: warningsFor(reply.plan, reply.report), original, model: original });
    setDrawing({ file, choices, plan: reply.plan, report: reply.report, ms: reply.ms });
    setShown({ ...shown, layer: null });
    setPlacing(null);
  }

  function startOver() {
    setQuestion({
      title: 'Remove this plan?',
      text: 'The plan and your changes will be removed from this browser, and undo cannot bring them back. Your DWG file stays where it is.',
      action: 'Remove the plan',
      onYes: () => {
        editor.close();
        setDrawing(null);
        setPlacing(null);
      },
    });
  }

  /** A click in either view. In 2D it can be a little off, and in 3D it hits something or nothing. */
  function onPlanClick(at: Point, slack: number) {
    if (!model) return;
    setIsBrowsing(false);
    if (!placing) {
      editor.select(pickAt(model, at, slack));
      return;
    }
    const walls = allWalls(model);
    const index = wallAt(walls, at, slack);
    if (index !== null) place(walls[index].id, at);
  }

  function onSpaceClick(picked: Picked | null) {
    setIsBrowsing(false);
    if (!placing) editor.select(picked?.element ?? null);
    else if (picked?.element.kind === 'wall') place(picked.element.id, picked.at);
  }

  /** Adds the door or window that the user is placing. A click that misses the walls never gets here, so we keep waiting. */
  function place(wallId: string, at: Point) {
    const wall = model && findWall(model, wallId);
    if (!wall || !placing) return;
    editor.apply((m) => addOpening(m, wallId, local(wall, at).along, placing));
    setPlacing(null);
  }

  function removeSelected() {
    if (!selection || selection.kind === 'room') return;
    const remove = selection.kind === 'wall' ? removeWall : removeOpening;
    editor.apply((m) => remove(m, selection.id));
  }

  function onKey(event: KeyboardEvent) {
    // Esc closes a dialog or the menu, and should not also change what is selected behind it.
    if (!model || busy || document.querySelector('dialog[open]') || (event.target as HTMLElement).closest('input, select')) return;
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key === 'z') (event.shiftKey ? editor.redo : editor.undo)();
      else if (key === 'y') editor.redo();
      else return;
    } else if (key === 'escape') {
      if (placing) setPlacing(null);
      else editor.select(null);
    } else if (key === 'delete' || key === 'backspace') {
      removeSelected();
    } else if (event.key in ARROWS) {
      const grip = gripOf(model, selection);
      if (!grip) return;
      // Only the arrows that point the way the element can move.
      const arrow = ARROWS[event.key];
      const along = arrow.x * grip.direction.x + arrow.y * grip.direction.y;
      const step = event.shiftKey ? 10 : 1;
      if (Math.abs(along) < 0.5) return;
      const to = { x: grip.at.x + grip.direction.x * step * Math.sign(along), y: grip.at.y + grip.direction.y * step * Math.sign(along) };
      editor.apply((m) => dragItem(m, selection!.id, grip.at, to), event.repeat);
    } else {
      return;
    }
    event.preventDefault();
  }

  // Without a list of dependencies this runs after every render, so it always sees the latest plan.
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className={`app${isSmall ? ' small' : ''}${isSheet ? ' sheet' : ''}`}>
      <header>
        <h1><Icon name="logo" size={22} colour="#1d4ed8" />Plan to 3D</h1>
        {!busy && (
          <TopBar editor={editor} views={views} isSmall={isSmall} onViews={setViews} onFile={openFile} onStartOver={startOver} />
        )}
      </header>
      {error && (
        <p role="alert">
          Could not read this file: {error} <button type="button" onClick={() => setError(null)}>Close</button>
        </p>
      )}
      {busy || !opened || !model ? <Start reading={reading} isOver={isOver} onFile={openFile} /> : (
        <div className="work">
          <Panel
            editor={editor}
            drawing={drawing}
            shown={shown}
            isSheet={isSheet}
            isBrowsing={isBrowsing}
            onBrowse={setIsBrowsing}
            onShown={setShown}
            onChoices={(change) => drawing && read(drawing.file, { ...drawing.choices, ...change })}
          />
          <main className="views">
            <div className="plan" hidden={views === 'space'}>
              <PlanView
                // Another plan starts with a fresh camera. An edit does not.
                key={editor.planNumber}
                model={model}
                strokes={drawing?.plan.strokes ?? NO_STROKES}
                highlightedLayer={shown.layer}
                showLines={shown.lines}
                showDimensions={shown.dimensions}
                selection={selection}
                placing={placing !== null}
                onClick={onPlanClick}
                onDrag={(from, to) => selection && editor.preview((m) => dragItem(m, selection.id, from, to))}
                onDrop={() => editor.finishPreview(true)}
                onCancel={() => editor.finishPreview(false)}
              >
                {(['door', 'window'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    aria-label={`Add ${kind}`}
                    aria-pressed={placing === kind}
                    onClick={() => setPlacing(placing === kind ? null : kind)}
                  >
                    <Icon name="plus" colour={placing === kind ? undefined : COLOURS[kind]} />{kind === 'door' ? 'Door' : 'Window'}
                  </button>
                ))}
              </PlanView>
              <Legend />
            </div>
            {usesSpace && (
              <div className="space" hidden={views === 'plan'}>
                <Suspense fallback={<p className="no-space">Loading the 3D view…</p>}>
                  <SpaceView key={editor.planNumber} model={model} selection={selection} onPick={onSpaceClick} />
                </Suspense>
              </div>
            )}
            <p className="notice" role="status">
              {placing ? (
                <>
                  Click the wall where the {placing} should go. <button type="button" onClick={() => setPlacing(null)}>Cancel</button>
                </>
              ) : editor.notice}
            </p>
          </main>
        </div>
      )}
      {question && <Ask question={question} onClose={() => setQuestion(null)} />}
    </div>
  );
}
