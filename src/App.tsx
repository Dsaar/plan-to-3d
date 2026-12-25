import { useMemo, useState, type ChangeEvent } from 'react';
import type { ReadReport, WorkerReply, WorkerRequest } from './dwg/worker';
import type { Stroke } from './dwg/flatten';
import type { Choices, Plan } from './plan/recognise';
import { UNITS } from './plan/units';
import { lengthOf } from './plan/walls';
import { COLOURS } from './view/draw';
import type { Selection } from './view/pick';
import { PlanView } from './view/PlanView';

function readInWorker(request: WorkerRequest): Promise<WorkerReply> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./dwg/worker.ts', import.meta.url), { type: 'module' });
    const finish = (reply: WorkerReply) => {
      worker.terminate();
      resolve(reply);
    };
    worker.onmessage = (event) => finish(event.data);
    worker.onerror = (event) => finish({ ok: false, error: event.message || 'The reader crashed.' });
    // The second argument transfers the buffer instead of copying it.
    worker.postMessage(request, [request.file]);
  });
}

export function App() {
  const [file, setFile] = useState<File | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [reply, setReply] = useState<WorkerReply | null>(null);
  const [busy, setBusy] = useState(false);
  const [layer, setLayer] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [showLines, setShowLines] = useState(true);

  async function read(nextFile: File, nextChoices: Choices) {
    setFile(nextFile);
    setChoices(nextChoices);
    setBusy(true);
    setLayer(null);
    setSelection(null);
    setReply(await readInWorker({ file: await nextFile.arrayBuffer(), choices: nextChoices }));
    setBusy(false);
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0];
    if (next) void read(next, {});
  }

  const result = !busy && reply?.ok ? reply : null;

  return (
    <div className="app">
      <aside>
        <h1>Plan to 3D</h1>
        <label>
          Open a DWG floor plan
          <input type="file" accept=".dwg" onChange={onFile} disabled={busy} />
        </label>
        {busy && <p>Reading the drawing…</p>}
        {!busy && reply && !reply.ok && <p role="alert">Could not read this file: {reply.error}</p>}
        {result && file && (
          <>
            <Selected plan={result.plan} selection={selection} />
            <Rooms plan={result.plan} selection={selection} onSelect={setSelection} />
            <Warnings plan={result.plan} report={result.report} />
            <Corrections plan={result.plan} onChange={(change) => read(file, { ...choices, ...change })} />
            <label className="check">
              <input type="checkbox" checked={showLines} onChange={(event) => setShowLines(event.target.checked)} />
              Show the original drawing
            </label>
            <Layers strokes={result.plan.strokes} selected={layer} onSelect={setLayer} />
            <p>
              {result.report.entityCount.toLocaleString()} entities, {result.plan.strokes.length.toLocaleString()} lines
              and curves, read in {result.ms} ms.
            </p>
          </>
        )}
      </aside>
      {result && (
        <PlanView
          plan={result.plan}
          highlightedLayer={layer}
          showLines={showLines}
          selection={selection}
          onSelect={setSelection}
        />
      )}
    </div>
  );
}

/** The exact measurements of whatever is selected. */
function Selected({ plan, selection }: { plan: Plan; selection: Selection | null }) {
  return (
    <section aria-live="polite">
      <h2>Selected</h2>
      <p>{selection ? describe(plan, selection) : 'Click a wall, a door, a window or a room to measure it.'}</p>
      <p className="legend">
        <Key colour={COLOURS.door}>Door</Key>
        <Key colour={COLOURS.window}>Window</Key>
        <Key colour={COLOURS.passage}>Open gap</Key>
        <Key colour={COLOURS.parapet}>Parapet</Key>
      </p>
    </section>
  );
}

function Key({ colour, children }: { colour: string; children: string }) {
  return <span><i style={{ background: colour }} /> {children}</span>;
}

function describe({ walls, rooms }: Plan, selection: Selection): string {
  if (selection.kind === 'room') {
    const { name, area, kind, home } = rooms[selection.room];
    const title = name ?? (kind === 'balcony' ? 'Balcony' : 'Room without a name');
    // The invisible marks around the title keep Hebrew from reordering the number.
    return `\u2068${title}\u2069: ${area.toFixed(2)} m².${home ? '' : ' Not part of the apartment.'}`;
  }
  const wall = walls[selection.wall];
  if (selection.kind === 'opening') {
    const { kind, width, sure } = wall.openings[selection.opening];
    const title = { door: 'Door', window: 'Window', passage: 'Open gap' }[kind];
    return `${title}: ${width.toFixed(0)} cm wide, in a wall ${wall.thickness.toFixed(0)} cm thick.${sure ? '' : ' We are not sure about its type.'}`;
  }
  const inside = wall.openings.length > 0 ? `, with ${wall.openings.length} opening(s)` : '';
  return `Wall: ${metres(lengthOf(wall), 2)} m long along its centre line, ${wall.thickness.toFixed(0)} cm thick${inside}.`
    + (wall.sure ? '' : ' We are not sure this is a wall.');
}

interface RoomsProps {
  plan: Plan;
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
}

function Rooms({ plan, selection, onSelect }: RoomsProps) {
  const own = plan.rooms.map((room, index) => ({ room, index })).filter(({ room }) => room.home);
  const total = own.filter(({ room }) => room.kind === 'room').reduce((sum, { room }) => sum + room.area, 0);
  if (own.length === 0) return null;
  return (
    <section>
      <h2>Rooms</h2>
      <ul className="list">
        {own.map(({ room, index }) => (
          <li key={index}>
            <button
              type="button"
              aria-pressed={selection?.kind === 'room' && selection.room === index}
              onClick={() => onSelect({ kind: 'room', room: index })}
            >
              <bdi>{room.name ?? (room.kind === 'balcony' ? 'Balcony' : 'Room')}</bdi> <span>{room.area.toFixed(2)} m²</span>
            </button>
          </li>
        ))}
      </ul>
      <p>
        Rooms together: {total.toFixed(2)} m², without balconies. Areas are measured to the inner faces of the walls.
      </p>
    </section>
  );
}

function Warnings({ plan, report }: { plan: Plan; report: ReadReport }) {
  const notDrawn = Object.entries(report.notDrawn).sort((a, b) => b[1] - a[1]);
  return (
    <section>
      <h2>Warnings</h2>
      <ul>
        {plan.warnings.map((warning) => <li key={warning}>{warning}</li>)}
        {report.hidden > 0 && (
          <li>{report.hidden.toLocaleString()} entities are on hidden layers and were left out.</li>
        )}
        {notDrawn.length > 0 && (
          <li>Not used yet: {notDrawn.map(([type, count]) => `${count} ${type}`).join(', ')}.</li>
        )}
      </ul>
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

function metres(cm: number, decimals = 0): string {
  return (cm / 100).toFixed(decimals);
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