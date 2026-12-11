export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export type Timeline<T> = { past: T[]; present: T; future: T[] };
export function timeline<T>(present: T): Timeline<T> {
  return { present, past: [], future: [] };
}
export function edit<T>(state: Timeline<T>, present: T): Timeline<T> {
  return { past: [...state.past.slice(-49), state.present], present, future: [] };
}
export function step<T>(state: Timeline<T>, backwards: boolean): Timeline<T> {
  const { past, present, future } = state;
  if (backwards) return past.length ? { past: past.slice(0, -1), present: past[past.length - 1], future: [present, ...future] } : state;
  return future.length ? { past: [...past, present], present: future[0], future: future.slice(1) } : state;
}

export type Point = { x: number; y: number };
export type Cell = { points: Point[]; left: number; top: number; width: number; height: number };
export type Photo = { index: number; zoom: number; x: number; y: number };
export const PAGE = { width: 800, height: 1000 };
export const LAYOUTS = [
  [1, 1], [2], [1, 2], [2, 1], [2, 2], [1, 2, 1], [2, 2, 2], [3, 2, 3],
].flatMap(rows => [0, 1, -1].map(lean => ({ rows, lean })));

/** 행 경계는 같은 직선 위에서 계산해 서로 다른 칸 수에도 틈이나 겹침이 생기지 않는다. */
export function cells(layout: number): Cell[] {
  const preset = LAYOUTS[layout];
  if (!preset) throw new RangeError("layout");
  const { rows, lean } = preset;
  const h = PAGE.height / rows.length;
  function edge(row: number, x: number) {
    return row * h + (row > 0 && row < rows.length ? lean * (x / PAGE.width - 0.5) * h * 0.42 : 0);
  }
  return rows.flatMap((count, row) => Array.from({ length: count }, (_, col) => {
    const corner = (i: number, j: number) => {
      const x = PAGE.width * (col + i + (col + i === 0 || col + i === count ? 0 : lean * (j - 0.5) * 0.3)) / count;
      return { x, y: edge(row + j, x) };
    };
    const points = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
    const left = Math.min(...points.map(p => p.x));
    const top = Math.min(...points.map(p => p.y));
    return { points, left, top, width: Math.max(...points.map(p => p.x)) - left, height: Math.max(...points.map(p => p.y)) - top };
  }));
}

export function fitPhoto(cell: Cell, image: { naturalWidth: number; naturalHeight: number }, photo: Photo) {
  const scale = Math.max(cell.width / image.naturalWidth, cell.height / image.naturalHeight) * clamp(photo.zoom, 1, 4);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  const x = cell.left - (width - cell.width) * (1 - clamp(photo.x, -1, 1)) / 2;
  const y = cell.top - (height - cell.height) * (1 - clamp(photo.y, -1, 1)) / 2;
  return { width, height, x, y };
}
export function renderCollage(ctx: CanvasRenderingContext2D, layout: number, photos: Photo[], images: HTMLImageElement[], gap: number) {
  ctx.save();
  ctx.scale(2, 2);
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, PAGE.width, PAGE.height);
  cells(layout).forEach((cell, index) => {
    const photo = photos[index];
    const image = images[photo.index];
    const rect = fitPhoto(cell, image, photo);
    ctx.save();
    ctx.beginPath();
    for (const p of cell.points) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.clip("evenodd");
    ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
    if (gap > 0) {
      ctx.strokeStyle = "white"; ctx.lineWidth = gap; ctx.stroke();
    }
    ctx.restore();
  });
  ctx.restore();
}

export const PATTERNS = ["round", "square", "line", "cross", "noise"] as const;
export type Tone = { pattern: typeof PATTERNS[number]; frequency: number; angle: number; density: number };

function noise(x: number, y: number) {
  let seed = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x5bd1e995);
  seed = Math.imul(seed ^ (seed >>> 15), 0x85ebca6b);
  return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296;
}
function threshold(pattern: Tone["pattern"], u: number, v: number) {
  const a = Math.abs(u - Math.round(u)) * 2;
  const b = Math.abs(v - Math.round(v)) * 2;
  switch (pattern) {
    case "round": return Math.min(1, (a * a + b * b) * Math.PI / 4);
    case "square": return Math.max(a, b) ** 2;
    case "line": return a;
    case "cross": return 1 - (1 - Math.min(a, b)) ** 2;
    case "noise": return noise(Math.floor(u * 8), Math.floor(v * 8));
  }
}

/** 회색조에 따라 도트 면적을 바꾼다. 원본 버퍼·투명도·선택 영역 밖은 보존한다. */
export function applyTone(data: Uint8ClampedArray, width: number, mask: Uint8ClampedArray | null, tone: Tone) {
  if (!Number.isSafeInteger(width) || width < 1 || !data.length || data.length % (4 * width) || (mask && mask.length !== data.length)) {
    throw new RangeError("pixels");
  }
  const pixels = new Uint8ClampedArray(data);
  const radians = tone.angle * Math.PI / 180;
  const xScale = Math.cos(radians) * tone.frequency / 1000;
  const yScale = Math.sin(radians) * tone.frequency / 1000;
  let marked = false;
  for (let i = 0; i < data.length; i += 4) {
    if ((mask && mask[i + 3] < 128) || data[i + 3] === 0) continue;
    const x = (i / 4) % width, y = Math.floor(i / 4 / width);
    const brightness = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 255000;
    const ink = clamp((1 - brightness) * tone.density / 50, 0, 1);
    const shade = threshold(tone.pattern, xScale * x - yScale * y, yScale * x + xScale * y);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = ink >= 1 || shade < ink ? 0 : 255;
    marked = true;
  }
  return { pixels, marked };
}
