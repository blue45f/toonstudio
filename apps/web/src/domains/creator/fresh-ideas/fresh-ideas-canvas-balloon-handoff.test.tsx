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

describe("Fresh Ideas 720px Konva Balloon Tail Auto-Snap Preview & Story Editor Bidirectional Handoff", () => {
  it("snaps speaker anchor presets in 720px SVG preview, carries Konva tail geometry into Story Editor, preserves manual tail/position edits on reconcile, and auto-snaps page tails", async () => {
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

    // 3. Switch to 720px Konva Balloon Layer preview, snap Cut 2 speaker anchor to right, and stage
    fireEvent.click(screen.getByTestId("fresh-ideas-view-mode-canvas-layers"));
    const canvasPreview = screen.getByTestId("fresh-ideas-canvas-balloon-preview");
    expect(canvasPreview.textContent?.replace(/\s+/gu, " ")).toContain(
      "봉인된 등불이 방금 푸른빛으로 깨어났어요.",
    );
    expect(screen.getByTestId("fresh-ideas-konva-svg-stage-2")).toBeTruthy();

    fireEvent.click(screen.getByTestId("fresh-ideas-cut-2-anchor-right"));
    expect(screen.getByTestId("fresh-ideas-canvas-tail-meta-2-1").textContent).toContain("꼬리");

    fireEvent.click(screen.getByTestId("fresh-ideas-stage-canvas-seed-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("fresh-ideas-stage-canvas-notice").textContent).toContain(
        "스토리 에디터 주입 예약 완료",
      ),
    );
    expect(peekPendingStudioScriptSeed()?.speakerAnchorPresetByCut?.[2]).toBe("right");

    cleanup();

    // 4. Mount Story Editor -> inject pending seed with Konva tail geometry & speaker anchor preset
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

    fireEvent.click(screen.getByTestId("story-editor-apply-pending-seed-btn"));

    expect(onSeedFromScript).toHaveBeenCalledTimes(1);
    expect(seededResult).not.toBeNull();
    expect(seededResult!.totalCutCount).toBe(4);

    // Cut 2 bubble carries Konva right-speaker tail & anchor point
    const cut2DlgId = seededResult!.bindings[1]!.dialogueBindings[0]!.elementId;
    const seededCut2El = livePages[0]!.elements.find((el) => el.id === cut2DlgId)!;
    expect(seededCut2El.type).toBe("bubble");
    expect(seededCut2El.tail).toBe("right");
    expect(seededCut2El.tailDirection).toBe("bottom");
    expect(seededCut2El.tailAnchorPoint).toBeDefined();

    // 5. Simulate artist editing Cut 2 text & manually dragging Cut 3 bubble + tail on Konva canvas
    const cut3DlgId = seededResult!.bindings[2]!.dialogueBindings[0]!.elementId;
    livePages = livePages.map((page) => ({
      ...page,
      elements: page.elements.map((el) => {
        if (el.id === cut2DlgId) return { ...el, text: "캔버스에서 직접 다듬은 결정적 대사예요." };
        if (el.id === cut3DlgId) {
          return {
            ...el,
            text: "작가가 캔버스에서 수동 보정한 3컷 대사",
            x: 210,
            tailDirection: "left" as const,
            tailXRatio: 0.45,
            tailHeight: 42,
          };
        }
        return el;
      }),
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

    // 6. Append Cut 5 and reconcile -> preserves manual Cut 3 text AND manual Konva tailDirection/x!
    fireEvent.change(screen.getByTestId("story-script-seed-textarea"), {
      target: {
        value: `${scriptArea.value}\n\n[컷 5 - 추가 에필로그]\n주인공: 다섯 번째 컷으로 이어가요.`,
      },
    });
    fireEvent.click(screen.getByTestId("story-editor-reconcile-seed-btn"));

    const reconciledCut3 = livePages
      .flatMap((p) => p.elements)
      .find((el) => el.text === "작가가 캔버스에서 수동 보정한 3컷 대사");
    expect(reconciledCut3).toBeDefined();
    expect(reconciledCut3?.x).toBe(210);
    expect(reconciledCut3?.tailDirection).toBe("left");
    expect(reconciledCut3?.tailHeight).toBe(42);

    // 7. Trigger 1-click Story Editor Konva Bubble Tail Auto-Snap on an unanchored bubble
    const unanchoredPages: readonly DialoguePageLike[] = [
      {
        id: "p-snap",
        elements: [
          { id: "f-snap", type: "frame", name: "컷 1 · WS", x: 48, y: 120, width: 624, height: 500 },
          {
            id: "b-unanchored",
            type: "bubble",
            variant: "round",
            text: "아직 꼬리 미정렬 말풍선",
            frameId: "f-snap",
            x: 80,
            y: 160,
            width: 280,
            height: 96,
          },
        ],
      },
    ];
    rerender(
      <StudioStoryEditorFindReplace
        pages={unanchoredPages}
        currentPageId="p-snap"
        onApplyPages={onApplyPages}
      />,
    );

    fireEvent.click(screen.getByTestId("story-editor-autosnap-tails-btn"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "자동 스냅했어요",
    );
    expect(livePages[0]!.elements[1]!.tailDirection).toBe("bottom");
    expect(livePages[0]!.elements[1]!.tailAnchorPoint).toBeDefined();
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
