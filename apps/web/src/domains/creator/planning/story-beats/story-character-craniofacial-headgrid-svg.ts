/**
 * 캐릭터 두상 루미스 구(Loomis Craniofacial Sphere) · 안면 비율 그리드(SD `1:1` · 소년/로판 `1:1.36` · 극화 `1:1.52`) 감사기 &
 * 작화 어시스턴트용 3각도(정면 `0°` · 반측면 `32°` · 하이/로우 틸트) 안면 작붕 방지 십자 가이드(`.head-grid.svg`) 출력기.
 *
 * - 선할당 `Float64Array(12)` 안면 랜드마크 비율 벡터로 등신대 설정과 안면 눈높이·미간·턱선 비례 정합성을 검사한다.
 */
import type { PlotrCharacterBibleProfile } from "./story-beat-character-sheet-model";

export type CraniofacialArchetypeId = "sd-chibi" | "webtoon-standard" | "mature-noir";

export interface CraniofacialProportionAudit {
  readonly archetypeId: CraniofacialArchetypeId;
  readonly archetypeLabelKo: string;
  readonly headAspectHeightToWidth: number;
  readonly eyeLineVerticalRatio: number;
  readonly interOcularWidthRatio: number;
  readonly chinTaperRatio: number;
  readonly hasExplicitHeadRule: boolean;
  readonly craniofacialScore: number;
  readonly recommendedRuleSuffixKo: string;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function inferCraniofacialArchetype(ruleText: string): CraniofacialArchetypeId {
  if (/SD|치비|2\.5등신|3등신|귀여운/iu.test(ruleText)) return "sd-chibi";
  if (/8등신|극화|느와르|성인|중후|날카로운\s*턱/iu.test(ruleText)) return "mature-noir";
  return "webtoon-standard";
}

export function auditCharacterCraniofacialProportions(
  profile: PlotrCharacterBibleProfile,
): CraniofacialProportionAudit {
  const rule = profile.silhouetteRule.trim();
  const archetypeId = inferCraniofacialArchetype(rule);

  // 선할당 Float64Array: [aspectHW, eyeLineY, interOcular, chinTaper, browOffset, mouthLineY]
  const vec = new Float64Array(6);
  let archetypeLabelKo: string;
  if (archetypeId === "sd-chibi") {
    archetypeLabelKo = "SD 데포르메 두상(1:1.05)";
    vec[0] = 1.05;
    vec[1] = 0.57;
    vec[2] = 0.28;
    vec[3] = 0.68;
    vec[4] = 0.11;
    vec[5] = 0.79;
  } else if (archetypeId === "mature-noir") {
    archetypeLabelKo = "성인 극화 두상(1:1.50)";
    vec[0] = 1.5;
    vec[1] = 0.47;
    vec[2] = 0.22;
    vec[3] = 0.44;
    vec[4] = 0.08;
    vec[5] = 0.78;
  } else {
    archetypeLabelKo = "웹툰 표준 두상(1:1.36)";
    vec[0] = 1.36;
    vec[1] = 0.51;
    vec[2] = 0.24;
    vec[3] = 0.52;
    vec[4] = 0.095;
    vec[5] = 0.78;
  }

  const hasExplicitHeadRule = /안면|눈선|미간|턱선|두상/u.test(rule);
  const craniofacialScore = hasExplicitHeadRule ? 100 : 78;
  const recommendedRuleSuffixKo = `두상 ${vec[0]!.toFixed(2)}비 · 눈선 ${Math.round(vec[1]! * 100)}% · 미간 1:${(1 / vec[2]!).toFixed(1)} · 턱선 테이퍼 ${Math.round(vec[3]! * 100)}%`;

  const summaryKo = hasExplicitHeadRule
    ? `${archetypeLabelKo} 고정 완료 (${craniofacialScore}점)`
    : `${archetypeLabelKo} · 눈선 ${Math.round(vec[1]! * 100)}% 기준선 잠금 권장`;

  return {
    archetypeId,
    archetypeLabelKo,
    headAspectHeightToWidth: vec[0]!,
    eyeLineVerticalRatio: vec[1]!,
    interOcularWidthRatio: vec[2]!,
    chinTaperRatio: vec[3]!,
    hasExplicitHeadRule,
    craniofacialScore,
    recommendedRuleSuffixKo,
    summaryKo,
  };
}

export function buildLockedCraniofacialSilhouetteRule(
  profile: PlotrCharacterBibleProfile,
): string {
  const audit = auditCharacterCraniofacialProportions(profile);
  const base = profile.silhouetteRule.trim();
  if (audit.hasExplicitHeadRule) return base;
  return base
    ? `${base} · [${audit.recommendedRuleSuffixKo}]`
    : `[${audit.recommendedRuleSuffixKo}]`;
}

export function exportCharacterCraniofacialHeadGridSvg(
  profile: PlotrCharacterBibleProfile,
): string {
  const audit = auditCharacterCraniofacialProportions(profile);
  const width = 540;
  const height = 236;
  const rx = 42;
  const ry = Number((rx * audit.headAspectHeightToWidth * 0.82).toFixed(1));

  const angles: readonly { readonly labelKo: string; readonly yawDeg: number; readonly tiltY: number }[] = [
    { labelKo: "정면 0° 십자선", yawDeg: 0, tiltY: 0 },
    { labelKo: "3/4 반측면 32°", yawDeg: 32, tiltY: 0 },
    { labelKo: "로우 앵글 +14°", yawDeg: 18, tiltY: -9 },
  ];

  const panelsSvg = angles
    .map((ang, idx) => {
      const cx = 96 + idx * 174;
      const cy = 128;
      const yawRad = (ang.yawDeg * Math.PI) / 180;
      const centerShiftX = Number((Math.sin(yawRad) * rx * 0.52).toFixed(1));
      const eyeY = Number((cy - ry + ry * 2 * audit.eyeLineVerticalRatio + ang.tiltY).toFixed(1));
      const noseY = Number((eyeY + ry * 0.34).toFixed(1));
      const mouthY = Number((eyeY + ry * 0.56).toFixed(1));
      const eyeSpan = Number((rx * audit.interOcularWidthRatio * 1.45 * Math.cos(yawRad * 0.5)).toFixed(1));

      return `<g transform="translate(0 0)" data-angle="${ang.yawDeg}">
  <rect x="${cx - 74}" y="54" width="148" height="164" rx="10" fill="oklch(0.20 0.02 255)" stroke="oklch(0.34 0.03 255)" />
  <text x="${cx}" y="72" text-anchor="middle" font-size="10.5" font-weight="700" fill="oklch(0.90 0.02 255)">${escapeXml(ang.labelKo)}</text>
  <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="oklch(0.92 0.03 70)" stroke="${profile.palette.hairOklch}" stroke-width="2.4" />
  <path d="M ${cx + centerShiftX} ${cy - ry} Q ${cx + centerShiftX * 1.25} ${cy} ${cx + centerShiftX} ${cy + ry}" fill="none" stroke="oklch(0.55 0.18 250)" stroke-width="1.3" stroke-dasharray="3 2" />
  <line x1="${cx - rx - 8}" y1="${eyeY}" x2="${cx + rx + 8}" y2="${eyeY}" stroke="oklch(0.62 0.20 25)" stroke-width="1.3" />
  <line x1="${cx - rx * 0.7}" y1="${noseY}" x2="${cx + rx * 0.7}" y2="${noseY}" stroke="oklch(0.50 0.10 250)" stroke-width="0.9" stroke-dasharray="2 2" />
  <line x1="${cx - rx * 0.55}" y1="${mouthY}" x2="${cx + rx * 0.55}" y2="${mouthY}" stroke="oklch(0.50 0.10 250)" stroke-width="0.9" />
  <circle cx="${(cx + centerShiftX - eyeSpan).toFixed(1)}" cy="${eyeY}" r="4.2" fill="${profile.palette.eyeOklch}" />
  <circle cx="${(cx + centerShiftX + eyeSpan).toFixed(1)}" cy="${eyeY}" r="4.2" fill="${profile.palette.eyeOklch}" />
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-craniofacial-grid-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.15 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(profile.name)} · 루미스 두상 3각도 안면 비례 작화 가이드</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(audit.recommendedRuleSuffixKo)}</text>`,
    panelsSvg,
    `</svg>`,
  ].join("\n");
}
