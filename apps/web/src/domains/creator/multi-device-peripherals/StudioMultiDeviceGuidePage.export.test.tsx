// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearStudioHardwareCommandBusForTest } from "../hardware-command-bus";
import { BROWSER_PROBE_PRESETS, probeBrowserHardwareCapabilities } from "./browser-hardware-capability-probe";
import {
  buildMultiDeviceGuideCsv,
  escapeMultiDeviceCsvCell,
  readMultiDeviceUrlState,
} from "./multi-device-guide-csv";
import { PERIPHERAL_KEYMAP_PRESETS } from "./peripheral-bus-adapters";
import { StudioMultiDeviceGuidePage } from "./StudioMultiDeviceGuidePage";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

beforeEach(() => {
  vi.clearAllMocks();
  clearStudioHardwareCommandBusForTest();
  window.history.replaceState({}, "", "/devices");
});

afterEach(() => {
  cleanup();
  clearStudioHardwareCommandBusForTest();
  window.history.replaceState({}, "", "/devices");
});

describe("multi-device-guide-csv", () => {
  it("prepends UTF-8 BOM, guards formula cells, and parses preset/focus query params", () => {
    expect(escapeMultiDeviceCsvCell("=SUM(1,2)")).toBe('"\'=SUM(1,2)"');
    expect(readMultiDeviceUrlState("?preset=coloring-background&focus=vrm")).toEqual({
      preset: "coloring-background",
      focus: "vrm",
    });

    const report = probeBrowserHardwareCapabilities(BROWSER_PROBE_PRESETS["chrome-desktop"]);
    const csv = buildMultiDeviceGuideCsv(
      report,
      "coloring-background",
      PERIPHERAL_KEYMAP_PRESETS["coloring-background"].bindings,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("브라우저호환,");
    expect(csv).toContain("단축키매핑,pedal-left,coloring-background");
  });
});

describe("StudioMultiDeviceGuidePage URL sync & CSV export (router-less safe)", () => {
  it("hydrates ?preset=coloring-background, updates URL on switch, copies link, and exports CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:devices-csv");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    window.history.replaceState({}, "", "/devices?preset=coloring-background");
    render(<StudioMultiDeviceGuidePage probeEnvOverride={BROWSER_PROBE_PRESETS["chrome-desktop"]} />);

    expect(screen.getByRole("button", { name: "채색·배경 집중" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "한 손 접근성" }));
    expect(window.location.search).toBe("?preset=one-hand-accessibility");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "단축키 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(
        `${window.location.origin}/devices?preset=one-hand-accessibility`,
      );
    });
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "단축키 링크 복사됨" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "단축키·호환성 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
