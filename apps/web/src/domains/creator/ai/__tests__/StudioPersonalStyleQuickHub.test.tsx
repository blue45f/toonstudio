// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  StudioPersonalStyleQuickHub,
  StudioPersonalStyleQuickHubDialog,
} from "../StudioPersonalStyleQuickHub";

const HUB_PATH = resolve(
  process.cwd(),
  "apps/web/src/domains/creator/ai/StudioPersonalStyleQuickHub.tsx",
);

beforeAll(async () => {
  await Promise.all([
    import("../../pro-drawing-ppt-suite/three-d-character-panels-pack"),
    import("../../pro-drawing-ppt-suite/brush-wasm-frontier-panels-pack"),
    import("../../pro-drawing-ppt-suite/open-ecosystem-panels-pack"),
  ]);
}, 60_000);

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioPersonalStyleQuickHub", () => {
  it("지금 작업에 화풍 적용/진단 요약 헤더와 1클릭 프리셋 전환이 동작한다", async () => {
    const onApply = vi.fn();
    render(
      <StudioPersonalStyleQuickHub
        workTitle="별빛 아래 12화"
        currentBrushName="G펜 Pro"
        onApplyStyleSummary={onApply}
      />,
    );

    const header = screen.getByTestId("personal-style-quick-summary-header");
    expect(within(header).getByRole("heading", { name: "지금 작업에 화풍 적용/진단" })).toBeTruthy();
    expect(header.textContent).toContain("별빛 아래 12화");
    expect(header.textContent).toContain("G펜 Pro");
    expect(header.textContent).toContain("한국 수묵 무림");

    const atelierPanel = await screen.findByTestId("atelier-style-ondevice-panel");
    expect(within(atelierPanel).getByTestId("atelier-style-compare-svg").getAttribute("data-style-id")).toBe("korean-sumi-murim");

    fireEvent.click(screen.getByTestId("personal-style-preset-rofan-watercolor-jewel"));
    expect(screen.getByTestId("personal-style-status-banner").textContent).toContain("로판 수채 보석");

    const updatedAtelierPanel = await screen.findByTestId("atelier-style-ondevice-panel");
    expect(within(updatedAtelierPanel).getByTestId("atelier-style-compare-svg").getAttribute("data-style-id")).toBe("rofan-watercolor-jewel");

    fireEvent.click(screen.getByTestId("personal-style-apply-diagnose-btn"));
    expect(onApply).toHaveBeenCalledWith({
      suiteId: "atelier-style-ondevice-ai",
      presetId: "rofan-watercolor-jewel",
      presetLabel: "로판 수채 보석",
      workTitle: "별빛 아래 12화",
    });
    expect(screen.getByTestId("personal-style-status-banner").textContent).toContain("외부 전송 0B");
  });

  it("5종 개인화 화풍 엔진 탭을 1클릭으로 지연 전환한다", async () => {
    render(<StudioPersonalStyleQuickHub />);

    expect(await screen.findByTestId("atelier-style-ondevice-panel")).toBeTruthy();

    fireEvent.click(screen.getByTestId("personal-style-suite-tab-federated-style-lora"));
    expect(await screen.findByTestId("federated-lora-stream-panel")).toBeTruthy();

    fireEvent.click(screen.getByTestId("personal-style-suite-tab-auto-style-dna-pipeline"));
    expect(await screen.findByTestId("style-dna-metrics-grid")).toBeTruthy();

    fireEvent.click(screen.getByTestId("personal-style-suite-tab-global-reflow-dna"));
    expect(await screen.findByTestId("perspective-camera-readout")).toBeTruthy();

    fireEvent.click(screen.getByTestId("personal-style-suite-tab-style-shader-pack-exchange"));
    const packPanel = await screen.findByTestId("pack-seal-badge");
    expect(packPanel.closest('[data-style-shader-pack-exchange="true"]')).toBeTruthy();

    expect(screen.getAllByRole("tab")).toHaveLength(5);
    expect(within(screen.getByRole("group", { name: "화풍 프리셋 빠른 선택" })).getAllByRole("button")).toHaveLength(4);
  });

  it("영어 로케일에서 허브 크롬과 전환 엔진 UI에 한글이 누수되지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    render(<StudioPersonalStyleQuickHub locale="en" workTitle="Episode 12" currentBrushName="G-Pen" />);

    const header = screen.getByTestId("personal-style-quick-summary-header");
    const tablist = screen.getByRole("tablist", { name: "5 Personalized Art Style Engines" });
    expect(header.textContent).not.toMatch(/[가-힣]/u);
    expect(tablist.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("personal-style-apply-diagnose-btn").textContent).toContain("Apply & Diagnose");

    const atelierPanel = await screen.findByTestId("atelier-style-ondevice-panel");
    expect(within(atelierPanel).getByRole("heading", { level: 2 }).textContent).not.toMatch(/[가-힣]/u);

    fireEvent.click(screen.getByTestId("personal-style-suite-tab-federated-style-lora"));
    const loraPanel = await screen.findByTestId("federated-lora-stream-panel");
    expect(loraPanel.textContent).not.toMatch(/[가-힣]/u);

    fireEvent.click(screen.getByTestId("personal-style-suite-tab-style-shader-pack-exchange"));
    const packRoot = (await screen.findByTestId("pack-seal-badge")).closest('[data-style-shader-pack-exchange="true"]') as HTMLElement;
    expect(within(packRoot).getByRole("heading", { level: 2 }).textContent).not.toMatch(/[가-힣]/u);
    expect(within(packRoot).getByTestId("pack-seal-badge").textContent).not.toMatch(/[가-힣]/u);
  });

  it("모달 래퍼는 Escape 및 닫기 버튼으로 닫히고 호출 버튼으로 초점을 복원한다", async () => {
    const onCloseSpy = vi.fn();
    function DialogHost() {
      const [open, setOpen] = useState(true);
      const triggerRef = useRef<HTMLButtonElement>(null);
      return (
        <div>
          <button ref={triggerRef} type="button" data-testid="mock-trigger" onClick={() => setOpen(true)}>
            내 화풍
          </button>
          <StudioPersonalStyleQuickHubDialog
            open={open}
            onClose={() => {
              onCloseSpy();
              setOpen(false);
            }}
            triggerRef={triggerRef}
            workTitle="모달 테스트 원고"
            currentBrushName="연필 4B"
          />
        </div>
      );
    }

    render(<DialogHost />);
    const trigger = screen.getByTestId("mock-trigger");

    expect(screen.getByRole("dialog", { name: "나만의 화풍 · Style DNA (5종 엔진)" })).toBeTruthy();
    expect(await screen.findByTestId("atelier-style-ondevice-panel")).toBeTruthy();

    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "나만의 화풍 · Style DNA (5종 엔진)" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("personal-style-hub-close-btn"));
    expect(onCloseSpy).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Calm Atelier 토큰·>=44px 컨트롤·lazyRetry·무슬롭 코드 계약을 만족한다", () => {
    const source = readFileSync(HUB_PATH, "utf8");
    expect(source.split("\n").length).toBeLessThanOrEqual(800);
    expect(source).toContain("lazyRetry(");
    expect(source).not.toMatch(/\bReact\.lazy\b|\blazy\(/u);
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|violet/iu);
    expect(source).not.toMatch(/Sparkles|transition-all|backdrop-blur|font-black|animate-pulse/u);

    render(<StudioPersonalStyleQuickHub />);
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.className).toContain("min-h-11");
    }
  });
});
