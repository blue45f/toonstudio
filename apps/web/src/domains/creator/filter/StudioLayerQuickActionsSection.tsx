/**
 * 레이어 퀵 액션 13종 — 선택한 그림 레이어를 기기 안에서 실제로 바꾼다(REA 16회차).
 *
 * - 배경 제거: 온디바이스 피사체 모델(U²-Net-p) 결과로 레이어 마스크(maskSrc)만 쓴다. 원본 픽셀은 그대로다.
 * - 배경 흐림·나머지 11종: 레이어 원본(src) 픽셀을 제자리에서 바꾼다.
 * - 쓰기는 host.onPatch 한 번(= patchEl → commit 한 번 → 실행 취소 기록 한 건)이다.
 *
 * 정직성 규약: "적용됨"은 실행기가 실제로 바뀐 픽셀을 셌고, patch가 거절되지 않았고, 다시 그려진 레이어의 src(또는
 * maskSrc)가 결과와 같다는 것을 확인한 뒤에만 보인다. 확인하지 못하면 그렇다고 말한다. 처리하는 동안 레이어가
 * 바뀌었으면 결과를 쓰지 않는다. 상태 영역(role="status")은 항상 그려 두고 글만 바꾼다.
 */
import { useEffect, useId, useRef, useState } from "react";

import { createStudioQuickActionBrowserDeps } from "./studio-layer-quick-action-browser";
import {
  quickActionDisabledReason,
  resolveStudioQuickActionGate,
  type StudioQuickActionDisabledReason,
  type StudioQuickActionGateInput,
} from "./studio-layer-quick-action-gate";
import {
  formatQuickActionPercent,
  STUDIO_LAYER_QUICK_ACTION_CATEGORIES,
  type StudioLayerQuickActionId,
} from "./studio-layer-quick-action-kernels";
import {
  isStudioQuickActionAbortError,
  runStudioLayerQuickAction,
  StudioQuickActionError,
  type StudioQuickActionOutcome,
  type StudioQuickActionRunnerDeps,
} from "./studio-layer-quick-action-runner";
import {
  QUICK_ACTION_CATEGORY_COPY,
  QUICK_ACTION_DISABLED_COPY,
  QUICK_ACTION_ERROR_COPY,
  QUICK_ACTION_HINT_COPY,
  QUICK_ACTION_LABEL_COPY,
  QUICK_ACTION_PHASE_COPY,
  QUICK_ACTION_RESULT_COPY,
  QUICK_ACTION_UI_COPY,
  QUICK_ACTION_UNCHANGED_COPY,
  type StudioQuickActionCopy,
} from "./studio-layer-quick-actions-copy";
import "./studio-photo-filter-actions-i18n";

import type { El } from "../studio-element-model";
import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";

export interface StudioLayerQuickActionContext {
  /** 보호된 원본을 읽을 수 있게 푼 주소(같은 자연 해상도). */
  readonly readableImageSrc?: string | null;
  /** 작업 자산·연결된 3D 원본처럼 src 교체가 막힌 이유. */
  readonly protectedSourceReason?: string | null;
  /** 마스터 편집 중이면 patch가 실행 취소 기록 없이 들어가므로 끈다. */
  readonly masterEditMode?: boolean;
}

export interface StudioLayerQuickActionHost extends StudioLayerQuickActionContext {
  readonly selected: El;
  /** patchEl과 같은 계약: false면 거절, 그 밖에는 반영 여부를 다시 그려진 selected로 확인한다. */
  readonly onPatch: (patch: Partial<El>) => boolean | void;
}

export interface StudioLayerQuickActionsSectionProps {
  readonly host?: StudioLayerQuickActionHost | null;
  /** 시험용 주입. 없으면 브라우저 기본 구현(캔버스·온디바이스 모델)을 쓴다. */
  readonly deps?: StudioQuickActionRunnerDeps;
  /** patch 뒤 레이어 반영을 기다리는 시간(ms). */
  readonly confirmTimeoutMs?: number;
}

