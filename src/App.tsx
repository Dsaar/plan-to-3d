import { lazy, Suspense, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type { ReadReport, WorkerReply, WorkerRequest } from './dwg/worker';
import type { Stroke } from './dwg/flatten';
import { LINKED_DRAWING, type Point } from './dwg/transform';
import { addOpening, dragItem, removeOpening, removeWall } from './edit/edits';
import { allWalls, findWall, startModel, type Model } from './edit/model';
import { useEditor } from './edit/useEditor';
import { Selected } from './panel/Selected';
import type { Choices, Plan } from './plan/recognise';
import { UNITS } from './plan/units';
import { local } from './plan/walls';
import { CAP, CEILING, OPENING_HEIGHTS, PARAPET, SLIDING } from './space/heights';
import type { Picked } from './space/stage';
import { gripOf } from './view/draw';
import { pickAt, type Selection } from './view/pick';
import { PlanView } from './view/PlanView';
import { wallAt } from './view/wallAt';

/** The 3D part is the biggest, so the page starts without it. If it cannot be loaded, the plan has to keep working. */
const loadSpace = () => import('./space/SpaceView').catch(() => ({
  default: () => <p className="no-space">The 3D part could not be loaded. Check the connection and refresh the page.</p>,
}));
const SpaceView = lazy(loadSpace);

type Views = 'plan' | 'both' | 'space';
const VIEW_NAMES: Record<Views, string> = { plan: '2D', both: '2D + 3D', space: '3D' };
/** On a phone, two views side by side would both be too small. */
const isNarrow = () => window.matchMedia('(max-width: 700px)').matches;

/** A damaged file can keep the reader busy forever. The largest drawing we tried takes 8 seconds on a slow computer. */
const READ_LIMIT = 60_000;

function readInWorker(request: WorkerRequest): Promise<WorkerReply> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./dwg/worker.ts', import.meta.url), { type: 'module' });
    const limit = setTimeout(() => finish({
      ok: false, error: 'Reading took more than a minute, so we stopped. The DWG may be damaged. Try to open it in AutoCAD and save it again.',
    }), READ_LIMIT);
    const finish = (reply: WorkerReply) => {
      clearTimeout(limit);
      worker.terminate();
      resolve(reply);
    };
    worker.onmessage = (event) => finish(event.data);
    worker.onerror = (event) => finish({ ok: false, error: event.message || 'The reader crashed.' });
    // The second argument transfers the buffer instead of copying it.
    worker.postMessage(request, [request.file]);
  });
}

/** The drawing as it was read. Not kept after a refresh, because the DWG itself is never saved. */
interface Drawing {
  file: File;
  choices: Choices;
  plan: Plan;
  report: ReadReport;
  ms: number;
}

