/**
 * 자이가르닉 효과(Zeigarnik Unresolved Open-Loop) 미해결 서사 의문 엔트로피 감사기 ·
 * 차화 결제/스와이프 견인 오픈루프 보존기 및 미해결 궁금증 곡선(`.openloops.svg`) 출력기.
 *
 * - 선할당 `Float64Array(n * 4)` `[openedQuestions, resolvedAnswers, activeOpenLoops, zeigarnikDrive]` 위에서
 *   회차 마지막 컷 직전에 모든 의문이 조기 종결되어 다음 화 열람 동기가 소멸하는 현상을 검출한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export interface CutOpenLoopPoint {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly openedCount: number;
  readonly resolvedCount: number;
  readonly activeOpenLoops: number;
  readonly zeigarnikDrivePct: number;
}

export interface ZeigarnikOpenLoopReport {
  readonly points: readonly CutOpenLoopPoint[];
  readonly peakOpenLoops: number;
  readonly endingActiveOpenLoops: number;
  readonly nextEpisodeSwipeImpulsePct: number;
  readonly prematureClosureDetected: boolean;
  readonly summaryKo: string;
}

const QUESTION_OPEN_RE =
  /[?？]|누구|왜|어째서|설마|정체|비밀|단서|의문|수상한|숨긴|진실은|미처\s*모른|열리지\s*않/gu;
const CLOSURE_RESOLVE_RE =
  /해결|안도|모든\s*것이\s*끝|진실을\s*알았|오해가\s*풀|평화가|마침내\s*성공|무사히/gu;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function countRe(text: string, re: RegExp): number {
  const m = text.match(re);
  return m ? m.length : 0;
}

export function analyzeZeigarnikBingeOpenLoops(
  doc: PlotrDocumentState,
): ZeigarnikOpenLoopReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = cuts.length;
  if (n === 0) {
    return {
      points: [],
      peakOpenLoops: 0,
      endingActiveOpenLoops: 0,
      nextEpisodeSwipeImpulsePct: 0,
      prematureClosureDetected: false,
      summaryKo: "자이가르닉 오픈루프 분석 대상 컷이 없어요.",
    };
  }

  // 선할당 Float64Array: [opened, resolved, activeStack, drivePct]
  const buf = new Float64Array(n * 4);
  let activeLoops = 0;
  let peakOpenLoops = 0;

  for (let i = 0; i < n; i += 1) {
    const cut = cuts[i]!;
    const dlgText = cut.dialogues.map((d) => d.text).join(" ");
    const combined = `${cut.actionSummary} ${cut.compositionBrief} ${dlgText} ${cut.foreshadowTag ?? ""}`;

    const opened =
      countRe(combined, QUESTION_OPEN_RE) + (cut.foreshadowTag?.trim() ? 1 : 0);
    const resolved = countRe(combined, CLOSURE_RESOLVE_RE);

    activeLoops = Math.max(0, activeLoops + opened - resolved);
    if (activeLoops > peakOpenLoops) peakOpenLoops = activeLoops;

    const endWeight = i === n - 1 ? 1.25 : 1;
    const drivePct = Math.max(
      12,
      Math.min(99, Math.round((28 + activeLoops * 18 + cut.tensionScore * 0.35) * endWeight)),
    );

    const base = i * 4;
    buf[base] = opened;
    buf[base + 1] = resolved;
    buf[base + 2] = activeLoops;
    buf[base + 3] = drivePct;
  }

  const points: CutOpenLoopPoint[] = [];
  for (let i = 0; i < n; i += 1) {
    const base = i * 4;
    points.push({
      cutId: cuts[i]!.id,
      cutNumber: i + 1,
      openedCount: buf[base] ?? 0,
      resolvedCount: buf[base + 1] ?? 0,
      activeOpenLoops: buf[base + 2] ?? 0,
      zeigarnikDrivePct: buf[base + 3] ?? 0,
    });
  }

  const endingActiveOpenLoops = buf[(n - 1) * 4 + 2] ?? 0;
  const nextEpisodeSwipeImpulsePct = buf[(n - 1) * 4 + 3] ?? 0;
  const prematureClosureDetected = endingActiveOpenLoops < 1;

  const summaryKo = prematureClosureDetected
    ? `엔딩 미해결 궁금증 0건 (조기 종결 주의 · 차화 스와이프 ${nextEpisodeSwipeImpulsePct}%)`
    : `엔딩 미해결 오픈루프 ${endingActiveOpenLoops}개 유지 · 차화 스와이프 견인 ${nextEpisodeSwipeImpulsePct}%`;

  return {
    points,
    peakOpenLoops,
    endingActiveOpenLoops,
    nextEpisodeSwipeImpulsePct,
    prematureClosureDetected,
    summaryKo,
  };
}

/**
 * 대사 원문은 100% 보존한 채, 마지막 컷에 미해결 시각 미스터리 단서와 복선 태그를 심어 차화 열람 충동을 확보한다.
 */
