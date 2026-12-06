// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreditCascadePriorityPanel, type CreditCascadePriorityPanelProps } from "./CreditCascadePriorityPanel";
import {
  CREDIT_CASCADE_STORAGE_KEY,
  detectBrowserWebGpuSupport,
} from "./credit-cascade-policy";

function renderPanel(props: CreditCascadePriorityPanelProps = {}) {
  return render(
    <MemoryRouter initialEntries={["/studio/ai-lab"]}>
      <CreditCascadePriorityPanel {...props} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.removeItem(CREDIT_CASCADE_STORAGE_KEY);
});

afterEach(() => {
  cleanup();
  localStorage.removeItem(CREDIT_CASCADE_STORAGE_KEY);
});

describe("CreditCascadePriorityPanel", () => {
  it("3단계 워터폴 배너와 추가 과금 차단(₩0) 배지를 표시하고 기본 2순위(Google Gemini)를 활성화한다", () => {
    renderPanel({
      webGpuOverride: detectBrowserWebGpuSupport(null),
    });

    expect(screen.getByTestId("credit-cascade-active-tier-badge").textContent).toContain("2순위");
    expect(screen.getByTestId("credit-cascade-zero-overage-badge").textContent).toContain("추가 과금 차단(₩0 초과 방지)");
    expect(screen.getByTestId("credit-cascade-live-summary").textContent).toContain("Google Gemini");
    expect(screen.getByTestId("credit-cascade-live-summary").textContent).toContain("gemini-2.5-pro");
    expect(screen.getByTestId("cascade-service-row-google-gemini").getAttribute("data-active")).toBe("true");
    expect(screen.getByTestId("cascade-webgpu-status").textContent).toContain("WebGPU 미감지");
  });

  it("사용자 BYOK가 연결되면 1순위 사용자 키를 최우선 활성화하고 미연결 시 키 연결 콜백을 호출한다", () => {
    const onOpenSimpleByokSetup = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <CreditCascadePriorityPanel
          userByok={null}
          onOpenSimpleByokSetup={onOpenSimpleByokSetup}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("cascade-open-byok-btn"));
    expect(onOpenSimpleByokSetup).toHaveBeenCalledOnce();

    rerender(
      <MemoryRouter>
        <CreditCascadePriorityPanel
          userByok={{
            configured: true,
            providerId: "anthropic",
            providerLabelKo: "Anthropic Claude",
            modelId: "claude-sonnet-4-5",
            keyFingerprint: "sk-a••••8899",
            endpointUrl: "https://api.anthropic.com/v1",
            isLocalEndpoint: false,
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("credit-cascade-active-tier-badge").textContent).toContain("1순위");
    expect(screen.getByTestId("credit-cascade-tier-step-1").getAttribute("data-active")).toBe("true");
    expect(screen.getByTestId("credit-cascade-live-summary").textContent).toContain("Anthropic Claude");
    expect(screen.queryByTestId("cascade-open-byok-btn")).toBeNull();
  });

  it("원클릭 우선순위 이동으로 2순위 순서를 바꾸고 localStorage에 즉시 저장한다", () => {
    renderPanel();

    // Anthropic Claude를 Google Gemini 위로 올리면 1번 실행 풀로 즉시 승격된다
    fireEvent.click(screen.getByTestId("cascade-move-up-anthropic-claude"));

    const list = screen.getByTestId("credit-cascade-tier2-list");
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]?.getAttribute("data-testid")).toBe("cascade-service-row-anthropic-claude");
    expect(rows[1]?.getAttribute("data-testid")).toBe("cascade-service-row-google-gemini");
    expect(screen.getByTestId("cascade-service-row-anthropic-claude").getAttribute("data-active")).toBe("true");

    const stored = localStorage.getItem(CREDIT_CASCADE_STORAGE_KEY);
    expect(stored).toContain('"anthropic-claude","google-gemini"');

    // 기본 순서 복원 버튼으로 원복
    fireEvent.click(screen.getByTestId("cascade-reset-order-btn"));
    const resetRows = within(screen.getByTestId("credit-cascade-tier2-list")).getAllByRole("listitem");
    expect(resetRows[0]?.getAttribute("data-testid")).toBe("cascade-service-row-google-gemini");
  });

  it("모든 2순위 풀이 소진되면 3순위 로컬 GPU로 자동 전환하고 초기화로 복구한다", () => {
    renderPanel({
      webGpuOverride: detectBrowserWebGpuSupport({ gpu: {} }),
    });

    expect(screen.getByTestId("cascade-webgpu-status").textContent).toContain("WebGPU 사용 가능");

    const simulateBtn = screen.getByTestId("cascade-simulate-next-btn");
    // 1회 클릭: Google Gemini 소진 -> Anthropic Claude로 자동 전환
    fireEvent.click(simulateBtn);
    expect(screen.getByTestId("cascade-service-row-google-gemini").getAttribute("data-exhausted")).toBe("true");
    expect(screen.getByTestId("cascade-service-row-anthropic-claude").getAttribute("data-active")).toBe("true");
    expect(screen.getByTestId("credit-cascade-transition-notice").textContent).toContain("Anthropic Claude");

    // 나머지 5개 풀 모두 소진 -> 3순위 WebGPU 브라우저로 안전 전환
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(simulateBtn);
    }

    expect(screen.getByTestId("credit-cascade-active-tier-badge").textContent).toContain("3순위");
    expect(screen.getByTestId("credit-cascade-tier-step-3").getAttribute("data-active")).toBe("true");
    expect(screen.getByTestId("cascade-local-profile-webgpu-browser").getAttribute("data-selected")).toBe("true");
    expect(simulateBtn.hasAttribute("disabled")).toBe(true);

    // 소진 상태 초기화 시 다시 2순위 Google Gemini 활성으로 복귀
    fireEvent.click(screen.getByTestId("cascade-reset-exhaustion-btn"));
    expect(screen.getByTestId("credit-cascade-active-tier-badge").textContent).toContain("2순위");
    expect(screen.getByTestId("cascade-service-row-google-gemini").getAttribute("data-active")).toBe("true");
    expect(screen.queryByTestId("credit-cascade-transition-notice")).toBeNull();
  });

  it("점진적 공개 패널에서 VRAM 사양(8GB/12GB/24GB+) 권장 모델과 서비스별 안전 차단선을 변경한다", () => {
    renderPanel({
      localOllamaConnected: true,
      localComfyUiConnected: true,
    });

    const gpuDetails = screen.getByTestId("cascade-local-gpu-details");
    gpuDetails.setAttribute("open", "");
    fireEvent.click(screen.getByTestId("cascade-vram-tier-8gb"));
    expect(screen.getByTestId("cascade-vram-recommendation").textContent).toContain("Qwen2.5 7B");
    expect(screen.getByTestId("cascade-vram-recommendation").textContent).toContain("SDXL Turbo");

    fireEvent.click(screen.getByTestId("cascade-vram-tier-24gb-plus"));
    expect(screen.getByTestId("cascade-vram-recommendation").textContent).toContain("Qwen2.5 32B");

    const simDetails = screen.getByTestId("cascade-simulation-details");
    simDetails.setAttribute("open", "");
    fireEvent.click(screen.getByTestId("cascade-cutoff-google-gemini-80"));
    expect(screen.getByTestId("cascade-cutoff-badge-google-gemini").textContent).toContain("차단선 80%");

    fireEvent.click(screen.getByTestId("cascade-exhaust-google-gemini"));
    expect(screen.getByTestId("cascade-service-row-google-gemini").getAttribute("data-exhausted")).toBe("true");

    fireEvent.click(screen.getByTestId("cascade-restore-google-gemini"));
    expect(screen.getByTestId("cascade-service-row-google-gemini").getAttribute("data-exhausted")).toBe("false");
  });

  it("로컬 Ollama 또는 ComfyUI 연결 상태에서 2순위가 모두 소진되면 해당 로컬 GPU 프로파일로 전환한다", () => {
    const { rerender } = render(
      <MemoryRouter>
        <CreditCascadePriorityPanel
          localOllamaConnected
          localComfyUiConnected
          webGpuOverride={detectBrowserWebGpuSupport(null)}
        />
      </MemoryRouter>,
    );

    const simulateBtn = screen.getByTestId("cascade-simulate-next-btn");
    for (let i = 0; i < 6; i += 1) {
      fireEvent.click(simulateBtn);
    }

    expect(screen.getByTestId("credit-cascade-active-tier-badge").textContent).toContain("3순위");
    expect(screen.getByTestId("cascade-local-profile-ollama-local-gpu").getAttribute("data-selected")).toBe("true");
    expect(screen.getByTestId("credit-cascade-live-summary").textContent).toContain("qwen2.5:14b");

    rerender(
      <MemoryRouter>
        <CreditCascadePriorityPanel
          localOllamaConnected={false}
          localComfyUiConnected
          webGpuOverride={detectBrowserWebGpuSupport(null)}
        />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("cascade-local-profile-comfyui-local-gpu").getAttribute("data-selected")).toBe("true");
    expect(screen.getByTestId("credit-cascade-live-summary").textContent).toContain("FLUX.1-schnell");
  });

  it("Calm Atelier 접근성 기준(>= 44px 버튼, 번역투 없음, keep-all)을 충족한다", () => {
    renderPanel();
    const panel = screen.getByTestId("credit-cascade-priority-panel");
    expect(panel.className).toContain("[word-break:keep-all]");
    expect(panel.textContent).not.toMatch(/하는 것을 가능하게|직관적인 경험을 제공|원활한 워크플로우를 보장/u);

    const buttons = within(panel).getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.className).toContain("min-h-11");
    }
  });
});
