// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import type { PersonalCloudConnectionStatus, PersonalCloudProviderId } from "../save-first/personal-cloud-client";
import { PersonalCloudConnectionPanel } from "../studio-shell/PersonalCloudConnectionPanel";
import type { PersonalCloudConnectionsController } from "../studio-shell/usePersonalCloudConnections";

import { StudioCreditMaximizerPanel } from "./StudioCreditMaximizerPanel";
import {
  AI_STUDIO_ALLOCATION_PRESETS,
  AI_STUDIO_BILLING_BASIS_LABEL_KO,
  AI_STUDIO_RESERVE_BUFFER_PCT,
  AI_STUDIO_SAFE_CUTOFF_PCT,
  EXPIRY_PRIORITY_WATERFALL,
  buildNotebookLmWorldBibleBundle,
  planAiStudioMonthlyAllocation,
  resolveActiveWaterfallPools,
} from "./google-pro-credit-maximizer";

const BANNED_HYPE_PATTERN =
  /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|하는 것을 가능하게|직관적인 경험을 제공/u;

function createMockCloudController(
  overrides: Partial<Record<PersonalCloudProviderId, Partial<PersonalCloudConnectionStatus>>> = {},
): PersonalCloudConnectionsController {
  const base: readonly PersonalCloudConnectionStatus[] = [
    {
      provider: "google-drive",
      label: "Google Drive",
      configured: true,
      connected: false,
      reason: null,
      accountLabel: null,
      scope: [],
      accessTokenExpiresAt: null,
      updatedAt: null,
      lastUsedAt: null,
      ...overrides["google-drive"],
    },
    {
      provider: "dropbox",
      label: "Dropbox",
      configured: true,
      connected: false,
      reason: null,
      accountLabel: null,
      scope: [],
      accessTokenExpiresAt: null,
      updatedAt: null,
      lastUsedAt: null,
      ...overrides.dropbox,
    },
    {
      provider: "onedrive",
      label: "OneDrive",
      configured: true,
      connected: false,
      reason: null,
      accountLabel: null,
      scope: [],
      accessTokenExpiresAt: null,
      updatedAt: null,
      lastUsedAt: null,
      ...overrides.onedrive,
    },
  ];

  return {
    connections: base,
    loading: false,
    error: null,
    busyProvider: null,
    statusFor: (provider) => base.find((entry) => entry.provider === provider) ?? null,
    reload: vi.fn().mockResolvedValue(undefined),
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn().mockResolvedValue(undefined),
  };
}

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
  vi.restoreAllMocks();
});

