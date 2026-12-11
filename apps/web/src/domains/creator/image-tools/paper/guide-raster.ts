import { center, grid, HEIGHT, JOINTS, PAGE_WIDTH, POSES, type Frame, type Point, type Stroke } from "./guide-geometry";

export interface Drawing {
  preset: number; joints: readonly Point[];
  count: number; marks: Point[]; strokes: readonly Stroke[];
  source: "grid" | "draw" | "upload";
}
export function makeDrawing(preset: number): Drawing {
  return { joints: POSES[preset].points, preset, count: 4, marks: grid(4).map(center), strokes: [], source: "grid" };
}

// 페이지 원본 픽셀이다. 화면 테마와 상관없이 밝은 종이에 선을 그린다.
const PAPER = "#ffffff";
const INK = "#162538";
const LIMB_COLORS = ["#115c85", "#ad3644", "#16745e"];

function path(ctx: CanvasRenderingContext2D, line: Stroke) {
  ctx.beginPath();
  for (const point of line) ctx.lineTo(point.x, point.y);
  ctx.stroke();
}
function disk(ctx: CanvasRenderingContext2D, p: Point, radius: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.fill();
}

export function paintGuide(ctx: CanvasRenderingContext2D, page: boolean, model: Drawing, image?: HTMLImageElement, draft?: Stroke) {
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, page ? PAGE_WIDTH : HEIGHT, HEIGHT);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (!page) {
    ctx.lineWidth = 20;
    for (const [i, [parent]] of JOINTS.entries()) {
      if (parent < 0) continue;
      ctx.strokeStyle = LIMB_COLORS[i < 4 ? 0 : (i < 7 || (i >= 10 && i < 13)) ? 1 : 2];
      path(ctx, [model.joints[parent], model.joints[i]]);
    }
    model.joints.forEach((p, i) => { disk(ctx, p, i === 3 ? 24 : 18, INK); disk(ctx, p, i === 3 ? 14 : 8, PAPER); });
    return;
  }
  ctx.strokeStyle = INK; ctx.lineWidth = 6;
  if (model.source === "grid") {
    for (const f of grid(model.count)) ctx.strokeRect(f.x, f.y, f.width, f.height);
  } else {
    if (model.source === "upload" && image) {
      const scale = Math.min(PAGE_WIDTH / image.naturalWidth, HEIGHT / image.naturalHeight);
      const w = scale * image.naturalWidth; const h = scale * image.naturalHeight;
      ctx.drawImage(image, (PAGE_WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
    }
    for (const line of model.strokes) path(ctx, line);
    if (draft) path(ctx, draft);
  }
}

export function paintNumbers(ctx: CanvasRenderingContext2D, marks: Point[]) {
  ctx.textBaseline = "middle"; ctx.textAlign = "center"; ctx.font = "bold 36px sans-serif";
  marks.forEach((point, index) => {
    disk(ctx, point, 28, INK);
    ctx.fillStyle = PAPER; ctx.fillText(String(index + 1), point.x, point.y + 1);
  });
}

// 숫자를 그리기 전 캔버스에서 각 번호가 속한 밝은 영역을 한 번씩 방문한다.
// 한 영역에 두 번호가 있거나 열린 외곽·겹친 경계가 있으면 임의로 재배치하지 않는다.
export function extractFrames(pixels: Pick<ImageData, "width" | "height" | "data">, marks: readonly Point[]): Frame[] | null {
  const { width, height, data } = pixels;
  if (width !== PAGE_WIDTH || height !== HEIGHT || data.length !== width * height * 4 || !marks.length || marks.length > 8) return null;
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(seen.length);
  const frames: Frame[] = [];
  let end = 0;
  function visit(index: number) {
    if (seen[index]) return;
    seen[index] = 1;
    const i = index * 4;
    if (data[i + 3] > 127 && data[i] + data[i + 1] + data[i + 2] > 570) queue[end++] = index;
  }
  for (const mark of marks) {
    if (!(mark.x > 0 && mark.y > 0 && mark.x < width && mark.y < height)) return null;
    let left = width; let right = 0; let top = height; let bottom = 0;
    end = 0; visit(Math.floor(mark.y) * width + Math.floor(mark.x));
    for (let i = 0; i < end; i++) {
      const pos = queue[i]; const x = pos % width; const y = Math.floor(pos / width);
      if (!x || x === width - 1 || !y || y === height - 1) return null;
      left = Math.min(x, left); right = Math.max(x, right); top = Math.min(y, top); bottom = Math.max(y, bottom);
      visit(pos - 1); visit(pos + 1); visit(pos - width); visit(pos + width);
    }
    if (right - left < 95 || bottom - top < 95 || frames.some(f =>
      f.x <= right && f.x + f.width > left && f.y <= bottom && f.y + f.height > top)) return null;
    frames.push({ x: left, y: top, width: right + 1 - left, height: bottom + 1 - top });
  }
  return frames;
}
