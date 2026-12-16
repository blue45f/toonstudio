import {
  shouldDrawWatermark,
  watermarkPlacement,
  type WatermarkSettings,
} from "./watermark";

export function drawStudioWatermarkOnCanvas(
  canvas: HTMLCanvasElement,
  settings: WatermarkSettings,
): void {
  if (!shouldDrawWatermark(settings)) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const placement = watermarkPlacement(canvas.width, canvas.height, settings);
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
