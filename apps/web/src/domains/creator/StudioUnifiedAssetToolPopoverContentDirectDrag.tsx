import { ChevronDown, Compass } from "lucide-react";
import { useState } from "react";

import {
  StudioAiTeammateAndAssetSearchHub,
  type AiTeammateAssignment,
  type RecommendedAssetBundle,
  type StudioSmartAssetItem,
} from "./ai/teammate-asset-search";
import {
  StudioUnifiedAssetToolPopoverContent,
  type StudioUnifiedAssetToolPopoverContentProps,
} from "./StudioUnifiedAssetToolPopoverContent";
import { StudioInsertHubDirectDragBoundary } from "./workspace/StudioInsertHubDirectDragBoundary";

function buildScreentoneOverlaySvg(title: string): string {
  const safeLabel = title.replace(/[<>&"']/gu, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320" aria-label="${safeLabel}"><defs><pattern id="ts-tone" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="3" fill="currentColor" opacity="0.28"/></pattern></defs><rect width="320" height="320" fill="url(#ts-tone)"/></svg>`;
}

/**
 * Progressive enhancement wrapper for the existing insertion surface.
 * The owned click, keyboard, Undo, save, provenance, and review-lock paths remain
 * inside StudioUnifiedAssetToolPopoverContent; this layer writes established drag MIME
 * envelopes and bridges smart asset search + teammate queue actions into real Studio
 * canvas insertions, editors, or pre-filled AI assist prompts with honest user feedback.
 */
export function StudioUnifiedAssetToolPopoverContentDirectDrag({
  toolBelt,
}: StudioUnifiedAssetToolPopoverContentProps) {
  const [hubOpen, setHubOpen] = useState(false);
  const [actionNoticeKo, setActionNoticeKo] = useState<string | null>(null);

  const executeAssetAction = (asset: StudioSmartAssetItem): "inserted" | "opened-editor" | "prefilled-prompt" => {
    const h = toolBelt.stableHandlers;
    if (asset.category === "background-3d") {
      h.openStudioObjectInsert({ openTarget: "bg3d-templates", sourceId: asset.id });
      h.applyAiAssistPresetPrompt("background", `${asset.title} (${asset.summary})`);
      return "opened-editor";
    }
    if (asset.category === "sfx-bubble") {
      if (asset.semanticTags.some((tag) => tag.includes("말풍선") || tag.includes("대사"))) {
        void h.addDialogueBubbles();
        return "inserted";
      }
      h.addFocusLines();
      h.insertAiCompositionNote(`[효과음/연출] ${asset.title}`);
      return "inserted";
    }
    if (asset.category === "brush-fx") {
      if (asset.semanticTags.some((tag) => tag.includes("속도선"))) {
        h.addSpeedLines();
        return "inserted";
      }
      if (asset.semanticTags.some((tag) => tag.includes("집중선"))) {
        h.addFocusLines();
        return "inserted";
      }
      h.activatePrimaryCanvasTool("draw");
      h.applyAiAssistPresetPrompt("character", `${asset.title} — ${asset.summary}`);
      toolBelt.setMenu("aiAssist");
      return "prefilled-prompt";
    }
    if (asset.category === "screentone" || asset.category === "lighting-pack") {
      void h.addTone(buildScreentoneOverlaySvg(asset.title));
      return "inserted";
    }
    h.applyAiAssistPresetPrompt("background", `${asset.title} — ${asset.summary}`);
    toolBelt.setMenu("aiAssist");
    return "prefilled-prompt";
  };

  const handleInsertSmartAsset = (asset: StudioSmartAssetItem) => {
    if (toolBelt.activeSurfaceReviewLocked) {
      setActionNoticeKo("검토 잠금 중이라 캔버스에 추가할 수 없어요. 잠금을 먼저 해제해 주세요.");
      return;
    }
    const outcome = executeAssetAction(asset);
    const notice =
      outcome === "inserted"
        ? `'${asset.title}' 요소를 현재 캔버스에 바로 추가했어요.`
        : outcome === "opened-editor"
          ? `'${asset.title}'용 3D 배경 배치 창과 AI 배경 프롬프트를 함께 열었어요.`
          : `'${asset.title}' 프롬프트를 AI 도구 입력칸에 채우고 창을 열었어요(자동 삽입 아님).`;
    setActionNoticeKo(notice);
    toolBelt.stableHandlers.announceDrawingShortcut(notice);
  };

  const handleApplySmartBundle = (bundle: RecommendedAssetBundle) => {
    if (toolBelt.activeSurfaceReviewLocked) {
      setActionNoticeKo("검토 잠금 중이라 세트를 적용할 수 없어요. 잠금을 먼저 해제해 주세요.");
      return;
    }
    let insertedCount = 0;
    for (const item of bundle.items) {
      if (executeAssetAction(item) === "inserted") insertedCount += 1;
    }
    if (insertedCount === 0) {
      toolBelt.stableHandlers.applyAiAssistPresetPrompt(
        "background",
        `${bundle.bundleName}: ${bundle.items.map((item) => item.title).join(", ")}`,
      );
      toolBelt.setMenu("aiAssist");
    }
    const notice =
      insertedCount > 0
        ? `'${bundle.bundleName}' 세트 중 ${insertedCount}종을 캔버스에 추가했어요.`
        : `'${bundle.bundleName}' 구성을 AI 도구 프롬프트에 채워 열었어요(자동 삽입 아님).`;
    setActionNoticeKo(notice);
    toolBelt.stableHandlers.announceDrawingShortcut(notice);
  };

  const handleAssignTeammateQueue = (assignment: AiTeammateAssignment) => {
    if (toolBelt.activeSurfaceReviewLocked) {
      setActionNoticeKo("검토 잠금 상태에서는 팀원 작업을 실행할 수 없어요.");
      return;
    }
    const h = toolBelt.stableHandlers;
    const firstTask = assignment.queue[0];
    const promptText = firstTask
      ? `[${assignment.persona.roleLabel}] ${firstTask.title} — ${firstTask.detail}`
      : `[${assignment.persona.roleLabel}] ${assignment.persona.summary}`;

    if (assignment.roleId === "bg3d") {
      h.openStudioObjectInsert({ openTarget: "bg3d-editor", sourceId: assignment.persona.id });
    } else if (assignment.roleId === "lettering") {
      void h.addDialogueBubbles();
      h.insertAiCompositionNote(promptText);
    } else if (assignment.roleId === "bom-producer") {
      toolBelt.setContinuityOpen(true);
      h.insertAiCompositionNote(promptText);
    } else if (assignment.roleId === "lineart" || assignment.roleId === "coloring") {
      h.activatePrimaryCanvasTool("draw");
      h.applyAiAssistPresetPrompt("palette", promptText);
      toolBelt.setMenu("aiAssist");
    } else {
      h.insertAiCompositionNote(promptText);
      h.applyAiAssistPresetPrompt("composition", promptText);
      toolBelt.setMenu("aiAssist");
    }

    const notice = `${assignment.persona.personaName}(${assignment.persona.roleLabel})의 작업 큐 초안을 작업 패널에 연결했어요.`;
    setActionNoticeKo(notice);
    h.announceDrawingShortcut(notice);
  };

  return (
    <StudioInsertHubDirectDragBoundary toolBelt={toolBelt}>
      <StudioUnifiedAssetToolPopoverContent toolBelt={toolBelt} />
      <div className="mt-3 border-t border-line pt-3">
        <details
          data-testid="studio-ai-teammate-search-disclosure"
          className="group/ats-hub rounded-2xl border border-line bg-card"
          onToggle={(event) => setHubOpen(event.currentTarget.open)}
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-2">
              <Compass className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <span className="min-w-0 [word-break:keep-all]">
                6인 AI 팀원 · 스마트 소재 검색 허브
              </span>
            </span>
            <ChevronDown
              className="size-4 shrink-0 text-fg-3 transition-transform group-open/ats-hub:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          {hubOpen ? (
            <div className="space-y-2 border-t border-line p-2.5">
              {actionNoticeKo ? (
                <p
                  data-testid="direct-drag-action-feedback"
                  role="status"
                  className="rounded-lg border border-accent/35 bg-accent/10 px-3 py-2 text-xs font-medium text-fg [word-break:keep-all]"
                >
                  {actionNoticeKo}
                </p>
              ) : null}
              <StudioAiTeammateAndAssetSearchHub
                onInsertAsset={handleInsertSmartAsset}
                onApplyBundle={handleApplySmartBundle}
                onAssignTeammateQueue={handleAssignTeammateQueue}
              />
            </div>
          ) : null}
        </details>
      </div>
    </StudioInsertHubDirectDragBoundary>
  );
}
