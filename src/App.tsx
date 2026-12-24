import { useState, type ChangeEvent } from 'react';
import type { WorkerReply } from './dwg/worker';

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

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setReply(await readInWorker(await file.arrayBuffer()));
    setBusy(false);
  }

  return (
    <main>
      <h1>Plan to 3D</h1>
      <label>
        Open a DWG floor plan <input type="file" accept=".dwg" onChange={onFile} disabled={busy} />
      </label>
      {busy && <p>Reading the drawing…</p>}
      {!busy && reply && !reply.ok && <p role="alert">Could not read this file: {reply.error}</p>}
      {!busy && reply?.ok && (
        <>
          <p>
            {reply.summary.entityCount.toLocaleString()} entities on {reply.summary.layers.length}{' '}
            layers, read in {reply.ms} ms.
          </p>
          {reply.summary.unitsCode === 0 && <p>Warning: the file does not state its drawing unit.</p>}
          <div className="tables">
            <Counts title="Entity types" rows={reply.summary.types} />
            <Counts title="Layers" rows={reply.summary.layers} />
          </div>
        </>
      )}
    </main>
  );
}

function Counts({ title, rows }: { title: string; rows: { name: string; count: number }[] }) {
  return (
    <table>
      <caption>{title}</caption>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <td dir="auto">{row.name}</td>
            <td>{row.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