interface StatusMessage {
  readonly copy: StudioQuickActionCopy;
  readonly actionId: StudioLayerQuickActionId;
  readonly vars?: Readonly<Record<string, string>>;
}

type Expectation = { readonly kind: "pixels"; readonly src: string } | { readonly kind: "mask"; readonly maskSrc: string };

interface Confirmation {
  readonly actionId: StudioLayerQuickActionId;
  readonly targetId: string;
  readonly expect: Expectation;
  readonly applied: StatusMessage;
}

interface LayerSnapshot {
  readonly id: string;
  readonly src: string;
  readonly maskSrc: string | null;
  readonly maskEnabled: boolean;
}

let browserDeps: StudioQuickActionRunnerDeps | null = null;
function defaultDeps(): StudioQuickActionRunnerDeps {
  browserDeps ??= createStudioQuickActionBrowserDeps();
  return browserDeps;
}

function gateInput(host: StudioLayerQuickActionHost | null | undefined): StudioQuickActionGateInput {
  return {
    selected: host?.selected ?? null,
    readableImageSrc: host?.readableImageSrc,
    protectedSourceReason: host?.protectedSourceReason,
    masterEditMode: host?.masterEditMode,
  };
}

function snapshotOf(selected: El): LayerSnapshot {
  const image = selected.type === "image" ? selected : null;
  return {
    id: selected.id,
    src: image?.src ?? "",
    maskSrc: selected.maskSrc ?? null,
    maskEnabled: selected.maskEnabled !== false,
  };
}

function sameSnapshot(a: LayerSnapshot, b: LayerSnapshot): boolean {
  return a.id === b.id && a.src === b.src && a.maskSrc === b.maskSrc && a.maskEnabled === b.maskEnabled;
}

function reflects(selected: El | undefined, confirmation: Confirmation): boolean {
  if (!selected || selected.id !== confirmation.targetId) return false;
  const { expect } = confirmation;
  if (expect.kind === "pixels") return selected.type === "image" && selected.src === expect.src;
  return selected.maskSrc === expect.maskSrc && selected.maskEnabled !== false;
}

function appliedMessage(
  actionId: StudioLayerQuickActionId,
  outcome: Exclude<StudioQuickActionOutcome, { kind: "unchanged" }>,
): StatusMessage {
  if (outcome.kind === "pixels") {
    return {
      copy: QUICK_ACTION_RESULT_COPY.appliedPixels,
      actionId,
      vars: {
        percent: formatQuickActionPercent(outcome.changedPixels, outcome.visiblePixels),
        count: outcome.changedPixels.toLocaleString("en-US"),
      },
    };
  }
  return {
    copy: outcome.combinedWithExistingMask ? QUICK_ACTION_RESULT_COPY.appliedMaskCombined : QUICK_ACTION_RESULT_COPY.appliedMask,
    actionId,
    vars: {
      percent: formatQuickActionPercent(outcome.hiddenPixels, outcome.visiblePixels),
      count: outcome.hiddenPixels.toLocaleString("en-US"),
    },
  };
}

