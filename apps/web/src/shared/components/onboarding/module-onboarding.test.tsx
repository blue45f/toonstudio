// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ModuleOnboarding, ModuleOnboardingFor } from "./ModuleOnboarding";
import { MODULE_ONBOARDING_GUIDES } from "./module-guides";
import {
  MODULE_ONBOARDING_MAX_STEPS,
  readModuleOnboardingState,
  rememberModuleOnboardingState,
  shouldShowModuleOnboarding,
  visibleModuleOnboardingSteps,
} from "./module-onboarding-model";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("모듈 온보딩 카탈로그", () => {
  it("주요 모듈 안내가 단계 상한과 짧은 문구를 지킨다", () => {
    const ids = Object.keys(MODULE_ONBOARDING_GUIDES);
    expect(ids).toEqual(expect.arrayContaining(["planning", "stage", "drawing", "review", "export", "market", "messages"]));
    for (const guide of Object.values(MODULE_ONBOARDING_GUIDES)) {
      expect(guide.steps.length).toBeGreaterThan(0);
      expect(guide.steps.length).toBeLessThanOrEqual(MODULE_ONBOARDING_MAX_STEPS);
      for (const step of guide.steps) {
        expect(step.title.ko.length).toBeLessThanOrEqual(20);
        expect(step.body.ko.length).toBeLessThanOrEqual(60);
      }
    }
  });

  it("단계가 넘치면 앞 단계만 쓴다", () => {
    const guide = {
      moduleId: "x",
      version: 1,
      title: { ko: "제목", en: "Title" },
      steps: Array.from({ length: 6 }, (_, i) => ({
        id: `s${i}`,
        title: { ko: `단계${i}`, en: `Step ${i}` },
        body: { ko: "본문", en: "Body" },
      })),
    };
    expect(visibleModuleOnboardingSteps(guide)).toHaveLength(MODULE_ONBOARDING_MAX_STEPS);
  });
});

describe("모듈 온보딩 표시", () => {
  it("한 단계씩 넘기고 끝까지 보면 기억한다", () => {
    const onClose = vi.fn();
    const view = render(<ModuleOnboarding guide={MODULE_ONBOARDING_GUIDES.review!} onClose={onClose} />);
    expect(screen.getByText("1/3")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    expect(screen.getByText("2/3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /이전/ }));
    expect(screen.getByText("1/3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    fireEvent.click(screen.getByRole("button", { name: /다음/ }));
    fireEvent.click(screen.getByRole("button", { name: /시작하기/ }));
    expect(onClose).toHaveBeenCalledWith("done");
    expect(readModuleOnboardingState(MODULE_ONBOARDING_GUIDES.review!)).toBe("done");
    view.unmount();
    render(<ModuleOnboarding guide={MODULE_ONBOARDING_GUIDES.review!} />);
    expect(screen.queryByText("검수·협업 시작하기")).toBeNull();
  });

  it("건너뛰기는 기억하지 않고 다시 보지 않기는 기억한다", () => {
    const view = render(<ModuleOnboarding guide={MODULE_ONBOARDING_GUIDES.market!} />);
    fireEvent.click(screen.getByRole("button", { name: /건너뛰기/ }));
    expect(shouldShowModuleOnboarding(MODULE_ONBOARDING_GUIDES.market!)).toBe(true);
    view.unmount();
    render(<ModuleOnboarding guide={MODULE_ONBOARDING_GUIDES.market!} />);
    fireEvent.click(screen.getByRole("button", { name: "다시 보지 않기" }));
    expect(shouldShowModuleOnboarding(MODULE_ONBOARDING_GUIDES.market!)).toBe(false);
    expect(readModuleOnboardingState(MODULE_ONBOARDING_GUIDES.market!)).toBe("dismissed");
  });

  it("버전이 오르면 다시 한 번 보여 준다", () => {
    rememberModuleOnboardingState(MODULE_ONBOARDING_GUIDES.messages!, "done");
    expect(shouldShowModuleOnboarding(MODULE_ONBOARDING_GUIDES.messages!)).toBe(false);
    expect(shouldShowModuleOnboarding({ ...MODULE_ONBOARDING_GUIDES.messages!, version: 2 })).toBe(true);
  });

  it("버튼은 모두 44px 이상이고 없는 모듈은 그리지 않는다", () => {
    render(<ModuleOnboardingFor moduleId="review" />);
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }
    cleanup();
    render(<ModuleOnboardingFor moduleId="no-such-module" />);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
