/**
 * 캐릭터 바이블 등신대 해부학 비례(2.5등신 SD ~ 8.0등신 로판/극화) 랜드마크 솔버,
 * 모바일 48px 썸네일 흑백 실루엣·명도 분리도(Squint Value Separation) 정량 감사기,
 * 1클릭 원거리 명도 대비 팔레트 보정 및 인쇄·작화팀 배포용 직교 3면도+흑색 실루엣 검증 벡터 설정화(`.svg`).
 */
import {
  PLOTR_EXPRESSION_LOCK_META,
  type PlotrCharacterBibleProfile,
} from "./story-beat-character-sheet-model";
import type { PlotrCharacterPalette } from "./story-beat-types";
import { parseOklchString } from "./story-oklch-color-script-bible-exporter";

export interface CharacterAnatomicalProportionSpec {
  readonly headRatio: number;
  readonly ratioLabelKo: string;
  readonly hairOutfitLightnessDelta: number;
  readonly hairEyeChromaDeltaEOk: number;
  readonly thumbnailSilhouetteReadable: boolean;
  readonly silhouetteScore: number;
  readonly landmarksNormalizedY: Float64Array;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function inferHeadToBodyRatio(silhouetteRule: string): {
  readonly headRatio: number;
  readonly labelKo: string;
} {
  const m = /([2-9](?:\.[05])?)\s*등신/u.exec(silhouetteRule);
  if (m) {
    const val = Math.max(2.0, Math.min(9.0, Number(m[1])));
    return { headRatio: val, labelKo: `${val}등신 지정 비례` };
  }
  if (/sd|치비|미니|마스코트/iu.test(silhouetteRule)) {
    return { headRatio: 2.5, labelKo: "2.5등신 SD 데포르메" };
  }
  if (/장신|제복|망토|롱코트|공작|기사|슬렌더/u.test(silhouetteRule)) {
    return { headRatio: 8.0, labelKo: "8.0등신 로판·극화 비례" };
  }
  return { headRatio: 7.5, labelKo: "7.5등신 웹툰 표준 비례" };
}

/**
 * 캐릭터의 3색 OKLCH 팔레트와 실루엣 규칙에서 해부학적 7대 관절 기준선(`Float64Array(7)`)과
 * 모바일 썸네일 원거리 흑백 명도 분리도(`|L_hair - L_outfit| >= 0.16`)를 감사한다.
 */
export function auditCharacterSilhouetteAndProportion(
  profile: PlotrCharacterBibleProfile,
): CharacterAnatomicalProportionSpec {
  const { headRatio, labelKo } = inferHeadToBodyRatio(profile.silhouetteRule);
  const hair = parseOklchString(profile.palette.hairOklch);
  const eye = parseOklchString(profile.palette.eyeOklch);
  const outfit = parseOklchString(profile.palette.outfitOklch);

  const hairOutfitLightnessDelta = Number(Math.abs(hair.l - outfit.l).toFixed(3));
  const hRad = (hair.hDeg * Math.PI) / 180;
  const eRad = (eye.hDeg * Math.PI) / 180;
  const hairEyeChromaDeltaEOk = Number(
    Math.hypot(
      hair.l - eye.l,
      hair.c * Math.cos(hRad) - eye.c * Math.cos(eRad),
      hair.c * Math.sin(hRad) - eye.c * Math.sin(eRad),
    ).toFixed(3),
  );

  // [0: 정수리, 1: 턱끝, 2: 쇄골/어깨, 3: 허리, 4: 골반분기, 5: 무릎, 6: 발목]
  const landmarks = new Float64Array(7);
  const headUnit = 1 / headRatio;
  landmarks[0] = 0;
  landmarks[1] = headUnit;
  landmarks[2] = Math.min(0.46, headUnit * 1.32);
  landmarks[3] = headRatio <= 3.5 ? 0.58 : headUnit * 2.85;
  landmarks[4] = headRatio <= 3.5 ? 0.68 : headUnit * 3.85;
  landmarks[5] = headRatio <= 3.5 ? 0.84 : headUnit * 5.75;
  landmarks[6] = 1.0;

  const hasDistinctProp = profile.signatureProp.trim().length >= 2;
  const hasSilhouetteCue = profile.silhouetteRule.trim().length >= 4;
  const thumbnailSilhouetteReadable = hairOutfitLightnessDelta >= 0.16;

  const contrastPts = Math.min(48, Math.round((hairOutfitLightnessDelta / 0.24) * 48));
  const eyePts = Math.min(22, Math.round((hairEyeChromaDeltaEOk / 0.25) * 22));
  const metaPts = (hasDistinctProp ? 15 : 5) + (hasSilhouetteCue ? 15 : 5);
  const silhouetteScore = Math.max(20, Math.min(100, contrastPts + eyePts + metaPts));

  const summaryKo = thumbnailSilhouetteReadable
    ? `${labelKo} · 명도차 ΔL=${hairOutfitLightnessDelta} (원거리 썸네일 식별 통과)`
    : `${labelKo} · 머리-의상 명도차 부족(ΔL=${hairOutfitLightnessDelta} < 0.16)`;

  return {
    headRatio,
    ratioLabelKo: labelKo,
    hairOutfitLightnessDelta,
    hairEyeChromaDeltaEOk,
    thumbnailSilhouetteReadable,
    silhouetteScore,
    landmarksNormalizedY: landmarks,
    summaryKo,
  };
}

/**
 * 색상상(Hue)과 캐릭터 인상은 그대로 유지하면서 머리색과 의상색의 OKLCH 명도 간격(`|ΔL| >= 0.22`)을 벌려
 * 모바일 썸네일·원거리 풀샷에서도 실루엣이 뭉개지지 않도록 보정한다.
 */
export function optimizeCharacterThumbnailContrastPalette(
  palette: PlotrCharacterPalette,
): PlotrCharacterPalette {
  const hair = parseOklchString(palette.hairOklch);
  const outfit = parseOklchString(palette.outfitOklch);
  if (Math.abs(hair.l - outfit.l) >= 0.18) return palette;

  const hairLighter = hair.l >= outfit.l;
  const nextHairL = hairLighter
    ? Math.min(0.92, Math.max(hair.l, outfit.l + 0.22))
    : Math.max(0.18, Math.min(hair.l, outfit.l - 0.22));
  const nextOutfitL = hairLighter
    ? Math.max(0.20, Math.min(outfit.l, nextHairL - 0.22))
    : Math.min(0.90, Math.max(outfit.l, nextHairL + 0.22));

  return {
    ...palette,
    hairOklch: `oklch(${nextHairL.toFixed(2)} ${hair.c.toFixed(2)} ${Math.round(hair.hDeg)})`,
    outfitOklch: `oklch(${nextOutfitL.toFixed(2)} ${outfit.c.toFixed(2)} ${Math.round(outfit.hDeg)})`,
    presetLabelKo: `${palette.presetLabelKo} · 명도비 보정`,
  };
}

/**
 * 등신대 해부학 눈금선 위에 정면(Front) · 3/4 반측면 · 후면(Back) · 흑색 실루엣 식별 테스트(Silhouette Proof)
 * 4열 캐릭터 표준 설정화를 순수 OKLCH 벡터(`.svg`)로 출고한다.
 */
export function exportCharacterOrthographicSheetSvg(
  profile: PlotrCharacterBibleProfile,
): string {
  const spec = auditCharacterSilhouetteAndProportion(profile);
  const expr = PLOTR_EXPRESSION_LOCK_META[profile.expressionLock];
  const width = 820;
  const height = 420;
  const topY = 86;
  const figH = 276;
  const botY = topY + figH;

  const lm = spec.landmarksNormalizedY;
  const chinY = Number((topY + lm[1]! * figH).toFixed(1));
  const shoulderY = Number((topY + lm[2]! * figH).toFixed(1));
  const waistY = Number((topY + lm[3]! * figH).toFixed(1));
  const hipY = Number((topY + lm[4]! * figH).toFixed(1));
  const kneeY = Number((topY + lm[5]! * figH).toFixed(1));
  const headR = Number(Math.max(13, (chinY - topY) * 0.5).toFixed(1));
  const headCy = Number((topY + headR).toFixed(1));

  // 등신대 수평 가이드 눈금선
  const guideLines: string[] = [];
  const totalDivs = Math.max(2, Math.round(spec.headRatio));
  for (let d = 0; d <= totalDivs; d += 1) {
    const gy = Number((topY + (d / spec.headRatio) * figH).toFixed(1));
    if (gy <= botY + 2) {
      guideLines.push(
        `<line x1="44" y1="${gy}" x2="776" y2="${gy}" stroke="oklch(0.86 0.02 245)" stroke-dasharray="3 3" stroke-width="0.9" />`,
        `<text x="36" y="${gy + 3}" text-anchor="end" font-size="9" fill="oklch(0.48 0.02 255)">${d}H</text>`,
      );
    }
  }

  const columns = [
    { cx: 152, title: "정면 (Front)", mode: "front" as const },
    { cx: 332, title: "3/4 반측면", mode: "three-quarter" as const },
    { cx: 512, title: "후면 (Back)", mode: "back" as const },
    { cx: 690, title: "원거리 흑색 실루엣", mode: "silhouette" as const },
  ];

  const skin = "oklch(0.91 0.03 68)";
  const darkInk = "oklch(0.16 0.02 255)";

  const figures = columns.map((col) => {
    const isSil = col.mode === "silhouette";
    const hairFill = isSil ? darkInk : profile.palette.hairOklch;
    const outfitFill = isSil ? darkInk : profile.palette.outfitOklch;
    const skinFill = isSil ? darkInk : skin;
    const stroke = isSil ? darkInk : "oklch(0.24 0.02 255)";
    const shoulderHalf = col.mode === "three-quarter" ? headR * 1.18 : headR * 1.32;
    const capeAsym = col.mode === "three-quarter" ? 10 : 5;

    const faceDetails =
      col.mode === "front" || col.mode === "three-quarter"
        ? (() => {
            const shift = col.mode === "three-quarter" ? 3.5 : 0;
            const eyeY = Number((headCy + 1.5).toFixed(1));
            return [
              `<circle cx="${(col.cx - headR * 0.34 + shift).toFixed(1)}" cy="${eyeY}" r="2.2" fill="${profile.palette.eyeOklch}" />`,
              `<circle cx="${(col.cx + headR * 0.34 + shift).toFixed(1)}" cy="${eyeY}" r="2.2" fill="${profile.palette.eyeOklch}" />`,
            ].join("");
          })()
        : "";

    return [
      `<g data-view="${col.mode}">`,
      `<text x="${col.cx}" y="72" text-anchor="middle" font-size="11" font-weight="700" fill="oklch(0.26 0.02 255)">${col.title}</text>`,
      // 뒷머리 매스 & 비대칭 시그니처 소품 실루엣
      `<ellipse cx="${col.cx}" cy="${(headCy + 3).toFixed(1)}" rx="${(headR * 1.16).toFixed(1)}" ry="${(headR * 1.24).toFixed(1)}" fill="${hairFill}" />`,
      // 의상 상·하체 실루엣 폴리곤
      `<path d="M ${(col.cx - shoulderHalf).toFixed(1)} ${shoulderY} L ${(col.cx + shoulderHalf).toFixed(1)} ${shoulderY} L ${(col.cx + shoulderHalf * 0.85 + capeAsym).toFixed(1)} ${hipY} L ${(col.cx - shoulderHalf * 0.78).toFixed(1)} ${hipY} Z" fill="${outfitFill}" stroke="${stroke}" stroke-width="1.2" />`,
      `<line x1="${(col.cx - headR * 0.48).toFixed(1)}" y1="${hipY}" x2="${(col.cx - headR * 0.52).toFixed(1)}" y2="${botY}" stroke="${isSil ? darkInk : outfitFill}" stroke-width="${Math.max(5, headR * 0.44).toFixed(1)}" stroke-linecap="round" />`,
      `<line x1="${(col.cx + headR * 0.48).toFixed(1)}" y1="${hipY}" x2="${(col.cx + headR * 0.52).toFixed(1)}" y2="${botY}" stroke="${isSil ? darkInk : outfitFill}" stroke-width="${Math.max(5, headR * 0.44).toFixed(1)}" stroke-linecap="round" />`,
      // 시그니처 소품 실루엣 돌출 마커 (원거리 식별성 확보)
      `<circle cx="${(col.cx + shoulderHalf + 7).toFixed(1)}" cy="${waistY}" r="5.5" fill="${isSil ? darkInk : profile.palette.eyeOklch}" />`,
      // 얼굴 및 앞머리(후면은 뒷머리로 덮음)
      col.mode === "back"
        ? `<circle cx="${col.cx}" cy="${headCy}" r="${headR}" fill="${hairFill}" stroke="${stroke}" stroke-width="1.1" />`
        : `<circle cx="${col.cx}" cy="${headCy}" r="${(headR * 0.92).toFixed(1)}" fill="${skinFill}" stroke="${stroke}" stroke-width="1.1" />`,
      !isSil && col.mode !== "back" ? faceDetails : "",
      `<line x1="${(col.cx - 8).toFixed(1)}" y1="${kneeY}" x2="${(col.cx + 8).toFixed(1)}" y2="${kneeY}" stroke="oklch(0.70 0.02 255)" stroke-width="0.8" opacity="${isSil ? "0" : "0.5"}" />`,
      `</g>`,
    ].join("\n");
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-character-orthographic-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.98 0.005 255)" />`,
    `<text x="44" y="28" font-size="15" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(profile.name)} · 직교 3면도 &amp; 원거리 실루엣 표준 설정화 (${escapeXml(spec.ratioLabelKo)})</text>`,
    `<text x="44" y="47" font-size="11" fill="oklch(0.42 0.02 255)">표정 락: ${escapeXml(expr.labelKo)} · 소품: ${escapeXml(profile.signatureProp)} · 실루엣 규칙: ${escapeXml(profile.silhouetteRule)} · 명도비 ΔL=${spec.hairOutfitLightnessDelta}</text>`,
    ...guideLines,
    ...figures,
    `<rect x="44" y="382" width="14" height="14" rx="3" fill="${profile.palette.hairOklch}" />`,
    `<text x="64" y="393" font-size="10" fill="oklch(0.32 0.02 255)">머리 ${escapeXml(profile.palette.hairOklch)}</text>`,
    `<rect x="254" y="382" width="14" height="14" rx="3" fill="${profile.palette.eyeOklch}" />`,
    `<text x="274" y="393" font-size="10" fill="oklch(0.32 0.02 255)">눈동자 ${escapeXml(profile.palette.eyeOklch)}</text>`,
    `<rect x="464" y="382" width="14" height="14" rx="3" fill="${profile.palette.outfitOklch}" />`,
    `<text x="484" y="393" font-size="10" fill="oklch(0.32 0.02 255)">의상 ${escapeXml(profile.palette.outfitOklch)}</text>`,
    `</svg>`,
  ].join("\n");
}
