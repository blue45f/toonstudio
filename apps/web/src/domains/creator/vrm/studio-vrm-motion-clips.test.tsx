// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioVrmMotionClipSection } from "./StudioVrmMotionClipSection";
import { StudioVrmPoserPanelBodyC } from "./StudioVrmPoserPanelBodyC";
import {
  STUDIO_VRMA_MOTION_CLIP_PRESETS,
  evaluateStudioVrmaPresetToPose,
} from "./studio-vrm-motion-clips";
import { differences, openStudio } from "./studio-vrm-pose-history.test-fixture";

afterEach(cleanup);

describe("VRM 내장 .vrma 모션 클립 프리셋 · 리타게팅 · 좌우 미러", () => {
  it("6종 내장 .vrma 클립이 지면 접지된 라디안 PoseBoneMap과 미러 반전을 생성한다", () => {
    expect(STUDIO_VRMA_MOTION_CLIP_PRESETS).toHaveLength(6);

    for (const preset of STUDIO_VRMA_MOTION_CLIP_PRESETS) {
      const normal = evaluateStudioVrmaPresetToPose({
        clipId: preset.id,
        cutIndex: 1,
        targetCutCount: 4,
        mirrorPose: false,
      });
      expect(normal.boneCount).toBeGreaterThan(2);
      expect(normal.retargetResult.allFeetGrounded).toBe(true);
      for (const bone of Object.values(normal.bones)) {
        if (!bone?.rotation) continue;
        for (const rad of bone.rotation) {
          expect(Number.isFinite(rad)).toBe(true);
          expect(Math.abs(rad)).toBeLessThanOrEqual(Math.PI + 0.01);
        }
      }
    }

    const waveNormal = evaluateStudioVrmaPresetToPose({
      clipId: "vrma-greeting-wave",
      cutIndex: 2,
      mirrorPose: false,
    });
    const waveMirrored = evaluateStudioVrmaPresetToPose({
      clipId: "vrma-greeting-wave",
      cutIndex: 2,
      mirrorPose: true,
    });
    expect(waveMirrored.retargetResult.mirrored).toBe(true);
    expect(waveMirrored.bones.leftUpperArm?.rotation).toBeDefined();
    expect(waveMirrored.bones.leftUpperArm?.rotation).not.toEqual(waveNormal.bones.leftUpperArm?.rotation);
  });

  it("StudioVrmMotionClipSection에서 클립·컷·좌우 미러 선택 시 콜백을 호출하고 상태를 표시한다", () => {
    const onApply = vi.fn();
    render(<StudioVrmMotionClipSection disabled={false} onApplyVrmaPreset={onApply} />);

    fireEvent.click(screen.getByTestId("vrm-vrma-clip-vrma-sword-slash"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0]?.[0]?.clip.id).toBe("vrma-sword-slash");
    expect(screen.getByTestId("vrm-vrma-clip-status").textContent).toContain("검기 일섬");

    fireEvent.click(screen.getByTestId("vrm-vrma-cut-3"));
    expect(onApply).toHaveBeenCalledTimes(2);
    expect(onApply.mock.calls[1]?.[0]?.cutIndex).toBe(3);

    fireEvent.click(screen.getByTestId("vrm-vrma-mirror-toggle"));
    expect(onApply).toHaveBeenCalledTimes(3);
    expect(onApply.mock.calls[2]?.[0]?.retargetResult.mirrored).toBe(true);
    expect(screen.getByTestId("vrm-vrma-clip-status").textContent).toContain("좌우 미러");

    // 공중에 뜬 컷에는 땅을 디뎠다고 적지 않는다.
    expect(screen.getByTestId("vrm-vrma-clip-status").textContent).toContain("지면 접지 완료");
    fireEvent.click(screen.getByTestId("vrm-vrma-clip-vrma-cheer-jump"));
    expect(screen.getByTestId("vrm-vrma-clip-status").textContent).not.toContain("지면 접지");
  });

  it("고급 편집에서 손인사를 누르면 오른손이 어깨 위로 올라가고, 실행 취소 한 번에 앞 자세로 돌아온다", async () => {
    const studio = await openStudio({ withDocument: false });
    const before = studio.shown();
    const { entries } = studio.history();
    render(<StudioVrmPoserPanelBodyC h={studio.h()} />);
    fireEvent.click(screen.getByTestId("vrm-vrma-clip-vrma-greeting-wave"));
    await studio.settle();
    const [hand, shoulder] = (["rightHand", "rightUpperArm"] as const)
      .map((bone) => studio.vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldPosition(new Vector3()).y);
    expect(hand! - shoulder!).toBeGreaterThan(0.05);
    expect(studio.history().entries).toBe(entries + 1);
    await studio.undo();
    expect(differences(before, studio.shown())).toEqual({});
  }, 60_000);

  it("disabled 상태에서는 모션 클립 적용이 차단된다", () => {
    const onApply = vi.fn();
    render(<StudioVrmMotionClipSection disabled={true} onApplyVrmaPreset={onApply} />);
    const btn = screen.getByTestId("vrm-vrma-clip-vrma-greeting-wave") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.className).toContain("min-h-11");
    fireEvent.click(btn);
    expect(onApply).not.toHaveBeenCalled();
  });
});