describe("google-pro-credit-maximizer domain", () => {
  it("소멸 주기 우선순위 4계층 워터폴이 일일 리셋→매월 소멸→보유 잔액→₩0 로컬 순서와 무과금 원칙을 지킨다", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    expect(EXPIRY_PRIORITY_WATERFALL.map((tier) => tier.id)).toEqual([
      "daily-reset",
      "monthly-expiring",
      "retained-balance",
      "local-zero-cost",
    ]);
    expect(EXPIRY_PRIORITY_WATERFALL.map((tier) => tier.rank)).toEqual([1, 2, 3, 4]);
    for (const tier of EXPIRY_PRIORITY_WATERFALL) {
      expect(tier.zeroAdditionalBillingKrw).toBe(0);
      expect(tier.pools.length).toBeGreaterThanOrEqual(3);
    }

    const serialized = JSON.stringify(EXPIRY_PRIORITY_WATERFALL);
    expect(serialized).toContain("10,000 Neurons/일");
    expect(serialized).toContain("Gemini 무료 일일 할당");
    expect(serialized).toContain("일일 무료 50크레딧");
    expect(serialized).toContain("월 1,000크레딧");
    expect(serialized).toContain(AI_STUDIO_BILLING_BASIS_LABEL_KO);
    expect(serialized).toContain("NotebookLM Plus");
    expect(serialized).toContain("Whisk");
    expect(serialized).toContain("Google Drive 구독 스토리지");
    expect(serialized).toContain("13,000 RPM");
    expect(serialized).toContain("Meshy 보유 크레딧");
    expect(serialized).toContain("연결 MCP 무료 슬롯");
    expect(serialized).toContain("Rust WASM64");
    expect(serialized).toContain("WebGPU / WebNN");
    expect(serialized).toContain("내 집 PC P2P");
    expect(serialized).toContain("Ollama");

    expect(serialized).not.toMatch(/\$\s?\d+/u);
    expect(serialized).not.toMatch(BANNED_HYPE_PATTERN);

    const filtered = resolveActiveWaterfallPools(new Set(["meshy-retained-credits", "cloudflare-workers-ai-daily"]));
    const dailyTier = filtered.find((tier) => tier.id === "daily-reset");
    const retainedTier = filtered.find((tier) => tier.id === "retained-balance");
    expect(dailyTier?.pools.some((pool) => pool.id === "cloudflare-workers-ai-daily")).toBe(true);
    expect(retainedTier?.pools.some((pool) => pool.id === "meshy-retained-credits")).toBe(false);
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("planAiStudioMonthlyAllocation이 95% 안전 차단선과 5% 여유 버퍼, 초과 결제 ₩0을 정확히 정규화한다", () => {
    for (const preset of AI_STUDIO_ALLOCATION_PRESETS) {
      const plan = planAiStudioMonthlyAllocation(preset.weights);
      expect(plan.safeCutoffPct).toBe(AI_STUDIO_SAFE_CUTOFF_PCT);
      expect(plan.reserveBufferPct).toBe(AI_STUDIO_RESERVE_BUFFER_PCT);
      expect(plan.overageBillingKrw).toBe(0);
      expect(plan.billingBasisLabelKo).toBe(AI_STUDIO_BILLING_BASIS_LABEL_KO);

      const normSum =
        plan.normalizedWeights.visionQaPct
        + plan.normalizedWeights.ttsRehearsalPct
        + plan.normalizedWeights.longScriptPct;
      expect(normSum).toBe(100);

      const effSum =
        plan.effectiveBudgetShares.visionQaPct
        + plan.effectiveBudgetShares.ttsRehearsalPct
        + plan.effectiveBudgetShares.longScriptPct;
      expect(effSum).toBe(95);
      expect(effSum + plan.effectiveBudgetShares.reserveBufferPct).toBe(100);
      expect(plan.lanes).toHaveLength(3);
      expect(plan.setupChecklistKo.length).toBeGreaterThanOrEqual(3);
    }

    const equalSplit = planAiStudioMonthlyAllocation({
      visionQaPct: 1,
      ttsRehearsalPct: 1,
      longScriptPct: 1,
    });
    expect(
      equalSplit.normalizedWeights.visionQaPct
      + equalSplit.normalizedWeights.ttsRehearsalPct
      + equalSplit.normalizedWeights.longScriptPct,
    ).toBe(100);
    expect(
      equalSplit.effectiveBudgetShares.visionQaPct
      + equalSplit.effectiveBudgetShares.ttsRehearsalPct
      + equalSplit.effectiveBudgetShares.longScriptPct,
    ).toBe(95);

    const invalidFallback = planAiStudioMonthlyAllocation({
      visionQaPct: -10,
      ttsRehearsalPct: Number.NaN,
      longScriptPct: 0,
    });
    expect(invalidFallback.normalizedWeights).toEqual({
      visionQaPct: 45,
      ttsRehearsalPct: 25,
      longScriptPct: 30,
    });

    const extremeOverflowGuard = planAiStudioMonthlyAllocation({
      visionQaPct: 1e308,
      ttsRehearsalPct: 1e308,
      longScriptPct: 1e308,
    });
    expect(
      extremeOverflowGuard.normalizedWeights.visionQaPct
      + extremeOverflowGuard.normalizedWeights.ttsRehearsalPct
      + extremeOverflowGuard.normalizedWeights.longScriptPct,
    ).toBe(100);
    expect(
      extremeOverflowGuard.effectiveBudgetShares.visionQaPct
      + extremeOverflowGuard.effectiveBudgetShares.ttsRehearsalPct
      + extremeOverflowGuard.effectiveBudgetShares.longScriptPct,
    ).toBe(95);
  });

  it("buildNotebookLmWorldBibleBundle이 구조화 마크다운과 두 가지 오디오 오버뷰 프롬프트를 생성한다", () => {
    const bundle = buildNotebookLmWorldBibleBundle({
      title: "별빛 옥상 공방",
      genre: "일상 · 치유",
      characterNotes: "- 민서: 말수가 적고 메모로 답함",
      episodeSynopsisOrScript: "1화에서 낡은 만년필이 옥상 화분 밑에서 발견된다.",
      audioFocus: "reader-promo-podcast",
    });

    expect(bundle.fileName).toBe("notebooklm-world-bible-별빛-옥상-공방.md");
    expect(bundle.markdownContent).toContain("# 별빛 옥상 공방 — 원고 바이블 (NotebookLM Plus 소스용)");
    expect(bundle.markdownContent).toContain("일상 · 치유");
    expect(bundle.markdownContent).toContain("민서: 말수가 적고 메모로 답함");
    expect(bundle.markdownContent).toContain("낡은 만년필");
    expect(bundle.markdownContent).toContain("독자 홍보 팟캐스트");
    expect(bundle.markdownContent).toContain("편집자 설정 모순 검수 브리핑");
    expect(bundle.activeAudioPromptKo).toBe(bundle.audioOverviewPrompts["reader-promo-podcast"].promptKo);
    expect(bundle.sourceCharCount).toBe(bundle.markdownContent.length);
    expect(bundle.markdownContent).not.toMatch(/\$\s?\d+/u);
    expect(bundle.markdownContent).not.toMatch(BANNED_HYPE_PATTERN);

    const fallbackBundle = buildNotebookLmWorldBibleBundle({
      title: "   ",
      genre: "",
      characterNotes: "",
      episodeSynopsisOrScript: "",
    });
    expect(fallbackBundle.fileName).toMatch(/^notebooklm-world-bible.*\.md$/u);
    expect(fallbackBundle.audioFocus).toBe("editor-continuity-briefing");
  });
});

describe("StudioCreditMaximizerPanel", () => {
  it("Calm Atelier 마크업, 4계층 SVG 워터폴, 95% 배분 프리셋 전환과 min-h-11 접근성 계약을 충족한다", () => {
    render(<StudioCreditMaximizerPanel />);

    const panel = screen.getByTestId("studio-credit-maximizer-panel");
    expect(panel.getAttribute("data-ink")).toBe("panel");
    expect(panel.className).toContain("atelier-surface-card");
    expect(panel.className).toContain("ink-frame");
    expect(panel.className).toContain("[word-break:keep-all]");
    expect(panel.textContent).not.toMatch(/\$\s?\d+/u);
    expect(panel.textContent).not.toMatch(BANNED_HYPE_PATTERN);
    expect(panel.textContent).toContain(AI_STUDIO_BILLING_BASIS_LABEL_KO);

    const svg = screen.getByTestId("expiry-waterfall-svg");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(within(screen.getByTestId("expiry-waterfall-tier-list")).getAllByTestId(/^expiry-tier-/u)).toHaveLength(4);

    for (const button of within(panel).getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }

    const longArcBtn = screen.getByTestId("ai-studio-preset-long-arc-bible");
    fireEvent.click(longArcBtn);
    expect(longArcBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("ai-studio-lane-long-script").textContent).toContain("비중 60%");
    expect(screen.getByTestId("ai-studio-allocation-gauge").getAttribute("aria-label")).toContain("안전 버퍼 5%");
  });

  it("NotebookLM Plus 원고 바이블 입력 편집, 클립보드 복사 및 .md 다운로드를 지원한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:notebooklm-test");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(<StudioCreditMaximizerPanel />);

    fireEvent.change(screen.getByTestId("notebooklm-title-input"), {
      target: { value: "한강 심야 서점" },
    });
    fireEvent.click(screen.getByTestId("notebooklm-audio-focus-reader-promo-podcast"));

    expect(screen.getByTestId("notebooklm-markdown-preview").textContent).toContain("# 한강 심야 서점 — 원고 바이블");
    expect(screen.getByTestId("notebooklm-audio-focus-reader-promo-podcast").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("notebooklm-copy-markdown-btn"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("# 한강 심야 서점"));
    });
    expect(screen.getByTestId("notebooklm-action-status").textContent).toContain("복사했어요");

    fireEvent.click(screen.getByTestId("notebooklm-copy-prompt-btn"));
    await waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("독자 홍보 팟캐스트"));
    });

    fireEvent.click(screen.getByTestId("notebooklm-download-md-btn"));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(anchorClickSpy).toHaveBeenCalledOnce();
    expect(screen.getByTestId("notebooklm-action-status").textContent).toContain(".md");
    await waitFor(
      () => {
        expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:notebooklm-test");
      },
      { timeout: 12_000 },
    );
  });

  it("표시 언어가 영어(en)일 때 워터폴·프리셋·바이블 미리보기와 복사 안내를 영어로 렌더링한다", async () => {
    useI18n.setState({ lang: "en" });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<StudioCreditMaximizerPanel />);

    const panel = screen.getByTestId("studio-credit-maximizer-panel");
    expect(panel.textContent).toContain("Google AI Pro Credit Planner");
    expect(panel.textContent).toContain("4-Tier Waterfall Spending Shortest-Expiry Free & Plan Pools First");
    expect(panel.textContent).toContain("AI Studio 95% Safety-Cutoff Monthly Presets");
    expect(panel.textContent).not.toMatch(/\$\s?\d+/u);
    expect(panel.textContent).not.toMatch(/[가-힣]/u);

    const longArcBtn = screen.getByTestId("ai-studio-preset-long-arc-bible");
    fireEvent.click(longArcBtn);
    expect(screen.getByTestId("ai-studio-lane-long-script").textContent).toContain("60% share");
    expect(screen.getByTestId("ai-studio-allocation-gauge").getAttribute("aria-label")).toContain("Safety Buffer 5%");

    expect(screen.getByTestId("notebooklm-markdown-preview").textContent).toContain("# Seoul Midnight Pawnshop — World Bible");
    fireEvent.click(screen.getByTestId("notebooklm-copy-prompt-btn"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Editor Continuity Audit Briefing"));
    });
    expect(screen.getByTestId("notebooklm-action-status").textContent).toContain("Copied Audio Overview custom prompt.");
  });
});

describe("PersonalCloudConnectionPanel Google Drive AI Pro storage badge", () => {
  it("google-drive 카드에만 Google AI Pro 구독 스토리지 대용량 백업 안내 배지를 표시한다", () => {
    const controller = createMockCloudController();
    render(<PersonalCloudConnectionPanel locale="ko" controller={controller} />);

    const badges = screen.getAllByTestId("google-drive-ai-pro-storage-badge");
    expect(badges).toHaveLength(1);
    const badgeText = badges[0]?.textContent ?? "";
    expect(badgeText).toContain("Google AI Pro");
    expect(badgeText).toContain(".toon");
    expect(badgeText).toContain(".glb");
    expect(badgeText).toContain(".mp4");
  });
});
