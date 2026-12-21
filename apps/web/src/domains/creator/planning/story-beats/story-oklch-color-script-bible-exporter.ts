/**
 * Helmholtz-Kohlrausch 지각 실효 명도(L_HK) · 난색/한색 열감 대비(Thermal Contrast) ·
 * 인물-배경 명도 분리도 정량 감사기, 와이드스크린 컬러 스크립트 아트 디렉션 보드(`.svg`) 및
 * W3C Design Tokens Community Group(DTCG) 표준 순수 OKLCH 컬러 토큰(`.tokens.json`) 익스포터.
 */
import type { PlotrDocumentState, PlotrLightingMoodId } from "./story-beat-types";
import { analyzeEpisodeColorScript } from "./story-color-script-and-pacing";

export interface ParsedOklchTriplet {
  readonly l: number;
  readonly c: number;
  readonly hDeg: number;
}

export interface PerceptualCutColorMetric {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly sceneTitle: string;
  readonly moodId: PlotrLightingMoodId;
  readonly moodLabelKo: string;
  readonly skyTopOklch: string;
  readonly accentOklch: string;
  readonly rimLightOklch: string;
  readonly helmholtzKohlrauschL: number;
  readonly thermalIndex: number;
  readonly stepDeltaEOk: number;
}

export interface OklchColorScriptHarmonyAudit {
  readonly cutMetrics: readonly PerceptualCutColorMetric[];
  readonly meanHelmholtzL: number;
  readonly thermalDynamicRange: number;
  readonly climaxContrastDeltaEOk: number;
  readonly figureGroundSeparationHk: number;
  readonly harmonyScore: number;
  readonly summaryKo: string;
}

const OKLCH_PARSE_RE = /oklch\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.+-]+)/iu;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/** `oklch(L C H)` 문자열을 정규화된 `(L in 0..1, C, H in 0..360)` 수치로 파싱한다. */
export function parseOklchString(raw: string): ParsedOklchTriplet {
  const m = OKLCH_PARSE_RE.exec(raw);
  if (!m) return { l: 0.62, c: 0.12, hDeg: 250 };
  const lToken = m[1] ?? "0.62";
  const rawL = lToken.endsWith("%") ? Number(lToken.slice(0, -1)) / 100 : Number(lToken);
  const c = Math.max(0, Math.min(0.45, Number(m[2] ?? 0.12)));
  const hRaw = Number(m[3] ?? 250);
  const hDeg = ((hRaw % 360) + 360) % 360;
  return {
    l: Math.max(0, Math.min(1, Number.isFinite(rawL) ? rawL : 0.62)),
    c: Number.isFinite(c) ? c : 0.12,
    hDeg: Number.isFinite(hDeg) ? hDeg : 250,
  };
}

/**
 * 고채도 유채색이 동일 휘도의 무채색보다 더 밝게 지각되는 Helmholtz-Kohlrausch 효과 실효 명도 L_HK를 계산한다.
 */
export function computeHelmholtzKohlrauschLightness(color: ParsedOklchTriplet): number {
  const hueRad = ((color.hDeg - 25) * Math.PI) / 180;
  const hkBoost = 0.145 * color.c * (1 + 0.18 * Math.cos(hueRad));
  return Math.max(0, Math.min(1, color.l + hkBoost));
}

/**
 * 호박/주홍(45deg)을 양(+)의 난색 극, 빗빛 청남(225deg)을 음(-)의 한색 극으로 투영한 열감 지수 [-0.4, +0.4].
 */
export function computeThermalWarmCoolIndex(color: ParsedOklchTriplet): number {
  const rad = ((color.hDeg - 45) * Math.PI) / 180;
  return color.c * Math.cos(rad);
}

function deltaEOklab(a: ParsedOklchTriplet, b: ParsedOklchTriplet): number {
  const aRad = (a.hDeg * Math.PI) / 180;
  const bRad = (b.hDeg * Math.PI) / 180;
  const dl = a.l - b.l;
  const da = a.c * Math.cos(aRad) - b.c * Math.cos(bRad);
  const db = a.c * Math.sin(aRad) - b.c * Math.sin(bRad);
  return Math.hypot(dl, da, db);
}

