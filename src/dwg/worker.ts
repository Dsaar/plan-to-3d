import { readDwg, type Drawing } from './readDwg';

export type WorkerReply =
  | { ok: true; drawing: Drawing; ms: number }
  | { ok: false; error: string };

// Parsing takes a second or more, so it runs here and the page stays responsive.
self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  const start = performance.now();
  let reply: WorkerReply;
  try {
    const drawing = readDwg(event.data);
    reply = { ok: true, drawing, ms: Math.round(performance.now() - start) };
  } catch (error) {
    reply = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
};