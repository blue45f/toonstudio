/** DOM stage for product preview comparisons; never loads the Node backend in jsdom. */
import { KonvaRenderer } from "react-konva/lib/ReactKonvaCore";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { drawStudioTestPageWith } from "./studio-page-pixel-helpers.test-support";
import type { ReactNode } from "react";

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
function createStudioKonvaPixels(width: number,height: number) {
 const stage = new studioKonvaRuntime.Stage({width,height,container:document.createElement("div")});
 const layer = new studioKonvaRuntime.Layer();
 stage.add(layer);
 const fail = (error: unknown) => { throw error; };
 const root = KonvaRenderer.createContainer(layer,1,null,false,null,"",fail,fail,fail,()=>undefined,null);
 return {stage,layer,render(node:ReactNode){KonvaRenderer.updateContainerSync(node,root,null,null);KonvaRenderer.flushSyncWork();}};
}
export const drawStudioTestPage = (...args: Parameters<typeof drawStudioTestPageWith> extends [unknown,...infer Rest] ? Rest : never) =>
  drawStudioTestPageWith(createStudioKonvaPixels,...args);