/**
 * 회차 전체 컬러 스크립트의 Helmholtz-Kohlrausch 실효 명도 흐름, 난·한색 열감 진폭,
 * 클라이맥스 색채 대비 및 주연 스워치 전경 분리도를 선할당 `Float64Array`로 진단한다.
 */
export function auditOklchColorScriptHarmony(
  doc: PlotrDocumentState,
): OklchColorScriptHarmonyAudit {
  const baseReport = analyzeEpisodeColorScript(doc);
  const n = baseReport.swatches.length;
  if (n === 0) {
    return {
      cutMetrics: [],
      meanHelmholtzL: 0,
      thermalDynamicRange: 0,
      climaxContrastDeltaEOk: 0,
      figureGroundSeparationHk: 0,
      harmonyScore: 100,
      summaryKo: "컷이 생성되면 OKLCH 지각 명도·열감 대비가 계산돼요.",
    };
  }

  const hkBuf = new Float64Array(n);
  const thermalBuf = new Float64Array(n);
  const stepDeBuf = new Float64Array(n);
  const parsedAccents: ParsedOklchTriplet[] = new Array(n);

  let hkSum = 0;
  let minThermal = Infinity;
  let maxThermal = -Infinity;
  let climaxIdx = 0;
  let maxTension = -1;

  for (let i = 0; i < n; i += 1) {
    const sw = baseReport.swatches[i]!;
    const sky = parseOklchString(sw.skyTopOklch);
    const acc = parseOklchString(sw.accentOklch);
    parsedAccents[i] = acc;

    const hk = 0.55 * computeHelmholtzKohlrauschLightness(acc) + 0.45 * computeHelmholtzKohlrauschLightness(sky);
    const thermal = computeThermalWarmCoolIndex(acc);
    hkBuf[i] = hk;
    thermalBuf[i] = thermal;
    hkSum += hk;
    if (thermal < minThermal) minThermal = thermal;
    if (thermal > maxThermal) maxThermal = thermal;

    if (i > 0) {
      stepDeBuf[i] = deltaEOklab(parsedAccents[i - 1]!, acc);
    }

    const tension = doc.cuts[i]?.tensionScore ?? 50;
    if (tension > maxTension) {
      maxTension = tension;
      climaxIdx = i;
    }
  }

  const climaxNeighborIdx = climaxIdx > 0 ? climaxIdx - 1 : Math.min(n - 1, 1);
  const climaxContrastDeltaEOk =
    n > 1
      ? Number(deltaEOklab(parsedAccents[climaxIdx]!, parsedAccents[climaxNeighborIdx]!).toFixed(3))
      : 0.16;

  // 주연 캐릭터 스워치와 평균 배경 실효 명도 분리도 검증
  const meanHk = hkSum / n;
  const charAssets = doc.assets.filter((a) => a.category === "character");
  let sepSum = 0;
  if (charAssets.length > 0) {
    for (const ch of charAssets) {
      const outfitRaw = ch.characterBible?.palette.outfitOklch ?? ch.swatchOklch;
      const chHk = computeHelmholtzKohlrauschLightness(parseOklchString(outfitRaw));
      sepSum += Math.abs(chHk - meanHk);
    }
    sepSum /= charAssets.length;
  } else {
    sepSum = 0.18;
  }

  const thermalDynamicRange = Number(Math.max(0, maxThermal - minThermal).toFixed(3));
  const monotonyPenalty = baseReport.monotonyWarningCount * 14;
  const thermalBonus = Math.min(24, Math.round(thermalDynamicRange * 95));
  const climaxBonus = Math.min(18, Math.round(climaxContrastDeltaEOk * 70));
  const sepBonus = Math.min(14, Math.round(sepSum * 60));
  const harmonyScore = Math.max(
    18,
    Math.min(100, 52 + thermalBonus + climaxBonus + sepBonus - monotonyPenalty),
  );

  const cutMetrics: PerceptualCutColorMetric[] = baseReport.swatches.map((sw, i) => ({
    cutId: sw.cutId,
    cutNumber: i + 1,
    sceneTitle: sw.sceneTitle,
    moodId: sw.moodId,
    moodLabelKo: sw.moodLabelKo,
    skyTopOklch: sw.skyTopOklch,
    accentOklch: sw.accentOklch,
    rimLightOklch: sw.rimLightOklch,
    helmholtzKohlrauschL: Number((hkBuf[i] ?? 0).toFixed(3)),
    thermalIndex: Number((thermalBuf[i] ?? 0).toFixed(3)),
    stepDeltaEOk: Number((stepDeBuf[i] ?? 0).toFixed(3)),
  }));

  return {
    cutMetrics,
    meanHelmholtzL: Number(meanHk.toFixed(3)),
    thermalDynamicRange,
    climaxContrastDeltaEOk,
    figureGroundSeparationHk: Number(sepSum.toFixed(3)),
    harmonyScore,
    summaryKo: `조화도 ${harmonyScore}점 · 실효명도(L_HK) ${meanHk.toFixed(2)} · 난한 진폭 ${thermalDynamicRange.toFixed(2)}`,
  };
}

