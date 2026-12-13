"use no memo";
// 촬영 직전에도 동일한 호스트에서 교체된 배역과 컷을 다시 확인한다.
import { Download } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { resolveStageCast, type StageDialogueHost } from "./studio-stage-dialogue-pair";
import {
  matchesMarkedFraming, STAGE_FRAMING_EXPORT_HEIGHT,
  type StageFramingExportOutcome, type StageFramingExportPort,
} from "./studio-stage-framing-export";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StageFramingExportHost = StageDialogueHost & StageFramingExportPort & Pick<StudioBg3dSceneAssistantHost,
  "savedShots" | "isTransforming" | "isCapturing" | "isRestoringScene" | "isBatchRenderingShots" | "error"
  | "includeSharedCharactersInCapture" | "targetHasLinkedCharacters" | "sharedStageMutationKind" | "sharedStageUpdateBlockedReason">;

type Translate = (ko: string, en: string) => string;
function blockedReason(h: StageFramingExportHost, ids: readonly string[], bt: Translate) {
  if (h.framingExportIssue === "six-pass") {
    return bt("6패스 장면은 원고에 넣기를 이용해 주세요.", "Use Insert for six-pass scenes.");
  }
  if (h.framingExportIssue === "scope") {
    return bt("원고 연결을 준비하고 있어요.", "Waiting for the page connection.");
  }
  if (h.shotBatchBlockedReason) return h.shotBatchBlockedReason;
  const linked = h.sharedCharacters ?? [];
  const captured = new Set(h.sharedCharacterCaptureElementIds);
  const missingLink = h.targetHasLinkedCharacters && h.sharedStageMutationKind !== "unlink"
    && (!h.includeSharedCharactersInCapture || !linked.length);
  if (missingLink || (h.includeSharedCharactersInCapture && (h.sharedStageUpdateBlockedReason
    || captured.size !== linked.length || linked.some(actor => !captured.has(actor.elementId))))) {
    return bt("원고 인물 연결을 확인해 주세요.", "Check the linked characters on the page.");
  }
  const dialogue = h.savedShots?.flatMap(shot => shot.dialogue && ids.includes(shot.id) ? [shot.dialogue] : []);
  if (dialogue?.length) {
    const { actors } = resolveStageCast(h);
    const ready = new Set(actors.filter(actor => actor.status === "ready" && !actor.previewOnly).map(actor => actor.key));
    if (dialogue.some(({ actorKeys }) => actorKeys.some(key => !ready.has(key)))) {
      return bt("대화 컷의 두 인물을 다시 연결하거나 표시를 해제해 주세요.",
        "Reconnect both characters or unmark the dialogue shots.");
    }
  }
  return null;
}

export function StudioStageFramingExport({ h, ids, blocked }: {
  readonly h: StageFramingExportHost;
  readonly ids: readonly string[];
  readonly blocked: () => boolean;
}) {
  const bt = useBilingual("StudioStageFramingExport");
  const hintId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const running = useRef(false);
  const restoreFocus = useRef(false);
  const [status, setStatus] = useState<StageFramingExportOutcome | "pending" | null>(null);
  const pending = status === "pending";
  const busy = () => Boolean(blocked() || h.isTransforming || h.isCapturing || h.isRestoringScene || h.isBatchRenderingShots);
  const issue = pending ? null : blockedReason(h, ids, bt);
  const count = ids.length;

  useLayoutEffect(() => {
    if (!restoreFocus.current || pending) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
  }, [pending]);

  const download = async () => {
    if (running.current || busy() || !h.exportMarkedFramingAsZip) return;
    if (!matchesMarkedFraming(h.savedShots, ids) || blockedReason(h, ids, bt)) {
      setStatus("stale");
      return;
    }
    running.current = true;
    restoreFocus.current = document.activeElement === trigger.current;
    setStatus("pending");
    try {
      setStatus(await h.exportMarkedFramingAsZip(ids));
    } catch {
      setStatus("stopped");
    } finally {
      running.current = false;
    }
  };

  const linked = h.sharedCharacters?.length ?? 0;
  const cast = linked ? h.includeSharedCharactersInCapture
    ? bt(`원고 인물 ${linked}명 포함`, linked === 1 ? "1 linked character included" : `${linked} linked characters included`)
    : bt("원고 인물 제외", "Page characters excluded") : "";
  const size = bt(`세로 최대 ${STAGE_FRAMING_EXPORT_HEIGHT}px`, `Up to ${STAGE_FRAMING_EXPORT_HEIGHT}px high`);
  const hint = [bt("번호순으로 한 장씩", "One per numbered folder"), size, cast].filter(Boolean).join(" · ");
  const notice = status === "requested"
    ? bt(`PNG ${count}장이 든 ZIP 다운로드를 요청했어요.`, `Requested a ZIP download with ${count} PNG ${count === 1 ? "file" : "files"}.`)
    : status === "stale" ? bt("표시한 구도를 다시 확인해 주세요.", "Check the marked shots again.")
      : status === "stopped" && !h.error ? bt("저장을 마치지 못했어요. 다시 시도해 주세요.", "Export stopped. Please try again.") : null;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-1 [word-break:keep-all]">
      <button ref={trigger} type="button" data-testid="stage-framing-export" aria-describedby={hintId}
        className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1 text-xs font-semibold text-fg hover:bg-raised disabled:cursor-not-allowed disabled:text-fg-2", STUDIO_FOCUS_RING)}
        disabled={pending || busy() || Boolean(issue)} onClick={() => void download()}>
        <Download size={16} aria-hidden className="shrink-0" />
        {bt(`표시한 ${count}컷 PNG 저장 (ZIP)`, `Save ${count} marked ${count === 1 ? "shot" : "shots"} (PNG ZIP)`)}
      </button>
      <p id={hintId} className="text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere]" aria-live="polite">
        {issue ?? notice ?? hint}
      </p>
    </div>
  );
}
