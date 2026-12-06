/**
 * 쉬운 웹툰 제작실 실시간 장면 효과(VFX) & 분위기 프리셋 엔진.
 *
 * 6종 웹툰 실무 장면 효과(벚꽃 흩날림 · 빗줄기·물보라 · 노을 빛망울 ·
 * 누아르 망점 · 액션 집중선)를 결정론적 SVG 마크업과 기하 데이터로 생성해
 * 실시간 컷 캔버스와 SVG/PNG 내보내기가 동일한 화질을 공유하도록 보장한다.
 */

export type EasyComicVfxId =
  | "none"
  | "sakura-petals"
  | "rain-streaks"
  | "golden-bokeh"
  | "noir-halftone"
  | "action-speedlines";

export interface EasyComicVfxPreset {
  readonly id: EasyComicVfxId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly badgeKo: string;
  readonly accentHint: string;
  readonly defaultIntensity: number;
}

export const EASY_COMIC_VFX_PRESETS: readonly EasyComicVfxPreset[] = Object.freeze([
  {
    id: "none",
    labelKo: "효과 없음",
    labelEn: "None",
    badgeKo: "기본",
    accentHint: "배경과 캐릭터의 기본 명암을 그대로 유지해요",
    defaultIntensity: 0,
  },
  {
    id: "sakura-petals",
    labelKo: "벚꽃 흩날림",
    labelEn: "Sakura Petals",
    badgeKo: "로맨스",
    accentHint: "연분홍 꽃잎과 원근 흐림으로 설레는 공기감을 더해요",
    defaultIntensity: 68,
  },
  {
    id: "rain-streaks",
    labelKo: "빗줄기·물보라",
    labelEn: "Rain & Mist",
    badgeKo: "서정·긴장",
    accentHint: "사선 빗줄기와 바닥 물안개 하이라이트로 비 오는 분위기를 살려요",
    defaultIntensity: 70,
  },
  {
    id: "golden-bokeh",
    labelKo: "노을 빛망울",
    labelEn: "Golden Bokeh",
    badgeKo: "노을·따뜻함",
    accentHint: "따뜻한 호박빛 원형 빛망울과 테두리 광택으로 감성을 더해요",
    defaultIntensity: 65,
  },
  {
    id: "noir-halftone",
    labelKo: "누아르 망점",
    labelEn: "Noir Halftone",
    badgeKo: "스릴러",
    accentHint: "가장자리 코믹 망점 패턴과 묵직한 대비 프레임으로 긴장감을 잡아요",
    defaultIntensity: 72,
  },
  {
    id: "action-speedlines",
    labelKo: "액션 집중선",
    labelEn: "Action Speedlines",
    badgeKo: "액션·반전",
    accentHint: "컷 중심으로 좁혀 들어오는 방사형 집중선으로 시선을 모아요",
    defaultIntensity: 75,
  },
]);

export function clampVfxIntensity(intensityPct: number): number {
  if (!Number.isFinite(intensityPct)) return 0;
  return Math.max(0, Math.min(100, Math.round(intensityPct)));
}

export function getEasyComicVfxPreset(id?: EasyComicVfxId): EasyComicVfxPreset {
  return EASY_COMIC_VFX_PRESETS.find((item) => item.id === id) ?? EASY_COMIC_VFX_PRESETS[0]!;
}

const fmt = (value: number): string => String(Math.round(value * 100) / 100);

interface PetalSpec {
  readonly fx: number;
  readonly fy: number;
  readonly scale: number;
  readonly rotDeg: number;
  readonly blurred: boolean;
  readonly tone: string;
}

