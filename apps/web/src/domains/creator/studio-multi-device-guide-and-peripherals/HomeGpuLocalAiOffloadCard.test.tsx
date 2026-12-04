// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HomeGpuLocalAiOffloadCard } from "./HomeGpuLocalAiOffloadCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("HomeGpuLocalAiOffloadCard live P2P guard & opt-in local bridge check", () => {
  it("never auto-fetches localhost on mount and evaluates real studio-edge-accelerators STUN/TURN policies", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { container } = render(
      <MemoryRouter>
        <HomeGpuLocalAiOffloadCard />
      </MemoryRouter>,
    );

    // Zero automatic loopback fetch on mount (prevents production HTTPS CSP noise)
    expect(fetchSpy).not.toHaveBeenCalled();

    // Exact 1-line bridge command is rendered and copyable
    expect(container.querySelector('[data-bridge-command="true"]')?.textContent).toBe(
      "npx toonstudio gpu-pair --serve",
    );
    expect(container.querySelector('[data-devices-integrations-link="true"]')?.getAttribute("href")).toBe(
      "/integrations",
    );

    // Default STUN direct path evaluates ALLOWED_STUN_DIRECT_P2P and AV1 hardware preview
    expect(container.querySelector("[data-guard-decision-code]")?.getAttribute("data-guard-decision-code")).toBe(
      "ALLOWED_STUN_DIRECT_P2P",
    );
    expect(container.querySelector('[data-viewport-preview-summary="true"]')?.textContent).toContain("AV1");

    // Switching to LAN direct evaluates ALLOWED_LAN_HOST_DIRECT
    fireEvent.click(screen.getByRole("button", { name: "같은 Wi-Fi 직결" }));
    expect(container.querySelector("[data-guard-decision-code]")?.getAttribute("data-guard-decision-code")).toBe(
      "ALLOWED_LAN_HOST_DIRECT",
    );

    // Switching to symmetric NAT TURN relay blocks 4K tile/stream and falls back to local-webgpu ($0)
    fireEvent.click(screen.getByRole("button", { name: "대칭 NAT (TURN 차단 검증)" }));
    expect(container.querySelector("[data-guard-decision-code]")?.getAttribute("data-guard-decision-code")).toBe(
      "BLOCKED_LARGE_RENDER_OVER_TURN",
    );
    const previewSummary = container.querySelector('[data-viewport-preview-summary="true"]');
    expect(previewSummary?.getAttribute("data-fallback-target")).toBe("local-webgpu");
    expect(previewSummary?.textContent).toContain("이 기기 그래픽 엔진(WebGPU)");
    expect(container.textContent).toContain("이 기기에서 직접 처리");
    expect(container.textContent).toContain("이 기기에서 처리");
    expect(container.textContent).toContain("이 기기에서 바로 처리합니다");
    expect(container.textContent).not.toContain("local-fallback");
  });

  it("checks 127.0.0.1:48124/v1/bridge/health only on explicit click with optional pair token header", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        pairingCode: "TS-HOME-9876",
        gpu: { name: "Apple M2 Max" },
        ollama: { reachable: true, modelNames: ["llama3.2:latest", "qwen2.5:7b"] },
        zeroCost: true,
        tokenVerified: true,
      }),
    } as Response);

    const { container } = render(
      <MemoryRouter>
        <HomeGpuLocalAiOffloadCard />
      </MemoryRouter>,
    );

    const tokenInput = screen.getByLabelText(/세션 페어링 토큰/u);
    fireEvent.change(tokenInput, { target: { value: "ts_pair_demo_token_value" } });
    fireEvent.click(screen.getByRole("button", { name: "로컬 브리지 연결 확인" }));

    await waitFor(() => {
      expect(container.querySelector("[data-local-bridge-status]")?.getAttribute("data-local-bridge-status")).toBe(
        "connected",
      );
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(calledUrl).toBe("http://127.0.0.1:48124/v1/bridge/health");
    expect((calledInit?.headers as Record<string, string>)["X-ToonStudio-Pair-Token"]).toBe(
      "ts_pair_demo_token_value",
    );
    expect(screen.getByText(/TS-HOME-9876/u)).toBeTruthy();
    expect(screen.getByText(/llama3\.2:latest, qwen2\.5:7b/u)).toBeTruthy();
    expect(screen.getByText(/토큰 검증: 일치/u)).toBeTruthy();

    // Unreachable local bridge falls back to honest Korean guidance
    fetchSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(screen.getByRole("button", { name: "로컬 브리지 연결 확인" }));
    await waitFor(() => {
      expect(container.querySelector("[data-local-bridge-status]")?.getAttribute("data-local-bridge-status")).toBe(
        "unreachable",
      );
    });
    const statusBox = container.querySelector('[data-local-bridge-status="unreachable"]');
    expect(statusBox?.textContent).toContain("npx toonstudio gpu-pair --serve");
  });
});
