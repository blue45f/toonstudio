import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { shouldApplyLayerMask } from "../layer/studio-layer-mask";

import type { El } from "../studio-element-model";

/**
 * 기다려도 오지 않은 그림. 열쇠는 부르지 못한 그림의 주소거나, 무대에 그려지지 않은 요소의 id다. 값은 다음에 떠낼 때 기다리지 않을지다.
 *
 * 여러 번 떠내는 동안 같은 기록을 건네면 오지 않는 그림을 한 번만 기다린다.
 */
export type StudioCaptureMissingImages = Map<string, boolean>;

/** 요소를 그리는 데 드는 그림의 주소. 꺼 둔 마스크는 넣지 않는다. */
export function studioElementImageSources(element: El): readonly string[] {
  if (element.type === "frame") return element.bg ? [element.bg] : [];
  if (element.type !== "image") return [];
  return element.maskSrc && shouldApplyLayerMask(element) ? [element.src, element.maskSrc] : [element.src];
}

/** 보여야 하는데 그림이 오지 않은 요소. */
export const elementsMissingStudioImages = (
  elements: readonly El[], groups: readonly LayerGroup[], missing: StudioCaptureMissingImages,
): readonly El[] => elements.filter((element) =>
  !isEffectivelyHidden(element, groups) && [element.id, ...studioElementImageSources(element)].some((key) => missing.get(key)));

/** 그림 하나와, 그 그림이 올 때까지 기다리는 일. */
export interface StudioCaptureImageWait {
  readonly key: string;
  readonly wait: (signal: AbortSignal) => Promise<unknown>;
}

/**
 * 그림을 `limitMs`까지 기다리고, 오지 않은 것을 `missing`에 적는다. 깨진 그림은 더 기다리지 않는다.
 *
 * 저마다 따로 기다리므로 하나가 오지 않아도 나머지가 왔는지 알 수 있다. `lastTry`는 시간이 다 됐을 때 한 번 더 해 볼 일이다.
 */
export async function waitForStudioCaptureImages(
  images: readonly StudioCaptureImageWait[], missing: StudioCaptureMissingImages, limitMs: number, signal: AbortSignal, lastTry?: () => void,
): Promise<void> {
  const controller = new AbortController();
  const stop = () => { controller.abort(signal.reason); };
  signal.addEventListener("abort", stop, { once: true });
  const came = new Set<StudioCaptureImageWait>();
  const waits = images.map((image) => ({
    image, settled: image.wait(controller.signal).then(() => { came.add(image); }, () => undefined),
  }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(waits.filter(({ image }) => missing.get(image.key) !== true).map(({ settled }) => settled)),
    new Promise((resolve) => { timer = setTimeout(resolve, limitMs); }),
  ]);
  clearTimeout(timer);
  if (came.size < images.length && !signal.aborted) lastTry?.();
  stop();
  signal.removeEventListener("abort", stop);
  // 그만두라고 해도 끝나지 않는 일은 오지 않은 것으로 본다.
  await Promise.race([Promise.all(waits.map(({ settled }) => settled)), new Promise((resolve) => { setTimeout(resolve); })]);
  const late = new Set(images.filter((image) => !came.has(image)).map(({ key }) => key));
  for (const { key } of images) {
    if (late.has(key)) missing.set(key, true);
    else if (missing.has(key)) missing.set(key, false);
  }
}