const SAKURA_PETALS: readonly PetalSpec[] = [
  { fx: 0.1, fy: 0.14, scale: 1.18, rotDeg: 24, blurred: true, tone: "#F7B5C8" },
  { fx: 0.23, fy: 0.09, scale: 0.8, rotDeg: -32, blurred: false, tone: "#FCE3EC" },
  { fx: 0.88, fy: 0.16, scale: 1.24, rotDeg: 48, blurred: true, tone: "#F5A3BC" },
  { fx: 0.76, fy: 0.11, scale: 0.84, rotDeg: -18, blurred: false, tone: "#FDE8EF" },
  { fx: 0.08, fy: 0.42, scale: 0.94, rotDeg: 62, blurred: false, tone: "#F8BDD0" },
  { fx: 0.16, fy: 0.64, scale: 1.32, rotDeg: -45, blurred: true, tone: "#F5A6BE" },
  { fx: 0.91, fy: 0.46, scale: 0.96, rotDeg: -56, blurred: false, tone: "#FAD2DF" },
  { fx: 0.84, fy: 0.72, scale: 1.28, rotDeg: 34, blurred: true, tone: "#F5A6BE" },
  { fx: 0.34, fy: 0.84, scale: 0.85, rotDeg: 16, blurred: false, tone: "#FDE4ED" },
  { fx: 0.65, fy: 0.86, scale: 0.92, rotDeg: -28, blurred: false, tone: "#F7B7CA" },
  { fx: 0.13, fy: 0.88, scale: 1.12, rotDeg: 40, blurred: false, tone: "#FAD0DD" },
  { fx: 0.92, fy: 0.89, scale: 0.88, rotDeg: -68, blurred: false, tone: "#FCE5EE" },
  { fx: 0.46, fy: 0.18, scale: 0.68, rotDeg: 52, blurred: false, tone: "#FAD1DF" },
  { fx: 0.58, fy: 0.74, scale: 0.74, rotDeg: -14, blurred: false, tone: "#FDEAF1" },
  { fx: 0.26, fy: 0.48, scale: 0.76, rotDeg: 28, blurred: true, tone: "#F9C4D4" },
  { fx: 0.73, fy: 0.54, scale: 0.82, rotDeg: -38, blurred: false, tone: "#FAD4E1" },
];

