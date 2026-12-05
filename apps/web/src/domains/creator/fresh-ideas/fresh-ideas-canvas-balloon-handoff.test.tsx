// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DialoguePageLike } from "../lettering/studio-dialogue-batch";
import {
  clearPendingStudioScriptSeed,
  consumePendingStudioScriptSeed,
  peekPendingStudioScriptSeed,
  stagePendingStudioScriptSeed,
  STUDIO_PENDING_SCRIPT_SEED_KEY,
} from "../lettering/studio-pending-script-seed";
import type { SeededScriptCanvasResult } from "../lettering/studio-script-to-panels-seed";
import { StudioStoryEditorFindReplace } from "../lettering/StudioStoryEditorFindReplace";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

const { database } = vi.hoisted(() => {
  let value: string | null = null;
  return {
    database: {
      kvGet: vi.fn(async () => value),
      kvSet: vi.fn(async (_namespace: string, _key: string, raw: string) => {
        value = raw;
      }),
      reset: () => {
        value = null;
      },
    },
  };
});

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  clearPendingStudioScriptSeed();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Fresh Ideas 720px Canvas Balloon Layer Injection Preview & Story Editor Bidirectional Handoff", () => {
  it("reflects inline cut dialogue edits across 375px scroll preflight and 720px canvas balloon wireframe, then injects and syncs bidirectionally in Story Editor", async () => {
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="황궁 서고 1화 · 봉인된 등불"
        sourceSummaryKo="주간 70컷 마감 현장에서 1.35px 선굵기 기준선과 말풍선 여백을 먼저 고정해 반려율을 줄인다."
      />,
    );

    // 1. Generate 4-cut storyboard packet and edit Cut 1 dialogue inline
    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));

    const cut1Input = await screen.findByTestId("fresh-ideas-v3-cut-dialogue-input-1");
    fireEvent.change(cut1Input, {
      target: { value: "봉인된 등불이 방금 푸른빛으로 깨어났어요." },
    });

    // 2. Verify 375px scroll simulator reflects inline edit
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-a-scroll-view-toggle"));
    expect(screen.getByTestId("fresh-ideas-optical-balloon-1").textContent).toContain(
      "봉인된 등불이",
    );

    // 3. Switch to 720px Canvas Balloon Layer wireframe preview & stage into Story Editor
    fireEvent.click(screen.getByTestId("fresh-ideas-view-mode-canvas-layers"));
    const canvasPreview = screen.getByTestId("fresh-ideas-canvas-balloon-preview");
    expect(canvasPreview.textContent?.replace(/\s+/gu, " ")).toContain(
      "봉인된 등불이 방금 푸른빛으로 깨어났어요.",
    );
    expect(screen.getByTestId("fresh-ideas-canvas-frame-1")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-canvas-frame-4")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-canvas-layer-tree").textContent).toContain("[Frame] 컷 1");

    fireEvent.click(screen.getByTestId("fresh-ideas-stage-canvas-seed-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("fresh-ideas-stage-canvas-notice").textContent).toContain(
        "스토리 에디터 주입 예약 완료",
      ),
    );

    cleanup();

    // 4. Mount Story Editor Find/Replace & Script Seed surface -> receive & inject balloon layers
    let livePages: readonly DialoguePageLike[] = [{ id: "p-1", elements: [] }];
    let seededResult: SeededScriptCanvasResult | null = null;
    const onApplyPages = vi.fn((nextPages: readonly DialoguePageLike[]) => {
      livePages = nextPages;
    });
    const onSeedFromScript = vi.fn((res: SeededScriptCanvasResult) => {
      seededResult = res;
      livePages = res.pages;
    });

    const { rerender } = render(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-1"
        onApplyPages={onApplyPages}
        onSeedFromScript={onSeedFromScript}
      />,
    );

    expect(screen.getByTestId("story-editor-pending-script-seed-banner").textContent).toContain(
      "주입 대기 중",
    );
    fireEvent.click(screen.getByTestId("story-editor-apply-pending-seed-btn"));

    expect(onSeedFromScript).toHaveBeenCalledTimes(1);
    expect(seededResult).not.toBeNull();
    expect(seededResult!.totalCutCount).toBe(4);
    expect(seededResult!.totalDialogueCount).toBe(4);

    // 5. Simulate artist editing Cut 2 balloon directly on canvas -> reverse-sync back to script
    const cut2DlgId = seededResult!.bindings[1]!.dialogueBindings[0]!.elementId;
    livePages = livePages.map((page) => ({
      ...page,
      elements: page.elements.map((el) =>
        el.id === cut2DlgId ? { ...el, text: "캔버스에서 직접 다듬은 결정적 대사예요." } : el,
      ),
    }));

    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId={livePages[0]!.id}
        onApplyPages={onApplyPages}
        onSeedFromScript={onSeedFromScript}
      />,
    );

    fireEvent.click(screen.getByTestId("story-editor-sync-canvas-to-script-btn"));
    const scriptArea = screen.getByTestId("story-script-seed-textarea") as HTMLTextAreaElement;
    expect(scriptArea.value).toContain("캔버스에서 직접 다듬은 결정적 대사예요.");

    // 6. Append Cut 5 in script and reconcile while preserving manual canvas edit on Cut 3
    const cut3DlgId = seededResult!.bindings[2]!.dialogueBindings[0]!.elementId;
    livePages = livePages.map((page) => ({
      ...page,
      elements: page.elements.map((el) =>
        el.id === cut3DlgId ? { ...el, text: "작가가 캔버스에서 수동 보정한 3컷 대사" } : el,
      ),
    }));

    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId={livePages[0]!.id}
        onApplyPages={onApplyPages}
        onSeedFromScript={onSeedFromScript}
      />,
    );

    fireEvent.change(screen.getByTestId("story-script-seed-textarea"), {
      target: {
        value: `${scriptArea.value}\n\n[컷 5 - 추가 에필로그]\n주인공: 다섯 번째 컷으로 이어가요.`,
      },
    });
    fireEvent.click(screen.getByTestId("story-editor-reconcile-seed-btn"));

    expect(onApplyPages).toHaveBeenCalled();
    const flattenedTexts = livePages
      .flatMap((p) => p.elements)
      .map((el) => ("text" in el ? el.text : ""))
      .filter(Boolean);
    expect(flattenedTexts).toContain("작가가 캔버스에서 수동 보정한 3컷 대사");
    expect(flattenedTexts).toContain("다섯 번째 컷으로 이어가요.");
  });

  it("propagates global privacy de-identification into 720px canvas balloon preview and staged Story Editor seed", async () => {
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="내부 검수 브리프 pd_lead@toonstudio.internal"
        sourceSummaryKo="담당 @lead_pd 연락처 010-4321-8765 및 내부 코드 PRJ-9082 기밀 회고"
      />,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-global-privacy-mask-toggle"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    fireEvent.click(screen.getByTestId("fresh-ideas-view-mode-canvas-layers"));

    const canvasText = screen.getByTestId("fresh-ideas-canvas-balloon-preview").textContent ?? "";
    expect(canvasText).not.toContain("pd_lead@toonstudio.internal");
    expect(canvasText).not.toContain("010-4321-8765");

    fireEvent.click(screen.getByTestId("fresh-ideas-stage-canvas-seed-btn"));
    const staged = peekPendingStudioScriptSeed();
    expect(staged).not.toBeNull();
    expect(staged!.scriptText).not.toContain("pd_lead@toonstudio.internal");
    expect(staged!.scriptText).not.toContain("010-4321-8765");
  });

  it("recovers gracefully via memory fallback when sessionStorage throws or contains malformed JSON, and supports dismissing pending banner", () => {
    window.sessionStorage.setItem(STUDIO_PENDING_SCRIPT_SEED_KEY, "{broken-json");
    expect(peekPendingStudioScriptSeed()).toBeNull();

    const throwingStorage = {
      getItem: () => {
        throw new Error("QuotaExceeded");
      },
      setItem: () => {
        throw new Error("QuotaExceeded");
      },
      removeItem: () => {
        throw new Error("QuotaExceeded");
      },
      clear: () => {},
      key: () => null,
      length: 0,
    } satisfies Storage;

    stagePendingStudioScriptSeed(
      {
        packetId: "pkt-fallback",
        sourceLabelKo: "메모리 폴백 콘티",
        scriptText: "[컷 1]\n민수: 폴백 대사 정상 유지",
        cutCount: 1,
        dialogueCount: 1,
      },
      throwingStorage,
    );

    expect(peekPendingStudioScriptSeed(throwingStorage)?.packetId).toBe("pkt-fallback");

    render(
      <StudioStoryEditorFindReplace
        pages={[{ id: "p-1", elements: [] }]}
        currentPageId="p-1"
        onApplyPages={vi.fn()}
      />,
    );

    expect(screen.getByTestId("story-editor-pending-script-seed-banner").textContent).toContain(
      "메모리 폴백 콘티",
    );
    fireEvent.click(screen.getByLabelText("대기 중인 콘티 시드 닫기"));
    expect(screen.queryByTestId("story-editor-pending-script-seed-banner")).toBeNull();
    expect(consumePendingStudioScriptSeed(throwingStorage)).toBeNull();
  });
});
