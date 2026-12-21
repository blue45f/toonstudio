/**
 * 한국어 만화 의성어·의태어(SFX) 음향 포락선(Acoustic Envelope) 분석기 &
 * 2차 베지어 호 길이(Arc-Length) 매개변수화 기반 순수 OKLCH 벡터 레터링 시트(`.sfx.svg`) 컴파일러.
 *
 * - 고긴장·효과선 컷의 무음 공백(Silent Impact) 및 연속 컷 동일 의성어 반복을 탐지·조율한다.
 * - 선할당 `Float64Array` 호 길이 누적 테이블(LUT)로 글자 간 등간격 접선 각도와 음향 크레센도 배율을 계산한다.
 */
import type { PlotrCutCard, PlotrDocumentState, PlotrEffectLineKind } from "./story-beat-types";

export type SfxAcousticEnvelopeKind = "crescendo" | "decrescendo" | "tremolo" | "arch";

export interface SfxGlyphPlacement {
  readonly char: string;
  readonly x: number;
  readonly y: number;
  readonly angleDeg: number;
  readonly scale: number;
}

export interface CutSfxVectorPlan {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly currentSfxText: string;
  readonly recommendedSfxText: string;
  readonly envelope: SfxAcousticEnvelopeKind;
  readonly silentImpact: boolean;
  readonly monotonousRepeat: boolean;
  readonly balloonCollisionRisk: boolean;
  readonly controlPoints: readonly [number, number, number, number, number, number];
  readonly arcLengthPx: number;
  readonly glyphs: readonly SfxGlyphPlacement[];
}

export interface SfxLetteringAuditReport {
  readonly plans: readonly CutSfxVectorPlan[];
  readonly silentImpactCutNumbers: readonly number[];
  readonly monotonousRepeatCutNumbers: readonly number[];
  readonly balloonCollisionCutNumbers: readonly number[];
  readonly sfxHarmonyScore: number;
  readonly needsSfxOrchestration: boolean;
  readonly summaryKo: string;
}

const ARC_SAMPLES = 17;
const FALLBACK_SFX_ROTATION: readonly string[] = [
  "쾅!",
  "번쩍!",
  "휘이잉",
  "두근…",
  "콰앙!",
  "스윽",
  "챙—!",
  "드드득",
];

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function inferContextualSfx(cut: PlotrCutCard, prevSfx: string, cutIdx: number): string {
  const joined = `${cut.actionSummary} ${cut.emotionBeat} ${cut.sceneTitle}`;
  const candidates: string[] = [];
  if (/폭발|붕괴|격돌|충격/u.test(joined)) candidates.push("콰앙!", "쾅!");
  if (/검|칼|창|금속|튕/u.test(joined)) candidates.push("챙—!", "번쩍!");
  if (/심장|긴장|숨|침묵|떨림|눈빛/u.test(joined)) candidates.push("두근…", "스윽");
  if (/질주|달리|바람|도약|낙하/u.test(joined) || cut.effectLine === "speed" || cut.effectLine === "fall") {
    candidates.push("휘이잉", "스윽");
  }
  if (cut.effectLine === "flash" || cut.lightingMood === "neon-night") {
    candidates.push("번쩍!", "콰앙!");
  }
  if (cut.effectLine === "focus" || cut.tensionScore >= 82) {
    candidates.push("쾅!", "두근…", "번쩍!");
  }
  candidates.push(
    FALLBACK_SFX_ROTATION[cutIdx % FALLBACK_SFX_ROTATION.length]!,
    FALLBACK_SFX_ROTATION[(cutIdx + 3) % FALLBACK_SFX_ROTATION.length]!,
  );

  for (const cand of candidates) {
    if (cand !== prevSfx) return cand;
  }
  return FALLBACK_SFX_ROTATION[(cutIdx + 1) % FALLBACK_SFX_ROTATION.length]!;
}

function classifyAcousticEnvelope(sfx: string, cut: PlotrCutCard): SfxAcousticEnvelopeKind {
  if (/두근|드드득|부르르/u.test(sfx)) return "tremolo";
  if (/콰앙|쾅|번쩍|챙/u.test(sfx) || cut.effectLine === "flash") return "decrescendo";
  if (/휘이잉|스윽/u.test(sfx) || cut.effectLine === "speed" || cut.effectLine === "focus") {
    return "crescendo";
  }
  return "arch";
}

