import {
  shouldDrawWatermark,
  watermarkPlacement,
  type WatermarkSettings,
} from "./watermark";

export function drawStudioWatermarkOnCanvas(
  canvas: HTMLCanvasElement,
  settings: WatermarkSettings,
): void {
  const context = shouldDrawWatermark(settings) ? canvas.getContext("2d") : null;
  if (context) drawStudioWatermark(context, canvas.width, canvas.height, settings);
}

/** 크기가 `width`×`height`인 그림에 서명을 얹는다. 줄여 보여 줄 때는 부르기 전에 배율을 건다. */
export function drawStudioWatermark(context: CanvasRenderingContext2D, width: number, height: number, settings: WatermarkSettings): void {
  if (!shouldDrawWatermark(settings)) return;
  const placement = watermarkPlacement(width, height, settings);
  const text = settings.text.trim();
  context.save();
  context.globalAlpha = Math.min(1, Math.max(0, settings.opacity));
  context.font = `700 ${placement.fontPx}px "Pretendard", system-ui, sans-serif`;
  context.textAlign = placement.textAlign;
  context.textBaseline = placement.textBaseline;
  context.lineJoin = "round";
  context.lineWidth = Math.max(1.5, placement.fontPx * 0.09);
  context.strokeStyle = "rgba(0,0,0,0.72)";
  context.strokeText(text, placement.x, placement.y);
  context.fillStyle = "#ffffff";
  context.fillText(text, placement.x, placement.y);
  context.restore();
}
