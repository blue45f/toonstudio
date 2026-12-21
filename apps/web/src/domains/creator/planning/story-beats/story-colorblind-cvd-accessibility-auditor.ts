/**
 * 색각 이상(CVD: Protanopia 적색맹 · Deuteranopia 녹색맹 · Tritanopia 청색맹)
 * Viénot-Brettel-Mollon LMS 원추세포 이색형(Dichromacy) 투영 & OKLab 지각 색차($\Delta E_{\text{OK,CVD}}$) 감사기 ·
 * 혼동 캐릭터 스워치 달토나이제이션(Daltonization) 명도·색상 분리 보정 및 4열 비교 시트(`.cvd.svg`) 출고기.
 */
import type { PlotrConsistencyAsset, PlotrDocumentState } from "./story-beat-types";

export type CvdSimulationKind = "protanopia" | "deuteranopia" | "tritanopia";

export interface ParsedOklchColor {
  readonly l: number;
  readonly c: number;
  readonly hDeg: number;
}

export interface ConfusableCharacterSwatchPair {
  readonly assetIdA: string;
  readonly assetIdB: string;
  readonly nameA: string;
  readonly nameB: string;
  readonly worstCvdKind: CvdSimulationKind;
  readonly minDeltaEOkCvd: number;
  readonly trichromatDeltaEOk: number;
}

export interface CharacterCvdSwatchRow {
  readonly assetId: string;
  readonly name: string;
  readonly originalOklch: string;
  readonly protanopiaOklch: string;
  readonly deuteranopiaOklch: string;
  readonly tritanopiaOklch: string;
}

export interface CvdAccessibilityAuditReport {
  readonly rows: readonly CharacterCvdSwatchRow[];
  readonly confusablePairs: readonly ConfusableCharacterSwatchPair[];
  readonly minPairwiseCvdDeltaE: number;
  readonly cvdAccessibilityScore: number;
  readonly isCvdAccessible: boolean;
  readonly summaryKo: string;
}

const MIN_SAFE_CVD_DELTA_E = 0.088;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function parseOklchToken(token: string): ParsedOklchColor {
  const m = /oklch\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.+-]+)/iu.exec(token.trim());
  if (!m) return { l: 0.64, c: 0.14, hDeg: 250 };
  const rawL = m[1]!;
  const lVal = rawL.endsWith("%") ? Number(rawL.slice(0, -1)) / 100 : Number(rawL);
  const cVal = Number(m[2]!);
  const hVal = ((Number(m[3]!) % 360) + 360) % 360;
  return {
    l: Math.max(0.05, Math.min(0.98, Number.isFinite(lVal) ? lVal : 0.64)),
    c: Math.max(0, Math.min(0.37, Number.isFinite(cVal) ? cVal : 0.14)),
    hDeg: Number.isFinite(hVal) ? hVal : 250,
  };
}

export function formatOklchToken(col: ParsedOklchColor): string {
  const l = Number(Math.max(0.08, Math.min(0.96, col.l)).toFixed(3));
  const c = Number(Math.max(0, Math.min(0.34, col.c)).toFixed(3));
  const h = Number((((col.hDeg % 360) + 360) % 360).toFixed(1));
  return `oklch(${l} ${c} ${h})`;
}

/** OKLCH -> 선형 sRGB [r, g, b] 변환 (선할당 Float64Array 슬롯에 기록). */
function oklchToLinearSrgbInto(col: ParsedOklchColor, out: Float64Array, offset: number): void {
  const hRad = (col.hDeg * Math.PI) / 180;
  const a = col.c * Math.cos(hRad);
  const b = col.c * Math.sin(hRad);

  const l_ = col.l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = col.l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = col.l - 0.0894841775 * a - 1.291485548 * b;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  const r = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const bl = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;

  out[offset] = Math.max(0, Math.min(1, r));
  out[offset + 1] = Math.max(0, Math.min(1, g));
  out[offset + 2] = Math.max(0, Math.min(1, bl));
}

