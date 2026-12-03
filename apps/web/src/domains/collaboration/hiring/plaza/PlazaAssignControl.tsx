/**
 * [자리에 넣기] 단추와 그 자리의 확인 줄. 서버의 넣기는 상대 동의 없이 바로 되고 되돌릴 수 없어서
 * 누르면 단추 자리가 "되돌릴 수 없어요 · [넣기] [취소]"로 바뀌고 초점은 [취소]로 간다.
 * 확인 [넣기] 뒤에만 onAssign 을 부른다. 조건이 안 되면 단추 대신 이유 한 줄.
 * 열린 확인 줄은 스토어 `assignConfirmFor` 하나로 관리한다(주 단추 판정이 같은 값을 본다).
 */

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { gateReasonCopyKey, usePlazaCopy, writeErrorCopyKey } from "./plaza-copy";
import { readPlazaWriteError } from "./plaza-people-model";
import { usePlazaStore } from "./plaza-store";
import type { InviteGate, PlazaPrimaryId, PlazaWriteError } from "./plaza-types";

export interface PlazaAssignControlProps {
  readonly personId: string;
  readonly gate: InviteGate;
  /** 넣을 자리. gate.ok 일 때만 있다. */
  readonly target: { readonly postId: string; readonly slotId: string } | null;
  readonly primaryId: PlazaPrimaryId | null;
  readonly onAssign: (personId: string) => Promise<void>;
}

const SLOW_AFTER_MS = 12_000;

const BTN =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 text-sm [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function PlazaAssignControl({ personId, gate, target, primaryId, onAssign }: PlazaAssignControlProps) {
  const { pc } = usePlazaCopy();
  const confirm = usePlazaStore((s) => s.assignConfirmFor);
  const openAssignConfirm = usePlazaStore((s) => s.openAssignConfirm);
  const closeAssignConfirm = usePlazaStore((s) => s.closeAssignConfirm);
  const [phase, setPhase] = useState<"idle" | "sending" | "slow">("idle");
  const [error, setError] = useState<PlazaWriteError | null>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  const open = confirm !== null && confirm.personId === personId && target !== null && confirm.slotId === target.slotId;

  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      openRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (phase !== "sending") return undefined;
    const timer = setTimeout(() => setPhase("slow"), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  if (!gate.ok || target === null) {
    return (
      <p data-plaza-assign-reason={gate.ok ? "no-slot" : gate.reason} className="text-xs text-fg-3 [word-break:keep-all]">
        {pc(gateReasonCopyKey(gate.ok ? "no-slot" : gate.reason))}
      </p>
    );
  }

  const cancel = () => {
    if (phase !== "idle") return;
    restoreFocus.current = true;
    setError(null);
    closeAssignConfirm();
  };

  const submit = async () => {
    if (phase !== "idle") return;
    setError(null);
    setPhase("sending");
    let failure: PlazaWriteError | null = null;
    try {
      await onAssign(personId);
    } catch (caught) {
      failure = readPlazaWriteError(caught);
    }
    setPhase("idle");
    if (failure) {
      setError(failure);
      return;
    }
    closeAssignConfirm();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      cancel();
    }
  };

  if (!open) {
    return (
      <button
        ref={openRef}
        type="button"
        data-plaza-assign-open=""
        onClick={() => {
          setError(null);
          openAssignConfirm({ personId, postId: target.postId, slotId: target.slotId });
        }}
        className={`${BTN} border border-line-strong text-fg hover:border-fg`}
      >
        {pc("card.assign")}
      </button>
    );
  }

  const filled = primaryId === "assign-confirm";
  const busy = phase !== "idle";
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- 확인 줄 안 단추에서 누른 Esc를 묶음이 받아 취소한다. 단추는 네이티브 포커스·활성화를 그대로 쓴다.
    <div role="group" aria-label={pc("card.assign")} data-plaza-assign-confirm="" onKeyDown={onKeyDown} className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="text-sm text-fg-2 [word-break:keep-all]">{pc("assign.confirm")}</span>
        <button
          type="button"
          data-plaza-primary={filled ? "true" : undefined}
          aria-disabled={busy || undefined}
          onClick={() => void submit()}
          className={`${BTN} ${filled ? "bg-accent text-on-accent" : "border border-line-strong text-fg"}`}
        >
          {phase === "slow" ? pc("assign.slow") : phase === "sending" ? pc("assign.sending") : error ? pc("act.retry") : pc("assign.yes")}
        </button>
        <button ref={cancelRef} type="button" aria-disabled={busy || undefined} onClick={cancel} className={`${BTN} border border-line text-fg-2 hover:text-fg`}>
          {pc("assign.no")}
        </button>
      </div>
      {error ? (
        <p role="alert" data-plaza-assign-error={error} className="text-xs text-bad [word-break:keep-all]">
          {pc("assign.fail")} · {pc(writeErrorCopyKey(error))}
        </p>
      ) : null}
    </div>
  );
}
