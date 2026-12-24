/**
 * 그림 요소로만 된 페이지를 화면과 같은 렌더 트리로 그려 화소를 읽는 시험 도구.
 *
 * 레이어를 합치거나 내보낼 모습을 보여 주는 코드는 2D 캔버스에 따로 그린다. 그 결과를 견줄 화면의 그림을 여기서 그린다.
 */
import { Image as KonvaImage } from "react-konva/lib/ReactKonvaCore";

import { createStudioKonvaPixels, type StudioPixel } from "./studio-konva-pixels.test-support";
import { renderStudioDocumentTree } from "../canvas/studio-document-tree";
import { buildStudioLiveAdjustmentRenderTree, studioElementComposite, studioLiveAdjustmentObjectRevision } from "../live/live-adjustment";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";

import type { LayerGroup } from "../layer/layers";
import type { El, ImageEl } from "../studio-element-model";

type Bytes = ArrayLike<number>;

/** 요소의 `src`로 찾는 그림. */
export type StudioTestPictures = Map<string, HTMLCanvasElement>;

export function createStudioTestCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = studioKonvaRuntime.Util.createCanvasElement();
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function studioTestPaint(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const paint = canvas.getContext("2d");
  if (!paint) throw new Error("시험 캔버스를 만들지 못했어요.");
  return paint;
}

export const readStudioTestCanvas = (canvas: HTMLCanvasElement): Uint8ClampedArray =>
  studioTestPaint(canvas).getImageData(0, 0, canvas.width, canvas.height).data;

/** `width`×`height` 화소를 하나씩 정한 그림. */
export function studioTestPicture(width: number, height: number, color: (x: number, y: number) => StudioPixel): HTMLCanvasElement {
  const canvas = createStudioTestCanvas(width, height);
  const paint = studioTestPaint(canvas);
  const image = paint.createImageData(width, height);
  for (let index = 0; index < width * height; index += 1) image.data.set(color(index % width, Math.floor(index / width)), index * 4);
  paint.putImageData(image, 0, 0);
  return canvas;
}

/** 언제 돌려도 같은 0~255의 난수. */
export function studioRandomBytes(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (state >> 15) & 255;
  };
}

export const studioTestImage = (id: string, extra: Partial<ImageEl> = {}): El =>
  ({ id, type: "image", src: id, x: 0, y: 0, width: 1, height: 1, rotation: 0, ...extra });

/** 뒤집은 그림. 화면의 그림 노드도 뒤집은 그림을 따로 만들어 제자리에 놓는다. */
function flippedPicture(picture: HTMLCanvasElement | undefined, { flipped, flippedY }: ImageEl): HTMLCanvasElement | undefined {
  if (!picture || (!flipped && !flippedY)) return picture;
  const copy = createStudioTestCanvas(picture.width, picture.height);
  const paint = studioTestPaint(copy);
  paint.translate(flipped ? picture.width : 0, flippedY ? picture.height : 0);
  paint.scale(flipped ? -1 : 1, flippedY ? -1 : 1);
  paint.drawImage(picture, 0, 0);
  return copy;
}

/** 페이지의 그림. 종이는 화면에서도 다른 캔버스라 여기에 없다. */
export function drawStudioTestPage(
  elements: readonly El[], pictures: StudioTestPictures,
  { width, height, groups = [] }: { readonly width: number; readonly height: number; readonly groups?: readonly LayerGroup[] },
): Uint8ClampedArray {
  const pixels = createStudioKonvaPixels(width, height);
  pixels.render(
    <>
      {renderStudioDocumentTree(buildStudioLiveAdjustmentRenderTree(elements, () => true, { groups }), {
        renderElement: (element, _index, { compositeOverride }) => {
          const image = element as ImageEl;
          const { id, x, y, width: across, height: down, rotation, opacity = 1 } = image;
          const composite = compositeOverride ?? studioElementComposite(element);
          return <KonvaImage key={id} image={flippedPicture(pictures.get(image.src), image)} {...{ x, y, width: across, height: down, rotation, opacity }}
            // 문서 레이어는 그림에 적힌 지우기를 쓰지 않는다. 지우기는 지우개 획의 것이다.
            globalCompositeOperation={(composite === "destination-out" ? "source-over" : composite) as GlobalCompositeOperation} />;
        },
        isDrawn: () => true, underlay: null, pointsDraft: null, contextRevision: "", pixelRatio: 1,
        elementRevision: (element) => String(studioLiveAdjustmentObjectRevision(element)), page: { width, height },
      })}
    </>,
  );
  pixels.layer.draw();
  const drawn = readStudioTestCanvas(pixels.layer.getNativeCanvasElement());
  pixels.stage.destroy();
  return drawn;
}

/** 화소마다 가장 크게 다른 채널의 차이. 투명한 화소의 색은 보이지 않으므로 색에 알파를 곱해 견준다. */
export function studioPixelDifferences(actual: Bytes, wanted: Bytes): readonly number[] {
  const value = (data: Bytes, index: number, channel: number) => (data[index * 4 + channel] ?? 0) * (channel < 3 ? (data[index * 4 + 3] ?? 0) / 255 : 1);
  return Array.from({ length: Math.max(actual.length, wanted.length) / 4 }, (_, index) =>
    Math.max(...[0, 1, 2, 3].map((channel) => Math.abs(value(actual, index, channel) - value(wanted, index, channel)))));
}
