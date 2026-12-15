// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DialoguePageLike } from "../../lettering/studio-dialogue-batch";
import {
  clearPendingStudioScriptSeed,
  consumePendingStudioScriptSeed,
  consumePendingStudioScriptSeedForWork,
  peekPendingStudioScriptSeed,
  stagePendingStudioScriptSeed,
  STUDIO_PENDING_SCRIPT_SEED_KEY,
} from "../../lettering/studio-pending-script-seed";
import type { SeededScriptCanvasResult } from "../../lettering/studio-script-to-panels-seed";
import { StudioStoryEditorFindReplace } from "../../lettering/StudioStoryEditorFindReplace";
import { loadFreshIdeasBridgeEnvelope, resetFreshIdeasBridgeEnvelope } from "../pacing/spark-pace-motion-bridge";
import {
  clearPendingMotionTimelineSeed,
  peekPendingMotionTimelineSeed,
} from "./motion-timeline-bridge";
import { StudioFreshIdeasV2WorkbenchCard } from "../EditorialRemixWorkbenchCard";
import { countPendingProposals, createStoryLivingSpecState } from "../../planning/studio-story-living-spec-store";
import { StudioExpandedToolUiStage } from "../../studio-cuttoon-editor/StudioExpandedToolUiStage";
import { StudioLiveCanvasBridgeContext } from "../../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import type { PageState } from "../../project/page-state";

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

