// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioBg3dAssetLibraryPanelWithPresets } from "./StudioBg3dAssetLibraryPanelWithPresets";

const terminateWorkerMock = vi.fn();

vi.mock("./StudioBg3dAssetLibraryPanel", () => ({
  StudioBg3dAssetLibraryPanel: () => <div data-testid="mock-asset-library-panel" />,
}));
vi.mock("./StudioBg3dAuthoredEnvironmentCyclesPanel", () => ({
  StudioBg3dAuthoredEnvironmentCyclesPanel: ({ disabled }: { disabled: boolean }) => (
    <div data-testid="authored-cycles-status" data-disabled={String(disabled)} />
  ),
}));
vi.mock("./StudioBg3dBundleThemePackPanel", () => ({
  StudioBg3dBundleThemePackPanel: ({ disabled }: { disabled: boolean }) => (
    <div data-testid="bundle-theme-status" data-disabled={String(disabled)} />
  ),
}));
vi.mock("./StudioBg3dEssentialPosePropPanel", () => ({
  StudioBg3dEssentialPosePropPanel: () => <div data-testid="mock-pose-prop-panel" />,
}));
vi.mock("./useStudioBg3dAssetRights", () => ({
  useStudioBg3dAssetRights: () => ({ views: new Map(), state: "ready" }),
}));
vi.mock("./studio-reference-rebuild-worker-client", () => ({
  createStudioReferenceRebuildWorker: () => ({
    terminate: terminateWorkerMock,
    postMessage: vi.fn(),
    onerror: null,
    onmessageerror: null,
    onmessage: null,
  }),
}));
vi.mock("../studio-bg3d-panel-status-i18n", () => ({}));
vi.mock("../status-i18n/studio-bg3d-panel-status-i18n-r4cat5", () => ({}));

function baseProps(): ComponentProps<typeof StudioBg3dAssetLibraryPanelWithPresets> {
  return {
    entries: [],
    libraryStatus: "ready",
    deletingModelId: null,
    isUploading: false,
    importProgress: null,
    isRestoringScene: false,
    deviceProfileLabel: "데스크톱",
    onFileChange: vi.fn(),
    onCancelImport: vi.fn(),
    onAdd: vi.fn(),
    onDelete: vi.fn(),
    onPlaceCatalogProp: vi.fn(async () => { throw new Error("이 픽스처에서는 소품 자동 배치를 실행하지 않습니다."); }),
    localBlendScopeKey: "page-a/bg-a",
  };
}

function closestFieldset(node: HTMLElement | null): HTMLFieldSetElement {
  const fieldset = node?.closest("fieldset");
  if (!fieldset) throw new Error("부모 fieldset을 찾지 못했습니다.");
  return fieldset as HTMLFieldSetElement;
}

describe("StudioBg3dAssetLibraryPanelWithPresets rebuild collapse cleanup", () => {
  beforeEach(() => {
    terminateWorkerMock.mockClear();
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: "ko" });
  });

  it("재구성 도구에서 GLB 생성 중 영역을 접으면 Worker를 종료하고 부모 잠금 상태를 해제한다", () => {
    render(<StudioBg3dAssetLibraryPanelWithPresets {...baseProps()} />);

    const mainFieldset = closestFieldset(screen.getByTestId("mock-asset-library-panel"));
    expect(mainFieldset.disabled).toBe(false);

    const toggleButton = screen.getByTestId("bg3d-asset-extra-packs-toggle");
    fireEvent.click(toggleButton);

    const startButton = screen.getByRole("button", { name: "GLB 생성 후 가져오기" });
    fireEvent.click(startButton);

    expect(terminateWorkerMock).not.toHaveBeenCalled();
    expect(mainFieldset.disabled).toBe(true);
    expect(closestFieldset(screen.getByTestId("authored-cycles-status")).disabled).toBe(true);

    // 생성 진행 중 접기 버튼을 누르면 Worker 종료 + 부모 isBuilding 해제가 함께 이뤄져야 한다.
    fireEvent.click(toggleButton);
    expect(terminateWorkerMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("bg3d-asset-extra-packs-region")).toBeNull();
    expect(mainFieldset.disabled).toBe(false);
  });
});
