// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LocalBridgeHealthPanel } from "./LocalBridgeHealthPanel";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("local bridge health", () => {
  it("only contacts fixed loopback on request and never reports unverified details", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, tokenVerified: false, gpu: { name: "DO NOT DISPLAY" }, ollama: { modelNames: ["SECRET"] } }) });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = render(<LocalBridgeHealthPanel />);
    container.querySelector("details")!.open = true;
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("페어링 토큰 (선택)"), { target: { value: "sample" } });
    fireEvent.click(screen.getByRole("button", { name: "상태 확인" }));
    await waitFor(() => expect(screen.getByText("브리지 연결됨 · 토큰 불일치")).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:48124/v1/bridge/health", expect.objectContaining({ method: "GET", credentials: "omit", redirect: "error", headers: { Accept: "application/json", "X-ToonStudio-Pair-Token": "sample" } }));
    expect(screen.queryByText(/DO NOT DISPLAY|SECRET/u)).toBeNull();
  });
  it("shows authenticated health details from the bridge and rejects invalid response", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, tokenVerified: true, gpu: { name: "Test GPU" }, ollama: { reachable: true, modelNames: ["model-a"] } }) }).mockResolvedValueOnce({ ok: true, json: async () => ({ ok: false }) });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = render(<LocalBridgeHealthPanel />);
    container.querySelector("details")!.open = true;
    fireEvent.click(screen.getByRole("button", { name: "상태 확인" }));
    await waitFor(() => expect(screen.getByText("GPU: Test GPU")).toBeTruthy());
    expect(screen.getByText("model-a")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "상태 확인" }));
    await waitFor(() => expect(screen.getByText(/로컬 브리지에 연결하지 못했어요/u)).toBeTruthy());
    expect(screen.queryByText("GPU: Test GPU")).toBeNull();
  });
});
