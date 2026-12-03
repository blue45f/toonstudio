/**
 * 진행 줄(자리 하나당 한 줄)의 기록. 이 기기에만 저장한다:
 * `localStorage["toonstudio.plaza.progress.<partyId>.<slotId>"]`. 순서는 강제하지 않는다.
 */

import { useCallback, useState } from "react";

import type { ProgressStep } from "./plaza-types";
import type { KitDraft } from "./steps/plaza-starter-kit";

export const PROGRESS_STEPS: readonly ProgressStep[] = [1, 2, 3, 4, 5];

export interface BriefDraft {
  readonly termIds: readonly string[];
  readonly cutCount: number;
  readonly deadline: string;
  readonly note: string;
  readonly lang: string;
}

export interface PlazaProgressRecord {
  readonly done: readonly ProgressStep[];
  /** [고치기]나 머리를 눌러 연 단계. 없으면 끝나지 않은 첫 단계가 지금이다. */
  readonly focus: ProgressStep | null;
  /** 이 기기에 둔 시작 묶음 초안. */
  readonly kit: KitDraft | null;
  /** 묶음이 어디에 저장됐는지. local = 서버 저장 실패 · 이 기기에만. */
  readonly kitSaved: "server" | "local" | null;
  readonly brief: BriefDraft | null;
  readonly trialChecked: readonly string[];
  readonly checkPassed: boolean | null;
  readonly receiptSha: string | null;
}

export const EMPTY_PROGRESS: PlazaProgressRecord = Object.freeze({
  done: [],
  focus: null,
  kit: null,
  kitSaved: null,
  brief: null,
  trialChecked: [],
  checkPassed: null,
  receiptSha: null,
});

export function progressStorageKey(partyId: string, slotId: string): string {
  return `toonstudio.plaza.progress.${partyId}.${slotId}`;
}

function isStep(value: unknown): value is ProgressStep {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function loadProgress(partyId: string, slotId: string): PlazaProgressRecord {
  let raw: string | null = null;
  try {
    raw = globalThis.localStorage?.getItem(progressStorageKey(partyId, slotId)) ?? null;
  } catch {
    raw = null;
  }
  if (!raw) return EMPTY_PROGRESS;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY_PROGRESS;
  }
  if (!parsed || typeof parsed !== "object") return EMPTY_PROGRESS;
  const value = parsed as Partial<PlazaProgressRecord>;
  return {
    ...EMPTY_PROGRESS,
    ...value,
    done: Array.isArray(value.done) ? value.done.filter(isStep) : [],
    focus: isStep(value.focus) ? value.focus : null,
    trialChecked: Array.isArray(value.trialChecked) ? value.trialChecked.filter((id): id is string => typeof id === "string") : [],
  };
}

export function saveProgress(partyId: string, slotId: string, record: PlazaProgressRecord): void {
  try {
    globalThis.localStorage?.setItem(progressStorageKey(partyId, slotId), JSON.stringify(record));
  } catch {
    // 사파리 비공개 창 등 저장소가 막힌 곳에서는 이번 화면에서만 기억한다.
  }
}

/** 지금 단계: 연 단계가 있으면 그것, 없으면 끝나지 않은 첫 단계. 다 끝났으면 null. */
export function currentProgressStep(record: PlazaProgressRecord): ProgressStep | null {
  if (record.focus !== null) return record.focus;
  return PROGRESS_STEPS.find((step) => !record.done.includes(step)) ?? null;
}

export interface PlazaProgressApi {
  readonly record: PlazaProgressRecord;
  readonly update: (patch: Partial<PlazaProgressRecord>) => void;
  readonly complete: (step: ProgressStep, patch?: Partial<PlazaProgressRecord>) => void;
  readonly reopen: (step: ProgressStep) => void;
  /** 끝나지 않았지만 결과를 남긴 단계(보류 등) — 지금 단계로 둔다. */
  readonly keepOpen: (step: ProgressStep, patch?: Partial<PlazaProgressRecord>) => void;
}

export function usePlazaProgress(partyId: string, slotId: string): PlazaProgressApi {
  const key = progressStorageKey(partyId, slotId);
  const [state, setState] = useState(() => ({ key, record: loadProgress(partyId, slotId) }));
  let current = state;
  if (state.key !== key) {
    current = { key, record: loadProgress(partyId, slotId) };
    setState(current);
  }

  const write = useCallback(
    (next: (prev: PlazaProgressRecord) => PlazaProgressRecord) => {
      setState((prev) => {
        const record = next(prev.record);
        saveProgress(partyId, slotId, record);
        return { key: prev.key, record };
      });
    },
    [partyId, slotId],
  );

  const update = useCallback((patch: Partial<PlazaProgressRecord>) => write((prev) => ({ ...prev, ...patch })), [write]);
  const complete = useCallback(
    (step: ProgressStep, patch?: Partial<PlazaProgressRecord>) =>
      write((prev) => ({ ...prev, ...patch, done: prev.done.includes(step) ? prev.done : [...prev.done, step], focus: null })),
    [write],
  );
  const reopen = useCallback((step: ProgressStep) => write((prev) => ({ ...prev, focus: step })), [write]);
  const keepOpen = useCallback(
    (step: ProgressStep, patch?: Partial<PlazaProgressRecord>) =>
      write((prev) => ({ ...prev, ...patch, done: prev.done.filter((item) => item !== step), focus: step })),
    [write],
  );

  return { record: current.record, update, complete, reopen, keepOpen };
}
