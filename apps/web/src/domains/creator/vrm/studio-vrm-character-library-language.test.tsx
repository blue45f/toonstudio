// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StudioVrmCharacterLibraryPanel } from "./StudioVrmCharacterLibraryPanel";
import { StudioVrmCutPaintApplyButton } from "./StudioVrmCutPaintApplyButton";
import { StudioVrmPaintMaterialControls } from "./StudioVrmPaintMaterialControls";
import { StudioVrmTextureExportButton } from "./StudioVrmTextureExportButton";
import { StudioVrmTexturePaintPanel } from "./StudioVrmTexturePaintPanel";
import type { StudioVrmCutPaintSession } from "./studio-vrm-cut-paint-session";
import { hangulTexts, setTestLanguage } from "./studio-vrm-language.test-fixture";
import { STUDIO_VRM_TEXTURE_PAINT_CHANNELS } from "./studio-vrm-texture-paint-channel";
import type { StudioVrmTexturePaintRuntime, StudioVrmTexturePaintRuntimeSnapshot } from "./studio-vrm-texture-paint-runtime";
import { SAMPLE_VRM_ENTRIES } from "./vrm-library";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("en");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setTestLanguage("ko");
});

const noop = () => undefined;
const libraryProps = {
  hidden: false, recentCharacterIds: [SAMPLE_VRM_ENTRIES[0]!.id], libraryError: "",
  activeModelId: "", deletingModelId: null, modelStatus: "ready", isUploading: false,
  onFileChange: noop, onSelect: noop, onDelete: noop, onCollapse: noop, onRetry: noop,
} as const;

it("영어 화면의 캐릭터 라이브러리는 목록 · 더 보기 · 검색 결과 없음 · 오류 · 이용 고지까지 영어다", () => {
  const view = render(<StudioVrmCharacterLibraryPanel {...libraryProps} entries={SAMPLE_VRM_ENTRIES} libraryStatus="ready" />);
  expect(hangulTexts(view.container)).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: /^Show \d+ more/u }));
  expect(screen.getByRole("button", { name: "Show only the first 12" })).toBeTruthy();
  expect(hangulTexts(view.container)).toEqual([]);
  fireEvent.change(screen.getByLabelText("Search the character library"), { target: { value: "zzz" } });
  expect(screen.getByText("No characters match “zzz”.")).toBeTruthy();
  view.rerender(<StudioVrmCharacterLibraryPanel {...libraryProps} entries={[]} libraryStatus="error" libraryError="Failed" hasMoreEntries onLoadMore={noop} />);
  expect(screen.getByRole("button", { name: "Reload library" })).toBeTruthy();
  expect(hangulTexts(view.container)).toEqual([]);
});

it("영어 화면의 번들 모델 이용 고지는 모두 영어다", () => {
  const noticed = SAMPLE_VRM_ENTRIES.filter((entry) => entry.licenseNotice);
  expect(noticed.length).toBeGreaterThan(0);
  const view = render(<StudioVrmCharacterLibraryPanel {...libraryProps} entries={noticed} recentCharacterIds={[]} libraryStatus="ready" />);
  expect(screen.getByText("Niconi Solid License")).toBeTruthy();
  expect(hangulTexts(view.container)).toEqual([]);
});

it("영어 화면의 표면 칠하기는 도구 · 채널 · 되돌리기 확인 · 재질 · 내보내기까지 영어다", () => {
  const settings = {
    tool: "surface-brush", brushKind: "ink", color: "#808080", sizeTexels: 24, opacity: 1, blend: "normal",
    fillScope: "contiguous", fillTolerance: 24,
    tuning: { flow: 1, hardness: 1, minSize: 0.2 } as Parameters<typeof StudioVrmTexturePaintPanel>[0]["settings"]["tuning"],
  } as const;
  const panel = (overrides: Partial<Parameters<typeof StudioVrmTexturePaintPanel>[0]> = {}) => (
    <StudioVrmTexturePaintPanel
      hidden={false} disabled={false} settings={settings} activeTargetId="face" activeTextureLabel={null}
      surfaceBrushUnavailableReason="" status="" strokeActive={false} targetCount={1} canUndo canRedo
      eyedropperActive={false} onChannelChange={noop} onSettingsChange={noop} onUndo={noop} onRedo={noop}
      onEyedropperToggle={noop} onResetActiveTexture={noop} {...overrides}
    />
  );
  const view = render(panel());
  expect(hangulTexts(view.container)).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Original" }));
  expect(screen.getByRole("button", { name: "Confirm" })).toBeTruthy();
  expect(hangulTexts(view.container)).toEqual([]);
  for (const channel of STUDIO_VRM_TEXTURE_PAINT_CHANNELS) {
    view.rerender(panel({
      channel, supportedChannels: [channel], eyedropperActive: true, restoreError: "Failed", onRetryRestore: noop,
      settings: { ...settings, tool: "fill", fillScope: "whole-material" },
    }));
    expect(hangulTexts(view.container)).toEqual([]);
  }
  const material = { id: "coat", label: "Coat", visible: false };
  const snapshot = { materials: [material], selectedMaterialId: "coat", soloMaterialId: null } as unknown as StudioVrmTexturePaintRuntimeSnapshot;
  const runtime = {} as StudioVrmTexturePaintRuntime;
  view.rerender(<><StudioVrmPaintMaterialControls runtime={runtime} snapshot={snapshot} disabled={false} /><StudioVrmTextureExportButton runtime={runtime} disabled={false} /></>);
  expect(screen.getByRole("option", { name: "Coat (hidden)" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Export textures (ZIP)" })).toBeTruthy();
  expect(hangulTexts(view.container)).toEqual([]);
});

it("이름 없는 재질과 컷에 채색을 적용하는 단추 · 오류도 고른 언어로 보인다", async () => {
  const materials = [{ id: "a", label: "Coat", visible: true }, { id: "b", label: "", visible: true }];
  const snapshot = { materials, selectedMaterialId: "b", soloMaterialId: null } as unknown as StudioVrmTexturePaintRuntimeSnapshot;
  const runtime = {
    getContentRevision: () => 1,
    exportPaintedTargets: () => ({ ok: false, error: { code: "readback-failed" } }),
  } as unknown as StudioVrmTexturePaintRuntime;
  const session = { resetStaging: noop, dependencies: undefined } as unknown as StudioVrmCutPaintSession;
  const view = render(
    <>
      <StudioVrmPaintMaterialControls runtime={runtime} snapshot={snapshot} disabled={false} />
      <StudioVrmCutPaintApplyButton session={session} runtime={runtime} disabled={false} onApply={async () => true} />
    </>,
  );
  expect(screen.getByRole("option", { name: "Material 2" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Apply to a new cut version" }));
  expect((await screen.findByRole("alert")).textContent).toBe("The surface painting could not be exported as pixels to save.");
  expect(hangulTexts(view.container)).toEqual([]);
  setTestLanguage("ko");
  expect(screen.getByRole("option", { name: "재질 2" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "새 컷 버전에 적용" })).toBeTruthy();
});
