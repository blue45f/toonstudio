import { appendStoryPanels } from "../../../cuttoon-edit/storyboard-story-import";
import { studioPageCanvasWidth } from "../../../canvas/studio-page-canvas-size";
import {
  buildStudioComicNativeElements,
  planStudioComicNativePageInsertion,
  planStudioScenarioProductionImport,
} from "../../../cuttoon-edit/studio-host-ai-assist-helpers";
import type { El } from "../../../studio-element-model";
import type { ScenarioPreviewItem } from "../../../workspace/scenario-layout";
import { guardDocumentWrite, type EditorCommandContext } from "../commandContext";
import type { EditorCommandResult, PageLayoutProposalPayload } from "../commandPayloads";

function failLayout(ctx: EditorCommandContext, reason: string, isScenario = false): EditorCommandResult<never> {
  if (isScenario && ctx.ui.setScenarioError) {
    ctx.ui.setScenarioError(reason);
  } else {
    ctx.feedback.setError(reason);
  }
  ctx.testTap?.emit("layout", "page.layout.propose.rejected", { reason });
  return { ok: false, reason };
}

function applyScenarioProposal(
  ctx: EditorCommandContext,
  payload: Extract<PageLayoutProposalPayload, { readonly source: "scenario-preview" }>,
): EditorCommandResult<{ readonly pageId: string; readonly count: number }> {
  const blocked = guardDocumentWrite(ctx, { allowNewPageOverride: payload.target === "new-page" });
  if (blocked) return failLayout(ctx, blocked, true);
  const activePage = ctx.document.getActivePage();
  const relaid = payload.target === "current-page" && payload.relayoutCurrentItems
    ? payload.relayoutCurrentItems(payload.items)
    : { items: [...payload.items], nextCanvasH: payload.nextCanvasH };
  if (relaid.items.length === 0) return failLayout(ctx, "적용할 장면이 없어요.", true);

  if (payload.target === "new-page") {
    return applyScenarioNewPage(ctx, activePage.id, relaid.items, relaid.nextCanvasH, payload.textAiProvenance);
  }
  const elements = buildStudioComicNativeElements(
    relaid.items,
    ctx.document.allocateId,
    payload.textAiProvenance,
  );
  const committed = ctx.document.commit(
    [...activePage.elements, ...elements],
    { canvasH: Math.max(ctx.document.getCanvasH(), relaid.nextCanvasH) },
  );
  if (!committed) {
    return failLayout(ctx, "현재 페이지에 시나리오를 적용하지 못했어요. 편집 잠금과 동기화 상태를 확인한 뒤 다시 시도해 주세요.", true);
  }
  return settleScenarioSuccess(ctx, activePage.id, elements.length);
}

function applyScenarioNewPage(
  ctx: EditorCommandContext,
  afterPageId: string,
  items: readonly ScenarioPreviewItem[],
  nextCanvasH: number,
  textAiProvenance: Extract<PageLayoutProposalPayload, { readonly source: "scenario-preview" }>["textAiProvenance"],
): EditorCommandResult<{ readonly pageId: string; readonly count: number }> {
  let planned: ReturnType<typeof planStudioComicNativePageInsertion>;
  try {
    planned = planStudioComicNativePageInsertion({
      pages: [...ctx.document.getPages()],
      afterPageId,
      items: [...items],
      nextCanvasH,
      allocateId: ctx.document.allocateId,
      textAiProvenance,
    });
  } catch (cause) {
    return failLayout(ctx, cause instanceof Error ? cause.message : "새 원고 페이지를 준비하지 못했어요.", true);
  }
  if (!ctx.document.commitPages(planned.pages)) {
    return failLayout(ctx, "새 페이지에 시나리오를 적용하지 못했어요. 편집 잠금과 동기화 상태를 확인한 뒤 다시 시도해 주세요.", true);
  }
  ctx.document.setCurrentPageId(planned.firstPageId);
  return settleScenarioSuccess(ctx, planned.firstPageId, items.length);
}

function settleScenarioSuccess(
  ctx: EditorCommandContext,
  pageId: string,
  count: number,
): EditorCommandResult<{ readonly pageId: string; readonly count: number }> {
  ctx.ui.clearScenarioDraft?.();
  ctx.ui.setTool("select");
  ctx.testTap?.emit("layout", "page.layout.propose.applied", { source: "scenario-preview", pageId, count });
  return { ok: true, data: { pageId, count } };
}

function applyScenarioHandoffProposal(
  ctx: EditorCommandContext,
  payload: Extract<PageLayoutProposalPayload, { readonly source: "scenario-handoff" }>,
): EditorCommandResult<{ readonly pageId: string; readonly count: number }> {
  const target = payload.target ?? "new-page";
  if (payload.commitImmediately) {
    const activePage = ctx.document.getActivePage();
    const planned = planStudioScenarioProductionImport({
      handoff: payload.handoff,
      target,
      elements: activePage.elements,
      canvasW: studioPageCanvasWidth(activePage),
      canvasH: ctx.document.getCanvasH(),
    });
    return applyScenarioProposal(ctx, {
      source: "scenario-preview",
      target,
      items: planned.items,
      nextCanvasH: planned.nextCanvasH,
      textAiProvenance: null,
    });
  }
  if (ctx.document.isCollaborationLocked()) {
    return failLayout(ctx, ctx.document.getCollaborationLockMessage(), true);
  }
  ctx.ui.applyScenarioHandoffPreview?.(payload.handoff);
  ctx.testTap?.emit("layout", "page.layout.propose.applied", { source: "scenario-handoff", count: payload.handoff.scenes.length });
  return { ok: true, data: { pageId: ctx.document.getActivePage().id, count: payload.handoff.scenes.length } };
}

