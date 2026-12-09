export interface StudioCleanPenImagePoint { readonly x: number; readonly y: number }

/** object-fit:contain과 같은 좌표계. 캡처된 포인터의 바깥 궤적은 그대로 두고 정본 렌더에서 자른다. */
export function studioCleanPenImagePointer(input: {
  readonly clientX: number; readonly clientY: number;
  readonly left: number; readonly top: number; readonly width: number; readonly height: number;
  readonly nativeWidth: number; readonly nativeHeight: number;
  readonly requireInside: boolean;
}): StudioCleanPenImagePoint | null {
  const values = [input.clientX, input.clientY, input.left, input.top, input.width, input.height,
    input.nativeWidth, input.nativeHeight];
  if (!values.every(Number.isFinite) || input.width <= 0 || input.height <= 0
    || input.nativeWidth <= 0 || input.nativeHeight <= 0) return null;
  const scale = Math.min(input.width / input.nativeWidth, input.height / input.nativeHeight);
  const x = (input.clientX - input.left - (input.width - input.nativeWidth * scale) / 2) / scale;
  const y = (input.clientY - input.top - (input.height - input.nativeHeight * scale) / 2) / scale;
  if (input.requireInside && (x < 0 || y < 0 || x >= input.nativeWidth || y >= input.nativeHeight)) return null;
  return { x, y };
}
