// @vitest-environment jsdom
import { createElement } from "react";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ATELIER_ART_DIRECTION_LOCK, GOOGLE_FLOW_DAILY_FREE_CREDITS, GOOGLE_FLOW_PRO_MONTHLY_CREDITS } from "./google-flow-bridge";
import {
  buildGoogleFlowMusicPack,
  buildGoogleWhiskThreeSlotPack,
  GOOGLE_FLOW_BUDGET_PRESETS,
  GOOGLE_FLOW_BUDGET_UNIT_SPECS,
  GOOGLE_FLOW_MUSIC_CREDITS_PER_TRACK,
  GOOGLE_WHISK_PACK_FILENAME,
  GOOGLE_WHISK_URL,
  planGoogleAiProMonthlyFlowBudget,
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

describe("planGoogleAiProMonthlyFlowBudget", () => {
  it("exposes illustrative unit credit costs and allocates all 4 presets with zero rollover waste on 1,000cr and 50cr pools", () => {
    expect(GOOGLE_FLOW_BUDGET_UNIT_SPECS.map((spec) => [spec.id, spec.unitCredits])).toEqual([
      ["veo-3-1-fast", 10],
      ["veo-3-1-quality", 20],
      ["flow-cover-still", 2],
      ["whisk-animate", 10],
      ["flow-music-bgm", 5],
    ]);

    for (const pool of ["pro-monthly", "free-daily"] as const) {
      const expectedTotal = pool === "pro-monthly" ? GOOGLE_FLOW_PRO_MONTHLY_CREDITS : GOOGLE_FLOW_DAILY_FREE_CREDITS;
      for (const preset of GOOGLE_FLOW_BUDGET_PRESETS) {
        const plan = planGoogleAiProMonthlyFlowBudget({
          pool,
          presetId: preset.id,
          projectTitle: "푸른 아틀리에",
          aspectRatio: "16:9",
        });

        expect(plan.totalCredits).toBe(expectedTotal);
        expect(plan.paidOverageBlocked).toBe(true);
        expect(plan.allocatedCredits + plan.remainingCredits).toBe(expectedTotal);
        expect(plan.remainingCredits).toBe(0);
        expect(plan.utilizationPct).toBe(100);
        const sumFromItems = plan.items.reduce((acc, item) => acc + item.allocatedCredits, 0);
        expect(sumFromItems).toBe(plan.allocatedCredits);
        expect(plan.items.every((item) => item.allocatedCredits === item.units * item.unitCredits)).toBe(true);
        expect(plan.gflowBatchScript).toContain("toonstudio design-tools --check flow-credits");
        expect(plan.gflowBatchScript).toContain("# gflow data download");
        expect(plan.gflowBatchScript.split("\n").filter((line) => !line.startsWith("# "))).toEqual([
          "toonstudio design-tools --check flow-credits",
        ]);
        expect(plan.expiryPolicyNoteKo).toContain("배분 예시");
      }
    }

    const trailer = planGoogleAiProMonthlyFlowBudget({ pool: "pro-monthly", presetId: "trailer-sprint" });
    const veoSum = trailer.items
      .filter((item) => item.id === "veo-3-1-fast" || item.id === "veo-3-1-quality")
      .reduce((acc, item) => acc + item.allocatedCredits, 0);
    expect(veoSum).toBe(800);

    const motion = planGoogleAiProMonthlyFlowBudget({ pool: "pro-monthly", presetId: "motion-webtoon-cuts" });
    expect(motion.items.find((item) => item.id === "whisk-animate")?.units).toBe(44);

    const cover = planGoogleAiProMonthlyFlowBudget({ pool: "pro-monthly", presetId: "cover-style-explore" });
    expect(cover.items.find((item) => item.id === "flow-cover-still")?.units).toBe(250);
  });

  it("supports custom weights, arbitrary remaining pools, shell-safe escaping, and performs zero browser storage writes", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const oddPool = planGoogleAiProMonthlyFlowBudget({
      pool: "pro-monthly",
      totalCreditsOverride: 73,
      presetId: "balanced-zero-waste",
      projectTitle: "별빛's $(whoami)\n웹툰",
      aspectRatio: "9:16",
    });
    expect(oddPool.totalCredits).toBe(73);
    expect(oddPool.remainingCredits).toBe(0);
    expect(oddPool.allocatedCredits).toBe(73);
    expect(oddPool.gflowBatchScript).toContain("별빛'\\''s");
    expect(oddPool.gflowBatchScript).not.toContain("\n웹툰");

    const qualityOnly = planGoogleAiProMonthlyFlowBudget({
      pool: "free-daily",
      customWeights: {
        "veo-3-1-fast": 0,
        "veo-3-1-quality": 100,
        "flow-cover-still": 0,
        "whisk-animate": 0,
        "flow-music-bgm": 0,
      },
    });
    expect(qualityOnly.items.find((item) => item.id === "veo-3-1-quality")?.units).toBe(2);
    expect(qualityOnly.allocatedCredits).toBe(40);
    expect(qualityOnly.remainingCredits).toBe(10);

    const invalidFallback = planGoogleAiProMonthlyFlowBudget({
      totalCreditsOverride: 0,
      customWeights: { "veo-3-1-fast": -5, "veo-3-1-quality": Number.NaN },
    });
    expect(invalidFallback.allocatedCredits).toBe(0);
    expect(invalidFallback.remainingCredits).toBe(0);

    const overflowWeights = planGoogleAiProMonthlyFlowBudget({
      pool: "pro-monthly",
      customWeights: {
        "veo-3-1-fast": 1e308,
        "veo-3-1-quality": 1e308,
        "flow-cover-still": 1e308,
        "whisk-animate": 1e308,
        "flow-music-bgm": 1e308,
      },
    });
    expect(Number.isNaN(overflowWeights.utilizationPct)).toBe(false);
    expect(overflowWeights.allocatedCredits).toBe(1000);
    expect(overflowWeights.remainingCredits).toBe(0);
    expect(overflowWeights.items.reduce((acc, item) => acc + item.sharePct, 0)).toBeCloseTo(100, 1);

    const unreachableMod5 = planGoogleAiProMonthlyFlowBudget({
      totalCreditsOverride: 65,
      customWeights: {
        "veo-3-1-fast": 50,
        "veo-3-1-quality": 50,
        "flow-cover-still": 0,
        "whisk-animate": 0,
        "flow-music-bgm": 0,
      },
    });
    expect(unreachableMod5.allocatedCredits).toBe(60);
    expect(unreachableMod5.remainingCredits).toBe(5);
    expect(setItemSpy).not.toHaveBeenCalled();

    setItemSpy.mockRestore();
  });
});