export function anchorEndingZeigarnikMysteryLoop(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly afterReport: ZeigarnikOpenLoopReport;
} {
  if (doc.cuts.length === 0) {
    return {
      nextDocument: doc,
      afterReport: analyzeZeigarnikBingeOpenLoops(doc),
    };
  }

  const sorted = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const lastId = sorted[sorted.length - 1]!.id;

  const nextCuts = doc.cuts.map((cut) => {
    if (cut.id !== lastId) return cut;
    const mysteryCue =
      "정체를 알 수 없는 봉인 단서와 숨긴 진실은 왜 열리지 않는가? 새로운 의문이 어둠 속에서 반짝인다?";
    const cleanedBase = cut.actionSummary
      .replace(CLOSURE_RESOLVE_RE, "잠시 숨을 고른")
      .trim();
    const nextAction = cleanedBase.includes("숨긴 진실은 왜")
      ? cleanedBase
      : `${cleanedBase} · ${mysteryCue}`;
    return {
      ...cut,
      actionSummary: nextAction,
      foreshadowTag: cut.foreshadowTag?.trim() || "차화-미해결-핵심단서",
      tensionScore: Math.max(cut.tensionScore, 88),
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    afterReport: analyzeZeigarnikBingeOpenLoops(nextDocument),
  };
}

export function exportZeigarnikOpenLoopChartSvg(
  title: string,
  report: ZeigarnikOpenLoopReport,
): string {
  const width = 540;
  const height = 216;
  const pts = report.points;
  const n = Math.max(1, pts.length);
  const stepX = n > 1 ? 450 / (n - 1) : 0;

  const polyPoints = pts
    .map((p, idx) => {
      const x = Number((46 + idx * stepX).toFixed(1));
      const y = Number((176 - (p.zeigarnikDrivePct / 100) * 108).toFixed(1));
      return `${x},${y}`;
    })
    .join(" ");

  const dots = pts
    .map((p, idx) => {
      const x = Number((46 + idx * stepX).toFixed(1));
      const y = Number((176 - (p.zeigarnikDrivePct / 100) * 108).toFixed(1));
      return `<g>
  <circle cx="${x}" cy="${y}" r="4.5" fill="oklch(0.72 0.18 55)" />
  <text x="${x}" y="196" text-anchor="middle" font-size="9.5" fill="oklch(0.86 0.02 255)">#${p.cutNumber}(${p.activeOpenLoops})</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-zeigarnik-openloops-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "에피소드")} · 자이가르닉 미해결 궁금증(Open-Loop) &amp; 차화 스와이프 곡선</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <line x1="36" y1="176" x2="508" y2="176" stroke="oklch(0.32 0.02 255)" />`,
    pts.length >= 2
      ? `  <polyline points="${polyPoints}" fill="none" stroke="oklch(0.72 0.18 55)" stroke-width="2.4" />`
      : "",
    dots,
    `</svg>`,
  ].join("\n");
}
