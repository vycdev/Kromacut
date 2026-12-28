/** Web Worker that counts the colors of the 2D image, one tile per message. */
import { createSwatchTileHandler, type SwatchTileRequest } from '../lib/imageSwatchCount.ts';

const handle = createSwatchTileHandler();

self.onmessage = (event: MessageEvent<SwatchTileRequest>) => self.postMessage(handle(event.data));