export function StudioLayerQuickActionsSection({
  host,
  deps,
  confirmTimeoutMs = 3000,
}: StudioLayerQuickActionsSectionProps): ReactElement {
  const t = useT();
  const headingId = useId();
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [running, setRunning] = useState<StudioLayerQuickActionId | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const hostRef = useRef(host);
  const selected = host?.selected;

  useEffect(() => {
    hostRef.current = host;
  });

  // 화면이 사라지면 진행 중인 처리를 멈춘다(결과는 쓰지 않는다).
  useEffect(() => () => controllerRef.current?.abort(), []);

  // patch 뒤 다시 그려진 레이어가 결과를 담고 있을 때만 "적용됨"으로 바꾼다.
  useEffect(() => {
    if (!confirmation) return undefined;
    if (reflects(selected, confirmation)) {
      setStatus(confirmation.applied);
      setConfirmation(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      setStatus({ copy: QUICK_ACTION_RESULT_COPY.unconfirmed, actionId: confirmation.actionId });
      setConfirmation(null);
    }, confirmTimeoutMs);
    return () => clearTimeout(timer);
  }, [confirmation, selected, confirmTimeoutMs]);

  const gate = resolveStudioQuickActionGate(gateInput(host));
  const busy = running !== null || confirmation !== null;
  const cancelId = `${headingId}-cancel`;
  const actionButtonId = (actionId: StudioLayerQuickActionId) => `${headingId}-action-${actionId}`;

  // 취소 버튼은 처리가 끝나면 사라진다. 그 버튼에 있던 초점을 누른 동작 버튼으로 먼저 돌려 키보드 자리를 지킨다.
  const returnFocusFromCancel = (actionId: StudioLayerQuickActionId) => {
    if (typeof document === "undefined" || document.activeElement?.id !== cancelId) return;
    document.getElementById(actionButtonId(actionId))?.focus();
  };

  const start = (actionId: StudioLayerQuickActionId) => {
    if (!host || busy || controllerRef.current) return;
    const startGate = resolveStudioQuickActionGate(gateInput(host));
    if (quickActionDisabledReason(startGate, actionId) || !startGate.readSrc) return;
    const before = snapshotOf(host.selected);
    const controller = new AbortController();
    controllerRef.current = controller;
    setRunning(actionId);
    setStatus({ copy: QUICK_ACTION_PHASE_COPY.reading, actionId });

    const finish = (outcome: StudioQuickActionOutcome) => {
      if (controller.signal.aborted) return;
      returnFocusFromCancel(actionId);
      setRunning(null);
      if (outcome.kind === "unchanged") {
        setStatus({ copy: QUICK_ACTION_UNCHANGED_COPY[outcome.reason], actionId });
        return;
      }
      const latest = hostRef.current;
      const latestGate = resolveStudioQuickActionGate(gateInput(latest));
      if (!latest || quickActionDisabledReason(latestGate, actionId) || !sameSnapshot(before, snapshotOf(latest.selected))) {
        setStatus({ copy: QUICK_ACTION_RESULT_COPY.stale, actionId });
        return;
      }
      const patch: Partial<El> = outcome.kind === "pixels" ? { src: outcome.src } : { maskSrc: outcome.maskSrc, maskEnabled: true };
      // 쓰기 뒤에는 던질 수 있는 일이 없게, 확인할 값과 적용 문구를 patch 전에 만들어 둔다.
      const expect: Expectation = outcome.kind === "pixels" ? { kind: "pixels", src: outcome.src } : { kind: "mask", maskSrc: outcome.maskSrc };
      const applied = appliedMessage(actionId, outcome);
      let accepted: boolean | void;
      try {
        accepted = latest.onPatch(patch);
      } catch {
        // 쓰기 도중 예외면 레이어에 들어갔는지 알 수 없으니 그대로 말한다.
        setStatus({ copy: QUICK_ACTION_RESULT_COPY.unconfirmed, actionId });
        return;
      }
      if (accepted === false) {
        setStatus({ copy: QUICK_ACTION_RESULT_COPY.rejected, actionId });
        return;
      }
      setStatus({ copy: QUICK_ACTION_PHASE_COPY.confirming, actionId });
      setConfirmation({ actionId, targetId: before.id, expect, applied });
    };

    const fail = (error: unknown) => {
      if (controller.signal.aborted) return;
      returnFocusFromCancel(actionId);
      setRunning(null);
      if (isStudioQuickActionAbortError(error)) {
        setStatus({ copy: QUICK_ACTION_RESULT_COPY.cancelled, actionId });
        return;
      }
      const code = error instanceof StudioQuickActionError ? error.code : "unknown";
      setStatus({ copy: QUICK_ACTION_ERROR_COPY[code], actionId });
    };

    void runStudioLayerQuickAction(
      {
        actionId,
        src: startGate.readSrc,
        existingMaskSrc: actionId === "remove_background" ? startGate.existingMaskSrc : null,
        signal: controller.signal,
        onPhase: (phase) => {
          if (!controller.signal.aborted) setStatus({ copy: QUICK_ACTION_PHASE_COPY[phase], actionId });
        },
      },
      deps ?? defaultDeps(),
    )
      .then(finish)
      .catch(fail)
      .finally(() => {
        if (controllerRef.current === controller) controllerRef.current = null;
      });
  };

  const cancel = () => {
    const controller = controllerRef.current;
    if (!controller || running === null) return;
    controller.abort();
    controllerRef.current = null;
    returnFocusFromCancel(running);
    setStatus({ copy: QUICK_ACTION_RESULT_COPY.cancelled, actionId: running });
    setRunning(null);
  };

  const label = (actionId: StudioLayerQuickActionId) => t(QUICK_ACTION_LABEL_COPY[actionId][0], QUICK_ACTION_LABEL_COPY[actionId][1]);
  const statusText = status ? t(status.copy[0], { action: label(status.actionId), ...status.vars }, status.copy[1]) : "";
  const notes: StudioQuickActionDisabledReason[] = [];
  for (const reason of gate.common ? [gate.common] : [gate.pixel, gate.remove]) {
    if (reason && !notes.includes(reason)) notes.push(reason);
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2.5 [word-break:keep-all]">
      <div className="space-y-1">
        <h4 id={headingId} className="text-sm font-semibold text-fg">
          {t(QUICK_ACTION_UI_COPY.title[0], QUICK_ACTION_UI_COPY.title[1])}
        </h4>
        <p className="text-xs leading-relaxed text-fg-2">{t(QUICK_ACTION_UI_COPY.intro[0], QUICK_ACTION_UI_COPY.intro[1])}</p>
        <p className="text-xs leading-relaxed text-fg-3">{t(QUICK_ACTION_UI_COPY.modelNote[0], QUICK_ACTION_UI_COPY.modelNote[1])}</p>
        {notes.map((reason) => (
          <p key={reason} className="rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs leading-relaxed text-fg-2">
            {t(QUICK_ACTION_DISABLED_COPY[reason][0], QUICK_ACTION_DISABLED_COPY[reason][1])}
          </p>
        ))}
      </div>

      {STUDIO_LAYER_QUICK_ACTION_CATEGORIES.map((category) => {
        const groupId = `${headingId}-${category.id}`;
        return (
          <div key={category.id} role="group" aria-labelledby={groupId} className="flex flex-col gap-1.5">
            <p id={groupId} className="text-xs font-semibold text-fg-2">
              {t(QUICK_ACTION_CATEGORY_COPY[category.id][0], QUICK_ACTION_CATEGORY_COPY[category.id][1])}
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {category.actions.map((actionId) => {
                const hintId = `${groupId}-${actionId}`;
                const blocked = quickActionDisabledReason(gate, actionId) !== null;
                // 처리 중에는 disabled 대신 aria-disabled로 막는다. 누른 버튼이 초점을 잃지 않는다(start가 다시 누름을 무시).
                return (
                  <button
                    key={actionId}
                    id={actionButtonId(actionId)}
                    type="button"
                    disabled={blocked}
                    aria-disabled={busy || undefined}
                    aria-describedby={hintId}
                    onClick={() => start(actionId)}
                    className="flex min-h-11 flex-col items-start gap-0.5 rounded-md border border-line bg-card px-3 py-2 text-left text-xs text-fg hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
                  >
                    <span className="font-medium">{label(actionId)}</span>
                    <span id={hintId} className="text-xs leading-snug text-fg-3">
                      {t(QUICK_ACTION_HINT_COPY[actionId][0], QUICK_ACTION_HINT_COPY[actionId][1])}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-2">
        <p role="status" aria-live="polite" aria-atomic="true" className="min-h-5 flex-1 text-xs leading-relaxed text-fg-2">
          {statusText}
        </p>
        {running !== null ? (
          <button
            id={cancelId}
            type="button"
            onClick={cancel}
            className="min-h-11 rounded-md border border-line bg-card px-3 py-1.5 text-xs text-fg hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {t(QUICK_ACTION_UI_COPY.cancel[0], QUICK_ACTION_UI_COPY.cancel[1])}
          </button>
        ) : null}
      </div>
    </section>
  );
}
