import type {
  RedpenOverlayThreadState,
  RedpenStrokePoint,
} from "./studio-redpen-comment-overlay";

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

/**
 * 두 정규화 꼭짓점 `start`, `end`로 닫힌 사각형(5점 폴리라인) 빨간펜 좌표를 생성한다.
 * 영역 박스 주석처럼 특정 말풍선·손·배경 영역을 비파괴 지정할 때 쓴다.
 */
export function buildRedpenRectStrokePoints(
  start: RedpenStrokePoint,
  end: RedpenStrokePoint,
): readonly RedpenStrokePoint[] {
  const u1 = clampUnit(start.u);
  const v1 = clampUnit(start.v);
  const u2 = clampUnit(end.u);
  const v2 = clampUnit(end.v);
  const left = Math.min(u1, u2);
  const right = Math.max(u1, u2);
  const top = Math.min(v1, v2);
  const bottom = Math.max(v1, v2);
  return [
    { u: left, v: top },
    { u: right, v: top },
    { u: right, v: bottom },
    { u: left, v: bottom },
    { u: left, v: top },
  ];
}

/**
 * 중심점과 반지름(`radiusU`, `radiusV`)으로 닫힌 타원 빨간펜 좌표를 생성한다.
 */
export function buildRedpenEllipseStrokePoints(
  center: RedpenStrokePoint,
  radiusU: number,
  radiusV: number,
  segments: number = 24,
): readonly RedpenStrokePoint[] {
  const cu = clampUnit(center.u);
  const cv = clampUnit(center.v);
  const ru = clampFinite(Math.abs(radiusU), 0.005, 0.5, 0.08);
  const rv = clampFinite(Math.abs(radiusV), 0.005, 0.5, 0.08);
  const count = Math.max(8, Math.min(96, Math.floor(segments)));
  const points: RedpenStrokePoint[] = [];
  for (let i = 0; i <= count; i += 1) {
    const theta = (i / count) * Math.PI * 2;
    points.push({
      u: clampUnit(cu + Math.cos(theta) * ru),
      v: clampUnit(cv + Math.sin(theta) * rv),
    });
  }
  return points;
}

/**
 * 시선 흐름·구도 이동 지시를 위한 화살표 빨간펜 폴리라인(몸통 + 화살촉 날개) 좌표를 생성한다.
 */
export function buildRedpenArrowStrokePoints(
  from: RedpenStrokePoint,
  to: RedpenStrokePoint,
  headLength: number = 0.045,
): readonly RedpenStrokePoint[] {
  const u1 = clampUnit(from.u);
  const v1 = clampUnit(from.v);
  const u2 = clampUnit(to.u);
  const v2 = clampUnit(to.v);
  const du = u2 - u1;
  const dv = v2 - v1;
  const dist = Math.hypot(du, dv);
  if (dist < 1e-4) {
    return [{ u: u1, v: v1 }, { u: u2, v: v2 }];
  }
  const len = Math.min(clampFinite(headLength, 0.01, 0.25, 0.045), dist * 0.6);
  const angle = Math.atan2(dv, du);
  const spread = Math.PI / 6;
  const wingLeft: RedpenStrokePoint = {
    u: clampUnit(u2 - len * Math.cos(angle - spread)),
    v: clampUnit(v2 - len * Math.sin(angle - spread)),
  };
  const wingRight: RedpenStrokePoint = {
    u: clampUnit(u2 - len * Math.cos(angle + spread)),
    v: clampUnit(v2 - len * Math.sin(angle + spread)),
  };
  return [
    { u: u1, v: v1 },
    { u: u2, v: v2 },
    wingLeft,
    { u: u2, v: v2 },
    wingRight,
  ];
}

/**
 * 빨간펜 오버레이 스레드의 위치·획수·해결 상태·감사 이력을 마크다운 요약으로 직렬화한다.
 */
export function formatRedpenOverlayAuditMarkdown(
  state: RedpenOverlayThreadState,
  threadSummary?: string,
): string {
  const uPct = Math.round(clampUnit(state.anchor.u) * 100);
  const vPct = Math.round(clampUnit(state.anchor.v) * 100);
  const statusTag = state.resolved ? "[x] 해결됨" : "[ ] 미해결";
  const header = `### 빨간펜 검수 스레드 (${state.anchor.cutId} · ${uPct}%, ${vPct}%)`;
  const lines: string[] = [
    header,
    `- 상태: ${statusTag} · 활성 획수 ${state.strokes.length}획 · 리비전 r${state.revision}`,
  ];
  if (threadSummary?.trim()) {
    lines.push(`- 요약: ${threadSummary.trim()}`);
  }
  if (state.auditLog.length > 0) {
    lines.push("- 감사 이력:");
    for (const entry of state.auditLog) {
      const iso = Number.isFinite(entry.timestamp)
        ? new Date(entry.timestamp).toISOString().replace("T", " ").slice(0, 16)
        : "";
      const noteSuffix = entry.note ? ` — ${entry.note}` : "";
      lines.push(`  - [${entry.action}] ${entry.actorName} (${iso}, r${entry.revision})${noteSuffix}`);
    }
  }
  return lines.join("\n");
}
