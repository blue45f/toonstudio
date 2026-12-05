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
import { loadFreshIdeasBridgeEnvelope, resetFreshIdeasBridgeEnvelope } from "./fresh-ideas-spark-pace-bridge";
import {
  clearPendingMotionTimelineSeed,
  peekPendingMotionTimelineSeed,
} from "./fresh-ideas-timeline-audio-bridge";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";
import { countPendingProposals, createStoryLivingSpecState } from "../planning/studio-story-living-spec-store";
import { StudioExpandedToolUiStage } from "../studio-cuttoon-editor/StudioExpandedToolUiStage";
import type { PageState } from "../studio-page-state";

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
  clearPendingMotionTimelineSeed();
  resetFreshIdeasBridgeEnvelope();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Fresh Ideas 720px Konva Balloon Multi-Tail & Multilingual Reflow Preview + Story Editor Handoff", () => {
  it("snaps chorus 2-speaker multi-tails & multilingual reflow in 720px SVG preview, carries extraTails into Story Editor, preserves manual edits on reconcile, and runs batch locale reflow-snap", async () => {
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

    // 3. Switch to 720px Konva Balloon Layer preview, snap Cut 2 (speech) to chorus-dual & Cut 3 to right, test ja(세로) reflow
    fireEvent.click(screen.getByTestId("fresh-ideas-view-mode-canvas-layers"));
    expect(screen.getByTestId("fresh-ideas-konva-svg-stage-2")).toBeTruthy();

    fireEvent.click(screen.getByTestId("fresh-ideas-cut-2-anchor-chorus-dual"));
    expect(screen.getByTestId("fresh-ideas-konva-extra-tail-ray-2-1")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-canvas-tail-meta-2-1").textContent).toContain("합창 2갈래");

    fireEvent.click(screen.getByTestId("fresh-ideas-canvas-locale-ja"));
    expect(screen.getByTestId("fresh-ideas-canvas-locale-summary").textContent).toContain(
      "합창 꼬리 재스냅",
    );
    expect(screen.getByTestId("fresh-ideas-canvas-tail-meta-2-1").textContent).toContain("세로쓰기");
    fireEvent.click(screen.getByTestId("fresh-ideas-canvas-locale-ko"));

    fireEvent.click(screen.getByTestId("fresh-ideas-cut-3-anchor-right"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stage-canvas-seed-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("fresh-ideas-stage-canvas-notice").textContent).toContain(
        "스토리 에디터 주입 예약 완료",
      ),
    );
    expect(peekPendingStudioScriptSeed()?.speakerAnchorPresetByCut?.[2]).toBe("chorus-dual");
    expect(peekPendingStudioScriptSeed()?.speakerAnchorPresetByCut?.[3]).toBe("right");

    cleanup();

    // 4. Mount Story Editor -> inject pending seed with chorus extraTails & right-speaker tail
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

    // Cut 2 carries chorus-dual extraTails; Cut 3 carries right-speaker tail
    const cut2DlgId = seededResult!.bindings[1]!.dialogueBindings[0]!.elementId;
    const seededCut2El = livePages[0]!.elements.find((el) => el.id === cut2DlgId)!;
    expect(seededCut2El.extraTails).toHaveLength(1);
    expect(seededCut2El.extraTailAnchorPoints).toHaveLength(1);

    const cut3DlgId = seededResult!.bindings[2]!.dialogueBindings[0]!.elementId;
    const seededCut3El = livePages[0]!.elements.find((el) => el.id === cut3DlgId)!;
    expect(seededCut3El.tail).toBe("right");
    expect(seededCut3El.tailDirection).toBe("bottom");

    // 5. Simulate artist editing Cut 2 text & manually dragging Cut 3 bubble + tail on Konva canvas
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
        value: `${scriptArea.value}\n\n[컷 5 - 추가 에필로그]\n민수·서연: 다섯 번째 컷도 같이 가자!`,
      },
    });
    fireEvent.click(screen.getByTestId("story-editor-reconcile-seed-btn"));

    const reconciledCut3 = livePages
      .flatMap((p) => p.elements)
      .find((el) => el.text === "작가가 캔버스에서 수동 보정한 3컷 대사");
    expect(reconciledCut3?.x).toBe(210);
    expect(reconciledCut3?.tailDirection).toBe("left");

    // 7. Trigger 1-click Story Editor chorus auto-snap & Japanese vertical reflow-snap
    const unanchoredPages: readonly DialoguePageLike[] = [
      {
        id: "p-snap",
        elements: [
          { id: "f-snap", type: "frame", name: "컷 1 · WS", x: 48, y: 120, width: 624, height: 500 },
          {
            id: "b-chorus-unanchored",
            type: "bubble",
            variant: "round",
            name: "민수·서연 대사",
            text: "합창 꼬리 미정렬 말풍선",
            frameId: "f-snap",
            x: 160,
            y: 160,
            width: 300,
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
      "합창 다중 꼬리 1건",
    );
    expect(livePages[0]!.elements[1]!.extraTails).toHaveLength(1);

    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-snap"
        onApplyPages={onApplyPages}
      />,
    );
    fireEvent.click(screen.getByTestId("story-editor-reflow-snap-ja"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "일본어(세로쓰기)",
    );
    expect(livePages[0]!.elements[1]!.vertical).toBe(true);
    expect(livePages[0]!.elements[1]!.extraTails).toHaveLength(1);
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

  it("preserves Japanese vertical reflow locale & cutCountOption through pending seed, commits live Konva pages via StudioExpandedToolUiStage, reverse-syncs to Pace Board + Living Spec Diff, and stages Motion Timeline seed", async () => {
    const projectId = "proj-closed-loop";
    const livingSpecKey = `toonstudio:story-living-spec:v1:${encodeURIComponent(projectId)}`;
    window.localStorage.setItem(
      livingSpecKey,
      JSON.stringify({
        schemaVersion: 1,
        projectId,
        state: createStoryLivingSpecState({ projectId }),
        cutApprovals: {},
        updatedAt: "2026-12-05T00:00:00.000Z",
      }),
    );

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="황궁 서고 1화 · 세로쓰기 리플로우"
        sourceSummaryKo="주간 70컷 마감 현장에서 일본어 세로쓰기 말풍선과 모션웹툰 타임라인을 한 번에 연동한다."
      />,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));
    fireEvent.click(screen.getByTestId("fresh-ideas-view-mode-canvas-layers"));
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-2-anchor-chorus-dual"));
    fireEvent.click(screen.getByTestId("fresh-ideas-canvas-locale-ja"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stage-canvas-seed-btn"));

    const stagedSeed = peekPendingStudioScriptSeed();
    expect(stagedSeed?.locale).toBe("ja");
    expect(stagedSeed?.jaTategaki).toBe(true);
    expect(stagedSeed?.cutCountOption).toBe(4);

    // Stage Motion Webtoon & Soundtrack timeline seed
    fireEvent.click(screen.getByTestId("fresh-ideas-stage-motion-timeline-btn"));
    const stagedMotion = peekPendingMotionTimelineSeed();
    expect(stagedMotion?.episode.cuts).toHaveLength(4);
    expect(stagedMotion?.srtCaptionsKo).toContain("-->");

    cleanup();

    // Inject through StudioExpandedToolUiStage with real onCommitSeededCanvasPages callback
    const committedBatches: readonly (readonly PageState[])[] = [];
    const onCommitSeededCanvasPages = vi.fn((pages: readonly PageState[]) => {
      (committedBatches as (readonly PageState[])[]).push(pages);
    });
    const onActivity = vi.fn();

    render(
      <StudioExpandedToolUiStage
        loaderId="story-find-replace-panel"
        primaryExportName="StudioStoryEditorFindReplace"
        loadedModule={{ StudioStoryEditorFindReplace }}
        projectId={projectId}
        onBack={vi.fn()}
        onActivity={onActivity}
        onCommitSeededCanvasPages={onCommitSeededCanvasPages}
      />,
    );

    fireEvent.click(screen.getByTestId("story-editor-apply-pending-seed-btn"));
    expect(onCommitSeededCanvasPages).toHaveBeenCalledTimes(1);
    const liveInjectedPages = committedBatches[0]!;
    const verticalBubbles = liveInjectedPages[0]!.elements.filter(
      (el) => el.type === "bubble" && el.vertical === true,
    );
    expect(verticalBubbles.length).toBeGreaterThanOrEqual(1);

    // Trigger canvas-to-script reverse sync -> publishes to Pace Board + enqueues Living Spec Diff proposal
    fireEvent.click(screen.getByTestId("story-editor-sync-canvas-to-script-btn"));
    expect(loadFreshIdeasBridgeEnvelope().storyboardToPace?.lensIndexTag).toBe("SYNC");
    const persistedLiving = JSON.parse(window.localStorage.getItem(livingSpecKey)!);
    expect(countPendingProposals(persistedLiving.state)).toBe(1);
  });
});
