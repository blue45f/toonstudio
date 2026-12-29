// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioBg3dAssetLibraryPanelWithPresets } from "./StudioBg3dAssetLibraryPanelWithPresets";
import { StudioBg3dCrossLabsDraftsDisclosure } from "./StudioBg3dCrossLabsDraftsDisclosure";
import { StudioBg3dSceneCompositionPresetPanel } from "./StudioBg3dSceneCompositionPresetPanel";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

vi.mock("./StudioBg3dAssetLibraryPanel", () => ({
  StudioBg3dAssetLibraryPanel: () => <div data-testid="mock-asset-library-panel" />,
}));
vi.mock("./StudioBg3dAuthoredEnvironmentCyclesPanel", () => ({
  StudioBg3dAuthoredEnvironmentCyclesPanel: () => (
    <details data-testid="mock-authored-env-details">
      <summary>환경 규격</summary>
    </details>
  ),
}));
vi.mock("./StudioBg3dBundleThemePackPanel", () => ({
  StudioBg3dBundleThemePackPanel: () => (
    <details data-testid="mock-bundle-theme-details">
      <summary>번들</summary>
    </details>
  ),
}));
vi.mock("./StudioReferenceRebuildPresets", () => ({
  StudioReferenceRebuildPresets: () => (
    <details data-testid="mock-rebuild-details">
      <summary>재구성</summary>
    </details>
  ),
}));

function baseLibraryProps(): ComponentProps<typeof StudioBg3dAssetLibraryPanelWithPresets> {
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

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("BG3D 프리셋 스타터 입구 통합", () => {
  it("기존 검증 WebP 스타터 카드와 닫힌 단일 깊이 details를 제공하고 중첩 details를 만들지 않는다", () => {
    const { container } = render(<StudioBg3dAssetLibraryPanelWithPresets {...baseLibraryProps()} />);

    const card = screen.getByTestId("bg3d-asset-presets-starter-card");
    const img = card.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/brand/atelier-editorial/start-bg3d-stage.webp");
    expect(img?.getAttribute("width")).toBe("1280");
    expect(img?.getAttribute("height")).toBe("720");
    expect(img?.className).toContain("object-cover");

    const disclosure = screen.getByTestId("bg3d-asset-presets-disclosure");
    expect(disclosure instanceof HTMLDetailsElement && disclosure.open).toBe(false);
    expect(disclosure.closest('[data-testid="bg3d-asset-presets-starter-card"]')).toBeNull();
    expect(disclosure.className).not.toContain("border ");
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    expect(screen.queryByTestId("bg3d-asset-extra-packs-region")).toBeNull();

    fireEvent.click(screen.getByTestId("bg3d-asset-extra-packs-toggle"));
    expect(screen.getByTestId("bg3d-asset-extra-packs-region")).not.toBeNull();
    expect(screen.getByTestId("mock-authored-env-details").closest("details")).toBe(
      screen.getByTestId("mock-authored-env-details"),
    );
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    fireEvent.error(img!);
    expect(screen.getByTestId("bg3d-asset-presets-starter-fallback")).not.toBeNull();
  });

  it("영어 모드에서 스타터 카드 자체 문구에 한글을 남기지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioBg3dAssetLibraryPanelWithPresets {...baseLibraryProps()} />);
    const card = screen.getByTestId("bg3d-asset-presets-starter-card");
    const ownHeading = card.querySelector("h3")?.textContent ?? "";
    const ownDesc = card.querySelector("p")?.textContent ?? "";
    const ownSummary = screen.getByTestId("bg3d-asset-presets-summary").textContent ?? "";
    const ownToggle = screen.getByTestId("bg3d-asset-extra-packs-toggle").textContent ?? "";
    const imgAlt = card.querySelector("img")?.getAttribute("alt") ?? "";
    expect(`${ownHeading} ${ownDesc} ${ownSummary} ${ownToggle} ${imgAlt}`).not.toMatch(/[가-힣]/u);
    expect(ownHeading).toBe("3D presets · props");
  });

  it("장르 씬팩 패널은 닫힌 단일 깊이 details로 2K 플레이트를 접고 이미지 오류 시 폴백을 보인다", () => {
    const { container } = render(
      <StudioBg3dSceneCompositionPresetPanel
        camera={DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera}
        lighting={DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.lighting}
        exposure={DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.render.exposure}
        onApplyScenePack={vi.fn()}
      />,
    );

    const picker = screen.getByTestId("bg3d-cc0-backdrop-plate-picker");
    expect(picker instanceof HTMLDetailsElement && picker.open).toBe(false);
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    fireEvent.click(screen.getByTestId("bg3d-cc0-backdrop-plate-toggle"));
    expect(picker instanceof HTMLDetailsElement && picker.open).toBe(true);
    const firstImg = picker.querySelector("img");
    expect(firstImg?.getAttribute("width")).toBe("320");
    expect(firstImg?.getAttribute("height")).toBe("180");
    fireEvent.error(firstImg!);
    expect(picker.querySelector("img")).not.toBe(firstImg);
  });

  it("Cross-Labs 초안 접힘은 단일 깊이 details이며 내부에 중첩 테두리 카드가 없다", () => {
    const { container } = render(
      <StudioBg3dCrossLabsDraftsDisclosure
        verifyAiReport={{
          remixHeaderKo: "5-Lens 요약",
          remixes: [
            {
              id: "practical-playbook",
              badgeKo: "4. PRACTICAL PLAYBOOK",
              lensTitle: "실전 체크리스트",
              pitchKo: "체크리스트로 정리",
              angleKo: "바로 쓸 수 있는 점검",
              actionableStepsKo: ["조명 확인"],
            },
          ],
        } as unknown as ComponentProps<typeof StudioBg3dCrossLabsDraftsDisclosure>["verifyAiReport"]}
        activeLensRemix={{
          id: "practical-playbook",
          badgeKo: "4. PRACTICAL PLAYBOOK",
          lensTitle: "실전 체크리스트",
          pitchKo: "체크리스트로 정리",
          angleKo: "바로 쓸 수 있는 점검",
          actionableStepsKo: ["조명 확인"],
        } as unknown as ComponentProps<typeof StudioBg3dCrossLabsDraftsDisclosure>["activeLensRemix"]}
        crossLabsReport={null}
        characterLabMeasured={false}
        brushLabMeasured={false}
        onSelectLensId={vi.fn()}
      />,
    );

    const details = screen.getByTestId("bg3d-blender-verify-ai-lenses-disclosure");
    expect(details instanceof HTMLDetailsElement && details.open).toBe(false);
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    expect(screen.getByTestId("bg3d-blender-fresh-lens-detail").className).not.toContain("border ");
    expect(screen.getByTestId("bg3d-cross-labs-drafts-pending-notice").className).not.toContain("border ");
  });
});
