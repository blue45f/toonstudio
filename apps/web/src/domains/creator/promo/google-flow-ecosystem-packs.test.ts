// @vitest-environment jsdom
import { createElement } from "react";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ATELIER_ART_DIRECTION_LOCK, GOOGLE_FLOW_URL } from "./google-flow-bridge";
import { planFlowBudget } from "./video-credit-budget";
import {
  buildGoogleFlowMusicPack,
  buildFlowBudgetText,
  buildGoogleFlowReferencePack,
  GOOGLE_FLOW_REFERENCE_PACK_FILENAME,
} from "./google-flow-ecosystem-packs";
import { emptyPromoProject, PROMO_DURATIONS, PROMO_STYLES, type PromoPanel, type PromoProject } from "./promo-model";
import { PromoGoogleFlowBridge } from "./PromoGoogleFlowBridge";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

const SAMPLE_PNG = "data:image/png;base64,aGVsbG8=";

function makeSampleProject(overrides: Partial<PromoProject> = {}): PromoProject {
  const panels: PromoPanel[] = [
    {
      id: "cut-1",
      src: SAMPLE_PNG,
      foregroundSrc: SAMPLE_PNG,
      description: "햇살 드는 아틀리에 창가에서 펜을 쥔 주인공",
      caption: "오늘 밤 이야기가 시작된다",
      motion: "push-in",
      fit: "cover",
      weight: 1,
      transition: "dissolve",
      effect: "none",
    },
    {
      id: "cut-2",
      src: SAMPLE_PNG,
      description: "소나무 정원이 내려다보이는 언덕 위 작업실 전경",
      caption: "비밀이 숨겨진 오래된 스케치북",
      motion: "pan-right",
      fit: "cover",
      weight: 1,
      transition: "fade",
      effect: "embers",
    },
  ];
  return {
    ...emptyPromoProject(),
    title: "푸른 아틀리에의 기록",
    synopsis: "오래된 종이 스케치북 속에서 깨어난 인물들과 함께 잃어버린 기억을 찾는 판타지 드라마",
    cta: "지금 첫 화 감상하기",
    ratio: "9:16",
    seconds: 15,
    style: "cinematic",
    panels,
    voiceStudio: {
      version: 1,
      captionMode: "scene",
      speakers: [
        { id: "spk-1", name: "서연", gender: "female", voiceKey: "ko-kr-female-1", presetId: "calm", rate: 1, pitch: 1, volume: 1 },
      ],
      clips: [
        { id: "clip-1", speakerId: "spk-1", panelId: "cut-1", text: "이 스케치북은 아직 끝나지 않았어.", startSec: 0.4, durationSec: 2.6 },
      ],
      pronunciations: [],
    },
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("buildFlowBudgetText", () => {
  it("무료·구독 범위와 미확인 잔액을 표시하며 실행 명령·가짜 과금 차단 보장을 만들지 않는다", () => {
    const unknown = buildFlowBudgetText(planFlowBudget({ plan: "ultra-20x" }), "별빛\n이야기");
    expect(unknown).toContain("영상 잔여 크레딧(직접 입력): 확인 필요");
    expect(unknown).toContain("음악");
    expect(unknown).not.toContain("25000");
    expect(unknown).not.toMatch(/gflow|paidOverageBlocked|curl |gemini-api/u);
    const known = buildFlowBudgetText(planFlowBudget({ plan: "ultra-20x", videoCredits: 50, imageGenerations: 600, musicCredits: 30000 }), "아틀리에");
    expect(known).toContain("배분 50cr");
    expect(known).toContain("영상 크레딧 0");
    expect(known).toContain("별도 잔여 크레딧 30000");
  });
});

describe("buildGoogleFlowReferencePack", () => {
  it("인물·배경·화풍 참고 자료를 현재 Flow 경로로 보내고 원고 이미지를 JSON에 넣지 않는다", () => {
    const project = makeSampleProject();
    const lockedPack = buildGoogleFlowReferencePack(project);

    expect(lockedPack.version).toBe(1);
    expect(lockedPack.targetTool).toBe("google-flow");
    expect(lockedPack.flowUrl).toBe("https://flow.google.com");
    expect(lockedPack.flowUrl).toBe(GOOGLE_FLOW_URL);
    expect(lockedPack.exportFilename).toBe("toonstudio-flow-references.json");
    expect(lockedPack.exportFilename).toBe(GOOGLE_FLOW_REFERENCE_PACK_FILENAME);
    expect(lockedPack.executionMode).toBe("plan-only");
    expect(lockedPack.slots.map((slot) => slot.kind)).toEqual(["subject", "scene", "style"]);
    expect(lockedPack.slots[0].prompt).toContain("서연");
    expect(lockedPack.slots[0].hasReferenceImage).toBe(true);
    expect(lockedPack.slots[1].prompt).toContain("오래된 종이 스케치북");
    expect(lockedPack.slots[1].prompt).toContain("embers");
    expect(lockedPack.slots[2].prompt).toContain(ATELIER_ART_DIRECTION_LOCK);
    expect(lockedPack.clipboardText).toContain(GOOGLE_FLOW_URL);

    const parsed = JSON.parse(lockedPack.exportJson) as { slots: unknown[]; executionMode: string };
    expect(parsed.executionMode).toBe("plan-only");
    expect(parsed.slots).toHaveLength(3);
    expect(lockedPack.exportJson).not.toContain(SAMPLE_PNG);

    const unlockedPack = buildGoogleFlowReferencePack(emptyPromoProject(), { applyAtelierArtDirectionLock: false });
    expect(unlockedPack.atelierArtDirectionLocked).toBe(false);
    expect(unlockedPack.slots[2].prompt).not.toContain(ATELIER_ART_DIRECTION_LOCK);
    expect(unlockedPack.slots[0].hasReferenceImage).toBe(false);
  });
});

describe("buildGoogleFlowMusicPack", () => {
  it("adapts BPM, instruments, 3-act emotional arc, and voiceover headroom across styles and durations", () => {
    const bpmLabels = new Set<string>();
    for (const style of PROMO_STYLES) {
      const pack = buildGoogleFlowMusicPack(makeSampleProject({ style }));
      bpmLabels.add(pack.bpmRange.label);
      expect(pack.estimatedCredits).toBeNull();
      expect(pack.creditPool).toBe("flow-music");
      expect(pack.musicUrl).toBe("https://www.flowmusic.app/");
      expect(pack.executionMode).toBe("plan-only");
      expect(pack.instrumentsKo.length).toBeGreaterThanOrEqual(4);
      expect(pack.arcSegments.map((seg) => seg.stage)).toEqual(["intro", "climax", "outro"]);
      expect(pack.hasVoiceoverHeadroom).toBe(true);
      expect(pack.musicPrompt).toContain("300Hz-2.5kHz");
      expect(pack.clipboardText).toContain(pack.musicPrompt);
    }
    expect(bpmLabels.size).toBe(4);

    for (const seconds of PROMO_DURATIONS) {
      const pack = buildGoogleFlowMusicPack(makeSampleProject({ seconds, voiceStudio: undefined, voiceover: null }), {
        hookArchetype: "action-beat-drop",
      });
      expect(pack.durationSeconds).toBe(seconds);
      expect(pack.arcSegments[0].startSec).toBe(0);
      expect(pack.arcSegments[0].endSec).toBe(pack.arcSegments[1].startSec);
      expect(pack.arcSegments[1].endSec).toBe(pack.arcSegments[2].startSec);
      expect(pack.arcSegments[2].endSec).toBe(seconds);
      expect(pack.hasVoiceoverHeadroom).toBe(false);
      expect(pack.musicPrompt).toContain("without vocals or lyrics");
    }

    const shortAction = buildGoogleFlowMusicPack(makeSampleProject({ style: "action", seconds: 10 }));
    const longAction = buildGoogleFlowMusicPack(makeSampleProject({ style: "action", seconds: 60 }));
    expect(shortAction.bpmRange.min).toBeGreaterThan(longAction.bpmRange.min);
  });
});

describe("PromoGoogleAiProPackSection mounted in PromoGoogleFlowBridge", () => {
  it("실제 잔액 입력 전에는 예산을 채우지 않고 영상·이미지·음악을 구분한다", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:flow-reference-pack");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(createElement(PromoGoogleFlowBridge, {
      project: makeSampleProject(), hookArchetype: "cliffhanger-0to3s", maxPanels: 12, onAttachPanel: vi.fn(),
    }));
    const disclosure = screen.getByTestId("flow-ai-pro-ecosystem-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    fireEvent.click(within(disclosure).getByText(/예고편 예산 짜기/u));
    const summary = within(disclosure).getByTestId("flow-budget-summary");
    const meter = within(disclosure).getByTestId("flow-budget-stack-meter");
    const subscription = within(disclosure).getByLabelText("현재 Google AI 구독");
    const video = within(disclosure).getByLabelText("영상 잔여 크레딧") as HTMLInputElement;
    expect(summary.textContent).toContain("구독과 영상 잔액 확인 필요");
    expect(video.value).toBe("");
    expect(meter.children).toHaveLength(0);

    fireEvent.change(subscription, { target: { value: "ultra-20x" } });
    expect(within(disclosure).getByTestId("flow-allotment-note").textContent).toContain("25000cr");
    expect(video.value).toBe("");
    expect(summary.textContent).toContain("확인 필요");
    fireEvent.change(video, { target: { value: "50" } });
    expect(summary.textContent).toContain("영상 예산 50 · 배분 50 · 미배분 0");
    fireEvent.change(within(disclosure).getByLabelText(/선택한 이미지 설정의 일일 잔여 횟수/u), { target: { value: "600" } });
    fireEvent.change(within(disclosure).getByLabelText(/음악 잔여 크레딧/u), { target: { value: "30000" } });
    expect(summary.textContent).toContain("영상 예산 50 · 배분 50");
    expect(within(disclosure).getByTestId("flow-budget-items").textContent).not.toMatch(/Whisk|Nano Banana|Music/u);
    expect(within(disclosure).getByTestId("flow-music-pack-section").textContent).toContain("음악 잔액 30000");
    expect(within(disclosure).getByTestId("flow-music-pack-section").textContent).not.toContain("5cr");

    fireEvent.click(within(disclosure).getByRole("button", { name: "제작 계획 복사" }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    expect(String(copyTextMock.mock.calls[0]?.[0] ?? "")).toContain("영상 잔여 크레딧(직접 입력): 50");
    expect(String(copyTextMock.mock.calls[0]?.[0] ?? "")).not.toContain("gflow");
    fireEvent.click(within(disclosure).getByRole("button", { name: "참고 자료 복사" }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(2));
    expect(String(copyTextMock.mock.calls[1]?.[0] ?? "")).toContain(GOOGLE_FLOW_URL);
    fireEvent.click(within(disclosure).getByRole("button", { name: "참고 자료 JSON 저장" }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    fireEvent.click(within(disclosure).getByRole("button", { name: "BGM 프롬프트 복사" }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(3));
    const musicLink = within(disclosure).getByRole("link", { name: "Flow Music 열기" });
    expect(musicLink.getAttribute("href")).toBe("https://www.flowmusic.app/");
    expect(musicLink.getAttribute("rel")).toBe("noopener noreferrer");

    fireEvent.change(video, { target: { value: "0" } });
    expect(summary.textContent).toContain("영상 예산 0 · 배분 0 · 미배분 0");
    fireEvent.change(video, { target: { value: "" } });
    expect(summary.textContent).toContain("확인 필요");
    fireEvent.change(subscription, { target: { value: "ultra-5x" } });
    expect(within(disclosure).getByTestId("flow-allotment-note").textContent).toContain("10000cr");
    expect(video.value).toBe("");
    expect(within(disclosure).getByTestId("flow-music-pack-section").textContent).toContain("확인 필요");

    for (const control of [...within(disclosure).getAllByRole("button"), ...within(disclosure).getAllByRole("link")]) {
      expect(control.className).toContain("min-h-11");
    }
    createObjectUrlSpy.mockRestore(); revokeObjectUrlSpy.mockRestore(); clickSpy.mockRestore();
  });
});
