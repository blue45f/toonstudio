// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";

import { StudioMcpCliBridgePanel } from "./StudioMcpCliBridgePanel";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioMcpCliBridgePanel", () => {
  it("툴을 선택하면 해당 CLI 실행 명령과 Zero-Bill 가드 포함 MCP 설정을 갱신한다", () => {
    render(<StudioMcpCliBridgePanel />);

    fireEvent.click(screen.getByRole("option", { name: /studio\.canvas\.apply_scene_fx/u }));

    expect(screen.getByText(/pnpm run studio:cli -- call studio\.canvas\.apply_scene_fx/u)).toBeTruthy();
    expect(screen.getByText(/"toonstudio"/u)).toBeTruthy();
    expect(screen.getByText(/"TOONSTUDIO_ZERO_BILL_GUARD": "1"/u)).toBeTruthy();
  });

  it("API 호출 실패 시 ok: true로 거짓 성공하지 않고 ok: false와 정직한 오프라인 안내를 표시한다", async () => {
    vi.spyOn(studioEcosystemClient, "triageSupport").mockRejectedValueOnce(new Error("network offline"));
    render(<StudioMcpCliBridgePanel />);

    fireEvent.click(screen.getByRole("option", { name: /studio\.support\.triage/u }));
    fireEvent.click(screen.getByRole("button", { name: "브라우저 즉시 실행 테스트" }));

    await waitFor(() => {
      const output = screen.getByRole("status").textContent ?? "";
      const parsed = JSON.parse(output) as { ok: boolean; mode: string; error: string; note: string };
      expect(parsed.ok).toBe(false);
      expect(parsed.mode).toBe("offline-preview");
      expect(parsed.error).toContain("network offline");
      expect(parsed.note).toContain("오프라인");
    });
  });
});