const NO_STROKES: Stroke[] = [];
const ARROWS: Record<string, Point> = {
  ArrowUp: { x: 0, y: 1 }, ArrowDown: { x: 0, y: -1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

export function App() {
  const editor = useEditor();
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [layer, setLayer] = useState<string | null>(null);
  const [showLines, setShowLines] = useState(true);
  const [showDimensions, setShowDimensions] = useState(true);
  /** What the next click on a wall adds. */
  const [placing, setPlacing] = useState<'door' | 'window' | null>(null);
  const [views, setViews] = useState<Views>(() => (isNarrow() ? 'plan' : 'both'));
  /** Once opened, the 3D view stays, so it is still at the same spot when a phone switches back to it. */
  const [usesSpace, setUsesSpace] = useState(views !== 'plan');
  const { opened, model, selection } = editor;

  async function read(file: File, choices: Choices) {
    if (editor.isChanged && !confirm('This reads the drawing from the start and drops your changes. Go on?')) return;
    setBusy(true);
    setError(null);
    // Fetch the 3D part while the drawing is being read.
    void loadSpace();
    const reply = await readInWorker({ file: await file.arrayBuffer(), choices });
    setBusy(false);
    if (!reply.ok) {
      setError(reply.error);
      return;
    }
    const original = startModel(reply.plan);
    editor.open({ fileName: file.name, warnings: warningsFor(reply.plan, reply.report), original, model: original });
    setDrawing({ file, choices, plan: reply.plan, report: reply.report, ms: reply.ms });
    setLayer(null);
    setPlacing(null);
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0];
    if (next) void read(next, {});
  }

  function startOver() {
    if (!confirm('This removes the plan and your changes from this browser. Go on?')) return;
    editor.close();
    setDrawing(null);
    setPlacing(null);
  }

  /** A click in either view. In 2D it can be a little off, and in 3D it hits something or nothing. */
  function onPlanClick(at: Point, slack: number) {
    if (!model) return;
    if (!placing) {
      editor.select(pickAt(model, at, slack));
      return;
    }
    const walls = allWalls(model);
    const index = wallAt(walls, at, slack);
    if (index !== null) place(walls[index].id, at);
  }

  function onSpaceClick(picked: Picked | null) {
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

  function show(next: Views) {
    setViews(next);
    if (next !== 'plan') setUsesSpace(true);
  }

  function removeSelected() {
    if (!selection || selection.kind === 'room') return;
    const remove = selection.kind === 'wall' ? removeWall : removeOpening;
    editor.apply((m) => remove(m, selection.id));
  }

  function onKey(event: KeyboardEvent) {
    if (!model || busy || (event.target as HTMLElement).closest('input, select')) return;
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
    <div className="app">
      <aside>
        <h1>Plan to 3D</h1>
        <label>
          Open a DWG floor plan
          <input
            type="file"
            accept=".dwg"
            // Forget the last choice first, or choosing the same file again would not be noticed.
            onClick={(event) => { event.currentTarget.value = ''; }}
            onChange={onFile}
            disabled={busy}
          />
        </label>
        {error && <p role="alert">Could not read this file: {error}</p>}
        {!busy && opened && model && (
          <>
            <p>
              <bdi>{opened.fileName}</bdi>{editor.isChanged ? ', with your changes' : ''}.{' '}
              {editor.isSaved ? 'Kept in this browser only.' : 'This browser cannot save it, so a refresh loses it.'}
              {!drawing && ' This is the plan from your last visit. The DWG itself is not kept, so open it again to see the original lines.'}
            </p>
            <p className="buttons">
              {editor.isChanged && (
                <button type="button" onClick={() => editor.apply(() => ({ model: opened.original, notice: null }))}>Back to the original</button>
              )}
              <button type="button" onClick={startOver}>Start over</button>
            </p>
            <Selected model={model} selection={selection} onEdit={editor.apply} />
            <Rooms model={model} selection={selection} onSelect={editor.select} />
            <Warnings model={model} read={opened.warnings} />
            {drawing && (
              <Corrections plan={drawing.plan} onChange={(change) => read(drawing.file, { ...drawing.choices, ...change })} />
            )}
            <label className="check">
              <input type="checkbox" checked={showDimensions} onChange={(event) => setShowDimensions(event.target.checked)} />
              Show dimensions, in cm
            </label>
            {drawing && (
              <>
                <label className="check">
                  <input type="checkbox" checked={showLines} onChange={(event) => setShowLines(event.target.checked)} />
                  Show the original drawing
                </label>
                <Layers strokes={drawing.plan.strokes} selected={layer} onSelect={setLayer} />
                <p>
                  {drawing.report.entityCount.toLocaleString()} entities, {drawing.plan.strokes.length.toLocaleString()} lines
                  and curves, read in {drawing.ms} ms.
                </p>
              </>
            )}
          </>
        )}
      </aside>
      {(busy || !opened) && <Start busy={busy} />}
      {!busy && opened && model && (
        <main>
          <div className="bar">
            <span className="switch">
              {(Object.keys(VIEW_NAMES) as Views[]).map((name) => (
                <button key={name} type="button" aria-pressed={views === name} onClick={() => show(name)}>{VIEW_NAMES[name]}</button>
              ))}
            </span>
            <button type="button" onClick={editor.undo} disabled={!editor.canUndo}>Undo</button>
            <button type="button" onClick={editor.redo} disabled={!editor.canRedo}>Redo</button>
            {(['door', 'window'] as const).map((kind) => (
              <button key={kind} type="button" aria-pressed={placing === kind} onClick={() => setPlacing(placing === kind ? null : kind)}>
                Add {kind}
              </button>
            ))}
          </div>
          <div className="views">
            <div className="plan" hidden={views === 'space'}>
              <PlanView
                // Another plan starts with a fresh camera. An edit does not.
                key={editor.planNumber}
                model={model}
                strokes={drawing?.plan.strokes ?? NO_STROKES}
                highlightedLayer={layer}
                showLines={showLines}
                showDimensions={showDimensions}
                selection={selection}
                placing={placing !== null}
                onClick={onPlanClick}
                onDrag={(from, to) => selection && editor.preview((m) => dragItem(m, selection.id, from, to))}
                onDrop={() => editor.finishPreview(true)}
                onCancel={() => editor.finishPreview(false)}
              />
            </div>
            {usesSpace && (
              <div className="space" hidden={views === 'plan'}>
                <Suspense fallback={<p className="no-space">Loading the 3D view…</p>}>
                  <SpaceView key={editor.planNumber} model={model} selection={selection} onPick={onSpaceClick} />
                </Suspense>
              </div>
            )}
            <p className="notice" role="status">
              {placing ? `Click the wall where the ${placing} should go. Esc cancels.` : editor.notice}
            </p>
          </div>
        </main>
      )}
    </div>
  );
}

/** What fills the page until there is a plan to show. */
function Start({ busy }: { busy: boolean }) {
  return (
    <main className="start">
      <div role="status">
        {busy ? <h2>Reading the drawing…</h2> : (
          <>
            <h2>Turn a floor plan into a 3D apartment</h2>
            <ol>
              <li>Open a DWG floor plan. It is read in this browser and never uploaded.</li>
              <li>Check the rooms, the sizes and the warnings, and change the plan in 2D.</li>
              <li>See the same plan in 3D: from outside, from above, or standing in a room.</li>
            </ol>
          </>
        )}
      </div>
    </main>
  );
}

/** Everything a person should know about how the drawing was read. */
function warningsFor(plan: Plan, { hidden, notDrawn }: ReadReport): string[] {
  const warnings = [...plan.warnings];
  if (hidden > 0) warnings.push(`${hidden.toLocaleString()} entities are on hidden layers and were left out.`);
  const count = (isWanted: (type: string) => boolean) =>
    Object.entries(notDrawn).reduce((sum, [type, n]) => sum + (isWanted(type) ? n : 0), 0);
  const linked = count((type) => type === LINKED_DRAWING);
  if (linked > 0) {
    warnings.unshift(`${linked} part(s) of this drawing are links to other files, and those are not in the DWG. In AutoCAD, bind them (XREF, then Bind) and save it again.`);
  }
  const special = count((type) => /^AEC_|PROXY/.test(type));
  if (special > 0) {
    warnings.unshift(`${special} object(s) come from AutoCAD Architecture or another add-on, and we cannot read their shape. They can be walls or doors. The command EXPORTTOAUTOCAD turns them into plain lines.`);
  }
  const unused = Object.entries(notDrawn).filter(([type]) => type !== LINKED_DRAWING).sort((a, b) => b[1] - a[1]);
  if (unused.length > 0) warnings.push(`Not used yet: ${unused.map(([type, count]) => `${count} ${type}`).join(', ')}.`);
  return warnings;
}

interface RoomsProps {
  model: Model;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
}

function Rooms({ model, selection, onSelect }: RoomsProps) {
  const own = model.rooms.filter((room) => room.home);
  const closed = own.filter((room) => !room.mixed);
  const total = closed.filter(({ kind }) => kind === 'room').reduce((sum, { area }) => sum + area, 0);
  if (own.length === 0) return null;
  return (
    <section>
      <h2>Rooms</h2>
      <ul className="list">
        {own.map((room) => (
          <li key={room.id}>
            <button
              type="button"
              aria-pressed={selection?.id === room.id}
              onClick={() => onSelect({ kind: 'room', id: room.id })}
            >
              <bdi>{room.name ?? (room.kind === 'balcony' ? 'Balcony' : 'Room')}</bdi> <span>{room.area.toFixed(2)} m²</span>
            </button>
          </li>
        ))}
      </ul>
      <p>
        Rooms together: {total.toFixed(2)} m², without balconies{closed.length < own.length ? ' and without the pink spaces' : ''}.
        Areas are measured to the inner faces of the walls.
      </p>
    </section>
  );
}

const inMetres = (cm: number) => (cm / 100).toFixed(2);

function Warnings({ model, read }: { model: Model; read: string[] }) {
  const open = model.lost.filter(({ home }) => home);
  const mixed = model.rooms.filter((room) => room.home && room.mixed);
  return (
    <section>
      <h2>Warnings</h2>
      <p>
        A floor plan does not say how high things are. The ceiling is at {inMetres(CEILING)} m, as given for this project. These heights are
        our own defaults: doors {inMetres(OPENING_HEIGHTS.door.top)} m, windows from {inMetres(OPENING_HEIGHTS.window.bottom)} to{' '}
        {inMetres(OPENING_HEIGHTS.window.top)} m, parapets {inMetres(PARAPET)} m plus {CAP} cm of stone on top.
      </p>
      <p>
        Some things in 3D are only decoration, because the plan does not give them: colours, floors, frames, sills, skirting boards,
        door handles and where the sun stands. A door of {inMetres(SLIDING)} m or wider is shown as a sliding glass door. That is a guess
        from its width.
      </p>
      {open.length + mixed.length > 0 && (
        <ul className="problems">
          {open.map(({ id, name, kind }) => (
            <li key={id}>
              <bdi>{name ?? (kind === 'balcony' ? 'Balcony' : 'A room')}</bdi> is no longer closed off by walls, so it has no area now.
              It is pink on the plan.
            </li>
          ))}
          {mixed.map(({ id, name }) => (
            <li key={id}>
              <bdi>{name ?? 'A room'}</bdi> now runs on into the open air or into the rest of the building, because the wall between them is
              gone. Its area counts all of it.
            </li>
          ))}
        </ul>
      )}
      {read.length > 0 && (
        <>
          <p>When we read the drawing:</p>
          <ul>{read.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </>
      )}
    </section>
  );
}

/** The two decisions that everything else depends on, so the user can overrule them. */
function Corrections({ plan, onChange }: { plan: Plan; onChange: (change: Choices) => void }) {
  return (
    <section className="corrections">
      <label>
        Drawing unit
        <select value={plan.unit.code} onChange={(event) => onChange({ unitCode: Number(event.target.value), sheet: undefined })}>
          {UNITS.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      {plan.sheets.length > 1 && (
        <label>
          Drawing to use
          <select value={plan.sheet} onChange={(event) => onChange({ sheet: Number(event.target.value) })}>
            {plan.sheets.map(({ bounds, doors, crossedOut }, i) => (
              <option key={i} value={i}>
                {i + 1}: {metres(bounds.maxX - bounds.minX)} × {metres(bounds.maxY - bounds.minY)} m, {doors} doors
                {crossedOut ? ', crossed out' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}

function metres(cm: number): string {
  return (cm / 100).toFixed(0);
}

interface LayersProps {
  strokes: Stroke[];
  selected: string | null;
  onSelect: (layer: string | null) => void;
}

function Layers({ strokes, selected, onSelect }: LayersProps) {
  const layers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { layer } of strokes) counts.set(layer, (counts.get(layer) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [strokes]);

  return (
    <details>
      <summary>Layers in the file ({layers.length})</summary>
      <p>Click a layer to highlight it.</p>
      <ul className="list">
        {layers.map(([name, count]) => (
          <li key={name}>
            <button
              type="button"
              aria-pressed={name === selected}
              onClick={() => onSelect(name === selected ? null : name)}
            >
              <bdi>{name}</bdi> <span>{count}</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}