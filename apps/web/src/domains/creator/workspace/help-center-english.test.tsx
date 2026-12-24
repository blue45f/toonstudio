// @vitest-environment jsdom

/** 영어 화면의 도움말 센터(용어·진단·복구·라이선스·버그 리포트)에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioHelpHubDialog } from "../inspector/StudioHelpHubDialog";
import { estimateStudioOpfsQuota } from "../storage/opfs-asset-store";
import { studioRecoveryActions } from "../storage/recovery-guide";
import { StudioHelpCenterDialog } from "../StudioHelpCenterDialog";
import { STUDIO_SAFE_MODE_FULL_QUALITY } from "../studio-reliability-status-store";

import { STUDIO_BUG_REPORT_EXCLUDED, STUDIO_BUG_REPORT_INCLUDED } from "./bug-report-package";
import { buildStudioDiagnosticsReport, formatStudioDiagnosticsText } from "./device-diagnostics";
import { bugReportLine, engineAreaName, recoveryActionCopy } from "./help-center-names";
import { studioEngineLicenseTable } from "./third-party-notices";

import type { StudioHelpCenterSection } from "../studio-help-center-channel";
import type { StudioDiagnosticsInput } from "./device-diagnostics";

const HANGUL = /[가-힣]/u;
const english = (_ko: string, en: string) => en;
const AUTOSAVE = { key: "a", documentLabel: "Guest", savedAt: null, pageCount: 1, hasContent: true };

function open(section: StudioHelpCenterSection): HTMLElement {
  render(<StudioHelpCenterDialog open section={section} toolCommandId={null} onSectionChange={vi.fn()} onClose={vi.fn()} />);
  return screen.getByRole("dialog");
}

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  showStudioIn("ko");
});

describe("영어 화면의 도움말 홈", () => {
  it.each(["tool.pen", "tool.eraser", "edit.undo", "view.pan", "file.save-draft"])("지금 쓰는 도구 칸은 %s의 이름·설명·단축키를 영어로 적는다", (toolCommandId) => {
    render(<StudioHelpHubDialog open initialTab="home" initialQuery="" toolCommandId={toolCommandId} actions={{}} onOpenLegacySection={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("Current tool")).toBeTruthy();
    expect(hangulOnScreen(screen.getByRole("dialog"))).toEqual([]);
  });
});

describe("영어 화면의 도움말 센터", () => {
  it("다른 앱 용어를 영어 이름으로 보여 주고 찾는다", () => {
    const dialog = open("terminology");
    expect(hangulOnScreen(dialog)).toEqual([]);
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search terms" }), { target: { value: "paint bucket" } });
    expect(within(dialog).getAllByText(/Paint Bucket/u).length).toBeGreaterThan(0);
    expect(hangulOnScreen(dialog)).toEqual([]);
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search terms" }), { target: { value: "zzzz" } });
    expect(hangulOnScreen(dialog)).toEqual([]);
  });

  it("복구 가이드의 남은 기록과 조치에 한글이 남지 않는다", async () => {
    const dialog = open("recovery");
    await waitFor(() => expect(dialog.textContent).toContain("Export to a file now"));
    expect(hangulOnScreen(dialog)).toEqual([]);
  });

  it("라이선스 표에 한글이 남지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    const dialog = open("license");
    await waitFor(() => expect(dialog.textContent).toContain("This build has no notices file."));
    expect(hangulOnScreen(dialog)).toEqual([]);
  });

  it.each(["diagnostics", "bug-report"] as const)("%s의 측정값과 보낼 내용에 한글이 남지 않는다", async (section) => {
    const dialog = open(section);
    await waitFor(() => expect(dialog.textContent).toContain(section === "diagnostics" ? "Browser · page" : "Preview what will be sent"), { timeout: 10_000 });
    expect(hangulOnScreen(dialog)).toEqual([]);
  }, 20_000);

  it("상황에 따라 바뀌는 진단·복구·버그 리포트 글에도 한글이 없다", async () => {
    const reliability: StudioDiagnosticsInput["reliability"] = {
      gpu: null, save: null, storage: { channel: "storage", level: "failed", title: "Storage is full", at: 1 },
      safeMode: {
        active: true, reasons: ["gpu-device-lost", "gpu-permanently-demoted", "storage-pressure", "manual"], enteredAt: 1, manuallyDismissed: false,
        quality: { ...STUDIO_SAFE_MODE_FULL_QUALITY, gpuLanesDisabled: true },
      },
    };
    const measured: StudioDiagnosticsInput = {
      collectedAt: 1, browser: { name: "Chrome", version: "130", os: "macOS", isSupported: false, isLegacy: false, missingFeatures: ["WebGPU"] }, capability: null, gpuFabric: null,
      adapter: { supported: false }, sqlite: { wasm: true, opfs: false }, storage: { usage: 10, quota: 100, available: 90, usedRatio: 0.1, level: "ok", message: null },
      reliability, renderBackend: null, appVersion: "test", secureContext: true,
    } as StudioDiagnosticsInput;
    const nearlyFull = await Promise.all([850, 970].map((usage) => estimateStudioOpfsQuota({ estimate: async () => ({ usage: usage * 1e6, quota: 1e9 }) })));
    expect(nearlyFull.map(({ level }) => level)).toEqual(["warn", "critical"]);
    for (const input of [measured, ...nearlyFull.map((storage) => ({ ...measured, storage })), { ...measured, browser: null, sqlite: null, storage: null, adapter: null, secureContext: null }]) {
      expect(formatStudioDiagnosticsText(buildStudioDiagnosticsReport(input, english), english).split("\n").filter((line) => HANGUL.test(line))).toEqual([]);
    }
    const actions = studioRecoveryActions({ scan: { autosaves: [AUTOSAVE], checkpointKeys: [], storageUnavailable: false }, reliability, checkpointCount: 2 });
    expect(actions).toHaveLength(5);
    const lines = [...actions.flatMap((action) => Object.values(recoveryActionCopy(english, action))), ...[...STUDIO_BUG_REPORT_INCLUDED, ...STUDIO_BUG_REPORT_EXCLUDED].map((line) => bugReportLine(english, line)),
      ...studioEngineLicenseTable().rows.map(({ id, area }) => engineAreaName(english, id, area))];
    expect(lines.filter((line) => HANGUL.test(line))).toEqual([]);
  });
});