function computeEnvelopeScale(kind: SfxAcousticEnvelopeKind, u: number, idx: number): number {
  if (kind === "crescendo") return Number((0.84 + 0.44 * u).toFixed(3));
  if (kind === "decrescendo") return Number((1.32 - 0.42 * u).toFixed(3));
  if (kind === "tremolo") return Number((0.96 + (idx % 2 === 0 ? 0.16 : -0.1)).toFixed(3));
  return Number((0.88 + 0.36 * Math.sin(Math.PI * u)).toFixed(3));
}

function solveBezierGlyphPlacements(
  text: string,
  pts: readonly [number, number, number, number, number, number],
  envelope: SfxAcousticEnvelopeKind,
): { readonly arcLengthPx: number; readonly glyphs: readonly SfxGlyphPlacement[] } {
  const [x0, y0, x1, y1, x2, y2] = pts;
  // 선할당 Float64Array LUT: [x_k, y_k, cumLen_k]
  const lut = new Float64Array(ARC_SAMPLES * 3);
  let totalLen = 0;
  for (let i = 0; i < ARC_SAMPLES; i += 1) {
    const t = i / (ARC_SAMPLES - 1);
    const omt = 1 - t;
    const bx = omt * omt * x0 + 2 * omt * t * x1 + t * t * x2;
    const by = omt * omt * y0 + 2 * omt * t * y1 + t * t * y2;
    if (i > 0) {
      const dx = bx - (lut[(i - 1) * 3] ?? 0);
      const dy = by - (lut[(i - 1) * 3 + 1] ?? 0);
      totalLen += Math.hypot(dx, dy);
    }
    lut[i * 3] = bx;
    lut[i * 3 + 1] = by;
    lut[i * 3 + 2] = totalLen;
  }

  const chars = Array.from(text.trim());
  if (chars.length === 0) {
    return { arcLengthPx: Number(totalLen.toFixed(1)), glyphs: [] };
  }

  const glyphs: SfxGlyphPlacement[] = [];
  for (let c = 0; c < chars.length; c += 1) {
    const u = chars.length === 1 ? 0.5 : 0.12 + (0.76 * c) / (chars.length - 1);
    const targetArc = u * totalLen;
    let segIdx = 0;
    while (segIdx < ARC_SAMPLES - 2 && (lut[(segIdx + 1) * 3 + 2] ?? 0) < targetArc) {
      segIdx += 1;
    }
    const s0 = lut[segIdx * 3 + 2] ?? 0;
    const s1 = lut[(segIdx + 1) * 3 + 2] ?? totalLen;
    const localAlpha = s1 > s0 ? (targetArc - s0) / (s1 - s0) : 0;
    const t = Math.max(0, Math.min(1, (segIdx + localAlpha) / (ARC_SAMPLES - 1)));
    const omt = 1 - t;
    const gx = omt * omt * x0 + 2 * omt * t * x1 + t * t * x2;
    const gy = omt * omt * y0 + 2 * omt * t * y1 + t * t * y2;
    const tx = 2 * omt * (x1 - x0) + 2 * t * (x2 - x1);
    const ty = 2 * omt * (y1 - y0) + 2 * t * (y2 - y1);
    const angleDeg = Number(((Math.atan2(ty, tx) * 180) / Math.PI).toFixed(1));
    glyphs.push({
      char: chars[c]!,
      x: Number(gx.toFixed(1)),
      y: Number(gy.toFixed(1)),
      angleDeg,
      scale: computeEnvelopeScale(envelope, u, c),
    });
  }

  return {
    arcLengthPx: Number(totalLen.toFixed(1)),
    glyphs,
  };
}

