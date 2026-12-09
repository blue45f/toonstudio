/**
 * 그림 레이어 AI 지우기·채우기·넓히기의 세션 상태(모듈 범위, 문서에 저장하지 않음, REA 8회차).
 *
 * - AI 요청은 대화 상자 수명에 묶지 않는다. 대상 키별 항목(진행 중·결과 준비·실패)을 최대 3개 두고, 넘치면 오래된 끝난
 *   항목부터 버린다. 결과가 왔을 때 같은 대상의 대화 상자가 열려 있으면 자동 반영 표시(autoApply)를 붙이고, 아니면 다음에
 *   열 때 [이 레이어에 적용]·[새 레이어로 넣기]·[버리기]를 보인다. 하루 무료 장수가 적어 결과를 버리지 않는다. 그래서
 *   같은 대상에 반영하지 않은 결과가 있으면 새 요청을 열지 않는다(먼저 적용하거나 버린다).
 * - 서버가 사용자당 동시 1건만 받으므로 진행 중 항목은 하나뿐이다.
 * - 권리 확인은 이번 세션 동안만 기억하고, 원본 백업은 기본으로 켠다.
 * useSyncExternalStore용 subscribe/getSnapshot을 준다.
 */
import type { El } from "../studio-element-model";
import type { StudioFreeExtendPadding } from "./studio-ai-free-image-extend";
import type { StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";
import type { StudioFreeLayerNaturalSize } from "./studio-free-image-layer-edit-plan";
import type { StudioFreeLayerEditMode } from "./studio-free-image-layer-edit-request";

/** 요청할 때의 대상과 계획. 결과를 반영하기 직전에 지금 문서와 다시 맞춰 본다. */
export interface StudioFreeLayerEditRequestRecord {
  readonly targetKey: string;
  readonly elementId: string;
  readonly expectedSrc: string;
  /** 요청할 때의 요소 사본(결과를 새 레이어로 넣을 때 쓴다). */
  readonly element: Extract<El, { type: "image" }>;
  readonly mode: StudioFreeLayerEditMode;
  /** 넓히기의 자연 px 여백과 요청 때 자연 크기(프레임은 반영할 때 지금 요소로 다시 계산한다). */
  readonly expand?: {
    readonly padding: StudioFreeExtendPadding;
    readonly natural: StudioFreeLayerNaturalSize;
  };
}

export interface StudioFreeLayerEditEntry {
  readonly id: number;
  readonly status: "running" | "ready" | "failed";
  readonly request: StudioFreeLayerEditRequestRecord;
  readonly result?: { readonly src: string; readonly provenance: StudioAiGeneratedAssetProvenance };
  readonly error?: string;
  /** 결과가 왔을 때 같은 대상의 대화 상자가 열려 있었다(그 대화 상자가 자동으로 반영한다). */
  readonly autoApply?: boolean;
  /** 결과를 만든 뒤 그림이 바뀌어 덮어쓰지 않았다. */
  readonly stale?: boolean;
}

export interface StudioFreeLayerEditSessionSnapshot {
  readonly entries: readonly StudioFreeLayerEditEntry[];
  readonly rightsConfirmed: boolean;
  readonly keepBackup: boolean;
}

const MAX_ENTRIES = 3;
const INITIAL: StudioFreeLayerEditSessionSnapshot = { entries: [], rightsConfirmed: false, keepBackup: true };

let snapshot = INITIAL;
let nextEntryId = 1;
const listeners = new Set<() => void>();
const controllers = new Map<number, AbortController>();
const openTargets = new Map<string, number>();

function update(next: Partial<StudioFreeLayerEditSessionSnapshot>): void {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener();
}

function replaceEntry(id: number, change: (entry: StudioFreeLayerEditEntry) => StudioFreeLayerEditEntry): void {
  if (!snapshot.entries.some((entry) => entry.id === id)) return;
  update({ entries: snapshot.entries.map((entry) => (entry.id === id ? change(entry) : entry)) });
}

export function subscribeStudioFreeLayerEditSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStudioFreeLayerEditSessionSnapshot(): StudioFreeLayerEditSessionSnapshot {
  return snapshot;
}

/** 진행 중인 AI 요청이 있는지(어느 대상이든). */
export function studioFreeLayerEditAiRunning(state: StudioFreeLayerEditSessionSnapshot = snapshot): boolean {
  return state.entries.some((entry) => entry.status === "running");
}

export function findStudioFreeLayerEditEntry(
  targetKey: string,
  state: StudioFreeLayerEditSessionSnapshot = snapshot,
): StudioFreeLayerEditEntry | undefined {
  return state.entries.find((entry) => entry.request.targetKey === targetKey);
}

/**
 * AI 요청 항목을 연다. 다른 AI 요청이 진행 중이거나 같은 대상에 반영하지 않은 결과가 있으면 null. 같은 대상의 이전 항목
 * (실패)은 이 항목으로 바꾼다.
 */
export function startStudioFreeLayerEditEntry(
  request: StudioFreeLayerEditRequestRecord,
): { readonly entry: StudioFreeLayerEditEntry; readonly signal: AbortSignal } | null {
  if (studioFreeLayerEditAiRunning()) return null;
  if (findStudioFreeLayerEditEntry(request.targetKey)?.status === "ready") return null;
  const controller = new AbortController();
  const entry: StudioFreeLayerEditEntry = { id: nextEntryId, status: "running", request };
  nextEntryId += 1;
  controllers.set(entry.id, controller);
  const kept = snapshot.entries.filter((candidate) => candidate.request.targetKey !== request.targetKey);
  while (kept.length >= MAX_ENTRIES) {
    const oldestDone = kept.findIndex((candidate) => candidate.status !== "running");
    if (oldestDone < 0) break;
    kept.splice(oldestDone, 1);
  }
  update({ entries: [...kept, entry] });
  return { entry, signal: controller.signal };
}

/** 결과나 오류를 적는다. 같은 대상의 대화 상자가 열려 있으면 자동 반영 표시를 붙인다. */
export function settleStudioFreeLayerEditEntry(
  id: number,
  outcome: { readonly result: NonNullable<StudioFreeLayerEditEntry["result"]> } | { readonly error: string },
): void {
  controllers.delete(id);
  replaceEntry(id, (entry) => ("result" in outcome
    ? { ...entry, status: "ready", result: outcome.result, autoApply: entry.request.mode !== "relight" && (openTargets.get(entry.request.targetKey) ?? 0) > 0 }
    : { ...entry, status: "failed", error: outcome.error }));
}

/** 자동 반영 표시를 한 번만 가져간다(두 대화 상자가 함께 반영하지 않게). */
export function claimStudioFreeLayerEditAutoApply(id: number): StudioFreeLayerEditEntry | null {
  const entry = snapshot.entries.find((candidate) => candidate.id === id);
  if (!entry?.autoApply || entry.status !== "ready") return null;
  replaceEntry(id, (current) => ({ ...current, autoApply: false }));
  return entry;
}

export function markStudioFreeLayerEditEntryStale(id: number): void {
  replaceEntry(id, (entry) => ({ ...entry, stale: true }));
}

export function removeStudioFreeLayerEditEntry(id: number): void {
  controllers.delete(id);
  if (!snapshot.entries.some((entry) => entry.id === id)) return;
  update({ entries: snapshot.entries.filter((entry) => entry.id !== id) });
}

/** 진행 중인 요청을 끊는다(제공자에 닿기 전에 끊긴 요청만 하루 장수에서 빠진다). */
export function cancelStudioFreeLayerEditEntry(id: number): void {
  controllers.get(id)?.abort();
}

/** 열린 대화 상자의 대상을 알린다. 돌려준 함수로 닫는다. */
export function registerStudioFreeLayerEditOpenTarget(targetKey: string): () => void {
  openTargets.set(targetKey, (openTargets.get(targetKey) ?? 0) + 1);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    const count = (openTargets.get(targetKey) ?? 1) - 1;
    if (count > 0) openTargets.set(targetKey, count);
    else openTargets.delete(targetKey);
  };
}

export function setStudioFreeLayerEditRightsConfirmed(rightsConfirmed: boolean): void {
  if (snapshot.rightsConfirmed !== rightsConfirmed) update({ rightsConfirmed });
}

export function setStudioFreeLayerEditKeepBackup(keepBackup: boolean): void {
  if (snapshot.keepBackup !== keepBackup) update({ keepBackup });
}

export function resetStudioFreeLayerEditSessionForTest(): void {
  for (const controller of controllers.values()) controller.abort();
  controllers.clear();
  openTargets.clear();
  nextEntryId = 1;
  update(INITIAL);
}