describe("buildGoogleWhiskThreeSlotPack", () => {
  it("builds Subject/Scene/Style 3-slot prompts, clean JSON export, and official Whisk URL", () => {
    const project = makeSampleProject();
    const lockedPack = buildGoogleWhiskThreeSlotPack(project);

    expect(lockedPack.version).toBe(1);
    expect(lockedPack.targetTool).toBe("google-whisk");
    expect(lockedPack.whiskUrl).toBe("https://labs.google/fx/tools/whisk");
    expect(lockedPack.whiskUrl).toBe(GOOGLE_WHISK_URL);
    expect(lockedPack.exportFilename).toBe("toonstudio-google-whisk-pack.json");
    expect(lockedPack.exportFilename).toBe(GOOGLE_WHISK_PACK_FILENAME);
    expect(lockedPack.paidOverageBlocked).toBe(true);
    expect(lockedPack.slots.map((slot) => slot.kind)).toEqual(["subject", "scene", "style"]);
    expect(lockedPack.slots[0].prompt).toContain("서연");
    expect(lockedPack.slots[0].hasReferenceImage).toBe(true);
    expect(lockedPack.slots[1].prompt).toContain("오래된 종이 스케치북");
    expect(lockedPack.slots[1].prompt).toContain("embers");
    expect(lockedPack.slots[2].prompt).toContain(ATELIER_ART_DIRECTION_LOCK);
    expect(lockedPack.clipboardText).toContain(GOOGLE_WHISK_URL);

    const parsed = JSON.parse(lockedPack.exportJson) as { slots: unknown[]; paidOverageBlocked: boolean };
    expect(parsed.paidOverageBlocked).toBe(true);
    expect(parsed.slots).toHaveLength(3);
    expect(lockedPack.exportJson).not.toContain(SAMPLE_PNG);

    const unlockedPack = buildGoogleWhiskThreeSlotPack(emptyPromoProject(), { applyAtelierArtDirectionLock: false });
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
      expect(pack.estimatedCredits).toBe(GOOGLE_FLOW_MUSIC_CREDITS_PER_TRACK);
      expect(pack.paidOverageBlocked).toBe(true);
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
  it("renders progressive disclosure, switches pools/presets, copies scripts/prompts, exports Whisk JSON, and satisfies UI hygiene", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:whisk-pack");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      createElement(PromoGoogleFlowBridge, {
        project: makeSampleProject(),
        hookArchetype: "cliffhanger-0to3s",
        maxPanels: 12,
        onAttachPanel: vi.fn(),
      }),
    );

    const disclosure = screen.getByTestId("flow-ai-pro-ecosystem-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    fireEvent.click(within(disclosure).getByText(/예고편 예산 짜기/u));

    expect(within(disclosure).getByTestId("flow-budget-summary").textContent).toContain("예산 50 · 배분 50 · 미배분 0");
    const meter = within(disclosure).getByTestId("flow-budget-stack-meter");
    expect(meter.getAttribute("aria-hidden")).toBe("true");
    const estimate = planGoogleAiProMonthlyFlowBudget({ pool: "free-daily" });
    expect(meter.children.length).toBe(estimate.items.filter((item) => item.sharePct > 0).length);

    // Default to the daily allowance and keep the full Pro budget optional
    expect(within(disclosure).getByRole("button", { name: "일일 무료 50cr" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(disclosure).getByRole("button", { name: "Google AI Pro 월 1,000cr" }));
    expect(within(disclosure).getByTestId("flow-budget-summary").textContent).toContain("예산 1000 · 배분 1000 · 미배분 0");
    expect(meter.children.length).toBe(5);
    fireEvent.click(within(disclosure).getByRole("button", { name: "일일 무료 50cr" }));
    expect(within(disclosure).getByTestId("flow-budget-summary").textContent).toContain("예산 50 · 배분 50 · 미배분 0");

    fireEvent.click(within(disclosure).getByRole("button", { name: "Google AI Pro 월 1,000cr" }));
    fireEvent.click(within(disclosure).getByRole("button", { name: "표지·화풍 집중" }));
    expect(within(disclosure).getByTestId("flow-budget-items").textContent).toContain("250장");

    // Copy monthly CLI, copy Whisk 3-slot, export Whisk JSON, verify Whisk link, copy Music BGM
    fireEvent.click(within(disclosure).getByRole("button", { name: /예산과 명령 예시 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    expect(String(copyTextMock.mock.calls[0]?.[0] ?? "")).toContain("toonstudio design-tools --check flow-credits");

    fireEvent.click(within(disclosure).getByRole("button", { name: /Whisk 3슬롯 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(2));
    expect(String(copyTextMock.mock.calls[1]?.[0] ?? "")).toContain(GOOGLE_WHISK_URL);

    fireEvent.click(within(disclosure).getByRole("button", { name: /Whisk 팩 JSON 저장/u }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    const whiskLink = within(disclosure).getByRole("link", { name: /Google Whisk 열기/u });
    expect(whiskLink.getAttribute("href")).toBe(GOOGLE_WHISK_URL);
    expect(whiskLink.getAttribute("target")).toBe("_blank");
    expect(whiskLink.getAttribute("rel")).toBe("noopener noreferrer");

    fireEvent.click(within(disclosure).getByRole("button", { name: /BGM 프롬프트 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(3));
    expect(String(copyTextMock.mock.calls[2]?.[0] ?? "")).toContain("BPM");

    // All buttons & links enforce >= 44px touch target (min-h-11)
    for (const control of [...within(disclosure).getAllByRole("button"), ...within(disclosure).getAllByRole("link")]) {
      expect(control.className).toContain("min-h-11");
    }

    // Zero banned AI hype words or fabricated dollar figures
    const renderedText = disclosure.textContent ?? "";
    expect(renderedText).not.toMatch(/극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우/u);
    expect(renderedText).not.toMatch(/\$\s?\d+/u);

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
