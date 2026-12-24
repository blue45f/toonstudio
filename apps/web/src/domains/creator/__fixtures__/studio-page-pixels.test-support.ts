/** Native Node renderer; actual DOM preview tests use the same pixel helpers and a DOM stage. */
import { createStudioKonvaPixels } from "./studio-konva-pixels.test-support";
import { drawStudioTestPageWith } from "./studio-page-pixel-helpers.test-support";


export {
  createStudioTestCanvas,
  studioTestPaint,
  readStudioTestCanvas,
  studioTestPicture,
  studioRandomBytes,
  studioTestImage,
  studioPixelDifferences,
  type StudioTestPictures,
} from "./studio-page-pixel-helpers.test-support";
export const drawStudioTestPage = (...args: Parameters<typeof drawStudioTestPageWith> extends [unknown, ...infer Rest] ? Rest : never) =>
  drawStudioTestPageWith(createStudioKonvaPixels, ...args);
