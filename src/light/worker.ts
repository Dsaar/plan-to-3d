import { bake, type BakeRequest } from './bake';

/** Runs the light calculation off the main thread, so the page keeps responding. */
self.onmessage = ({ data }: MessageEvent<BakeRequest>) => {
	const baked = bake(data);
	// The second argument hands the light over instead of copying it.
	self.postMessage(baked, { transfer: [baked.atlas.buffer] });
};