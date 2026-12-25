/**
 * 만화 감정 기호 12종 (땀·화남·놀람·반짝임·우울빗금·물음표·느낌표·두근·어지럼·한숨·번뜩·떨림).
 *
 * - 순수 OKLCH 색상 전용 · 원시 hex/rgb/hsl 0건
 * - 인물 얼굴/관자놀이 마스크 기준 자동 앵커 배치(`resolveComicSymbolAnchor`) 및 독립 SVG 직렬화 지원
 */

export const COMIC_EMOTION_SYMBOL_IDS = [
  "sweat-drop",
  "anger-vein",
  "shock-bolt",
  "sparkle-glint",
  "gloom-hatch",
  "question-tilt",
  "exclamation-bang",
  "heart-flutter",
  "dizzy-spiral",
  "sigh-puff",
  "idea-bulb",
  "tremble-wave",
] as const;

export type ComicEmotionSymbolId = (typeof COMIC_EMOTION_SYMBOL_IDS)[number];

export type ComicSymbolCategory = "tension" | "emotion" | "romance" | "comedy";
export type ComicSymbolAnchor =
  | "temple-right"
  | "temple-left"
  | "crown-top"
  | "cheek-side"
  | "backdrop-top";

export type ComicSymbolVectorElement =
  | {
      readonly kind: "path";
      readonly d: string;
      readonly fill: string;
      readonly stroke?: string;
      readonly strokeWidth?: number;
    }
  | {
      readonly kind: "circle";
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly fill: string;
      readonly stroke?: string;
      readonly strokeWidth?: number;
    }
  | {
      readonly kind: "line";
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
      readonly stroke: string;
      readonly strokeWidth: number;
    };

export interface ComicEmotionSymbolSpec {
  readonly id: ComicEmotionSymbolId;
  readonly category: ComicSymbolCategory;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly usageKo: string;
  readonly usageEn: string;
  readonly defaultAnchor: ComicSymbolAnchor;
  readonly viewBox: "0 0 64 64";
  readonly elements: readonly ComicSymbolVectorElement[];
}

const INK = "oklch(0.2 0.015 70)";
const PAPER = "oklch(0.98 0.006 85)";

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
const round1 = (value: number): number => Math.round(value * 10) / 10;

const makeSymbol = (spec: ComicEmotionSymbolSpec): ComicEmotionSymbolSpec =>
  Object.freeze({ ...spec, elements: Object.freeze([...spec.elements]) });

