export type CreativeMaskPoint = { x: number; y: number };
export type CreativeMaskMode = "paint" | "erase";
export type CreativeMaskStroke = { mode: CreativeMaskMode; diameter: number; points: CreativeMaskPoint[]; shape?: "rectangle" };

function paintStroke(context: CanvasRenderingContext2D, stroke: CreativeMaskStroke): void {
  const first = stroke.points[0]; if (!first) return;
  context.globalCompositeOperation = stroke.mode === "erase" ? "destination-out" : "source-over";
  if (stroke.shape === "rectangle") {
    const last = stroke.points[1];
    if (!last || first.x === last.x || first.y === last.y) return;
    const left = Math.floor(Math.min(first.x, last.x)); const top = Math.floor(Math.min(first.y, last.y));
    context.fillRect(left, top, Math.ceil(Math.max(first.x, last.x)) - left, Math.ceil(Math.max(first.y, last.y)) - top);
    return;
  }
  context.lineWidth = stroke.diameter; context.lineCap = "round"; context.lineJoin = "round";
  context.beginPath(); context.arc(first.x, first.y, stroke.diameter / 2, 0, Math.PI * 2); context.fill();
  if (stroke.points.length === 1) return;
  context.beginPath(); context.moveTo(first.x, first.y);
  for (const point of stroke.points.slice(1)) context.lineTo(point.x, point.y);
  context.stroke();
}

/** 원본 이미지와 분리된 선택 레이어에서만 지우개를 적용한다. */
export function drawCreativeMaskLayer(context: CanvasRenderingContext2D, width: number, height: number,
  strokes: readonly CreativeMaskStroke[], pending?: CreativeMaskStroke): void {
  context.clearRect(0, 0, width, height); context.save();
  context.globalAlpha = 1; context.fillStyle = "#ffffff"; context.strokeStyle = "#ffffff";
  for (const stroke of strokes) paintStroke(context, stroke);
  if (pending) paintStroke(context, pending);
  context.restore();
}

/** 반투명 경계는 절반 이상 덮인 픽셀만 선택해 흰색 수정·검은색 보호로 고정한다. */
export function normalizeCreativeMaskPixels(data: Uint8ClampedArray): boolean {
  let selected = false;
  for (let index = 0; index < data.length; index += 4) {
    const value = (data[index + 3] ?? 0) >= 128 ? 255 : 0;
    data[index] = value; data[index + 1] = value; data[index + 2] = value; data[index + 3] = 255;
    selected ||= value === 255;
  }
  return selected;
}

/** 16메가픽셀 원본도 한 번에 큰 픽셀 사본을 만들지 않고 작은 띠 단위로 출력한다. */
export function copyCreativeMaskToOutput(layer: CanvasRenderingContext2D, output: CanvasRenderingContext2D,
  width: number, height: number): boolean {
  let selected = false;
  for (let y = 0; y < height; y += 32) {
    const pixels = layer.getImageData(0, y, width, Math.min(32, height - y));
    selected = normalizeCreativeMaskPixels(pixels.data) || selected;
    output.putImageData(pixels, 0, y);
  }
  return selected;
}
