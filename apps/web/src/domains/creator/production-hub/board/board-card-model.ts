/**
 * 칸반 카드가 보여 주는 "한눈에 읽는 정보"의 읽기 모델.
 *
 * 카드에는 라벨(공정·우선순위·회차), 마감 배지, 체크리스트 진행, 막힘 신호만 올린다.
 * 모두 작업 데이터에서 계산하며 새 상태를 만들지 않는다.
 */
import type { ProductionProjectAggregate, ProductionTask, ProductionTaskStatus } from "@toonstudio/contracts/production";

import type { BilingualLabel } from "../production-labels";
import type { ProductionTone } from "../production-tone";
import { formatProductionDay, formatProductionDday } from "../production-format";
import { getCurrentUiLocale, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { productionTaskDueInfo } from "../production-workboard-model";

export interface BoardChecklistProgress {
  readonly done: number;
  readonly total: number;
  readonly percent: number;
}

/** 작업 설명의 체크 항목 진행. 체크 항목이 없으면 null. */
export function boardChecklistProgress(task: Pick<ProductionTask, "briefBlocks">): BoardChecklistProgress | null {
  const items = (task.briefBlocks ?? []).filter((block) => block.kind === "checklist");
  if (items.length === 0) return null;
  const done = items.filter((block) => block.checked === true).length;
  return { done, total: items.length, percent: Math.round((done / items.length) * 100) };
}

export interface BoardDueBadge {
  readonly tone: ProductionTone;
  /** 현재 UI 로케일로 포맷한 배지 문구. 날짜 문자열을 번역 원본으로 등록하지 않는다. */
  readonly label: string;
  /** 색만으로 상태를 전하지 않도록 함께 쓰는 한 줄 설명(마감 날짜). */
  readonly title: string;
}

/**
 * 마감 배지. 날짜와 D-day 신호를 함께 보여 주고(병기), 지남·임박(≤2일)·그 외를 색으로 나눈다.
 * 신호 문구는 대시보드와 같은 formatProductionDday를 써서 표면마다 다르게 읽히지 않게 한다.
 * 마감이 없으면 null.
 */
export function boardDueBadge(task: ProductionTask, now: number): BoardDueBadge | null {
  const info = productionTaskDueInfo(task, now);
  if (info.state === "none" || !task.dueAt) return null;
  const date = new Date(task.dueAt);
  const locale = getCurrentUiLocale();
  const short = formatProductionDay(task.dueAt, "", locale);
  const title = date.toLocaleString(locale, { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  if (info.state === "closed" || info.state === "later") return { tone: "neutral", title, label: short };
  // 오늘인데 시각만 지난 경우(days=0인 지남)는 D-day 문법으로 구분이 안 돼 "오늘 지남"으로 따로 적는다.
  const signal =
    info.state === "overdue" && info.days === 0
      ? translateBilingualPair("ProductionBoardDueBadge", "오늘 지남", "Overdue today")
      : formatProductionDday(info.days, (ko, en) => translateBilingualPair("ProductionBoardDueBadge", ko, en));
  const tone: ProductionTone = info.state === "overdue" ? "danger" : info.days <= 2 ? "warning" : "neutral";
  return { tone, title, label: `${short} · ${signal}` };
}

export type BoardSignalId = "blocked" | "needs-input" | "input-pin" | "dependency" | "unassigned";

export interface BoardCardSignal {
  readonly id: BoardSignalId;
  readonly tone: ProductionTone;
  readonly label: BilingualLabel;
}

const BEFORE_START: ReadonlySet<ProductionTaskStatus> = new Set(["draft", "needs-input", "ready", "blocked", "paused"]);
const FINISHED: ReadonlySet<ProductionTaskStatus> = new Set(["approved", "done"]);
const CLOSED: ReadonlySet<ProductionTaskStatus> = new Set(["approved", "done", "cancelled", "out-of-scope"]);

/**
 * 카드가 "지금 막힌 이유"를 짧게 알리는 신호. 카드마다 최대 두 개만 올려 시선이 흩어지지 않게 한다.
 * `statusById`는 선행 작업이 끝났는지 확인하는 데 쓴다.
 */
export function boardCardSignals(
  task: ProductionTask,
  statusById: ReadonlyMap<string, ProductionTaskStatus>,
): readonly BoardCardSignal[] {
  if (CLOSED.has(task.status)) return [];
  const signals: BoardCardSignal[] = [];
  if (task.status === "blocked") signals.push({ id: "blocked", tone: "danger", label: { ko: "막힘", en: "Blocked" } });
  if (task.status === "needs-input")
    signals.push({ id: "needs-input", tone: "warning", label: { ko: "입력 필요", en: "Needs input" } });
  if (BEFORE_START.has(task.status)) {
    const waiting = task.dependencyTaskIds.filter((id) => {
      const status = statusById.get(id);
      return status !== undefined && !FINISHED.has(status);
    }).length;
    if (waiting > 0)
      signals.push({ id: "dependency", tone: "warning", label: { ko: "선행 {v0}개 대기", en: "Waiting on {v0}", values: { v0: waiting } } });
    if (task.inputRevisionRefs.length === 0)
      signals.push({ id: "input-pin", tone: "warning", label: { ko: "입력 버전 고정 필요", en: "Pin input version" } });
  }
  if (task.assignmentIds.length === 0)
    signals.push({ id: "unassigned", tone: "warning", label: { ko: "담당 없음", en: "No owner" } });
  return signals.slice(0, 2);
}

/** 카드 신호 계산에 쓰는 작업 id → 상태 표. 한 번 만들어 모든 카드가 나눠 쓴다. */
export function boardStatusById(aggregate: Pick<ProductionProjectAggregate, "tasks">): ReadonlyMap<string, ProductionTaskStatus> {
  return new Map(aggregate.tasks.map((task) => [task.id, task.status]));
}

export interface HighlightSegment {
  readonly text: string;
  readonly match: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/** 검색어와 겹치는 글자 구간. 검색어가 없으면 한 덩어리다. 카드 제목에서 찾은 이유를 보여 주는 용도다. */
export function highlightSegments(text: string, query: string): readonly HighlightSegment[] {
  const terms = [...new Set(query.normalize("NFKC").trim().split(/\s+/u).filter(Boolean))].slice(0, 8);
  if (terms.length === 0 || text.length === 0) return [{ text, match: false }];
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "giu");
  const segments: HighlightSegment[] = [];
  let last = 0;
  for (const found of text.matchAll(pattern)) {
    const start = found.index;
    if (found[0].length === 0) continue;
    if (start > last) segments.push({ text: text.slice(last, start), match: false });
    segments.push({ text: found[0], match: true });
    last = start + found[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), match: false });
  return segments.length ? segments : [{ text, match: false }];
}
