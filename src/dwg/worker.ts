import { recognise, type Choices, type Plan } from '../plan/recognise';
import { readDwg } from './readDwg';

export interface WorkerRequest {
  file: ArrayBuffer;
  choices: Choices;
}

/** What the reader could not use, for the warnings panel. */
export interface ReadReport {
  entityCount: number;
  notDrawn: Record<string, number>;
  hidden: number;
}

export type WorkerReply =
  | { ok: true; report: ReadReport; plan: Plan; ms: number }
  | { ok: false; error: string };

// Reading and recognising takes a second or more, so it runs here and the page stays responsive.
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const start = performance.now();
  let reply: WorkerReply;
  try {
    const { entityCount, notDrawn, hidden, unitsCode, ...drawing } = readDwg(event.data.file);
    const plan = recognise({ ...drawing, notDrawn, hidden }, unitsCode, event.data.choices);
    const ms = Math.round(performance.now() - start);
    reply = { ok: true, report: { entityCount, notDrawn, hidden }, plan, ms };
  } catch (error) {
    reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};