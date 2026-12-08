// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dLensShiftControls } from "./StudioBg3dLensShiftControls";
import { StudioBg3dPerspectiveSyncControl } from "./StudioBg3dPerspectiveSyncControl";
import {
  STUDIO_BG3D_PERSPECTIVE_SYNC_EVENT,
  buildStudioBg3dCameraPerspectiveSync,
  type StudioBg3dCameraPerspectiveSyncPayload,
} from "./studio-bg3d-perspective-sync";

afterEach(cleanup);

describe("BG3D 3D 카메라 → 2D 투시 자 동기화", () => {
  it("수평 1점·2점·3점 원근 카메라로부터 유효한 projection/rig/guideState를 생성한다", () => {
    const onePoint = buildStudioBg3dCameraPerspectiveSync({
      camera: {
        position: [0, 1.6, 6],
        target: [0, 1.6, 0],
        up: [0, 1, 0],
        projection: "perspective",
        fovDegrees: 45,
      },
      exportAspectRatio: 16 / 9,
    });
    expect(onePoint.ok).toBe(true);
    if (!onePoint.ok) throw new Error(onePoint.reason);
    expect(onePoint.payload.projection.mode).toBe("1p");
    expect(onePoint.payload.rig.points.length).toBeGreaterThanOrEqual(1);
    expect(onePoint.payload.guideState.enabled).toBe(true);

    const threePoint = buildStudioBg3dCameraPerspectiveSync({
      camera: {
        position: [4, 4.2, 5],
        target: [0, 1.0, 0],
        up: [0, 1, 0],
        projection: "perspective",
        fovDegrees: 35,
      },
      exportAspectRatio: 9 / 16,
    });
    expect(threePoint.ok).toBe(true);
    if (!threePoint.ok) throw new Error(threePoint.reason);
    expect(threePoint.payload.projection.mode).toBe("3p");
    expect(threePoint.payload.projection.vanishingPoints).toHaveLength(3);
    expect(threePoint.payload.viewport.height).toBeGreaterThan(threePoint.payload.viewport.width);
  });

  it("정사영 투영 또는 빈 카메라 입력 시 안전하게 차단 사유를 반환한다", () => {
    const ortho = buildStudioBg3dCameraPerspectiveSync({
      camera: { position: [0, 2, 5], target: [0, 1, 0], projection: "orthographic" },
    });
    expect(ortho.ok).toBe(false);
    if (!ortho.ok) expect(ortho.reason).toContain("정사영");

    const missing = buildStudioBg3dCameraPerspectiveSync({ camera: null });
    expect(missing.ok).toBe(false);
  });

  it("StudioBg3dPerspectiveSyncControl 클릭 시 콜백과 CustomEvent를 발행하고 상태 배지를 갱신한다", () => {
    const onSync = vi.fn();
    const events: StudioBg3dCameraPerspectiveSyncPayload[] = [];
    const listener = (event: Event) => {
      events.push((event as CustomEvent<StudioBg3dCameraPerspectiveSyncPayload>).detail);
    };
    window.addEventListener(STUDIO_BG3D_PERSPECTIVE_SYNC_EVENT, listener);

    try {
      render(
        <StudioBg3dPerspectiveSyncControl
          camera={{
            position: [4, 1.6, 5],
            target: [0, 1.6, 0],
            up: [0, 1, 0],
            projection: "perspective",
            fovDegrees: 50,
          }}
          onSyncCameraTo2dPerspective={onSync}
        />,
      );

      const btn = screen.getByTestId("bg3d-sync-2d-perspective-btn") as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
      expect(btn.className).toContain("min-h-11");
      expect(btn.textContent).toContain("2D 투시 자로 구도 보내기");

      fireEvent.click(btn);
      expect(onSync).toHaveBeenCalledTimes(1);
      expect(onSync.mock.calls[0]?.[0]?.projection.mode).toBe("2p");
      expect(events).toHaveLength(1);
      expect(screen.getByTestId("bg3d-sync-2d-perspective-status").textContent).toContain("2점 투시");
      expect(screen.getByTestId("bg3d-sync-2d-perspective-status").textContent).toContain("50°");
    } finally {
      window.removeEventListener(STUDIO_BG3D_PERSPECTIVE_SYNC_EVENT, listener);
    }
  });

  it("StudioBg3dLensShiftControls 안에서도 정사영 잠금 및 2D 투시 자 동기화 버튼을 노출한다", () => {
    const onSync = vi.fn();
    const { rerender } = render(
      <StudioBg3dLensShiftControls
        lensShift={[0, 0]}
        disabled={false}
        twoPointPerspectiveActive={false}
        onPreviewShift={vi.fn()}
        onFinishShift={vi.fn()}
        onResetShift={vi.fn()}
        onApplyTwoPointPerspective={vi.fn()}
        camera={{
          position: [3, 1.6, 4],
          target: [0, 1.6, 0],
          projection: "perspective",
          fovDegrees: 42,
        }}
        onSyncCameraTo2dPerspective={onSync}
      />,
    );

    fireEvent.click(screen.getByTestId("bg3d-sync-2d-perspective-btn"));
    expect(onSync).toHaveBeenCalledTimes(1);

    rerender(
      <StudioBg3dLensShiftControls
        lensShift={[0, 0]}
        disabled={false}
        twoPointPerspectiveActive={false}
        onPreviewShift={vi.fn()}
        onFinishShift={vi.fn()}
        onResetShift={vi.fn()}
        onApplyTwoPointPerspective={vi.fn()}
        camera={{
          position: [3, 1.6, 4],
          target: [0, 1.6, 0],
          projection: "orthographic",
          fovDegrees: 42,
        }}
        onSyncCameraTo2dPerspective={onSync}
      />,
    );
    expect((screen.getByTestId("bg3d-sync-2d-perspective-btn") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/정사영 모드에서는 원근 소실점을 보낼 수 없어요/)).toBeTruthy();
  });
});