export const COMIC_EMOTION_SYMBOLS: readonly ComicEmotionSymbolSpec[] = Object.freeze([
  makeSymbol({
    id: "sweat-drop",
    category: "tension",
    labelKo: "식은땀 방울",
    labelEn: "Sweat Drop",
    usageKo: "당황 · 민망 · 위기 감지",
    usageEn: "Awkwardness, panic, or nervous catch",
    defaultAnchor: "temple-right",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M34 8 C42 22 48 32 48 42 A14 14 0 1 1 20 42 C20 32 26 22 34 8 Z", fill: "oklch(0.82 0.1 225)", stroke: INK, strokeWidth: 3 },
      { kind: "path", d: "M29 36 C28 42 30 47 34 49", fill: "none", stroke: PAPER, strokeWidth: 3 },
    ],
  }),
  makeSymbol({
    id: "anger-vein",
    category: "emotion",
    labelKo: "화남 십자 핏줄",
    labelEn: "Anger Cross Vein",
    usageKo: "분노 · 짜증 · 인내 한계",
    usageEn: "Anger, irritation, or snapping point",
    defaultAnchor: "temple-left",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M12 26 Q26 26 26 12", fill: "none", stroke: "oklch(0.58 0.21 26)", strokeWidth: 4.2 },
      { kind: "path", d: "M52 26 Q38 26 38 12", fill: "none", stroke: "oklch(0.58 0.21 26)", strokeWidth: 4.2 },
      { kind: "path", d: "M12 38 Q26 38 26 52", fill: "none", stroke: "oklch(0.58 0.21 26)", strokeWidth: 4.2 },
      { kind: "path", d: "M52 38 Q38 38 38 52", fill: "none", stroke: "oklch(0.58 0.21 26)", strokeWidth: 4.2 },
    ],
  }),
  makeSymbol({
    id: "shock-bolt",
    category: "tension",
    labelKo: "깜짝 충격 번개",
    labelEn: "Shock Bolt",
    usageKo: "경악 · 말문이 막힌 순간",
    usageEn: "Sudden shock or speechlessness",
    defaultAnchor: "crown-top",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M37 6 L17 34 L31 34 L25 58 L48 28 L33 28 Z", fill: "oklch(0.84 0.16 86)", stroke: INK, strokeWidth: 3 },
    ],
  }),
  makeSymbol({
    id: "sparkle-glint",
    category: "romance",
    labelKo: "반짝임 성광",
    labelEn: "Starlight Glint",
    usageKo: "설렘 · 동경 · 미모 강조",
    usageEn: "Charm, admiration, or glowing reveal",
    defaultAnchor: "cheek-side",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M32 6 L37 25 L56 30 L37 35 L32 54 L27 35 L8 30 L27 25 Z", fill: "oklch(0.92 0.12 88)", stroke: INK, strokeWidth: 2.6 },
      { kind: "path", d: "M50 8 L52 14 L58 16 L52 18 L50 24 L48 18 L42 16 L48 14 Z", fill: "oklch(0.88 0.14 82)", stroke: INK, strokeWidth: 1.8 },
    ],
  }),
  makeSymbol({
    id: "gloom-hatch",
    category: "emotion",
    labelKo: "우울 세로 빗금",
    labelEn: "Gloom Hatch Lines",
    usageKo: "좌절 · 침울 · 흑화 기운",
    usageEn: "Gloom, defeat, or heavy dread",
    defaultAnchor: "backdrop-top",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "line", x1: 12, y1: 8, x2: 12, y2: 52, stroke: "oklch(0.42 0.04 250)", strokeWidth: 3.2 },
      { kind: "line", x1: 22, y1: 12, x2: 22, y2: 56, stroke: "oklch(0.36 0.04 250)", strokeWidth: 3.6 },
      { kind: "line", x1: 32, y1: 6, x2: 32, y2: 50, stroke: "oklch(0.42 0.04 250)", strokeWidth: 3.2 },
      { kind: "line", x1: 42, y1: 14, x2: 42, y2: 58, stroke: "oklch(0.36 0.04 250)", strokeWidth: 3.6 },
      { kind: "line", x1: 52, y1: 9, x2: 52, y2: 51, stroke: "oklch(0.42 0.04 250)", strokeWidth: 3.2 },
    ],
  }),
  makeSymbol({
    id: "question-tilt",
    category: "comedy",
    labelKo: "의문 물음표",
    labelEn: "Tilt Question Mark",
    usageKo: "의아함 · 상황 파악 중",
    usageEn: "Confusion or puzzled reaction",
    defaultAnchor: "temple-right",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M22 22 C22 13 30 9 37 11 C44 13 46 21 40 27 C35 31 32 34 32 40", fill: "none", stroke: INK, strokeWidth: 5.5 },
      { kind: "circle", cx: 32, cy: 52, r: 4.2, fill: "oklch(0.66 0.16 42)", stroke: INK, strokeWidth: 2 },
    ],
  }),
  makeSymbol({
    id: "exclamation-bang",
    category: "tension",
    labelKo: "놀람 느낌표",
    labelEn: "Exclamation Pop",
    usageKo: "발견 · 직감 · 급정지",
    usageEn: "Sudden realization or sharp alert",
    defaultAnchor: "crown-top",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M26 8 L38 8 L35 40 L29 40 Z", fill: "oklch(0.64 0.2 34)", stroke: INK, strokeWidth: 2.8 },
      { kind: "circle", cx: 32, cy: 52, r: 4.8, fill: "oklch(0.64 0.2 34)", stroke: INK, strokeWidth: 2.8 },
    ],
  }),
  makeSymbol({
    id: "heart-flutter",
    category: "romance",
    labelKo: "두근 하트",
    labelEn: "Flutter Heart",
    usageKo: "호감 · 두근거림 · 짝사랑",
    usageEn: "Crush, heartbeat, or warm affection",
    defaultAnchor: "cheek-side",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M32 54 C14 42 8 28 15 18 C21 10 30 14 32 21 C34 14 43 10 49 18 C56 28 50 42 32 54 Z", fill: "oklch(0.72 0.18 12)", stroke: INK, strokeWidth: 2.8 },
    ],
  }),
  makeSymbol({
    id: "dizzy-spiral",
    category: "comedy",
    labelKo: "어지럼 소용돌이",
    labelEn: "Dizzy Spiral",
    usageKo: "혼란 · 과로 · 기절 직전",
    usageEn: "Dizziness, overwhelm, or blackout",
    defaultAnchor: "crown-top",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M32 32 C32 27 37 26 39 30 C42 35 35 42 28 39 C20 35 21 22 31 19 C44 15 52 29 46 42 C39 55 18 52 14 36", fill: "none", stroke: INK, strokeWidth: 3.4 },
    ],
  }),
  makeSymbol({
    id: "sigh-puff",
    category: "comedy",
    labelKo: "한숨 뭉게 연기",
    labelEn: "Sigh Puff Cloud",
    usageKo: "안도 · 체념 · 기력 소진",
    usageEn: "Relieved sigh or comic resignation",
    defaultAnchor: "cheek-side",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M14 42 C10 35 16 26 24 27 C27 18 40 18 44 26 C53 26 56 38 49 44 C45 48 19 48 14 42 Z", fill: PAPER, stroke: INK, strokeWidth: 3 },
      { kind: "path", d: "M10 50 L20 46", fill: "none", stroke: INK, strokeWidth: 2.6 },
    ],
  }),
  makeSymbol({
    id: "idea-bulb",
    category: "emotion",
    labelKo: "번뜩 섬광 전구",
    labelEn: "Idea Flash",
    usageKo: "묘안 떠올림 · 반전 착상",
    usageEn: "Eureka moment or sudden scheme",
    defaultAnchor: "crown-top",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M32 16 C22 16 17 24 21 33 C23 37 25 40 26 44 L38 44 C39 40 41 37 43 33 C47 24 42 16 32 16 Z", fill: "oklch(0.9 0.16 92)", stroke: INK, strokeWidth: 2.8 },
      { kind: "line", x1: 27, y1: 50, x2: 37, y2: 50, stroke: INK, strokeWidth: 3 },
      { kind: "line", x1: 32, y1: 6, x2: 32, y2: 11, stroke: "oklch(0.75 0.18 65)", strokeWidth: 2.8 },
      { kind: "line", x1: 12, y1: 16, x2: 17, y2: 20, stroke: "oklch(0.75 0.18 65)", strokeWidth: 2.8 },
      { kind: "line", x1: 52, y1: 16, x2: 47, y2: 20, stroke: "oklch(0.75 0.18 65)", strokeWidth: 2.8 },
    ],
  }),
  makeSymbol({
    id: "tremble-wave",
    category: "tension",
    labelKo: "떨림 공포 파형",
    labelEn: "Tremble Wave",
    usageKo: "오한 · 공포 · 긴장 떨림",
    usageEn: "Shivering fear or eerie chill",
    defaultAnchor: "temple-left",
    viewBox: "0 0 64 64",
    elements: [
      { kind: "path", d: "M18 10 Q25 18 18 26 Q11 34 18 42 Q25 50 18 56", fill: "none", stroke: INK, strokeWidth: 3.4 },
      { kind: "path", d: "M44 10 Q51 18 44 26 Q37 34 44 42 Q51 50 44 56", fill: "none", stroke: "oklch(0.55 0.1 245)", strokeWidth: 3.2 },
    ],
  }),
]);

