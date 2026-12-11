import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { Color, Euler } from "three";

import { useStudioBg3dCaptureEnvironmentReporter } from "./studio-bg3d-capture-environment-context";
import { claimStudioBg3dEnvironmentSlots } from "./studio-bg3d-environment-slot-owner";

/** 정본 단색 배경을 실제 Scene 슬롯에 적용하고 같은 색의 캡처만 허가한다. */
export function StudioBg3dSolidBackground({ color }: { readonly color: string }) {
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const reporter = useStudioBg3dCaptureEnvironmentReporter();
  useEffect(() => {
    if (!/^#[0-9a-f]{6}$/iu.test(color)) throw new TypeError("3D 단색 배경 색상이 올바르지 않아요.");
    const value = new Color(color);
    const owner = claimStudioBg3dEnvironmentSlots(scene, { environment: false, background: true });
    const installed = owner.install({ background: { value, intensity: 1, rotation: new Euler() } });
    const isApplied = () => installed && owner.isCurrent() && scene.background === value
      && (!reporter || (reporter.intent.background === "color" && reporter.intent.backgroundColor === color.toLowerCase()));
    const release = reporter?.report("color", { ready: Promise.resolve(isApplied()), isApplied });
    invalidate();
    return () => { release?.(); owner.dispose(); invalidate(); };
  }, [color, invalidate, reporter, scene]);
  return null;
}
