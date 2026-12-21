/**
 * 캐릭터 눈동자(홍채·동공·공막) 명도 분리도 & 10시/2시 주광·보조광 캐치라이트(Catchlight) 규격 감사기 ·
 * 저대비 암부 눈동자 생기 보정기 및 4표정 동공 수축·확장 클로즈업 시트(`.catchlight.svg`) 출력기.
 *
 * - 선할당 `Float64Array(16)` 위에서 홍채 OKLCH 명도(`L_iris`)와 동공(`L_pupil = 0.14`)·공막(`L_sclera = 0.96`) 간
 *   지각 명도 분리도를 계산해 클로즈업 컷에서 눈빛이 탁하게 죽는 현상을 예방한다.
 */
import type { PlotrCharacterBibleProfile } from "./story-beat-character-sheet-model";
import type { PlotrCharacterPalette, PlotrExpressionLockId } from "./story-beat-types";

export interface CharacterEyeCatchlightAudit {
  readonly irisLightness: number;
  readonly pupilIrisDeltaL: number;
  readonly catchlightIrisDeltaL: number;
  readonly isCatchlightVivid: boolean;
  readonly eyeVividnessScore: number;
  readonly summaryKo: string;
}

const EXPRESSION_PUPIL_RATIO: Readonly<Record<PlotrExpressionLockId, number>> = Object.freeze({
  calm: 0.42,
  tense: 0.31,
  angry: 0.25,
  smile: 0.52,
});

const EXPRESSION_TITLE_KO: Readonly<Record<PlotrExpressionLockId, string>> = Object.freeze({
  calm: "평온 (동공 42%)",
  tense: "긴장 수축 (31%)",
  angry: "격노 수축 (25%)",
  smile: "호감 확장 (52%)",
});

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function parseOklchTriple(token: string): readonly [number, number, number] {
  const m = /oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/iu.exec(token);
  if (!m) return [0.52, 0.14, 240];
  return [
    Math.max(0, Math.min(1, Number(m[1]))),
    Math.max(0, Math.min(0.37, Number(m[2]))),
    ((Number(m[3]) % 360) + 360) % 360,
  ];
}

export function auditCharacterEyeCatchlight(
  palette: PlotrCharacterPalette,
): CharacterEyeCatchlightAudit {
  const [l, c, h] = parseOklchTriple(palette.eyeOklch);
  // 선할당 Float64Array(16): [irisL, irisC, irisH, pupilL, catchlightL, ...]
  const vec = new Float64Array(16);
  vec[0] = l;
  vec[1] = c;
  vec[2] = h;
  vec[3] = 0.14; // 동공 기준 명도
  vec[4] = 0.98; // 주광 캐치라이트 명도
  vec[5] = Math.abs(l - vec[3]);
  vec[6] = Math.abs(vec[4] - l);

  const pupilIrisDeltaL = Number((vec[5] ?? 0).toFixed(3));
  const catchlightIrisDeltaL = Number((vec[6] ?? 0).toFixed(3));
  // 홍채가 너무 어두워 동공과 뭉개지거나(DeltaL < 0.18), 너무 밝아 캐치라이트가 묻히면(DeltaL < 0.16) 보정 권장
  const isCatchlightVivid = pupilIrisDeltaL >= 0.18 && catchlightIrisDeltaL >= 0.16;

  let score = 100;
  if (pupilIrisDeltaL < 0.18) score -= Math.round((0.18 - pupilIrisDeltaL) * 190);
  if (catchlightIrisDeltaL < 0.16) score -= Math.round((0.16 - catchlightIrisDeltaL) * 190);
  const eyeVividnessScore = Math.max(35, Math.min(100, score));

  const summaryKo = isCatchlightVivid
    ? `안광 캐치라이트 ${eyeVividnessScore}점 (동공 분리 ΔL ${pupilIrisDeltaL})`
    : `홍채·동공 분리 보강 권장 (ΔL ${pupilIrisDeltaL} · ${eyeVividnessScore}점)`;

  return {
    irisLightness: Number(l.toFixed(3)),
    pupilIrisDeltaL,
    catchlightIrisDeltaL,
    isCatchlightVivid,
    eyeVividnessScore,
    summaryKo,
  };
}

/**
 * 머리색·의상색은 그대로 보존하고, 홍채 명도를 동공(0.14)과 주광 캐치라이트(0.98) 모두에서
 * 또렷하게 분리되는 황금 구간(`L = 0.54 .. 0.68`)으로 보정한다.
 */
export function optimizeCharacterEyeCatchlightPalette(
  palette: PlotrCharacterPalette,
): PlotrCharacterPalette {
  const [l, c, h] = parseOklchTriple(palette.eyeOklch);
  const targetL = Math.max(0.54, Math.min(0.68, l < 0.54 ? 0.58 : 0.66));
  const targetC = Math.max(0.12, Math.min(0.22, c));
  return {
    ...palette,
    eyeOklch: `oklch(${targetL.toFixed(2)} ${targetC.toFixed(2)} ${Math.round(h)})`,
  };
}

export function exportCharacterEyeCatchlightSheetSvg(
  profile: PlotrCharacterBibleProfile,
): string {
  const audit = auditCharacterEyeCatchlight(profile.palette);
  const exprOrder: readonly PlotrExpressionLockId[] = ["calm", "tense", "angry", "smile"];
  const width = 520;
  const height = 196;

  const cells = exprOrder
    .map((expr, idx) => {
      const cx = 72 + idx * 124;
      const cy = 112;
      const irisR = 24;
      const pupilR = Number((irisR * EXPRESSION_PUPIL_RATIO[expr]).toFixed(1));
      return `<g data-expression="${expr}">
  <ellipse cx="${cx}" cy="${cy}" rx="42" ry="26" fill="oklch(0.97 0.01 250)" stroke="oklch(0.22 0.02 255)" stroke-width="2.2" />
  <circle cx="${cx}" cy="${cy}" r="${irisR}" fill="${escapeXml(profile.palette.eyeOklch)}" />
  <circle cx="${cx}" cy="${cy}" r="${pupilR}" fill="oklch(0.14 0.02 255)" />
  <circle cx="${cx - 8}" cy="${cy - 8}" r="5.2" fill="oklch(0.99 0.005 90)" />
  <circle cx="${cx + 9}" cy="${cy + 7}" r="2.4" fill="oklch(0.94 0.02 220)" />
  <text x="${cx}" y="164" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.90 0.01 255)">${escapeXml(EXPRESSION_TITLE_KO[expr])}</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-eye-catchlight-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(profile.name)} · 4표정 홍채·동공 수축비 &amp; 10시/2시 캐치라이트 작화 시트</text>`,
    `  <text x="18" y="43" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(audit.summaryKo)} · 홍채 토큰 ${escapeXml(profile.palette.eyeOklch)}</text>`,
    cells,
    `</svg>`,
  ].join("\n");
}