function buildCutControlPoints(
  cut: PlotrCutCard,
  balloonCollisionRisk: boolean,
): readonly [number, number, number, number, number, number] {
  // 말풍선이 우측에 밀집하거나 우측 엄지 영역일 때 좌상→우중 대각 역스윕 곡선으로 회피
  const placeLeft = cut.cameraSide === "right" || balloonCollisionRisk;
  if (placeLeft) {
    return [26, 86, 88, 38, 166, 54];
  }
  if (cut.effectLine === "fall" || cut.panelType === "scroll-action") {
    return [188, 28, 214, 72, 196, 118];
  }
  return [148, 88, 212, 40, 292, 56];
}

export function auditEpisodeSfxLettering(doc: PlotrDocumentState): SfxLetteringAuditReport {
  const ordered = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const plans: CutSfxVectorPlan[] = [];
  const silentImpactCutNumbers: number[] = [];
  const monotonousRepeatCutNumbers: number[] = [];
  const balloonCollisionCutNumbers: number[] = [];

  let prevResolvedSfx = "";
  ordered.forEach((cut, idx) => {
    const cutNumber = idx + 1;
    const rawSfx = cut.sfxText.trim();
    const highImpact =
      cut.tensionScore >= 74 ||
      cut.effectLine !== "none" ||
      cut.panelType === "scroll-action";
    const silentImpact = highImpact && rawSfx.length === 0;
    const monotonousRepeat = rawSfx.length > 0 && rawSfx === prevResolvedSfx;
    const speechCount = cut.dialogues.filter((d) => d.kind === "speech").length;
    const balloonCollisionRisk = rawSfx.length > 0 && speechCount >= 2 && cut.cameraSide === "right";

    if (silentImpact) silentImpactCutNumbers.push(cutNumber);
    if (monotonousRepeat) monotonousRepeatCutNumbers.push(cutNumber);
    if (balloonCollisionRisk) balloonCollisionCutNumbers.push(cutNumber);

    const recommendedSfxText =
      silentImpact || monotonousRepeat
        ? inferContextualSfx(cut, prevResolvedSfx, idx)
        : rawSfx;
    const activeLabel = recommendedSfxText || inferContextualSfx(cut, prevResolvedSfx, idx);
    prevResolvedSfx = activeLabel;

    const envelope = classifyAcousticEnvelope(activeLabel, cut);
    const controlPoints = buildCutControlPoints(cut, balloonCollisionRisk);
    const solved = solveBezierGlyphPlacements(activeLabel, controlPoints, envelope);

    plans.push({
      cutId: cut.id,
      cutNumber,
      currentSfxText: rawSfx,
      recommendedSfxText,
      envelope,
      silentImpact,
      monotonousRepeat,
      balloonCollisionRisk,
      controlPoints,
      arcLengthPx: solved.arcLengthPx,
      glyphs: solved.glyphs,
    });
  });

  const penalty =
    silentImpactCutNumbers.length * 14 +
    monotonousRepeatCutNumbers.length * 12 +
    balloonCollisionCutNumbers.length * 8;
  const sfxHarmonyScore = Math.max(0, Math.min(100, 100 - penalty));
  const needsSfxOrchestration =
    silentImpactCutNumbers.length > 0 ||
    monotonousRepeatCutNumbers.length > 0 ||
    balloonCollisionCutNumbers.length > 0;

  const summaryKo = needsSfxOrchestration
    ? `고긴장 무음 ${silentImpactCutNumbers.length}컷 · 의성어 중복 ${monotonousRepeatCutNumbers.length}컷 · 말풍선 간섭 ${balloonCollisionCutNumbers.length}컷`
    : `의성어 레터링 조화 ${sfxHarmonyScore}점 (${plans.filter((p) => p.currentSfxText.length > 0).length}컷 벡터 궤적 완료)`;

  return {
    plans,
    silentImpactCutNumbers,
    monotonousRepeatCutNumbers,
    balloonCollisionCutNumbers,
    sfxHarmonyScore,
    needsSfxOrchestration,
    summaryKo,
  };
}

