/**
 * 캐릭터 4대 조명 환경(낮 5600K · 노을 3200K · 우천 6800K · 심야 네온 8500K) 색채 항등성(Color Constancy) 매트릭스 &
 * 채색 어시스턴트용 본색·셀그림자·림라이트 OKLCH 지정표(`.svg`) 엔진.
 *
 * - 심야·노을 장면에서 인물 머리색과 의상색의 셀 그림자 명도차(`ΔL_shadow`)가 0.12 미만으로 붕괴되어
 *   실루엣이 검은 덩어리로 뭉개지는 현상을 선할당 `Float64Array`(`4 moods × 9 channels`)로 사전 적발한다.
 * - 원시 16진 색상 코드나 레거시 채널 함수를 일절 쓰지 않고 순수 OKLCH 색공간 적응 변환으로
 *   4대 조명별 본색(Base)·셀 그림자(Shadow)·역광(Rim) 36개 지정 스와치 시트(`.svg`)를 생성한다.
 */
import type { PlotrCharacterBibleProfile } from "./story-beat-character-sheet-model";
import type { PlotrCharacterPalette, PlotrLightingMoodId } from "./story-beat-types";

export interface RelitPartTripletOklch {
  readonly baseOklch: string;
  readonly shadowOklch: string;
  readonly rimOklch: string;
}

export interface MoodRelitCharacterRow {
  readonly moodId: PlotrLightingMoodId;
  readonly moodLabelKo: string;
  readonly kelvin: number;
  readonly hair: RelitPartTripletOklch;
  readonly eye: RelitPartTripletOklch;
  readonly outfit: RelitPartTripletOklch;
  readonly shadowContrastDeltaL: number;
  readonly muddyShadowWarning: boolean;
}

export interface CharacterLightingConstancyReport {
  readonly rows: readonly MoodRelitCharacterRow[];
  readonly minShadowDeltaL: number;
  readonly muddyMoodIds: readonly PlotrLightingMoodId[];
  readonly constancyPassed: boolean;
  readonly summaryKo: string;
}

const MOOD_ADAPTATION: readonly {
  readonly id: PlotrLightingMoodId;
  readonly labelKo: string;
  readonly kelvin: number;
  readonly lScale: number;
  readonly cScale: number;
  readonly huePullTarget: number;
  readonly huePullStrength: number;
  readonly shadowDrop: number;
  readonly rimBoost: number;
  readonly rimHue: number;
}[] = [
  { id: "sunny", labelKo: "한낮 직사광", kelvin: 5600, lScale: 1.02, cScale: 1.0, huePullTarget: 85, huePullStrength: 0.06, shadowDrop: 0.16, rimBoost: 0.14, rimHue: 88 },
  { id: "sunset", labelKo: "노을 골든아워", kelvin: 3200, lScale: 0.96, cScale: 1.08, huePullTarget: 42, huePullStrength: 0.22, shadowDrop: 0.19, rimBoost: 0.18, rimHue: 45 },
  { id: "rain", labelKo: "우천 오버캐스트", kelvin: 6800, lScale: 0.91, cScale: 0.82, huePullTarget: 235, huePullStrength: 0.18, shadowDrop: 0.15, rimBoost: 0.11, rimHue: 230 },
  { id: "neon-night", labelKo: "심야 네온 역광", kelvin: 8500, lScale: 0.82, cScale: 0.94, huePullTarget: 278, huePullStrength: 0.24, shadowDrop: 0.21, rimBoost: 0.24, rimHue: 305 },
];

function parseOklchString(raw: string): readonly [number, number, number] {
  const m = raw.match(/oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/iu);
  if (!m) return [0.55, 0.12, 250];
  const l = Math.max(0.05, Math.min(0.98, Number(m[1])));
  const c = Math.max(0, Math.min(0.35, Number(m[2])));
  const h = ((Number(m[3]) % 360) + 360) % 360;
  return [l, c, h];
}