function renderSakuraPetalsSvg(prefix: string, t: number, w: number, h: number): string {
  const washId = `${prefix}-sakura-wash`;
  const blurId = `${prefix}-sakura-blur`;
  const activeCount = Math.max(6, Math.round(6 + t * (SAKURA_PETALS.length - 6)));
  const petals = SAKURA_PETALS.slice(0, activeCount).map((petal) => {
    const px = fmt(w * petal.fx);
    const py = fmt(h * petal.fy);
    const sc = fmt(petal.scale * (0.76 + 0.34 * t));
    const opacity = fmt(petal.blurred ? 0.42 + 0.32 * t : 0.52 + 0.38 * t);
    const filterAttr = petal.blurred ? ` filter="url(#${blurId})"` : "";
    return `<g transform="translate(${px} ${py}) rotate(${petal.rotDeg}) scale(${sc})" opacity="${opacity}"${filterAttr}>`
      + `<path d="M 0 -7 C 4.8 -4.4 5.5 2.4 0 6.5 C -5.5 2.4 -4.8 -4.4 0 -7 Z" fill="${petal.tone}" stroke="#DF8EA6" stroke-width="0.6"/>`
      + `<path d="M -1.4 -5.8 L 0 -3.8 L 1.4 -5.8" fill="none" stroke="#FFF4F8" stroke-width="0.9" stroke-linecap="round"/>`
      + `</g>`;
  }).join("");

  return [
    `<defs>`,
    `<radialGradient id="${washId}" cx="0.5" cy="0.35" r="0.72">`,
    `<stop offset="0%" stop-color="#FDE6EE" stop-opacity="${fmt(0.06 * t)}"/>`,
    `<stop offset="100%" stop-color="#F5B2C7" stop-opacity="${fmt(0.2 * t)}"/>`,
    `</radialGradient>`,
    `<filter id="${blurId}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${fmt(0.8 + t * 0.9)}"/></filter>`,
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" fill="url(#${washId})"/>`,
    petals,
  ].join("");
}

function renderRainStreaksSvg(prefix: string, t: number, w: number, h: number): string {
  const hazeId = `${prefix}-rain-haze`;
  const mistId = `${prefix}-rain-mist`;
  const count = Math.max(12, Math.round(12 + t * 16));
  const streaks: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const isForeground = i % 3 === 0;
    const x1 = Math.round(((i + 0.45) / count) * (w + 36) - 10);
    const y1 = Math.round(((i * 37) % 76) * 0.01 * h);
    const len = isForeground ? 56 + (i % 3) * 18 : 34 + (i % 4) * 12;
    const dx = -Math.round(len * 0.24);
    const stroke = isForeground ? "#EFF7FD" : "#C6DCEB";
    const sw = isForeground ? fmt(1.2 + 0.7 * t) : "1";
    const op = isForeground ? fmt(0.38 + 0.44 * t) : fmt(0.22 + 0.26 * t);
    streaks.push(`<line x1="${x1}" y1="${y1}" x2="${x1 + dx}" y2="${y1 + len}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" opacity="${op}"/>`);
  }

  const mistTop = Math.round(h * 0.72);
  const splashes = [0.16, 0.34, 0.56, 0.74, 0.88].map((fx, idx) => {
    const sx = Math.round(w * fx);
    const sy = Math.round(h * (0.83 + (idx % 2) * 0.07));
    const rx = Math.round(7 + 5 * t);
    return `<g opacity="${fmt(0.34 + 0.42 * t)}">`
      + `<ellipse cx="${sx}" cy="${sy}" rx="${rx}" ry="2.6" fill="none" stroke="#EAF4FB" stroke-width="1.2"/>`
      + `<path d="M ${sx - 4} ${sy - 2} L ${sx - 7} ${sy - 7} M ${sx + 4} ${sy - 2} L ${sx + 7} ${sy - 7}" stroke="#F2F8FD" stroke-width="1.1" stroke-linecap="round"/>`
      + `</g>`;
  }).join("");

  return [
    `<defs>`,
    `<linearGradient id="${hazeId}" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="#3E5871" stop-opacity="${fmt(0.18 * t)}"/>`,
    `<stop offset="65%" stop-color="#8AA6BD" stop-opacity="${fmt(0.06 * t)}"/>`,
    `<stop offset="100%" stop-color="#DCEBF7" stop-opacity="${fmt(0.24 * t)}"/>`,
    `</linearGradient>`,
    `<linearGradient id="${mistId}" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="#DCEBF5" stop-opacity="0"/>`,
    `<stop offset="100%" stop-color="#ECF5FB" stop-opacity="${fmt(0.46 * t)}"/>`,
    `</linearGradient>`,
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" fill="url(#${hazeId})"/>`,
    `<g>${streaks.join("")}</g>`,
    `<rect x="0" y="${mistTop}" width="${w}" height="${h - mistTop}" fill="url(#${mistId})"/>`,
    splashes,
  ].join("");
}

const BOKEH_ORBS: readonly (readonly [number, number, number, boolean])[] = [
  [0.12, 0.16, 26, true],
  [0.24, 0.24, 15, false],
  [0.86, 0.18, 30, true],
  [0.75, 0.28, 16, false],
  [0.09, 0.56, 22, false],
  [0.18, 0.78, 28, true],
  [0.9, 0.54, 24, false],
  [0.82, 0.8, 32, true],
  [0.36, 0.12, 12, false],
  [0.64, 0.14, 14, false],
  [0.44, 0.88, 18, false],
  [0.62, 0.86, 15, true],
];

function renderGoldenBokehSvg(prefix: string, t: number, w: number, h: number): string {
  const rimId = `${prefix}-bokeh-rim`;
  const discId = `${prefix}-bokeh-disc`;
  const count = Math.max(6, Math.round(6 + t * (BOKEH_ORBS.length - 6)));
  const orbs = BOKEH_ORBS.slice(0, count).map(([fx, fy, baseR, ring]) => {
    const cx = Math.round(w * fx);
    const cy = Math.round(h * fy);
    const r = fmt(baseR * (0.72 + 0.42 * t));
    const op = fmt(0.24 + 0.46 * t);
    const ringEl = ring
      ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#FFE6A8" stroke-width="1.3" opacity="${fmt(0.32 + 0.42 * t)}"/>`
      : "";
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${discId})" opacity="${op}"/>${ringEl}`;
  }).join("");

  return [
    `<defs>`,
    `<radialGradient id="${rimId}" cx="0.5" cy="0.48" r="0.72">`,
    `<stop offset="48%" stop-color="#F7C572" stop-opacity="0"/>`,
    `<stop offset="100%" stop-color="#EB9444" stop-opacity="${fmt(0.32 * t)}"/>`,
    `</radialGradient>`,
    `<radialGradient id="${discId}" cx="0.4" cy="0.38" r="0.62">`,
    `<stop offset="0%" stop-color="#FFF5D6" stop-opacity="0.92"/>`,
    `<stop offset="55%" stop-color="#F7BA60" stop-opacity="0.44"/>`,
    `<stop offset="100%" stop-color="#EB9444" stop-opacity="0"/>`,
    `</radialGradient>`,
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" fill="url(#${rimId})"/>`,
    orbs,
  ].join("");
}

function renderNoirHalftoneSvg(prefix: string, t: number, w: number, h: number): string {
  const vigId = `${prefix}-noir-vignette`;
  const step = 14;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const dots: string[] = [];
  for (let y = 10; y < h - 6; y += step) {
    for (let x = 10; x < w - 6; x += step) {
      const nx = (x - cx) / (w * 0.5);
      const ny = (y - cy) / (h * 0.5);
      const edgeDist = Math.hypot(nx, ny);
      if (edgeDist < 0.72) continue;
      const ratio = Math.min(1, (edgeDist - 0.72) / 0.55);
      const r = fmt(0.9 + ratio * (1.8 + 1.9 * t));
      dots.push(`<circle cx="${x}" cy="${y}" r="${r}"/>`);
    }
  }

  return [
    `<defs>`,
    `<radialGradient id="${vigId}" cx="0.5" cy="0.48" r="0.72">`,
    `<stop offset="44%" stop-color="#141312" stop-opacity="0"/>`,
    `<stop offset="78%" stop-color="#141312" stop-opacity="${fmt(0.22 * t)}"/>`,
    `<stop offset="100%" stop-color="#121110" stop-opacity="${fmt(0.58 * t)}"/>`,
    `</radialGradient>`,
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" fill="url(#${vigId})"/>`,
    `<g fill="#161514" opacity="${fmt(0.24 + 0.36 * t)}">${dots.join("")}</g>`,
    `<rect x="8" y="8" width="${w - 16}" height="${h - 16}" rx="6" fill="none" stroke="#181716" stroke-width="${fmt(1.6 + 1.8 * t)}" opacity="${fmt(0.38 + 0.44 * t)}"/>`,
  ].join("");
}

function renderActionSpeedlinesSvg(prefix: string, t: number, w: number, h: number): string {
  const focusId = `${prefix}-speed-focus`;
  const cx = w * 0.5;
  const cy = h * 0.52;
  const count = Math.max(18, Math.round(18 + t * 18));
  const outerR = Math.hypot(w, h) * 0.76;
  const innerRx = w * (0.44 - 0.14 * t);
  const innerRy = h * (0.42 - 0.12 * t);
  const rays: string[] = [];

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const ix = Math.round(cx + cos * innerRx * (i % 2 === 0 ? 0.94 : 1.06));
    const iy = Math.round(cy + sin * innerRy * (i % 2 === 0 ? 0.94 : 1.06));
    const ox = Math.round(cx + cos * outerR);
    const oy = Math.round(cy + sin * outerR);

    if (i % 3 === 0) {
      const halfSpread = 0.022 + 0.018 * t;
      const o1x = Math.round(cx + Math.cos(angle - halfSpread) * outerR);
      const o1y = Math.round(cy + Math.sin(angle - halfSpread) * outerR);
      const o2x = Math.round(cx + Math.cos(angle + halfSpread) * outerR);
      const o2y = Math.round(cy + Math.sin(angle + halfSpread) * outerR);
      rays.push(`<polygon points="${ix},${iy} ${o1x},${o1y} ${o2x},${o2y}" fill="#1E1B19" opacity="${fmt(0.28 + 0.36 * t)}"/>`);
    } else {
      const sw = i % 2 === 0 ? fmt(1.4 + 1.0 * t) : "1.1";
      rays.push(`<line x1="${ix}" y1="${iy}" x2="${ox}" y2="${oy}" stroke="#1E1B19" stroke-width="${sw}" opacity="${fmt(0.26 + 0.34 * t)}"/>`);
    }
  }

  return [
    `<defs>`,
    `<radialGradient id="${focusId}" cx="0.5" cy="0.52" r="0.68">`,
    `<stop offset="44%" stop-color="#FFFFFF" stop-opacity="0"/>`,
    `<stop offset="100%" stop-color="#1C1917" stop-opacity="${fmt(0.24 * t)}"/>`,
    `</radialGradient>`,
    `</defs>`,
    `<rect x="0" y="0" width="${w}" height="${h}" fill="url(#${focusId})"/>`,
    `<g>${rays.join("")}</g>`,
  ].join("");
}

/** 컷 크기와 강도(%)에 맞춰 결정론적인 SVG 장면 효과 마크업을 생성한다. */
export function buildPanelVfxSvgMarkup(
  vfxId: EasyComicVfxId,
  intensityPct: number,
  width: number,
  height: number,
  idPrefix = "vfx",
): string {
  const intensity = clampVfxIntensity(intensityPct);
  if (vfxId === "none" || intensity <= 0) return "";
  const t = intensity / 100;
  const w = Math.max(60, Math.round(Number.isFinite(width) ? width : 420));
  const h = Math.max(60, Math.round(Number.isFinite(height) ? height : 330));
  const safePrefix = idPrefix.replace(/[^A-Za-z0-9_-]/gu, "-") || "vfx";

  let body = "";
  switch (vfxId) {
    case "sakura-petals":
      body = renderSakuraPetalsSvg(safePrefix, t, w, h);
      break;
    case "rain-streaks":
      body = renderRainStreaksSvg(safePrefix, t, w, h);
      break;
    case "golden-bokeh":
      body = renderGoldenBokehSvg(safePrefix, t, w, h);
      break;
    case "noir-halftone":
      body = renderNoirHalftoneSvg(safePrefix, t, w, h);
      break;
    case "action-speedlines":
      body = renderActionSpeedlinesSvg(safePrefix, t, w, h);
      break;
  }

  return `<g data-vfx-id="${vfxId}" data-vfx-intensity="${intensity}">${body}</g>`;
}