function applyStoryboardProposal(
  ctx: EditorCommandContext,
  payload: Extract<PageLayoutProposalPayload, { readonly source: "storyboard-import" }>,
): EditorCommandResult<{ readonly firstPageId: string; readonly count: number }> {
  const blocked = guardDocumentWrite(ctx, { allowNewPageOverride: true });
  if (blocked) return failLayout(ctx, blocked);
  let planned: ReturnType<typeof appendStoryPanels>;
  try {
    planned = appendStoryPanels(ctx.document.getPages(), payload.story, payload.canvasWidth);
  } catch (cause) {
    return failLayout(ctx, cause instanceof Error ? cause.message : "스토리보드 컷 정보가 올바르지 않아요.");
  }
  if (!ctx.document.commitPages(planned.pages)) {
    return failLayout(ctx, "스토리보드 컷을 원고에 반영하지 못했어요.");
  }
  ctx.document.setCurrentPageId(planned.firstPageId);
  ctx.testTap?.emit("layout", "page.layout.propose.applied", {
    source: "storyboard-import",
    firstPageId: planned.firstPageId,
    count: payload.story.cuts.length,
  });
  return { ok: true, data: { firstPageId: planned.firstPageId, count: payload.story.cuts.length } };
}

function applyReplaceLayoutProposal(
  ctx: EditorCommandContext,
  input: {
    readonly source: "template-layout" | "panel-layout";
    readonly elements: readonly El[];
    readonly canvasH: number;
    readonly template: Extract<PageLayoutProposalPayload, { readonly source: "template-layout" }>["template"] | null;
    readonly announcement: string;
  },
): EditorCommandResult<{ readonly count: number }> {
  const blocked = guardDocumentWrite(ctx);
  if (blocked) return failLayout(ctx, blocked);
  const committed = ctx.document.commit([...input.elements], {
    canvasH: input.canvasH,
    bg: "#ffffff",
    bgGrad: null,
  });
  if (!committed) return failLayout(ctx, "페이지 레이아웃을 적용하지 못했어요.");
  ctx.document.setCanvasH(input.canvasH);
  ctx.document.setBg("#ffffff");
  ctx.document.setBgGrad(null);
  ctx.document.setCurrentTemplate(input.template);
  ctx.document.setSelectedId(null);
  ctx.ui.setMenu(null);
  ctx.feedback.announce(input.announcement);
  ctx.testTap?.emit("layout", "page.layout.propose.applied", { source: input.source, count: input.elements.length });
  return { ok: true, data: { count: input.elements.length } };
}

function applyQuickComicProposal(
  ctx: EditorCommandContext,
  payload: Extract<PageLayoutProposalPayload, { readonly source: "quick-comic" }>,
): EditorCommandResult<{ readonly count: number }> {
  const blocked = guardDocumentWrite(ctx);
  if (blocked) return failLayout(ctx, blocked);
  const ok = payload.pagesOverride
    ? ctx.document.commitPages([...payload.pagesOverride])
    : ctx.document.commit([...(payload.elements ?? [])]);
  if (!ok) return failLayout(ctx, "페이지 구성을 적용하지 못했어요.");

  if (typeof payload.canvasH === "number") ctx.document.setCanvasH(payload.canvasH);
  if (payload.mode !== "scene-snapshot") {
    ctx.document.setBg("#ffffff");
    ctx.document.setBgGrad(null);
    ctx.document.setCurrentTemplate(null);
  }
  if (payload.theme) ctx.document.setWebtoonTheme(payload.theme);
  ctx.document.setSelectedId(null);
  ctx.document.setMarqueeIds([]);
  ctx.ui.setTool("select");
  ctx.ui.setMenu(null);
  if (payload.closeDialog === "quick-comic") ctx.ui.setQuickComicOpen?.(false);
  else if (payload.closeDialog === "scene-snapshot") ctx.ui.setSceneSnapshotOpen?.(false);
  else if (payload.closeDialog === "quick-start") ctx.ui.dismissQuickStart?.();
  if (payload.announcement) ctx.feedback.announce(payload.announcement);
  ctx.testTap?.emit("layout", "page.layout.propose.applied", { source: "quick-comic", mode: payload.mode });
  return { ok: true, data: { count: payload.elements?.length ?? payload.pagesOverride?.length ?? 0 } };
}

/**
 * Canonical single transaction entrypoint unifying all 5 page-layout producers:
 * scenario-preview, scenario-handoff, storyboard-import, template/panel-layout, and quick-comic.
 */
export function proposePageLayout(
  ctx: EditorCommandContext,
  payload: PageLayoutProposalPayload,
): EditorCommandResult {
  ctx.testTap?.emit("layout", "page.layout.propose.start", { source: payload.source });
  switch (payload.source) {
    case "scenario-preview":
      return applyScenarioProposal(ctx, payload);
    case "scenario-handoff":
      return applyScenarioHandoffProposal(ctx, payload);
    case "storyboard-import":
      return applyStoryboardProposal(ctx, payload);
    case "template-layout":
      return applyReplaceLayoutProposal(ctx, {
        source: "template-layout",
        elements: payload.elements,
        canvasH: payload.canvasH,
        template: payload.template,
        announcement: payload.template.frames.length > 0
          ? `「${payload.template.label}」템플릿 · 컷 ${payload.template.frames.length}개`
          : `「${payload.template.label}」빈 캔버스`,
      });
    case "panel-layout":
      return applyReplaceLayoutProposal(ctx, {
        source: "panel-layout",
        elements: payload.elements,
        canvasH: payload.canvasH,
        template: null,
        announcement: payload.announcement ?? `「${payload.layout?.label ?? "패널"}」컷 템플릿 적용`,
      });
    case "quick-comic":
      return applyQuickComicProposal(ctx, payload);
  }
}