/**
 * 회차 컷별 3단 조명 태피스트리와 Helmholtz-Kohlrausch 실효 명도 곡선을 아트 디렉션 보드(`.svg`)로 출고한다.
 */
export function exportColorScriptBibleTapestrySvg(
  episodeTitle: string,
  audit: OklchColorScriptHarmonyAudit,
): string {
  const width = 820;
  const height = 300;
  const padL = 48;
  const padR = 36;
  const stripY = 64;
  const stripH = 104;
  const innerW = width - padL - padR;
  const n = Math.max(1, audit.cutMetrics.length);
  const cellW = innerW / n;

  const cells: string[] = [];
  const hkPoints: string[] = [];
  for (let i = 0; i < audit.cutMetrics.length; i += 1) {
    const m = audit.cutMetrics[i]!;
    const x = Number((padL + i * cellW).toFixed(1));
    const w = Number(Math.max(4, cellW - 3).toFixed(1));
    const cx = Number((x + w * 0.5).toFixed(1));
    const hkY = Number((266 - m.helmholtzKohlrauschL * 68).toFixed(1));
    hkPoints.push(`${cx},${hkY}`);

    cells.push(
      `<g>`,
      `<rect x="${x}" y="${stripY}" width="${w}" height="${(stripH * 0.42).toFixed(1)}" rx="3" fill="${m.skyTopOklch}" />`,
      `<rect x="${x}" y="${(stripY + stripH * 0.38).toFixed(1)}" width="${w}" height="${(stripH * 0.42).toFixed(1)}" fill="${m.accentOklch}" />`,
      `<rect x="${x}" y="${(stripY + stripH * 0.78).toFixed(1)}" width="${w}" height="${(stripH * 0.22).toFixed(1)}" rx="2" fill="${m.rimLightOklch}" />`,
      `<text x="${cx}" y="${stripY + stripH + 15}" text-anchor="middle" font-size="10" fill="oklch(0.38 0.02 255)">#${m.cutNumber}</text>`,
      `<circle cx="${cx}" cy="${hkY}" r="3.6" fill="${m.accentOklch}" stroke="oklch(0.25 0.02 255)" stroke-width="1" />`,
      `</g>`,
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-color-script-bible-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.98 0.005 255)" />`,
    `<text x="${padL}" y="28" font-size="14" font-weight="700" fill="oklch(0.20 0.02 255)">${escapeXml(episodeTitle || "회차")} · 컬러 스크립트 아트 디렉션 바이블 (OKLCH + L_HK)</text>`,
    `<text x="${padL}" y="46" font-size="11" fill="oklch(0.44 0.02 255)">${escapeXml(audit.summaryKo)} · 클라이맥스 대비 ΔE_OK ${audit.climaxContrastDeltaEOk}</text>`,
    ...cells,
    `<line x1="${padL}" y1="232" x2="${width - padR}" y2="232" stroke="oklch(0.84 0.01 255)" stroke-dasharray="3 3" />`,
    hkPoints.length > 1
      ? `<polyline fill="none" stroke="oklch(0.32 0.04 255)" stroke-width="2" points="${hkPoints.join(" ")}" />`
      : "",
    `<text x="${padL}" y="286" font-size="10" fill="oklch(0.46 0.02 255)">하단 실선: Helmholtz-Kohlrausch 지각 실효 명도(L_HK) 연속 궤적</text>`,
    `</svg>`,
  ].join("\n");
}

