import { useMemo, useState, type ChangeEvent } from 'react';
import type { Drawing } from './dwg/readDwg';
import type { WorkerReply } from './dwg/worker';
import { PlanView } from './view/PlanView';

function readInWorker(buffer: ArrayBuffer): Promise<WorkerReply> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./dwg/worker.ts', import.meta.url), { type: 'module' });
    const finish = (reply: WorkerReply) => {
      worker.terminate();
      resolve(reply);
    };
    worker.onmessage = (event) => finish(event.data);
    worker.onerror = (event) => finish({ ok: false, error: event.message || 'The reader crashed.' });
    // The second argument transfers the buffer instead of copying it.
    worker.postMessage(buffer, [buffer]);
  });
}

export function App() {
  const [reply, setReply] = useState<WorkerReply | null>(null);
  const [busy, setBusy] = useState(false);
  const [layer, setLayer] = useState<string | null>(null);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setLayer(null);
    setReply(await readInWorker(await file.arrayBuffer()));
    setBusy(false);
  }

  const drawing = !busy && reply?.ok ? reply.drawing : null;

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
        {drawing && reply?.ok && (
          <>
            <p>
              {drawing.entityCount.toLocaleString()} entities became{' '}
              {drawing.strokes.length.toLocaleString()} lines and curves in {reply.ms} ms.
            </p>
            <Warnings drawing={drawing} />
            <Layers drawing={drawing} selected={layer} onSelect={setLayer} />
          </>
        )}
      </aside>
      {drawing && <PlanView strokes={drawing.strokes} highlightedLayer={layer} />}
    </div>
  );
}

function Warnings({ drawing }: { drawing: Drawing }) {
  const notDrawn = Object.entries(drawing.notDrawn).sort((a, b) => b[1] - a[1]);
  return (
    <section>
      <h2>Warnings</h2>
      <ul>
        {drawing.unitsCode === 0 && <li>The file does not state its drawing unit.</li>}
        {drawing.hidden > 0 && (
          <li>{drawing.hidden.toLocaleString()} entities are on hidden layers and were left out.</li>
        )}
        {notDrawn.length > 0 && (
          <li>Not drawn yet: {notDrawn.map(([type, count]) => `${count} ${type}`).join(', ')}.</li>
        )}
      </ul>
    </section>
  );
}

interface LayersProps {
  drawing: Drawing;
  selected: string | null;
  onSelect: (layer: string | null) => void;
}

function Layers({ drawing, selected, onSelect }: LayersProps) {
  const layers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { layer } of drawing.strokes) counts.set(layer, (counts.get(layer) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [drawing]);

  return (
    <section>
      <h2>Layers</h2>
      <p>Click a layer to highlight it.</p>
      <ul className="layers">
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
    </section>
  );
}