/** 선형 sRGB -> OKLab [L, a, b] 변환 (선할당 Float64Array 슬롯에 기록). */
function linearSrgbToOklabInto(
  r: number,
  g: number,
  bl: number,
  out: Float64Array,
  offset: number,
): void {
  const l = Math.cbrt(Math.max(0, 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl));
  const m = Math.cbrt(Math.max(0, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl));
  const s = Math.cbrt(Math.max(0, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl));

  out[offset] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[offset + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[offset + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

/** Viénot-Brettel-Mollon 선형 sRGB 3x3 이색형 색각 투영을 수행한다. */
function projectLinearSrgbDichromacyInto(
  r: number,
  g: number,
  bl: number,
  kind: CvdSimulationKind,
  out: Float64Array,
  offset: number,
): void {
  let pr: number;
  let pg: number;
  let pb: number;
  if (kind === "protanopia") {
    pr = 0.152286 * r + 1.052583 * g - 0.204868 * bl;
    pg = 0.114503 * r + 0.786281 * g + 0.099216 * bl;
    pb = -0.003882 * r - 0.048116 * g + 1.051998 * bl;
  } else if (kind === "deuteranopia") {
    pr = 0.367322 * r + 0.860646 * g - 0.227968 * bl;
    pg = 0.280085 * r + 0.672501 * g + 0.047413 * bl;
    pb = -0.01182 * r + 0.04294 * g + 0.968881 * bl;
  } else {
    pr = 1.255528 * r - 0.076749 * g - 0.178779 * bl;
    pg = -0.078411 * r + 0.930809 * g + 0.147602 * bl;
    pb = 0.004733 * r + 0.691367 * g + 0.3039 * bl;
  }
  out[offset] = Math.max(0, Math.min(1, pr));
  out[offset + 1] = Math.max(0, Math.min(1, pg));
  out[offset + 2] = Math.max(0, Math.min(1, pb));
}

function oklabSliceToOklchToken(buf: Float64Array, offset: number): string {
  const l = buf[offset] ?? 0.6;
  const a = buf[offset + 1] ?? 0;
  const b = buf[offset + 2] ?? 0;
  const c = Math.hypot(a, b);
  const hDeg = c < 1e-4 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return formatOklchToken({ l, c, hDeg });
}

function deltaEOkFromSlices(bufA: Float64Array, offA: number, bufB: Float64Array, offB: number): number {
  const dl = (bufA[offA] ?? 0) - (bufB[offB] ?? 0);
  const da = (bufA[offA + 1] ?? 0) - (bufB[offB + 1] ?? 0);
  const db = (bufA[offA + 2] ?? 0) - (bufB[offB + 2] ?? 0);
  return Math.sqrt(dl * dl + da * da + db * db);
}

function resolveCharacterPrimaryOklch(asset: PlotrConsistencyAsset): string {
  return asset.characterBible?.palette.outfitOklch ?? asset.swatchOklch;
}

export function auditEpisodeColorblindAccessibility(
  doc: PlotrDocumentState,
): CvdAccessibilityAuditReport {
  const chars = doc.assets.filter((a) => a.category === "character");
  const n = chars.length;
  // 선할당 Float64Array: 캐릭터별 [tri(3), prot(3), deut(3), trit(3)] = 12 슬롯
  const labMatrix = new Float64Array(Math.max(1, n) * 12);
  const scratchRgb = new Float64Array(6);

  const rows: CharacterCvdSwatchRow[] = [];
  for (let i = 0; i < n; i += 1) {
    const asset = chars[i]!;
    const rawToken = resolveCharacterPrimaryOklch(asset);
    const parsed = parseOklchToken(rawToken);
    oklchToLinearSrgbInto(parsed, scratchRgb, 0);
    const r = scratchRgb[0]!;
    const g = scratchRgb[1]!;
    const bl = scratchRgb[2]!;

    const baseOff = i * 12;
    linearSrgbToOklabInto(r, g, bl, labMatrix, baseOff);

    projectLinearSrgbDichromacyInto(r, g, bl, "protanopia", scratchRgb, 3);
    linearSrgbToOklabInto(scratchRgb[3]!, scratchRgb[4]!, scratchRgb[5]!, labMatrix, baseOff + 3);

    projectLinearSrgbDichromacyInto(r, g, bl, "deuteranopia", scratchRgb, 3);
    linearSrgbToOklabInto(scratchRgb[3]!, scratchRgb[4]!, scratchRgb[5]!, labMatrix, baseOff + 6);

    projectLinearSrgbDichromacyInto(r, g, bl, "tritanopia", scratchRgb, 3);
    linearSrgbToOklabInto(scratchRgb[3]!, scratchRgb[4]!, scratchRgb[5]!, labMatrix, baseOff + 9);

    rows.push({
      assetId: asset.id,
      name: asset.name,
      originalOklch: formatOklchToken(parsed),
      protanopiaOklch: oklabSliceToOklchToken(labMatrix, baseOff + 3),
      deuteranopiaOklch: oklabSliceToOklchToken(labMatrix, baseOff + 6),
      tritanopiaOklch: oklabSliceToOklchToken(labMatrix, baseOff + 9),
    });
  }

  const confusablePairs: ConfusableCharacterSwatchPair[] = [];
  let minPairwiseCvdDeltaE = n < 2 ? 0.25 : 1;

  for (let i = 0; i < n - 1; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const offA = i * 12;
      const offB = j * 12;
      const triDe = deltaEOkFromSlices(labMatrix, offA, labMatrix, offB);
      const protDe = deltaEOkFromSlices(labMatrix, offA + 3, labMatrix, offB + 3);
      const deutDe = deltaEOkFromSlices(labMatrix, offA + 6, labMatrix, offB + 6);
      const tritDe = deltaEOkFromSlices(labMatrix, offA + 9, labMatrix, offB + 9);

      let worstKind: CvdSimulationKind = "protanopia";
      let minDe = protDe;
      if (deutDe < minDe) {
        minDe = deutDe;
        worstKind = "deuteranopia";
      }
      if (tritDe < minDe) {
        minDe = tritDe;
        worstKind = "tritanopia";
      }
      if (minDe < minPairwiseCvdDeltaE) minPairwiseCvdDeltaE = minDe;

      if (minDe < MIN_SAFE_CVD_DELTA_E) {
        confusablePairs.push({
          assetIdA: chars[i]!.id,
          assetIdB: chars[j]!.id,
          nameA: chars[i]!.name,
          nameB: chars[j]!.name,
          worstCvdKind: worstKind,
          minDeltaEOkCvd: Number(minDe.toFixed(4)),
          trichromatDeltaEOk: Number(triDe.toFixed(4)),
        });
      }
    }
  }

  const roundedMinDe = Number(minPairwiseCvdDeltaE.toFixed(4));
  const penalty = confusablePairs.length * 26;
  const cvdAccessibilityScore = Math.max(0, Math.min(100, 100 - penalty));
  const isCvdAccessible = confusablePairs.length === 0;
  const summaryKo = isCvdAccessible
    ? `색각 이상(적·녹·청색맹) 캐릭터 식별 통과 (최소 ΔE_OK ${roundedMinDe})`
    : `색약 독자 혼동 위험 ${confusablePairs.length}쌍 (${confusablePairs[0]!.nameA}↔${confusablePairs[0]!.nameB} ΔE_OK ${confusablePairs[0]!.minDeltaEOkCvd})`;

  return {
    rows,
    confusablePairs,
    minPairwiseCvdDeltaE: roundedMinDe,
    cvdAccessibilityScore,
    isCvdAccessible,
    summaryKo,
  };
}

/**
 * 색약 혼동 위험이 있는 인물 스워치들에 등간격 명도 계단(ΔL >= 0.13)과 청-황 안전 색상각 분리를 적용한다.
 */
export function daltonizeConfusableCharacterSwatches(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly updatedCharacterCount: number;
  readonly beforeReport: CvdAccessibilityAuditReport;
  readonly afterReport: CvdAccessibilityAuditReport;
} {
  const beforeReport = auditEpisodeColorblindAccessibility(doc);
  if (beforeReport.isCvdAccessible) {
    return {
      nextDocument: doc,
      updatedCharacterCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const involvedIds = new Set<string>();
  for (const pair of beforeReport.confusablePairs) {
    involvedIds.add(pair.assetIdA);
    involvedIds.add(pair.assetIdB);
  }

  // 색각 보편 식별력이 높은 청·호박·보라·청록 안전 색상각 + 등간격 명도 래더
  const safeHues = [250, 78, 305, 195, 38, 225];
  let charOrder = 0;
  let updatedCharacterCount = 0;

  const nextAssets = doc.assets.map((asset) => {
    if (asset.category !== "character") return asset;
    const rank = charOrder;
    charOrder += 1;
    if (!involvedIds.has(asset.id)) return asset;

    updatedCharacterCount += 1;
    const parsed = parseOklchToken(resolveCharacterPrimaryOklch(asset));
    const targetL = Math.max(0.34, Math.min(0.84, 0.4 + (rank % 4) * 0.14));
    const targetH = safeHues[rank % safeHues.length]!;
    const nextPrimary = formatOklchToken({
      l: targetL,
      c: Math.max(0.13, Math.min(0.22, parsed.c || 0.15)),
      hDeg: targetH,
    });

    return {
      ...asset,
      swatchOklch: nextPrimary,
      ...(asset.characterBible
        ? {
            characterBible: {
              ...asset.characterBible,
              palette: {
                ...asset.characterBible.palette,
                outfitOklch: nextPrimary,
              },
            },
          }
        : {}),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, assets: nextAssets };
  const afterReport = auditEpisodeColorblindAccessibility(nextDocument);
  return {
    nextDocument,
    updatedCharacterCount,
    beforeReport,
    afterReport,
  };
}

export function exportCvdDichromacyProofSheetSvg(doc: PlotrDocumentState): string {
  const report = auditEpisodeColorblindAccessibility(doc);
  const width = 560;
  const rowH = 44;
  const height = 84 + Math.max(1, report.rows.length) * rowH + 18;

  const rowsSvg = report.rows
    .map((row, idx) => {
      const y = 78 + idx * rowH;
      const cells = [
        row.originalOklch,
        row.protanopiaOklch,
        row.deuteranopiaOklch,
        row.tritanopiaOklch,
      ]
        .map(
          (col, cIdx) =>
            `<rect x="${170 + cIdx * 92}" y="${y}" width="80" height="30" rx="6" fill="${col}" stroke="oklch(0.36 0.02 255)" stroke-width="1" />`,
        )
        .join("");
      return `<g data-asset-id="${escapeXml(row.assetId)}">
  <text x="18" y="${y + 19}" font-size="11.5" font-weight="700" fill="oklch(0.92 0.01 255)">${escapeXml(row.name)}</text>
  ${cells}
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-cvd-accessibility-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="26" font-size="13.5" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(doc.title || "웹툰 회차")} · 색각 배리어프리(CVD) 4열 시뮬레이션 시트</text>`,
    `  <text x="18" y="44" font-size="10.5" fill="oklch(0.74 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <text x="210" y="66" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.84 0.02 255)">일반(3색형)</text>`,
    `  <text x="302" y="66" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.84 0.02 255)">적색맹(P)</text>`,
    `  <text x="394" y="66" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.84 0.02 255)">녹색맹(D)</text>`,
    `  <text x="486" y="66" text-anchor="middle" font-size="10" font-weight="700" fill="oklch(0.84 0.02 255)">청색맹(T)</text>`,
    rowsSvg,
    `</svg>`,
  ].join("\n");
}
