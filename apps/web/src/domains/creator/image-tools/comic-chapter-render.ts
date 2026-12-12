import { canvasToBlob, JPEG_QUALITY, MAX_CANVAS_DIM } from "../export/studio-export";
import { decodeCreativeImage } from "../generative/creative-tools/creative-input";
import type { DialogueBubbleSeed } from "../studio-dialogue";
import type { ChapterFormat, ComicChapterPage } from "./comic-chapter-export";
import { comicReference } from "./comic-image-io";
import { wrapText } from "./paint/lettering";

function drawBubble(ctx: CanvasRenderingContext2D, bubble: DialogueBubbleSeed) {
  const { x, y, width, height, text } = bubble;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (let size = 22; size >= 10; size -= 1) {
    ctx.font = "600 " + size + "px sans-serif";
    let rows: string[];
    try { rows = wrapText(text, width - 16, line => ctx.measureText(line).width); }
    catch (error) { if (error instanceof RangeError) continue; throw error; }
    const step = size * 1.25;
    if (rows.length * step + 8 > height) continue;
    ctx.fillStyle = bubble.fill;
    ctx.strokeStyle = "#171717";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, width - 2, height - 2, bubble.variant === "speech" ? 18 : 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = bubble.textFill;
    rows.forEach((line, i) => ctx.fillText(line, x + width / 2, y + height / 2 + (i - (rows.length - 1) / 2) * step));
    return;
  }
  throw Error("말풍선에 들어가지 않는 대사가 있어요.");
}

/** 페이지 단위로 메모리를 반환한다. 원본 후보는 자르거나 늘이지 않는다. */
export async function renderComicChapterPage(page: ComicChapterPage, format: ChapterFormat, signal: AbortSignal) {
  signal.throwIfAborted();
  if (page.height > MAX_CANVAS_DIM) throw Error("페이지가 너무 길어요. 원고를 여러 페이지로 나눠 주세요.");
  const canvas = document.createElement("canvas");
  canvas.width = page.width;
  canvas.height = page.height;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("이 기기에서 페이지를 그릴 수 없어요.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, page.width, page.height);
    for (const panel of page.panels) await drawComicPanel(ctx, panel, signal);
    signal.throwIfAborted();
    return await (format === "pdf" ? canvasToBlob(canvas, "image/jpeg", JPEG_QUALITY) : canvasToBlob(canvas, "image/png"));
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 인쇄와 영상에 같은 그림과 말풍선을 쓴다. 좌표 변환과 배경은 호출자가 정한다. */
export async function drawComicPanel(
  ctx: CanvasRenderingContext2D,
  { frame, bubbles, image }: ComicChapterPage["panels"][number],
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const source = await decodeCreativeImage(comicReference(image), signal);
  try {
    signal.throwIfAborted();
    const { x, y, width, height } = frame;
    const ratio = Math.min(width / source.naturalWidth, height / source.naturalHeight);
    const w = source.naturalWidth * ratio, h = source.naturalHeight * ratio;
    ctx.drawImage(source, x + (width - w) / 2, y + (height - h) / 2, w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#171717";
    ctx.strokeRect(x, y, width, height);
    bubbles.forEach(bubble => drawBubble(ctx, bubble));
  } finally { source.removeAttribute("src"); }
}