/**
 * 회차 컷별 조명 3원색과 등장인물 바이블 팔레트를 W3C Design Tokens(DTCG) 표준 `.tokens.json`으로 직렬화한다.
 */
export function exportEpisodeColorScriptDtcgTokensJson(doc: PlotrDocumentState): string {
  const audit = auditOklchColorScriptHarmony(doc);
  const castTokens: Record<string, unknown> = {};

  doc.assets.forEach((asset, idx) => {
    const key = `asset-${String(idx + 1).padStart(2, "0")}`;
    const entry: Record<string, unknown> = {
      $description: `${asset.category}: ${asset.name}`,
      primary: { $type: "color", $value: asset.swatchOklch },
    };
    if (asset.characterBible) {
      entry.hair = { $type: "color", $value: asset.characterBible.palette.hairOklch };
      entry.eye = { $type: "color", $value: asset.characterBible.palette.eyeOklch };
      entry.outfit = { $type: "color", $value: asset.characterBible.palette.outfitOklch };
    }
    castTokens[key] = entry;
  });

  const cutTokens: Record<string, unknown> = {};
  for (const m of audit.cutMetrics) {
    const cutKey = `cut-${String(m.cutNumber).padStart(2, "0")}`;
    cutTokens[cutKey] = {
      $description: `${m.sceneTitle} (${m.moodLabelKo})`,
      skyTop: { $type: "color", $value: m.skyTopOklch },
      keyAccent: { $type: "color", $value: m.accentOklch },
      rimLight: { $type: "color", $value: m.rimLightOklch },
      $extensions: {
        "studio.toonstudio.perceptual": {
          moodId: m.moodId,
          helmholtzKohlrauschL: m.helmholtzKohlrauschL,
          thermalIndex: m.thermalIndex,
          stepDeltaEOk: m.stepDeltaEOk,
        },
      },
    };
  }

  const payload = {
    $description: `${doc.title.trim() || "Story Episode"} W3C DTCG OKLCH Color Script Bible`,
    $extensions: {
      "studio.toonstudio.harmony": {
        harmonyScore: audit.harmonyScore,
        meanHelmholtzL: audit.meanHelmholtzL,
        thermalDynamicRange: audit.thermalDynamicRange,
        climaxContrastDeltaEOk: audit.climaxContrastDeltaEOk,
      },
    },
    castPalette: castTokens,
    episodeColorScript: cutTokens,
  };

  return JSON.stringify(payload, null, 2);
}

export interface VerifiedDtcgColorTokensSummary {
  readonly valid: boolean;
  readonly cutTokenGroupCount: number;
  readonly castTokenGroupCount: number;
  readonly allValuesOklch: boolean;
}

/** 생성된 W3C DTCG `.tokens.json`이 순수 `oklch(...)` `$type: "color"` 스키마를 준수하는지 검증한다. */
export function verifyDtcgColorTokensJson(rawJson: string): VerifiedDtcgColorTokensSummary {
  const parsed = JSON.parse(rawJson) as {
    castPalette?: Record<string, Record<string, { $type?: string; $value?: string }>>;
    episodeColorScript?: Record<string, Record<string, { $type?: string; $value?: string }>>;
  };
  const castGroups = Object.values(parsed.castPalette ?? {});
  const cutGroups = Object.values(parsed.episodeColorScript ?? {});

  let allOklch = true;
  let tokenChecked = 0;
  for (const grp of [...castGroups, ...cutGroups]) {
    for (const [k, node] of Object.entries(grp)) {
      if (k.startsWith("$") || !node || typeof node !== "object") continue;
      if (node.$type !== "color" || typeof node.$value !== "string" || !node.$value.startsWith("oklch(")) {
        allOklch = false;
      }
      tokenChecked += 1;
    }
  }

  return {
    valid: cutGroups.length > 0 && tokenChecked >= cutGroups.length * 3 && allOklch,
    cutTokenGroupCount: cutGroups.length,
    castTokenGroupCount: castGroups.length,
    allValuesOklch: allOklch,
  };
}
