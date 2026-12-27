import type { WorkerReply, WorkerRequest } from './dwg/worker';
import type { Choices } from './plan/recognise';

/** A damaged file can keep the reader busy forever. The largest drawing we tried takes 8 seconds on a slow computer. */
const READ_LIMIT = 60_000;

/** Reads and recognises a DWG in a worker, so the page keeps responding. */
export async function readFile(file: File, choices: Choices): Promise<WorkerReply> {
	let request: WorkerRequest;
	try {
		request = { file: await file.arrayBuffer(), choices };
	} catch {
		// A dropped folder ends up here, and so does a file that was moved or changed after it was chosen.
		return { ok: false, error: 'The browser cannot open it. Choose one DWG file, not a folder.' };
	}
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
