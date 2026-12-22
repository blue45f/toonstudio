/**
 * 지운 획이 PSD에서 차지하는 빈 레이어.
 *
 * PSD 레이어는 아래 레이어를 지우지 못한다. 브러시로 지운 획을 따로 그리면 그 모양의 잉크가 나와 지운 자리에 색이
 * 칠해지므로 그리지 않는다. 바로 위에 가둔 레이어의 기준이 다른 그림으로 바뀌지 않게 자리는 남긴다.
 */
import type { PsdExportEl } from "./studio-psd-export";
import type { Layer } from "ag-psd";

export function planStudioPsdEraseLayer(
  element: PsdExportEl,
  label: string,
): { readonly layer: Layer; readonly notice: string } | null {
  if (element.type !== "draw" || element.mode !== "eraser") return null;
  return {
    layer: {
      name: label,
      left: 0,
      top: 0,
      imageData: { width: 1, height: 1, data: new Uint8ClampedArray(4) },
      clipping: Boolean(element.clipBelow),
    },
    notice: `${label}: 지운 획이라 빈 레이어로 넣었어요. 아래 그림은 지우기 전 모습이에요.`,
  };
}