vi.mock("../../workspace/local-database-runtime", () => ({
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

describe("Fresh Ideas 720px Konva Balloon Double-Lobe, S-Curve Eye-Flow, Multi-Tail & Story Editor Handoff", () => {
  it("does not replay the earlier copy after applying a replacement kept in memory", () => {
    const base = {
      targetWorkId: "queued-work",
      scriptText: "[컷 1]\n화자: 예시",
      cutCount: 1,
      dialogueCount: 1,
      sourceLabelKo: "콘티",
    };
    stagePendingStudioScriptSeed({ ...base, packetId: "previous" });
    const failedWrite = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded");
    });
    try {
      stagePendingStudioScriptSeed({ ...base, packetId: "replacement" });
    } finally {
      failedWrite.mockRestore();
    }

    expect(consumePendingStudioScriptSeedForWork("queued-work")?.packetId).toBe("replacement");
    expect(consumePendingStudioScriptSeedForWork("queued-work")).toBeNull();
  });

  it("keeps queued handoffs for separate works until each is applied", () => {
    const base = { scriptText: "[컷 1]\n화자: 예시", cutCount: 1, dialogueCount: 1 };
    stagePendingStudioScriptSeed({ ...base, targetWorkId: "work-in-progress-a", packetId: "a", sourceLabelKo: "첫 콘티" });
    stagePendingStudioScriptSeed({ ...base, targetWorkId: "work-in-progress-b", packetId: "b", sourceLabelKo: "두 번째 콘티" });

    expect(window.sessionStorage.getItem("toonstudio:pending-script-seed:scope:work:work-in-progress-a")).not.toBeNull();
    expect(window.localStorage.getItem("toonstudio:pending-script-seed:scope:work:work-in-progress-a")).toBeNull();
    expect(consumePendingStudioScriptSeedForWork("work-in-progress-a")?.packetId).toBe("a");
    expect(consumePendingStudioScriptSeedForWork("work-in-progress-b")?.packetId).toBe("b");
  });

  it("renders 375px S-curve eye-flow + two-beat '//' double-lobe balloons, previews 720px doubleBubblePathData + chorus multi-tails + ja(세로) reflow, and executes Story Editor double-lobe merge/split & S-curve stagger", async () => {
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="황궁 서고 1화 · 봉인된 등불"
        targetWorkId="draft-session:konva-handoff-test"
        sourceSummaryKo="주간 70컷 마감 현장에서 1.35px 선굵기 기준선과 말풍선 여백을 먼저 고정해 반려율을 줄인다."
      />,
    );

    // 1. Generate 4-cut storyboard packet and edit Cut 3 (speech) with '//' two-beat pause
    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-count-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));

    const cut3Input = await screen.findByTestId("fresh-ideas-v3-cut-dialogue-input-3");
    fireEvent.change(cut3Input, {
      target: { value: "잠깐만… // 봉인된 등불이 푸른빛으로 깨어났어!" },
    });

    // 2. Verify 375px scroll simulator renders S-curve eye-flow SVG overlay & two-lobe balloon on Cut 3
    fireEvent.click(screen.getByTestId("fresh-ideas-mode-a-scroll-view-toggle"));
    expect(screen.getByTestId("fresh-ideas-375-eyeflow-svg")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-375-eyeflow-badge").textContent).toContain("S-커브 시선 유도");
    expect(screen.getByTestId("fresh-ideas-optical-balloon-3").textContent).toContain("잠깐만…");
    expect(screen.getByTestId("fresh-ideas-optical-balloon-3").textContent).toContain("봉인된 등불이");

    // 3. Switch to 720px Konva Balloon Layer preview: verify Cut 3 double-lobe SVG path, Cut 2 chorus-dual multi-tail, S-curve stagger, and ja(세로) reflow
    fireEvent.click(screen.getByTestId("fresh-ideas-view-mode-canvas-layers"));
    expect(screen.getByTestId("fresh-ideas-konva-svg-stage-3")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-canvas-tail-meta-3-1").textContent).toContain(
      "시간차 이중 로브 말풍선",
    );
    expect(screen.getByTestId("fresh-ideas-canvas-eyeflow-score").textContent).toContain("시선 유도");

    fireEvent.click(screen.getByTestId("fresh-ideas-canvas-eyeflow-stagger-toggle"));
    expect(
      screen.getByTestId("fresh-ideas-canvas-eyeflow-stagger-toggle").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("fresh-ideas-cut-2-anchor-chorus-dual"));
    expect(screen.getByTestId("fresh-ideas-konva-extra-tail-ray-2-1")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-canvas-tail-meta-2-1").textContent).toContain("합창 2갈래");

    fireEvent.click(screen.getByTestId("fresh-ideas-canvas-locale-ja"));
    expect(screen.getByTestId("fresh-ideas-canvas-locale-summary").textContent).toContain(
      "합창 꼬리 재스냅",
    );
    expect(screen.getByTestId("fresh-ideas-canvas-tail-meta-2-1").textContent).toContain("세로쓰기");
    fireEvent.click(screen.getByTestId("fresh-ideas-canvas-locale-ko"));

    const sfxBar = within(screen.getByTestId("fresh-ideas-cut-2-sfx-bar"));
    const effectButton = sfxBar.getAllByRole("button").find((button) =>
      button.getAttribute("data-testid")?.startsWith("fresh-ideas-cut-2-sfx-chip-"),
    )!;
    const presetId = effectButton.getAttribute("data-testid")?.replace("fresh-ideas-cut-2-sfx-chip-", "");
    fireEvent.click(effectButton);
    fireEvent.click(sfxBar.getByTestId("fresh-ideas-cut-2-sfx-shape-wave"));
    expect(screen.getByTestId("fresh-ideas-konva-svg-stage-2").querySelector("textPath")).toBeTruthy();

    expect(screen.getByTestId("fresh-ideas-canvas-kinetic-toggle").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("fresh-ideas-canvas-lighting-toggle").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("fresh-ideas-canvas-slant-toggle").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("fresh-ideas-canvas-transition-toggle").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-1-kinetic-focusLines"));
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-2-kinetic-speedVertical"));
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-1-lighting-night-lantern"));
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-2-lighting-backlight-rim"));
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-1-slant-dutch-right"));
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-2-slant-taper-up"));
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-1-transition-flash-white"));
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-4-transition-fade-black"));
    expect(screen.getByTestId("fresh-ideas-konva-frame-poly-1")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-konva-gutter-bridge-1")).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-cut-1-gutter-badge").textContent).toContain("여백");
    expect(
      screen.getByTestId("fresh-ideas-konva-svg-stage-1").querySelector("clipPath polygon"),
    ).toBeTruthy();
    expect(
      screen.getByTestId("fresh-ideas-konva-svg-stage-1").querySelector("[data-kinetic-type='focusLines'] line"),
    ).toBeTruthy();
    expect(
      screen.getByTestId("fresh-ideas-konva-svg-stage-1").querySelector("radialGradient"),
    ).toBeTruthy();
    expect(
      screen.getByTestId("fresh-ideas-konva-svg-stage-2").querySelector("linearGradient"),
    ).toBeTruthy();
    expect(screen.getByTestId("fresh-ideas-cut-1-wcag-badge").textContent).toContain("AA 통과");
    expect(
      screen.getByTestId("fresh-ideas-konva-svg-stage-2").querySelector("[data-kinetic-type='speedLines'] line"),
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId("fresh-ideas-cut-3-anchor-right"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stage-canvas-seed-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("fresh-ideas-stage-canvas-notice").textContent).toContain(
        "스토리 에디터 주입 예약 완료",
      ),
    );
    expect(peekPendingStudioScriptSeed()?.speakerAnchorPresetByCut?.[2]).toBe("chorus-dual");
    expect(peekPendingStudioScriptSeed()?.speakerAnchorPresetByCut?.[3]).toBe("right");
    expect(peekPendingStudioScriptSeed()?.sfxPresetByCut?.[2]).toBe(presetId);
    expect(peekPendingStudioScriptSeed()?.sfxShapeByCut?.[2]).toBe("wave");
    expect(peekPendingStudioScriptSeed()?.kineticPresetByCut?.[1]).toBe("focusLines");
    expect(peekPendingStudioScriptSeed()?.kineticPresetByCut?.[2]).toBe("speedVertical");
    expect(peekPendingStudioScriptSeed()?.lightingPresetByCut?.[1]).toBe("night-lantern");
    expect(peekPendingStudioScriptSeed()?.lightingPresetByCut?.[2]).toBe("backlight-rim");
    expect(peekPendingStudioScriptSeed()?.slantPresetByCut?.[1]).toBe("dutch-right");
    expect(peekPendingStudioScriptSeed()?.slantPresetByCut?.[2]).toBe("taper-up");
    expect(peekPendingStudioScriptSeed()?.autoPanelSlantGutter).toBe(true);
    expect(peekPendingStudioScriptSeed()?.gutterTransitionByCut?.[1]).toBe("flash-white");
    expect(peekPendingStudioScriptSeed()?.gutterTransitionByCut?.[4]).toBe("fade-black");
    expect(peekPendingStudioScriptSeed()?.autoGutterTransition).toBe(true);

    cleanup();

    // 4. Mount Story Editor -> inject pending seed (Cut 2 chorus extraTails + Cut 3 'double' variant)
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
        projectId="draft-session:konva-handoff-test"
        onApplyPages={onApplyPages}
        onSeedFromScript={onSeedFromScript}
      />,
    );

    fireEvent.click(screen.getByTestId("story-editor-apply-pending-seed-btn"));
    expect(onSeedFromScript).toHaveBeenCalledTimes(1);
    expect(livePages.flatMap((page) => page.elements).find((element) => element.sfxPresetId === presetId)?.textPath?.shape).toBe("wave");
    expect(livePages[0]!.elements.some((element) => element.type === "focusLines")).toBe(true);
    expect(
      livePages[0]!.elements.some(
        (element) => element.type === "speedLines" && element.direction === "vertical",
      ),
    ).toBe(true);
    expect(
      livePages[0]!.elements.some(
        (element) => element.type === "draw" && element.kind === "rect" && element.gradient?.type === "radial",
      ),
    ).toBe(true);
    expect(
      livePages[0]!.elements.some(
        (element) => element.type === "frame" && (element.points?.length ?? 0) === 8,
      ),
    ).toBe(true);
    expect(
      livePages[0]!.elements.some(
        (element) => element.gutterTransitionPresetId === "flash-white" && element.frameId === undefined,
      ),
    ).toBe(true);


    const cut2DlgId = seededResult!.bindings[1]!.dialogueBindings[0]!.elementId;
    const seededCut2El = livePages[0]!.elements.find((el) => el.id === cut2DlgId)!;
    expect(seededCut2El.extraTails).toHaveLength(1);

    const cut3DlgId = seededResult!.bindings[2]!.dialogueBindings[0]!.elementId;
    const seededCut3El = livePages[0]!.elements.find((el) => el.id === cut3DlgId)!;
    expect(seededCut3El.variant).toBe("double");
    expect(seededCut3El.tail).toBe("right");

    // 5. Test Story Editor 1-click consecutive speaker merge -> split -> S-curve eye-flow stagger
    const consecutiveSpeakerPages: readonly DialoguePageLike[] = [
      {
        id: "p-double",
        elements: [
          { id: "f-1", type: "frame", name: "컷 1 · MS", x: 48, y: 120, width: 624, height: 680 },
          {
            id: "b-seq-1",
            type: "bubble",
            variant: "round",
            name: "민수 대사",
            frameId: "f-1",
            order: 1,
            x: 210,
            y: 160,
            width: 300,
            height: 96,
            text: "첫 번째 호흡 대사",
          },
          {
            id: "b-seq-2",
            type: "bubble",
            variant: "round",
            name: "민수 대사",
            frameId: "f-1",
            order: 2,
            x: 212,
            y: 280,
            width: 300,
            height: 96,
            text: "바로 이어지는 두 번째 대사",
          },
          {
            id: "b-seq-3",
            type: "bubble",
            variant: "round",
            name: "서연 대사",
            frameId: "f-1",
            order: 3,
            x: 210,
            y: 430,
            width: 300,
            height: 96,
            text: "서연의 응답 대사",
          },
        ],
      },
    ];

    livePages = consecutiveSpeakerPages;
    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-double"
        onApplyPages={onApplyPages}
      />,
    );

    // Merge consecutive Min-su bubbles into a single 'double' balloon
    fireEvent.click(screen.getByTestId("story-editor-merge-double-lobe-btn"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "연속 대사 쌍 1건 병합",
    );
    expect(livePages[0]!.elements.filter((el) => el.type === "bubble")).toHaveLength(2);
    expect(livePages[0]!.elements.find((el) => el.id === "b-seq-1")?.variant).toBe("double");

    // Split back into 2 sequential bubbles
    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-double"
        onApplyPages={onApplyPages}
      />,
    );
    fireEvent.click(screen.getByTestId("story-editor-split-double-lobe-btn"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "이중 로브 말풍선 1건을 개별 연속 말풍선으로 분할",
    );
    expect(livePages[0]!.elements.filter((el) => el.type === "bubble")).toHaveLength(3);

    // Optimize S-curve horizontal stagger
    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-double"
        onApplyPages={onApplyPages}
      />,
    );
    fireEvent.click(screen.getByTestId("story-editor-stagger-eyeflow-btn"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "S-커브 리듬으로 교차 스태거 배치",
    );

    // 1-click camera-shot kinetic lines injection behind speech balloons
    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-double"
        onApplyPages={onApplyPages}
      />,
    );
    fireEvent.click(screen.getByTestId("story-editor-autostyle-kinetic-btn"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "집중선·스피드선 신규 1건",
    );
    expect(livePages[0]!.elements[0]!.type).toBe("frame");
    expect(livePages[0]!.elements[1]!.type).toBe("speedLines");

    // 1-click lighting atmosphere gradient + WCAG contrast check
    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-double"
        onApplyPages={onApplyPages}
      />,
    );
    fireEvent.click(screen.getByTestId("story-editor-autostyle-lighting-btn"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "조명 분위기 그라데이션 신규 1건",
    );
    expect(livePages[0]!.elements[0]!.type).toBe("frame");
    expect(livePages[0]!.elements[1]!.type).toBe("draw");
    expect(livePages[0]!.elements[1]!.kind).toBe("rect");

    // 1-click panel slant & scroll gutter rhythm
    livePages = [
      {
        ...livePages[0]!,
        elements: livePages[0]!.elements.map((el) =>
          el.id === "f-1" ? { ...el, name: "컷 1 · 더치 앵글 액션" } : el,
        ),
      },
    ];
    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-double"
        onApplyPages={onApplyPages}
      />,
    );
    fireEvent.click(screen.getByTestId("story-editor-autostyle-slant-btn"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "사선 폴리곤 프레임 1건",
    );
    expect(livePages[0]!.elements[0]!.points).toHaveLength(8);

    // 1-click inter-cut scroll gutter transition bridge
    livePages = [
      {
        ...livePages[0]!,
        elements: livePages[0]!.elements.map((el) =>
          el.id === "f-1" ? { ...el, name: "컷 1 · 더치 앵글 섬광 폭발" } : el,
        ),
      },
    ];
    rerender(
      <StudioStoryEditorFindReplace
        pages={livePages}
        currentPageId="p-double"
        onApplyPages={onApplyPages}
      />,
    );
    fireEvent.click(screen.getByTestId("story-editor-autostyle-transition-btn"));
    expect(screen.getByTestId("story-editor-find-replace-status").textContent).toContain(
      "컷 간 스크롤 전환 브리지 신규 1건",
    );
    expect(
      livePages[0]!.elements.some((el) => el.gutterTransitionPresetId === "flash-white"),
    ).toBe(true);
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
    expect(staged!.sourceLabelKo).not.toContain("pd_lead@toonstudio.internal");
    expect(staged!.scriptText).not.toContain("pd_lead@toonstudio.internal");
    expect(staged!.scriptText).not.toContain("010-4321-8765");
    expect(staged!.sourceLabelKo).toContain("내부 검수 브리프");
    expect(staged!.sourceLabelKo).not.toContain("pd_lead@toonstudio.internal");
    expect(window.sessionStorage.getItem(STUDIO_PENDING_SCRIPT_SEED_KEY)).not.toContain(
      "pd_lead@toonstudio.internal",
    );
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

    const failedWrite = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded");
    });
    try {
      stagePendingStudioScriptSeed({
        publicTemplate: true,
        packetId: "pkt-fallback",
        sourceLabelKo: "메모리 폴백 콘티",
        scriptText: "[컷 1]\n민수: 폴백 대사 정상 유지",
        cutCount: 1,
        dialogueCount: 1,
      });
    } finally {
      failedWrite.mockRestore();
    }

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
        targetWorkId={projectId}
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

    // Stage Motion Webtoon & Soundtrack timeline seed (including transition bridges & SFX cues)
    fireEvent.click(screen.getByTestId("fresh-ideas-cut-1-transition-flash-white"));
    fireEvent.click(screen.getByTestId("fresh-ideas-stage-motion-timeline-btn"));
    const stagedMotion = peekPendingMotionTimelineSeed();
    expect(stagedMotion?.episode.cuts).toHaveLength(4);
    expect(stagedMotion?.transitionBridgeCount).toBeGreaterThanOrEqual(2);
    expect(stagedMotion?.episode.cuts[1]?.transitionIn).toBe("flash");
    expect(stagedMotion?.episode.cuts[1]?.bgm.duckingDb).toBe(-3);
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
  it("only offers the pending seed to its target, then restores the full pre-import canvas", () => {
    const initial: PageState[] = [{
      id: "original-page", name: "Original manuscript", canvasH: 10, bg: "#eee",
      bgGrad: ["#fff", "#eee"], elements: [],
    }];
    stagePendingStudioScriptSeed({
      targetWorkId: "target-work", packetId: "test-packet", sourceLabelKo: "Test storyboard",
      scriptText: "[컷 1]\n화자: 예시입니다.\n\n[컷 2]\n화자: 다음 컷입니다.",
      cutCount: 2, dialogueCount: 2,
    });
    const committed = vi.fn<(pages: PageState[]) => void>();
    function CanvasFixture({ workId }: { workId: string }) {
      const [pages, setPages] = useState(initial);
      return <StudioLiveCanvasBridgeContext.Provider value={{
        projectId: workId,
        documentTitleKo: "Synthetic work",
        pages, currentPageId: "original-page",
        commitPages: (nextPages) => { committed(nextPages); setPages(nextPages); return true; },
      }}>
        <StudioExpandedToolUiStage
          loaderId="story-find-replace-panel" primaryExportName="StudioStoryEditorFindReplace"
          loadedModule={{ StudioStoryEditorFindReplace }} projectId={workId}
          onBack={vi.fn()} onActivity={vi.fn()}
        />
      </StudioLiveCanvasBridgeContext.Provider>;
    }
    const mounted = render(<CanvasFixture workId="unrelated-work" />);
    expect(screen.queryByTestId("story-editor-apply-pending-seed-btn")).toBeNull();
    mounted.rerender(<CanvasFixture workId="target-work" />);
    fireEvent.click(screen.getByTestId("story-editor-apply-pending-seed-btn"));
    const afterImport = committed.mock.calls[0]?.[0];
    expect(afterImport?.some((page) => page.elements.some((element) => element.type === "frame"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "치환 되돌리기" }));
    expect(committed.mock.lastCall?.[0]).toEqual(initial);
  });

});
