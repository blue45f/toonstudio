// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import type { IntegrationRecipeTemplate } from "./integration-platform-types";
import { AutomationHubPage } from "./AutomationHubPage";
import { AutomationRecipeVisualHud } from "./AutomationRecipeVisualHud";
import { buildAutomationRecipesCsv } from "./automation-recipes-csv";

const templates: readonly IntegrationRecipeTemplate[] = [
  {
    id: "review-sync",
    name: "검수 일정 동기화",
    trigger: "review.requested",
    actions: ["calendar.create"],
  },
  {
    id: "publish-alert",
    name: "회차 공개 알림",
    trigger: "episode.published",
    actions: ["message.send"],
  },
];

const validateRecipe = vi.hoisted(() => vi.fn());

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => "creator-auto",
  listeners: new Set(),
}));

vi.mock("./integration-platform-client", () => ({
  integrationPlatformClient: {
    catalog: vi.fn(async () => ({
      generatedAt: "2026-11-01T00:00:00.000Z",
      providers: [],
      categories: [],
    })),
    recipes: vi.fn(async () => ({
      events: [],
      actions: [],
      templates,
    })),
    validateRecipe,
  },
}));

function LocationOut() {
  return <output data-testid="automation-url">{useLocation().search}</output>;
}

beforeEach(() => {
  localStorage.clear();
  setStudioUiExperienceLevel("simple");
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
  validateRecipe.mockResolvedValue({
    valid: true,
    executable: true,
    errors: [],
    warnings: [],
    recipeDigest: "sha-ok",
    plan: [],
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  setStudioUiExperienceLevel("simple");
  useI18n.setState({ lang: "ko" });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AutomationHubPage batch validation, URL filter & CSV export", () => {
  it("filters recipes with URL sync, validates all visible recipes, and builds UTF-8 BOM CSV", async () => {
    render(
      <MemoryRouter initialEntries={["/settings/automation"]}>
        <AutomationHubPage />
        <LocationOut />
      </MemoryRouter>,
    );

    expect(await screen.findByDisplayValue("검수 일정 동기화")).toBeTruthy();
    expect(screen.getByDisplayValue("회차 공개 알림")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "전체 검증" }));
    await waitFor(() => expect(validateRecipe).toHaveBeenCalledTimes(2));
    expect((await screen.findByText(/2개 레시피 검증 완료/u)).getAttribute("role")).toBe("status");

    fireEvent.change(screen.getByTestId("automation-recipe-search"), {
      target: { value: "회차 공개" },
    });
    expect(screen.getByTestId("automation-url").textContent).toContain("q=");
    expect(screen.queryByDisplayValue("검수 일정 동기화")).toBeNull();
    expect(screen.getByDisplayValue("회차 공개 알림")).toBeTruthy();

    const csv = buildAutomationRecipesCsv(
      [{ id: "r1", name: "검수 일정 동기화", trigger: "review.requested", enabled: true, actions: [{ type: "calendar.create", providerId: "google" }] }],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("r1,검수 일정 동기화,review.requested,true,calendar.create:google");
  });

  it("간편↔전문가 밀도 전환 시 리마운트 없이 파이프라인 공시를 동기화하고 보조 칩과 히어로 순서를 지킨다", async () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    const { container } = render(
      <MemoryRouter initialEntries={["/automation"]}>
        <AutomationHubPage />
      </MemoryRouter>,
    );

    const recipeInput = (await screen.findByDisplayValue("검수 일정 동기화")) as HTMLInputElement;
    const root = screen.getByTestId("automation-hub-root");
    const disclosure = screen.getByTestId("automation-pipeline-hud-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const hud = screen.getByTestId("automation-recipe-visual-hud");
    const recipesSection = screen.getByRole("region", { name: "자동화 레시피" });

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(disclosure.contains(hud)).toBe(true);
    expect(disclosure.querySelector("[data-page-extras-panel]")).toBeTruthy();
    expect(summary?.className).toContain("min-h-11");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/automation-pipeline:rotate-180");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    expect(recipesSection.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const heroAnchor = root.querySelector("[data-page-extra-anchor]");
    expect(heroAnchor).toBeTruthy();
    expect(disclosure.compareDocumentPosition(heroAnchor!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // 편집 중 밀도 전환에도 컴포넌트 리마운트 없이 입력 DOM과 초안 값이 유지된다.
    fireEvent.change(recipeInput, { target: { value: "검수 일정 초안 유지" } });
    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("automation-pipeline-hud-disclosure")).toBe(disclosure);
    expect(disclosure.open).toBe(true);
    expect(screen.getByDisplayValue("검수 일정 초안 유지")).toBe(recipeInput);

    // 음성을 시작하지 않고 밀도만 바꾸면 다른 화면의 음성을 취소하지 않는다.
    const brief = screen.getByTestId("automation-recipe-audio-btn");
    act(() => { setStudioUiExperienceLevel("simple"); });
    expect(cancel).not.toHaveBeenCalled();
    fireEvent.click(brief);
    expect(speak).not.toHaveBeenCalled();
    act(() => { setStudioUiExperienceLevel("expert"); });
    expect(disclosure.open).toBe(true);

    // 실제 음성이 오래 이어져도 공시를 닫으면 중지하고 버튼을 초기화한다.
    vi.useFakeTimers();
    try {
      fireEvent.click(brief);
      expect(speak).toHaveBeenCalledTimes(1);
      act(() => { vi.advanceTimersByTime(6000); });
      expect(brief.getAttribute("aria-pressed")).toBe("true");
      expect(cancel).not.toHaveBeenCalled();
      act(() => { setStudioUiExperienceLevel("simple"); });
      expect(root.getAttribute("data-ui-experience")).toBe("simple");
      expect(disclosure.open).toBe(false);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(brief.getAttribute("aria-pressed")).toBe("false");

      act(() => { setStudioUiExperienceLevel("expert"); });
      fireEvent.click(brief);
      expect(speak).toHaveBeenCalledTimes(2);
      disclosure.open = false;
      fireEvent(disclosure, new Event("toggle"));
      expect(cancel).toHaveBeenCalledTimes(2);
      expect(brief.getAttribute("aria-pressed")).toBe("false");
    } finally {
      vi.useRealTimers();
    }

    // 필터 칩과 오디오 가이드 토글 활성 상태는 보조 톤을 사용해 주 CTA(구성 저장)와 경쟁하지 않는다.
    const filterAll = screen.getByTestId("automation-filter-all");
    expect(filterAll.className).toContain("border-accent/60");
    expect(filterAll.className).toContain("bg-accent-soft");
    expect(filterAll.className).toContain("text-accent");
    expect(filterAll.className).not.toContain("text-on-accent");

    const filterEnabled = screen.getByTestId("automation-filter-enabled");
    fireEvent.click(filterEnabled);
    expect(filterEnabled.getAttribute("aria-pressed")).toBe("true");
    expect(filterEnabled.className).toContain("border-accent/60");
    expect(filterEnabled.className).toContain("bg-accent-soft");
    expect(filterEnabled.className).toContain("text-accent");
    expect(filterEnabled.className).not.toContain("text-on-accent");

    const audioToggle = screen.getByTestId("automation-hub-guide-audio-toggle");
    fireEvent.click(audioToggle);
    expect(audioToggle.getAttribute("aria-pressed")).toBe("true");
    expect(audioToggle.className).toContain("border-accent/60");
    expect(audioToggle.className).toContain("bg-accent-soft");
    expect(audioToggle.className).toContain("text-accent");
    expect(audioToggle.className).not.toContain("text-on-accent");
    expect(screen.getByTestId("automation-hub-guide-audio-player")).toBeTruthy();
    expect(container.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
  });

  it("자동화 HUD와 공용 HUD가 하나의 음성 소유권을 공유하고 이전 HUD를 닫아도 새 음성을 그대로 둔다", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    const show = (shared: boolean, active: boolean) => <>
      {shared ? <SurfaceTelemetryAudioHud key="shared" title="공용 HUD" segments={[]} /> : null}
      <AutomationRecipeVisualHud key="automation" active={active} recipes={[]} validations={{}} />
    </>;
    const { rerender, unmount } = render(show(true, false));
    fireEvent.click(screen.getByTestId("surface-telemetry-audio-btn"));
    expect(speak).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
    rerender(show(true, true));
    rerender(show(true, false));
    expect(cancel).not.toHaveBeenCalled();
    expect(screen.getByTestId("surface-telemetry-audio-btn").getAttribute("aria-pressed")).toBe("true");

    rerender(show(true, true));
    fireEvent.click(screen.getByTestId("automation-recipe-audio-btn"));
    expect(speak).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("surface-telemetry-audio-btn").getAttribute("aria-pressed")).toBe("false");
    rerender(show(false, true));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("automation-recipe-audio-btn").getAttribute("aria-pressed")).toBe("true");
    unmount();
    expect(cancel).toHaveBeenCalledTimes(2);
  });
});
