import { clamp } from "./paint-model";

export const LETTER_TYPES = ["speech", "thought", "narration", "sfx", "title"] as const;
export type Letter = {
  kind: typeof LETTER_TYPES[number]; text: string;
  shape: "ellipse" | "rounded";
  x: number; y: number; width: number; size: number;
  ink: string; paper: string; tailX: number; tailY: number;
  visible: boolean;
};
export type LetterPreset = "manga" | "webtoon" | "sfx";
export function newLetter(width: number, height: number, preset?: LetterPreset): Letter {
  const manga = preset === "manga";
  return {
    kind: preset === "sfx" ? "sfx" : "speech", shape: manga ? "ellipse" : "rounded",
    text: "", x: Math.round(width / 2), y: Math.round(height * 0.3),
    width: Math.max(1, Math.round(Math.min(manga ? 320 : 440, width * (manga ? 0.56 : 0.78)))),
    size: clamp(Math.round(width / 22), 8, manga ? 24 : 30),
    ink: "#15151a", paper: "#ffffff", tailX: Math.round(width * 0.55), tailY: Math.round(height * 0.52),
    visible: true,
  };
}

const isColor = (item: unknown): item is string => typeof item === "string" && /^#[\da-f]{6}$/iu.test(item);
const numeric = (item: unknown, min: number, max: number): item is number =>
  typeof item === "number" && Number.isInteger(item) && item >= min && item <= max;
function isLetter(value: unknown, w: number, h: number): value is Letter {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const l = Object.fromEntries(Object.entries(value));
  return Object.keys(l).length === Object.keys(newLetter(w, h)).length && LETTER_TYPES.some(v => v === l.kind)
    && (l.shape === "ellipse" || l.shape === "rounded") && typeof l.text === "string" && l.text.length <= 500
    && numeric(l.x, 0, w) && numeric(l.y, 0, h) && numeric(l.width, 1, w) && numeric(l.size, 8, 160)
    && numeric(l.tailX, 0, w) && numeric(l.tailY, 0, h) && isColor(l.ink) && isColor(l.paper)
    && typeof l.visible === "boolean";
}
export async function originalFingerprint(source: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}
export function saveLetters(layers: Letter[], width: number, height: number, fingerprint: string) {
  return JSON.stringify({ format: "toonstudio-lettering", width, height, fingerprint, layers });
}
export function readLetters(raw: string, width: number, height: number, fingerprint: string): Letter[] {
  if (raw.length > 65536) throw new RangeError("document");
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== "object" || !("format" in data) || data.format !== "toonstudio-lettering"
    || !("width" in data) || data.width !== width || !("height" in data) || data.height !== height
    || !("fingerprint" in data) || data.fingerprint !== fingerprint || !("layers" in data)
    || !Array.isArray(data.layers) || data.layers.length < 1 || data.layers.length > 8
    || !data.layers.every((item: unknown) => isLetter(item, width, height))) throw new Error("document");
  return data.layers;
}

/** 공백과 빈 줄을 보존하고 자소 결합·이모지 묶음 사이에서만 개행한다. */
export function wrapText(value: string, width: number, measure: (s: string) => number): string[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return value.split(/\r\n?|\n/u).flatMap(paragraph => {
    const lines: string[] = [];
    let row = "";
    for (const { segment } of segmenter.segment(paragraph)) {
      if (measure(segment) > width) throw new RangeError("word");
      if (row && measure(row + segment) > width) { lines.push(row); row = ""; }
      row += segment;
    }
    return [...lines, row];
  });
}

export function fontFor(letter: Letter) {
  return (letter.kind === "sfx" ? "italic 900 " : "700 ") + letter.size + "px sans-serif";
}

function drawLetter(ctx: CanvasRenderingContext2D, l: Letter) {
  const { x, y, width, tailX, tailY, kind, size } = l;
  const boxed = kind !== "title" && kind !== "sfx";
  const oval = boxed && kind !== "narration" && l.shape === "ellipse";
  const pad = Math.max(3, size * 0.38);
  const lineHeight = size * 1.35;
  ctx.font = fontFor(l);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const rows = wrapText(l.text, width * (oval ? 0.68 : 1) - 2 * pad, s => {
    const m = ctx.measureText(s);
    return Math.max(m.width, 2 * Math.max(m.actualBoundingBoxLeft || 0, m.actualBoundingBoxRight || 0));
  });
  const height = (rows.length * lineHeight + 2 * pad) / (oval ? 0.68 : 1);
  const rx = width / 2, ry = height / 2;
  const pen = Math.max(1, size / 14);
  const w = ctx.canvas.width, h = ctx.canvas.height;
  if (x - rx < pen || x + rx > w - pen || y - ry < pen || y + ry > h - pen) throw new RangeError("box");
  if (boxed) {
    ctx.lineJoin = "round";
    ctx.lineWidth = pen;
    ctx.fillStyle = l.paper;
    ctx.strokeStyle = l.ink;
    const body = new Path2D();
    if (oval) body.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    else body.roundRect(x - rx, y - ry, width, height, kind === "narration" ? 0 : Math.min(rx / 3, ry / 3, pad * 1.5));
    ctx.stroke(body);
    const outside = Math.abs(tailX - x) > rx || Math.abs(tailY - y) > ry;
    if (outside && (kind === "speech" || kind === "thought")) {
      const radius = Math.min(rx / 4, ry / 4, size * 0.45);
      const margin = pen + (kind === "thought" ? radius : 0);
      if (tailX < margin || tailY < margin || tailX > w - margin || tailY > h - margin) throw new RangeError("tail");
      if (kind === "speech") {
        const theta = Math.atan2(tailY - y, tailX - x);
        const dx = Math.sin(theta) * radius, dy = -Math.cos(theta) * radius;
        ctx.beginPath(); ctx.moveTo(x + dx, y + dy);
        ctx.lineTo(tailX, tailY); ctx.lineTo(x - dx, y - dy);
        ctx.stroke(); ctx.fill();
      } else {
        for (let i = 0; i < 3; i++) {
          const t = 1 - i * 0.13;
          ctx.beginPath(); ctx.arc(x + (tailX - x) * t, y + (tailY - y) * t, radius * (0.4 + i * 0.3), 0, 2 * Math.PI);
          ctx.stroke(); ctx.fill();
        }
      }
    }
    ctx.fill(body);
  }
  ctx.fillStyle = l.ink;
  ctx.strokeStyle = l.paper;
  ctx.lineWidth = size * 0.11;
  rows.forEach((row, index) => {
    const center = y + (index - (rows.length - 1) / 2) * lineHeight;
    if (!boxed) ctx.strokeText(row, x, center);
    ctx.fillText(row, x, center);
  });
}

export function renderLetters(ctx: CanvasRenderingContext2D, letters: Letter[]) {
  let count = 0;
  for (const letter of letters) {
    if (!letter.visible || !letter.text.trim()) continue;
    ctx.save();
    try { drawLetter(ctx, letter); count++; } finally { ctx.restore(); }
  }
  return count;
}
