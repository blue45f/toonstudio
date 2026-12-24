/**
 * 그려 둔 장 하나를 2D 캔버스의 그림에 합성 모드로 얹는다.
 *
 * 화면은 Konva 트리(`canvas/studio-document-tree.tsx`)가 그리지만, 레이어를 한 장으로 합치거나 내보낼 모습을 보여 줄 때는 2D 캔버스에 따로 그린다.
 * 같은 모드가 화면과 같은 색이 되도록 얹는 방법을 여기서만 정한다.
 */
import { isStudioNativeEraseImageReference } from "../live/studio-crdt-bg3d-image-reference";
import { blendExtended, isStudioExtendedBlendModeId } from "../studio-extended-blend";
import { studioBackgroundGradientColorStops } from "../workspace/background-gradient-color-stops";

export interface StudioSheetBlend {
  /** 합성 모드. 캔버스에 없는 모드와 마커도 받는다. 없거나 모르는 이름이면 화면처럼 보통으로 얹는다. */
  readonly mode?: string | undefined;
  readonly opacity?: number | undefined;
  /** 반전이 빈 자리에서 보일 색(`invertStudioPaper`). 크기는 바탕과 같다. 폴더처럼 종이가 비치지 않는 바탕이면 적지 않고, 그때는 흰색이다. */
  readonly invertedPaper?: HTMLCanvasElement | null | undefined;
  /** 장의 왼쪽 위가 놓일 바탕의 화소. 없으면 바탕의 왼쪽 위다. 작은 그림은 작은 장에 그려 얹어야 빠르다. */
  readonly x?: number | undefined;
  readonly y?: number | undefined;
}

/**
 * 적혀 있는 모드 대신 화면이 거는 모드. 마커는 병합할 때만 쓰고, 레이어 하나에 적힌 지우기(`destination-out`)는 지우개 획의 것이 아니면 쓰지 않아 둘 다 보통이
 * 된다. 다른 프로그램에서 가져온 그림에는 지우기가 적혀 있을 수 있다. `isSheet`는 폴더나 클리핑 묶음처럼 한 장으로 합친 것인지고, 그런 장은 지우기도 그대로 건다.
 */
export function studioScreenBlendMode(mode: string | undefined, isSheet: boolean, element?: unknown): string | undefined {
  return mode === "marker" || (mode === "destination-out" && !isSheet && !isStudioNativeEraseImageReference(element)) ? undefined : mode;
}

/** 페이지의 종이. */
export interface StudioPagePaper {
  readonly width: number;
  readonly height: number;
  readonly bg: string;
  readonly bgGrad?: readonly string[] | null | undefined;
}

/** 종이를 화면의 배경처럼 칠한다. 위에서 아래로 번지는 색이 있으면 그것을, 없으면 단색을 쓴다. */
export function fillStudioPaper(paint: CanvasRenderingContext2D, { width, height, bg, bgGrad }: StudioPagePaper): void {
  const stops = studioBackgroundGradientColorStops(bgGrad);
  const gradient = stops && paint.createLinearGradient(0, 0, 0, height);
  for (let index = 0; gradient && index < stops.length; index += 2) gradient.addColorStop(Number(stops[index]), String(stops[index + 1]));
  paint.fillStyle = gradient ?? bg;
  paint.fillRect(0, 0, width, height);
}

/** 종이의 색을 뒤집은 장. 장의 변환을 페이지에 맞춰 두고 부른다. 종이가 없는 곳은 검은 종이처럼 흰색이 된다. */
export function invertStudioPaper(sheet: CanvasRenderingContext2D, paper: StudioPagePaper): HTMLCanvasElement {
  fillStudioPaper(sheet, paper);
  lay(sheet, "difference", "#fff");
  return sheet.canvas;
}

/** 바탕의 변환과 상관없이, 바탕 전체에 색을 깔거나 (x, y)에 다른 장을 놓는다. */
function lay(
  onto: CanvasRenderingContext2D, composite: GlobalCompositeOperation, source: string | HTMLCanvasElement, x = 0, y = 0, opacity = 1,
): void {
  onto.save();
  onto.setTransform(1, 0, 0, 1, 0, 0);
  onto.globalAlpha = opacity;
  onto.globalCompositeOperation = composite;
  if (typeof source === "string") {
    onto.fillStyle = source;
    onto.fillRect(0, 0, onto.canvas.width, onto.canvas.height);
  } else {
    onto.drawImage(source, x, y);
  }
  onto.restore();
}

/** `sheet`의 그림을 `shape`의 모양 안에만 남긴다. */
export function cutStudioSheet(sheet: CanvasRenderingContext2D, shape: CanvasRenderingContext2D): void {
  lay(sheet, "destination-in", shape.canvas);
}

/**
 * 클리핑 묶음을 섞는다. `run`에는 기준만 그려져 있고, `layClipped`가 거기에 클리핑된 것을 차례로 얹는다.
 *
 * 클리핑된 것은 기준의 색만 바꾸고 투명도는 바꾸지 않는다. 얹는 동안에는 기준의 색을 불투명하게 펴 두어, 기준이 반투명해도 그 색과 제대로 섞이게 한다.
 */
export function mixStudioClipRun(run: CanvasRenderingContext2D, layClipped: () => void): void {
  const { width, height } = run.canvas;
  const shape = run.getImageData(0, 0, width, height).data;
  const paintWith = (alphaAt: (index: number) => number) => {
    const image = run.getImageData(0, 0, width, height);
    for (let index = 3; index < image.data.length; index += 4) image.data[index] = alphaAt(index);
    run.putImageData(image, 0, 0);
  };
  paintWith(() => 255);
  layClipped();
  paintWith((index) => shape[index] ?? 0);
}

/** `sheet`를 `onto`에 얹는다. 두 장의 화소는 크기가 같다. 반전은 얹는 장의 색을 쓰지 않으므로, 장의 색을 뒤집은 종이로 바꿔 놓는다. */
export function layStudioBlendedSheet(
  onto: CanvasRenderingContext2D, sheet: CanvasRenderingContext2D, { mode = "source-over", opacity = 1, invertedPaper, x = 0, y = 0 }: StudioSheetBlend,
): void {
  if (mode === "invert") lay(sheet, "source-in", invertedPaper ?? "#fff", -x, -y);
  if (!isStudioExtendedBlendModeId(mode)) {
    lay(onto, mode as GlobalCompositeOperation, sheet.canvas, x, y, opacity);
    return;
  }
  const { width, height } = sheet.canvas;
  const below = onto.getImageData(x, y, width, height);
  below.data.set(blendExtended(below, sheet.getImageData(0, 0, width, height), mode, opacity).data);
  onto.putImageData(below, x, y);
}