export function getComicEmotionSymbol(id: ComicEmotionSymbolId): ComicEmotionSymbolSpec {
  const found = COMIC_EMOTION_SYMBOLS.find((item) => item.id === id);
  if (!found) {
    throw new RangeError(`등록되지 않은 만화 감정 기호예요: ${id}`);
  }
  return found;
}

/** 인물 마스크 좌표 기준으로 감정 기호를 자연스러운 위치(관자놀이·정수리·볼 옆)에 배치한다. */
export function resolveComicSymbolAnchor(
  id: ComicEmotionSymbolId,
  mask: { readonly cx: number; readonly cy: number; readonly radius: number },
  sizePx = 68,
): { readonly x: number; readonly y: number; readonly sizePx: number } {
  const spec = getComicEmotionSymbol(id);
  const r = Math.max(40, mask.radius);
  const s = clamp(sizePx, 24, 240);
  switch (spec.defaultAnchor) {
    case "temple-right":
      return { x: round1(mask.cx + r * 0.62), y: round1(mask.cy - r * 0.72), sizePx: s };
    case "temple-left":
      return { x: round1(mask.cx - r * 0.62 - s), y: round1(mask.cy - r * 0.72), sizePx: s };
    case "crown-top":
      return { x: round1(mask.cx - s * 0.5), y: round1(mask.cy - r * 1.15 - s * 0.4), sizePx: s };
    case "cheek-side":
      return { x: round1(mask.cx + r * 0.78), y: round1(mask.cy - r * 0.18), sizePx: s };
    case "backdrop-top":
      return { x: round1(mask.cx - s * 0.5), y: round1(mask.cy - r * 1.1 - s * 0.6), sizePx: s };
  }
}

const escXml = (v: string): string =>
  v.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** 만화 감정 기호를 순수 OKLCH 독립 SVG 문자열로 직렬화한다. */
export function renderComicSymbolSvg(id: ComicEmotionSymbolId, sizePx = 64): string {
  const spec = getComicEmotionSymbol(id);
  const size = Math.round(clamp(sizePx, 24, 512));
  const body = spec.elements
    .map((el) => {
      if (el.kind === "path") {
        const stroke = el.stroke
          ? ` stroke="${escXml(el.stroke)}" stroke-width="${el.strokeWidth ?? 2}" stroke-linecap="round" stroke-linejoin="round"`
          : "";
        return `  <path d="${escXml(el.d)}" fill="${escXml(el.fill)}"${stroke} />`;
      }
      if (el.kind === "circle") {
        const stroke = el.stroke ? ` stroke="${escXml(el.stroke)}" stroke-width="${el.strokeWidth ?? 2}"` : "";
        return `  <circle cx="${el.cx}" cy="${el.cy}" r="${el.r}" fill="${escXml(el.fill)}"${stroke} />`;
      }
      return `  <line x1="${el.x1}" y1="${el.y1}" x2="${el.x2}" y2="${el.y2}" stroke="${escXml(el.stroke)}" stroke-width="${el.strokeWidth}" stroke-linecap="round" />`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${spec.viewBox}" width="${size}" height="${size}" role="img" aria-label="${escXml(`${spec.labelKo} (${spec.labelEn})`)}">`,
    `  <title>${escXml(spec.labelKo)}</title>`,
    body,
    "</svg>",
  ].join("\n");
}