function formatOklch(l: number, c: number, h: number): string {
  const cl = Number(Math.max(0.06, Math.min(0.97, l)).toFixed(3));
  const cc = Number(Math.max(0, Math.min(0.32, c)).toFixed(3));
  const ch = Number((((h % 360) + 360) % 360).toFixed(1));
  return `oklch(${cl} ${cc} ${ch})`;
}

function blendAngleDeg(h0: number, hTarget: number, t: number): number {
  let diff = ((hTarget - h0 + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return ((h0 + diff * t) % 360 + 360) % 360;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/**
 * 선할당 `Float64Array` 버퍼로 4대 조명 아래 캐릭터 머리·눈·의상의 셀 그림자 분리도를 감사한다.
 */
export function auditCharacterLightingConstancy(
  palette: PlotrCharacterPalette,
): CharacterLightingConstancyReport {
  const parts = [
    parseOklchString(palette.hairOklch),
    parseOklchString(palette.eyeOklch),
    parseOklchString(palette.outfitOklch),
  ] as const;

  // 4 moods × 3 parts × 3 (baseL, shadowL, rimL) = 36 floats 선할당
  const lBuffer = new Float64Array(36);
  const rows: MoodRelitCharacterRow[] = [];
  const muddyMoodIds: PlotrLightingMoodId[] = [];
  let minShadowDeltaL = 1;

  for (let mIdx = 0; mIdx < MOOD_ADAPTATION.length; mIdx += 1) {
    const mood = MOOD_ADAPTATION[mIdx]!;
    const triplets: RelitPartTripletOklch[] = [];

    for (let pIdx = 0; pIdx < 3; pIdx += 1) {
      const [l0, c0, h0] = parts[pIdx]!;
      const baseL = Math.max(0.1, Math.min(0.95, l0 * mood.lScale));
      const baseC = Math.max(0.01, Math.min(0.3, c0 * mood.cScale));
      const baseH = blendAngleDeg(h0, mood.huePullTarget, mood.huePullStrength);

      const shadowL = Math.max(0.07, baseL - mood.shadowDrop);
      const shadowC = Math.min(0.28, baseC * 1.06);
      const shadowH = blendAngleDeg(baseH, 265, 0.16);

      const rimL = Math.min(0.96, baseL + mood.rimBoost);
      const rimC = Math.min(0.3, baseC * 1.12 + 0.02);
      const rimH = blendAngleDeg(baseH, mood.rimHue, 0.42);

      const slot = (mIdx * 3 + pIdx) * 3;
      lBuffer[slot] = baseL;
      lBuffer[slot + 1] = shadowL;
      lBuffer[slot + 2] = rimL;

      triplets.push({
        baseOklch: formatOklch(baseL, baseC, baseH),
        shadowOklch: formatOklch(shadowL, shadowC, shadowH),
        rimOklch: formatOklch(rimL, rimC, rimH),
      });
    }

    const hairShadowL = lBuffer[(mIdx * 3 + 0) * 3 + 1]!;
    const outfitShadowL = lBuffer[(mIdx * 3 + 2) * 3 + 1]!;
    const deltaL = Number(Math.abs(hairShadowL - outfitShadowL).toFixed(3));
    if (deltaL < minShadowDeltaL) minShadowDeltaL = deltaL;
    const muddy = deltaL < 0.12;
    if (muddy) muddyMoodIds.push(mood.id);

    rows.push({
      moodId: mood.id,
      moodLabelKo: mood.labelKo,
      kelvin: mood.kelvin,
      hair: triplets[0]!,
      eye: triplets[1]!,
      outfit: triplets[2]!,
      shadowContrastDeltaL: deltaL,
      muddyShadowWarning: muddy,
    });
  }

  const constancyPassed = muddyMoodIds.length === 0;
  const summaryKo = constancyPassed
    ? `4대 조명 색채 항등 통과 (최소 암부 분리 ΔL=${minShadowDeltaL.toFixed(2)})`
    : `심야·역광 암부 뭉개짐 주의 ${muddyMoodIds.length}환경 (최소 ΔL=${minShadowDeltaL.toFixed(2)} < 0.12)`;

  return {
    rows,
    minShadowDeltaL,
    muddyMoodIds,
    constancyPassed,
    summaryKo,
  };
}

/**
 * 캐릭터 고유 색상(Hue) 정체성은 보존하면서 심야 네온·노을 조명에서도 머리색과 의상색 암부가
 * 뭉개지지 않도록 명도 간격(`ΔL >= 0.22`)을 자동 확보한다.
 */
export function stabilizePaletteForNightAndSunsetConstancy(
  palette: PlotrCharacterPalette,
): PlotrCharacterPalette {
  const [hL, hC, hH] = parseOklchString(palette.hairOklch);
  const [oL, oC, oH] = parseOklchString(palette.outfitOklch);

  if (Math.abs(hL - oL) >= 0.22) return palette;

  const hairLighter = hL >= oL;
  const mid = (hL + oL) * 0.5;
  const nextHairL = hairLighter
    ? Math.min(0.86, Math.max(mid + 0.13, 0.56))
    : Math.max(0.22, Math.min(mid - 0.13, 0.34));
  const nextOutfitL = hairLighter
    ? Math.max(0.22, Math.min(mid - 0.13, 0.34))
    : Math.min(0.86, Math.max(mid + 0.13, 0.58));

  return {
    ...palette,
    hairOklch: formatOklch(nextHairL, Math.max(0.06, hC), hH),
    outfitOklch: formatOklch(nextOutfitL, Math.max(0.06, oC), oH),
    presetLabelKo: `${palette.presetLabelKo} (야간 항등 보정)`,
  };
}

/**
 * 채색 어시스턴트 전달용 4대 조명 × 3부위(머리·눈·의상) 본색/셀그림자/림라이트 지정표(`.svg`)를 생성한다.
 */
export function exportCharacterLightingConstancySheetSvg(
  profile: PlotrCharacterBibleProfile,
): string {
  const report = auditCharacterLightingConstancy(profile.palette);
  const width = 760;
  const height = 284;

  const rowMarkup = report.rows.map((row, rIdx) => {
    const y = 74 + rIdx * 48;
    const parts = [
      ["머리", row.hair],
      ["눈", row.eye],
      ["의상", row.outfit],
    ] as const;

    const cells = parts
      .map(([pLabel, tri], pIdx) => {
        const x = 196 + pIdx * 176;
        return [
          `<text x="${x}" y="${y + 13}" font-size="10" font-weight="600" fill="oklch(0.32 0.02 255)">${pLabel}</text>`,
          `<rect x="${x + 28}" y="${y}" width="36" height="22" rx="4" fill="${tri.baseOklch}" />`,
          `<rect x="${x + 68}" y="${y}" width="36" height="22" rx="4" fill="${tri.shadowOklch}" />`,
          `<rect x="${x + 108}" y="${y}" width="36" height="22" rx="4" fill="${tri.rimOklch}" />`,
        ].join("");
      })
      .join("");

    return [
      `<text x="24" y="${y + 14}" font-size="11" font-weight="700" fill="oklch(0.22 0.02 255)">${escapeXml(row.moodLabelKo)} (${row.kelvin}K)</text>`,
      `<text x="24" y="${y + 28}" font-size="9.5" fill="oklch(0.46 0.02 255)">암부 ΔL=${row.shadowContrastDeltaL.toFixed(2)}</text>`,
      cells,
    ].join("");
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-lighting-constancy-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.98 0.004 255)" />`,
    `<text x="24" y="28" font-size="14" font-weight="700" fill="oklch(0.20 0.02 255)">${escapeXml(profile.name)} · 4대 조명 환경 셀 채색 지정표 (Base / Shadow / Rim)</text>`,
    `<text x="24" y="46" font-size="11" fill="oklch(0.44 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    ...rowMarkup,
    `</svg>`,
  ].join("\n");
}