export function orchestrateEpisodeSfxLettering(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly orchestratedCutCount: number;
  readonly beforeReport: SfxLetteringAuditReport;
  readonly afterReport: SfxLetteringAuditReport;
} {
  const beforeReport = auditEpisodeSfxLettering(doc);
  const planById = new Map(beforeReport.plans.map((p) => [p.cutId, p]));
  let orchestratedCutCount = 0;

  const nextCuts = doc.cuts.map((cut) => {
    const plan = planById.get(cut.id);
    if (!plan) return cut;
    const nextSfx =
      plan.silentImpact || plan.monotonousRepeat ? plan.recommendedSfxText : cut.sfxText;
    const nextEffect: PlotrEffectLineKind =
      cut.effectLine === "none" && cut.tensionScore >= 85 ? "focus" : cut.effectLine;
    const nextSide = plan.balloonCollisionRisk ? "left" : cut.cameraSide;

    if (
      nextSfx !== cut.sfxText ||
      nextEffect !== cut.effectLine ||
      nextSide !== cut.cameraSide
    ) {
      orchestratedCutCount += 1;
      return {
        ...cut,
        sfxText: nextSfx,
        effectLine: nextEffect,
        cameraSide: nextSide,
      };
    }
    return cut;
  });

  const nextDocument: PlotrDocumentState =
    orchestratedCutCount > 0 ? { ...doc, cuts: nextCuts } : doc;
  const afterReport = auditEpisodeSfxLettering(nextDocument);

  return {
    nextDocument,
    orchestratedCutCount,
    beforeReport,
    afterReport,
  };
}

export function exportEpisodeVectorSfxDecalSheetSvg(doc: PlotrDocumentState): string {
  const audit = auditEpisodeSfxLettering(doc);
  const activePlans = audit.plans.filter(
    (p) => (p.currentSfxText || p.recommendedSfxText).trim().length > 0,
  );
  const cols = 2;
  const cellW = 330;
  const cellH = 144;
  const rows = Math.max(1, Math.ceil(Math.max(1, activePlans.length) / cols));
  const width = cols * cellW + 36;
  const height = 64 + rows * cellH + 20;

  const cardsSvg = activePlans
    .map((plan, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const ox = 18 + col * cellW;
      const oy = 56 + row * cellH;
      const [x0, y0, x1, y1, x2, y2] = plan.controlPoints;
      const strokeAccent =
        plan.envelope === "decrescendo"
          ? "oklch(0.64 0.22 28)"
          : plan.envelope === "crescendo"
            ? "oklch(0.68 0.18 245)"
            : "oklch(0.66 0.17 155)";

      const glyphNodes = plan.glyphs
        .map(
          (g) =>
            `<text transform="translate(${g.x} ${g.y}) rotate(${g.angleDeg}) scale(${g.scale})" text-anchor="middle" dominant-baseline="central" font-size="24" font-weight="800" fill="${strokeAccent}" stroke="oklch(0.98 0.01 95)" stroke-width="4.2" paint-order="stroke fill">${escapeXml(g.char)}</text>`,
        )
        .join("");

      return `<g transform="translate(${ox} ${oy})" data-cut-number="${plan.cutNumber}">
  <rect width="${cellW - 12}" height="${cellH - 12}" rx="10" fill="oklch(0.19 0.02 255)" stroke="oklch(0.34 0.03 255)" stroke-width="1.2" />
  <text x="12" y="20" font-size="11" font-weight="700" fill="oklch(0.88 0.02 255)">#${plan.cutNumber}컷 · ${escapeXml(plan.envelope)} · 호 길이 ${plan.arcLengthPx}px</text>
  <path d="M ${x0} ${y0} Q ${x1} ${y1} ${x2} ${y2}" fill="none" stroke="oklch(0.45 0.06 250)" stroke-width="1.2" stroke-dasharray="4 3" />
  ${glyphNodes}
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-sfx-vector-lettering-svg">`,
    `  <rect width="${width}" height="${height}" fill="oklch(0.15 0.015 255)" />`,
    `  <text x="18" y="30" font-size="14" font-weight="800" fill="oklch(0.95 0.01 255)">${escapeXml(doc.title || "웹툰 회차")} · 베지어 음향 포락선 의성어 벡터 시트 (${activePlans.length}컷)</text>`,
    `  <text x="18" y="46" font-size="11" fill="oklch(0.74 0.03 255)">${escapeXml(audit.summaryKo)}</text>`,
    cardsSvg,
    `</svg>`,
  ].join("\n");
}
