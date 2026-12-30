"use no memo";
// 촬영 직전에도 동일한 호스트에서 교체된 배역과 컷을 다시 확인한다.
import { Download } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { createFramingCastCheck, type StageDialogueHost } from "./studio-stage-dialogue-pair";
import {
  matchesMarkedFraming, STAGE_FRAMING_EXPORT_HEIGHT,
  type StageFramingExportOutcome, type StageFramingExportPort,
} from "./studio-stage-framing-export";
import { StageOutputScopeNotice, type StageOutputHost } from "./StudioStageOutputScopeNotice";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StageFramingExportHost = StageDialogueHost & StageFramingExportPort & StageOutputHost & Pick<StudioBg3dSceneAssistantHost,
  "savedShots" | "isTransforming" | "isCapturing" | "isRestoringScene" | "error"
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
  const canPhotograph = createFramingCastCheck(h);
  if (h.savedShots?.some(shot => shot.acting && ids.includes(shot.id) && !canPhotograph(shot))) {
    return bt("표정과 시선을 저장한 두 배역의 원본과 표시·잠금 상태를 확인하거나 해당 구도의 표시를 해제하세요.",
      "Check the two original characters, visibility and locks, or unmark the framing with saved expressions and gaze.");
  }
  if (h.savedShots?.some(shot => ids.includes(shot.id) && !canPhotograph(shot))) {
    return bt("대화 컷의 두 인물이 모두 보이도록 연결과 레이어를 확인하거나 해당 컷의 표시를 해제해 주세요.",
      "Check the links and layers so both characters are visible, or unmark the dialogue shots.");
  }
  return null;
}

function exportNotice(status: StageFramingExportOutcome | "pending" | null, count: number, bt: Translate) {
  switch (status) {
    case "requested":
      return bt(`PNG ${count}장이 든 ZIP 다운로드를 요청했어요.`, `Requested a ZIP download with ${count} PNG ${count === 1 ? "file" : "files"}.`);
    case "requested-with-overview":
      return bt(`${count}컷과 모아보기 PNG가 든 ZIP 다운로드를 요청했어요.`,
        `Requested a ZIP download with ${count} shots and a contact sheet.`);
    case "overview-too-large":
      return bt(`용량 제한으로 모아보기를 빼고 ${count}컷 ZIP 다운로드를 요청했어요.`,
        `Requested a ZIP with ${count} shots. The contact sheet exceeded the size limit.`);
    case "overview-omitted":
      return bt(`모아보기를 만들 수 없어 ${count}컷만 ZIP으로 다운로드 요청했어요.`,
        `Requested a ZIP with ${count} shots. The contact sheet could not be created.`);
    case "stale":
      return bt("표시한 구도를 다시 확인해 주세요.", "Check the marked shots again.");
    case "viewport-changed":
      return bt("3D 화면이 바뀌어 저장을 중단했어요. 화면이 준비되면 다시 시도해 주세요.",
        "Export stopped because the 3D view changed. Try again when the view is ready.");
    case "camera-changed":
      return bt("카메라 구도가 바뀌어 저장을 중단했어요. 구도를 확인하고 다시 시도해 주세요.",
        "Export stopped because the camera changed. Check the framing and try again.");
    case "projection-changed":
      return bt("화면에 담기는 범위가 바뀌어 저장을 중단했어요. 구도를 확인하고 다시 시도해 주세요.",
        "Export stopped because the camera projection changed. Check the framing and try again.");
    case "stopped":
      return bt("저장을 마치지 못했어요. 다시 시도해 주세요.", "Export stopped. Please try again.");
    default:
      return null;
  }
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
  const [includeOverview, setIncludeOverview] = useState(false);
  const [status, setStatus] = useState<StageFramingExportOutcome | "pending" | null>(null);
  const pending = status === "pending";
  const busy = () => Boolean(blocked() || h.isTransforming || h.isCapturing || h.isRestoringScene || h.isBatchRenderingShots);
  const issue = pending ? null : blockedReason(h, ids, bt);
  const count = ids.length;
  const locked = pending || busy();
  const disabled = locked || Boolean(issue);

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
      const result = includeOverview && count >= 2
        ? await h.exportMarkedFramingAsZip(ids, { includeContactSheet: true })
        : await h.exportMarkedFramingAsZip(ids);
      setStatus(result);
    } catch {
      setStatus("stopped");
    } finally {
      running.current = false;
    }
  };

  const linked = h.sharedCharacters?.length ?? 0;
  const scopeId = `${hintId}-scope`;
  const cast = linked && !h.outputScope?.settings ? h.includeSharedCharactersInCapture
    ? bt(`원고 인물 ${linked}명 포함`, linked === 1 ? "1 linked character included" : `${linked} linked characters included`)
    : bt("원고 인물 제외", "Page characters excluded") : "";
  const size = bt(`세로 최대 ${STAGE_FRAMING_EXPORT_HEIGHT}px`, `Up to ${STAGE_FRAMING_EXPORT_HEIGHT}px high`);
  const hint = [bt("번호순으로 한 장씩", "One per numbered folder"), size, cast].filter(Boolean).join(" · ");
  const notice = status === "stopped" && h.error ? null : exportNotice(status, count, bt);

  return (
    <div className="grid min-w-0 grid-cols-1 gap-1 [word-break:keep-all]">
      {count >= 2 && (
        <label className={cn("flex min-h-11 min-w-11 items-center gap-2 rounded-lg px-2 text-xs font-semibold",
          disabled ? "cursor-not-allowed text-fg-2" : "cursor-pointer text-fg hover:bg-raised")}>
          <input type="checkbox" data-testid="stage-framing-overview" disabled={disabled} checked={includeOverview}
            className={cn("size-5 shrink-0 cursor-inherit accent-accent", STUDIO_FOCUS_RING)}
            onChange={event => {
              if (running.current || busy() || issue) return;
              setIncludeOverview(event.currentTarget.checked);
              setStatus(null);
            }} />
          {bt("컷 모아보기 PNG 포함", "Include PNG contact sheet")}
        </label>
      )}
      <StageOutputScopeNotice h={h} id={scopeId} disabled={locked} trigger={trigger} />
      <button ref={trigger} type="button" data-testid="stage-framing-export" data-export-status={status ?? "idle"}
        aria-describedby={h.outputScope?.settings ? `${scopeId} ${hintId}` : hintId}
        className={cn("inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1 text-xs font-semibold text-fg hover:bg-raised disabled:cursor-not-allowed disabled:text-fg-2", STUDIO_FOCUS_RING)}
        disabled={disabled} onClick={() => void download()}>
        <Download size={16} aria-hidden className="shrink-0" />
        {bt(`표시한 ${count}컷 PNG 저장 (ZIP)`, `Save ${count} marked ${count === 1 ? "shot" : "shots"} (PNG ZIP)`)}
      </button>
      <p id={hintId} className="text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere]" aria-live="polite">
        {issue ?? notice ?? <>
          {bt("현재 배치·포즈·조명으로 PNG를 만들어요.", "PNGs use the current layout, poses and lighting.")}
          <span className="block">{hint}</span>
        </>}
      </p>
    </div>
  );
}
