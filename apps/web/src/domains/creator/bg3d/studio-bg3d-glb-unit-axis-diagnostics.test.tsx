// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  StudioBg3dPlacementPreviewBar,
  StudioBg3dSnapAndAxisQuickCard,
} from "./StudioBg3dPlacementAndAxisHud";
import { getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import {
  diagnoseStudioBg3dGlbUnitAndAxis,
  standUpZUpRotation,
} from "./studio-bg3d-glb-unit-axis-diagnostics";
import { scaleStudioBg3dMetricPlacementAsset } from "./studio-bg3d-model-metric-placement";
import {
  DEFAULT_STUDIO_BG3D_SNAP_SETTINGS,
  type StudioBg3dSnapSettings,
} from "./studio-bg3d-object-ops";

const initialLanguage = useI18n.getState().lang;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("P2-18 GLB 단위·축 진단 및 3D 배치 HUD", () => {
  it("표준 미터(1m)·Y-up GLB는 경고 없이 정상으로 판정한다", () => {
    const report = diagnoseStudioBg3dGlbUnitAndAxis({
      rawSize: [0.65, 1.75, 0.45],
      rawMinY: 0,
    });
    expect(report.hasWarning).toBe(false);
    expect(report.unitAnomaly).toBe("none");
    expect(report.axisAnomaly).toBe("none");
  });

  it("밀리미터(1000×) 및 Z-up으로 누운 GLB를 동시에 감지해 보정 안내를 반환한다", () => {
    const report = diagnoseStudioBg3dGlbUnitAndAxis({
      rawSize: [620, 340, 1820],
      rawMinY: 0,
    });
    expect(report.hasWarning).toBe(true);
    expect(report.unitAnomaly).toBe("millimeters-1000x");
    expect(report.axisAnomaly).toBe("z-up-suspected");
    expect(report.recommendedScaleFactor).toBe(0.001);
    expect(report.recommendedXRotationDeg).toBe(-90);
    expect(report.headlineKo).toContain("밀리미터");
    expect(report.headlineKo).toContain("Z-up");
  });

  it("센티미터(100×)·초소형(0.01×)·피벗 바닥 아래 매몰을 각각 구분하고 번들 환경은 오탐하지 않는다", () => {
    const cmReport = diagnoseStudioBg3dGlbUnitAndAxis({
      rawSize: [55, 172, 48],
      rawMinY: 0,
    });
    expect(cmReport.unitAnomaly).toBe("centimeters-100x");

    const envReport = diagnoseStudioBg3dGlbUnitAndAxis({
      rawSize: [18, 4.5, 52],
      rawMinY: 0,
      isBundledEnvironment: true,
    });
    expect(envReport.hasWarning).toBe(false);

    const microReport = diagnoseStudioBg3dGlbUnitAndAxis({
      rawSize: [0.008, 0.018, 0.005],
      rawMinY: 0,
    });
    expect(microReport.unitAnomaly).toBe("microscopic-0.01x");

    const sunkReport = diagnoseStudioBg3dGlbUnitAndAxis({
      rawSize: [1.0, 2.0, 1.0],
      rawMinY: -1.75,
    });
    expect(sunkReport.axisAnomaly).toBe("sunk-below-floor");
  });

  it("standUpZUpRotation은 기존 Y/Z 회전을 보존한 채 X축만 -90도 세운다", () => {
    const rotated = standUpZUpRotation([0, Math.PI / 3, 0.1]);
    expect(rotated[0]).toBeCloseTo(-Math.PI / 2, 6);
    expect(rotated[1]).toBeCloseTo(Math.PI / 3, 6);
    expect(rotated[2]).toBeCloseTo(0.1, 6);
  });

  it("scaleStudioBg3dMetricPlacementAsset은 정규화 배율을 역산해 미리보기 자산에 glbDiagnostics를 첨부한다", () => {
    const normalizationScale = 2 / 1800;
    const asset = scaleStudioBg3dMetricPlacementAsset(
      {
        modelId: "custom-glb-desk",
        name: "밀리미터 책상.glb",
        size: [1200 * normalizationScale, 300 * normalizationScale, 1800 * normalizationScale],
        localInsertionPoint: [0, 0, 0],
      },
      undefined,
      {
        root: {} as never,
        normalizationScale,
        genericHints: { nodeNames: ["Desk_Root"] },
      },
    );
    expect(asset.glbDiagnostics.hasWarning).toBe(true);
    expect(asset.glbDiagnostics.unitAnomaly).toBe("millimeters-1000x");
    expect(asset.glbDiagnostics.axisAnomaly).toBe("z-up-suspected");
  });

  it("배치 미리보기 바에 GLB 단위·축 경고 배너를 즉시 표시한다", () => {
    const report = diagnoseStudioBg3dGlbUnitAndAxis({
      rawSize: [700, 320, 1750],
      rawMinY: 0,
    });
    const onConfirm = vi.fn();
    render(
      <StudioBg3dPlacementPreviewBar
        asset={{ modelId: "cafe-chair", name: "카페 의자.glb" }}
        targetKind="floor"
        onConfirm={onConfirm}
        glbDiagnostics={report}
        viewportButtonClassName="btn"
        onRotateCounterClockwise={vi.fn()}
        onRotateClockwise={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const alert = screen.getByTestId("bg3d-glb-unit-axis-preview-alert");
    expect(alert.textContent).toContain("GLB 밀리미터");
    expect(alert.textContent).toContain("위쪽 축(Z-up → Y-up) 오류 의심");
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "이 위치에 배치" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("번들 카드와 같은 이름을 사용하고 직접 보관한 모델의 이름과 데스크톱 조작 안내를 유지한다", () => {
    const bundle = getStudioBg3dEnvironmentAsset("ts-bg3d-hero-v1-kr_modern_apartment_living-desktop");
    if (!bundle) throw new Error("한국 현대 거실 번들 필요");
    const modelLibrary = [
      { id: bundle.id, name: bundle.name, source: "sample" },
      { id: "custom-chair", name: "라이브러리 이전 이름", source: "sqlite-opfs" },
    ] as const;
    const controls = {
      targetKind: "surface" as const,
      modelLibrary,
      onConfirm: vi.fn(),
      viewportButtonClassName: "btn",
      onRotateCounterClockwise: vi.fn(),
      onRotateClockwise: vi.fn(),
      onCancel: vi.fn(),
    };
    const view = render(<StudioBg3dPlacementPreviewBar {...controls}
      asset={{ modelId: bundle.id, name: "kr_modern_apartment_living" }} />);

    const group = screen.getByRole("group", { name: "한국 현대 원룸·아파트 거실 배치" });
    expect(group.getAttribute("aria-describedby")).toBe(screen.getByText("표면 ·", { exact: false }).id);
    expect(screen.queryByText("kr_modern_apartment_living 배치")).toBeNull();
    expect(screen.getByText("클릭 확정 · Alt+휠 회전 · Ctrl+휠 크기 · Shift 표면 수직 이동 · [ ] 회전").className).toContain("pointer-coarse:hidden");
    expect(screen.getByText("장면을 탭해 위치를 고른 뒤 ‘이 위치에 배치’를 누르세요.").className).toContain("hidden pointer-coarse:inline");

    view.rerender(<StudioBg3dPlacementPreviewBar {...controls}
      asset={{ modelId: "custom-chair", name: "내 작업용 의자.glb" }} />);
    expect(screen.getByRole("group", { name: "내 작업용 의자.glb 배치" })).toBeTruthy();
    expect(screen.queryByText("라이브러리 이전 이름 배치")).toBeNull();
    view.rerender(<StudioBg3dPlacementPreviewBar {...controls}
      asset={{ modelId: "missing-library-record", name: "등록 목록 없는 책상.glb" }} />);
    expect(screen.getByRole("group", { name: "등록 목록 없는 책상.glb 배치" })).toBeTruthy();
  });

  it("영어 모드도 사용자 모델 이름을 보존하고 배치 문맥과 조작을 영어로 안내한다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioBg3dPlacementPreviewBar
      asset={{ modelId: "custom-chair", name: "오후 빛의 의자.glb" }}
      targetKind="floor"
      onConfirm={vi.fn()}
      viewportButtonClassName="btn"
      onRotateCounterClockwise={vi.fn()}
      onRotateClockwise={vi.fn()}
      onCancel={vi.fn()}
    />);
    expect(screen.getByRole("group", { name: "Place 오후 빛의 의자.glb" })).toBeTruthy();
    expect(screen.getByText("Floor ·", { exact: false })).toBeTruthy();
    expect(screen.getByText("Click to confirm · Alt+wheel rotates · Ctrl+wheel scales · Shift moves along the surface normal · [ ] rotates")).toBeTruthy();
    expect(screen.getByText("Tap the scene to aim, then select Place here.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Place here" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel 3D model placement" })).toBeTruthy();
  });

  it("터치 배율·표면 수직 이동·반복 버튼은 44px이며 비동기 확정 중 취소만 허용한다", () => {
    useI18n.setState({ lang: "ko" });
    const controls = { asset: { modelId: "model", name: "의자" }, targetKind: "surface" as const, viewportButtonClassName: "btn",
      onConfirm: vi.fn(), onCancel: vi.fn(), onRotateClockwise: vi.fn(), onRotateCounterClockwise: vi.fn(), onScale: vi.fn(), onOffset: vi.fn(), onRepeat: vi.fn() };
    const rendered = render(<StudioBg3dPlacementPreviewBar {...controls} scaleFactor={2} />);
    const larger = screen.getByRole("button", { name: "배치 크기 늘리기" }), offset = screen.getByRole("button", { name: "표면 수직 방향으로 0.1m 멀리" });
    fireEvent.click(larger); fireEvent.click(offset); fireEvent.click(screen.getByRole("button", { name: "계속 배치" }));
    expect(controls.onScale).toHaveBeenCalledExactlyOnceWith(1.1); expect(controls.onOffset).toHaveBeenCalledExactlyOnceWith(0.1); expect(controls.onRepeat).toHaveBeenCalledOnce();
    expect(larger.className).toContain("min-h-11 min-w-11"); expect(offset.className).toContain("min-h-11 min-w-11"); expect(screen.getByText("200%")).toBeTruthy();
    rendered.rerender(<StudioBg3dPlacementPreviewBar {...controls} busy />);
    expect(screen.getByTestId("bg3d-placement-preview-bar").getAttribute("aria-busy")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "확정 확인 중" })); fireEvent.click(screen.getByRole("button", { name: "배치 크기 늘리기" }));
    expect(controls.onConfirm).not.toHaveBeenCalled(); expect(controls.onScale).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "3D 모델 배치 취소" })); expect(controls.onCancel).toHaveBeenCalledOnce();
  });

  it("스냅이 꺼져 있어도 축 고정·바닥 맞춤·Z-up 원클릭 세우기가 동작한다", () => {
    const onGround = vi.fn();
    const onStandUp = vi.fn();
    const zUpReport = diagnoseStudioBg3dGlbUnitAndAxis({
      rawSize: [1.0, 0.35, 1.9],
      rawMinY: 0,
    });

    function Harness() {
      const [settings, setSettings] = useState<StudioBg3dSnapSettings>(
        DEFAULT_STUDIO_BG3D_SNAP_SETTINGS,
      );
      return (
        <div>
          <span data-testid="active-lock">{settings.axisLock ?? "xyz"}</span>
          <StudioBg3dSnapAndAxisQuickCard
            snapSettings={settings}
            setSnapSettings={setSettings}
            hasSelection={true}
            selectedIsLocked={false}
            onGroundSelected={onGround}
            selectedGlbDiagnostics={zUpReport}
            onStandUpAndGroundSelectedModel={onStandUp}
          />
        </div>
      );
    }

    render(<Harness />);
    expect(screen.getByTestId("active-lock").textContent).toBe("xyz");

    fireEvent.click(screen.getByTestId("bg3d-axis-lock-xz"));
    expect(screen.getByTestId("active-lock").textContent).toBe("xz");

    fireEvent.click(screen.getByTestId("bg3d-axis-lock-x"));
    expect(screen.getByTestId("active-lock").textContent).toBe("x");

    fireEvent.click(screen.getByTestId("bg3d-quick-ground-btn"));
    expect(onGround).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("bg3d-glb-zup-fix-btn"));
    expect(onStandUp).toHaveBeenCalledTimes(1);
  });
});
