// @vitest-environment jsdom

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Component, type ComponentType, type ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AutoQaCollabHubPanel } from "./AutoQaCollabHubPanel";
import { BrushWasm3dFrontierHubPanel } from "./BrushWasm3dFrontierHubPanel";
import { CreatorLabHardwareHubPanel } from "./CreatorLabHardwareHubPanel";
import { Csp3dUpgradeHubPanel } from "./Csp3dUpgradeHubPanel";
import { OpenEcosystemWorkflowHubPanel } from "./OpenEcosystemWorkflowHubPanel";

/**
 * 허브의 모듈을 하나도 빼지 않고 실제로 열어 본다.
 * 탭 하나가 그리다 멈추면 작업실 화면 전체가 오류 화면으로 바뀌므로, 어느 모듈이 멈췄는지 이름으로 알려 준다.
 */
const HUBS: readonly (readonly [string, ComponentType, () => Promise<unknown>])[] = [
  ["자동·협업 검수", AutoQaCollabHubPanel, () => import("./auto-qa-collab-panels-pack")],
  ["브러시·연산", BrushWasm3dFrontierHubPanel, () => import("./brush-wasm-frontier-panels-pack")],
  ["창작자 랩", CreatorLabHardwareHubPanel, () => import("./creator-hardware-lab-panels-pack")],
  ["작화·3D", Csp3dUpgradeHubPanel, () => import("./three-d-character-panels-pack")],
  ["개방형 작업 흐름", OpenEcosystemWorkflowHubPanel, () => import("./open-ecosystem-panels-pack")],
];

class CrashBoundary extends Component<{ readonly onCrash: (error: unknown) => void; readonly children: ReactNode }, { readonly crashed: boolean }> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override componentDidCatch(error: unknown) {
    this.props.onCrash(error);
  }

  override render() {
    return this.state.crashed ? null : this.props.children;
  }
}

const initialLanguage = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  // React가 잡힌 오류를 다시 출력하므로, 결과는 아래 목록으로만 본다.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useI18n.setState({ lang: initialLanguage });
});

const moduleTriggers = () => new Map([
  ...[...document.querySelectorAll<HTMLElement>('[data-testid="studio-hub-calm-tab-navigator"] > [role="tablist"] > [role="tab"]')]
    .map((tab) => [tab.id.slice(tab.id.lastIndexOf("-tab-") + "-tab-".length), tab] as const),
  ...[...document.querySelectorAll<HTMLElement>("[data-hub-module-id]")]
    .map((button) => [button.dataset.hubModuleId ?? "", button] as const),
]);

describe("허브의 모든 모듈이 실제로 열린다", () => {
  it.each(HUBS)("%s", async (_name, Hub, loadPack) => {
    await loadPack();
    const problems: string[] = [];
    let crash: unknown = null;
    const mount = async () => {
      crash = null;
      await act(async () => {
        render(<MemoryRouter><CrashBoundary onCrash={(error) => { crash = error; }}><Hub /></CrashBoundary></MemoryRouter>);
      });
      await act(() => vi.dynamicImportSettled());
    };

    await mount();
    const total = Number(document.querySelector<HTMLElement>("[data-total-tabs]")?.dataset.totalTabs);
    const ids = [...moduleTriggers().keys()];
    expect(ids).toHaveLength(total);

    for (const id of ids) {
      const trigger = moduleTriggers().get(id);
      if (!trigger) throw new Error(`${id} 모듈을 여는 버튼이 없습니다.`);
      await act(async () => { fireEvent.click(trigger); });
      await act(() => vi.dynamicImportSettled());
      if (crash) {
        problems.push(`${id}: ${crash instanceof Error ? crash.message : String(crash)}`);
        cleanup();
        await mount();
        continue;
      }
      const panel = document.querySelector<HTMLElement>(`[role="tabpanel"][id$="-panel-${id}"]`);
      if (!panel?.textContent || /불러오는 중(?:입니다|이에요)…$/u.test(panel.textContent)) problems.push(`${id}: 열었지만 내용이 나타나지 않음`);
    }

    expect(problems).toEqual([]);
  }, 180_000);
});
