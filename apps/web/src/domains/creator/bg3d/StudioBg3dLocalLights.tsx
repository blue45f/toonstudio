import { useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent, useMemo } from "react";
import { parseStudioBg3dLocalLights, type StudioBg3dLocalLight } from "../contracts/studio-bg3d-local-lights";
import { useStudioBg3dCaptureEnvironmentReporter } from "./studio-bg3d-capture-environment-context";
import { mountStudioBg3dLocalLights } from "./studio-bg3d-local-light-runtime";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";

export function StudioBg3dLocalLights({ lights, shadows, shadowMapSize, onError }: {
  readonly lights?: readonly StudioBg3dLocalLight[]; readonly shadows: boolean; readonly shadowMapSize: number;
  readonly onError: (message: string) => void;
}) {
  const scene = useThree((state) => state.scene), gl = useThree((state) => state.gl), invalidate = useThree((state) => state.invalidate);
  const reporter = useStudioBg3dCaptureEnvironmentReporter();
  const serialized = JSON.stringify(lights ?? null);
  const stable = useMemo(() => serialized === "null" ? undefined : parseStudioBg3dLocalLights(JSON.parse(serialized)), [serialized]);
  const reportError = useEffectEvent(onError);
  useEffect(() => {
    if (!stable || !reporter) return undefined;
    if (stable.some((light) => light.enabled) && (!("isWebGLRenderer" in gl) || gl.isWebGLRenderer !== true || reporter.intent.immersiveAr)) {
      reportError("지역 조명은 현재 WebGL 일반 화면·출력에서 지원해요. WebGPU·AR 화면에서는 조명을 꺼 주세요.");
      return reporter.report("local-lights", { ready: Promise.resolve(false), isApplied: () => false });
    }
    let binding: ReturnType<typeof mountStudioBg3dLocalLights>;
    try { binding = mountStudioBg3dLocalLights(scene, stable, { shadows, shadowMapSize }); }
    catch (cause) {
      reportError(cause instanceof Error ? cause.message : "지역 조명을 준비하지 못했어요.");
      return reporter.report("local-lights", { ready: Promise.resolve(false), isApplied: () => false });
    }
    const stop = reporter.report("local-lights", { ready: Promise.resolve(true), isApplied: binding.isApplied });
    markStudioBg3dShadowMapDirty(gl);
    invalidate();
    return () => { stop(); binding.dispose(); markStudioBg3dShadowMapDirty(gl); invalidate(); };
  }, [gl, invalidate, reporter, scene, shadowMapSize, shadows, stable]);
  return null;
}
