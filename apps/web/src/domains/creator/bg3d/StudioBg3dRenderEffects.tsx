import { useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef } from "react";
import { hasStudioBg3dRenderEffects, parseStudioBg3dRenderEffects, type StudioBg3dRenderEffects as Settings } from "../contracts/studio-bg3d-render-effects";
import { useStudioBg3dCaptureEnvironmentReporter } from "./studio-bg3d-capture-environment-context";
import { registerStudioBg3dRenderEffects } from "./studio-bg3d-render-effects-registry";
import { mountStudioBg3dRenderEffectsViewport } from "./studio-bg3d-render-effects-viewport";
import { assertStudioBg3dWebglEffectsSupported } from "./studio-bg3d-webgl-render-effects";

export function StudioBg3dRenderEffects({ settings, onError }: { readonly settings?: Settings | null; readonly onError: (message: string) => void }) {
  const scene = useThree((state) => state.scene), gl = useThree((state) => state.gl), camera = useThree((state) => state.camera), invalidate = useThree((state) => state.invalidate);
  const reporter = useStudioBg3dCaptureEnvironmentReporter(), reportError = useEffectEvent(onError);
  const json = JSON.stringify(settings ?? null), stable = useMemo(() => parseStudioBg3dRenderEffects(JSON.parse(json)), [json]);
  const application = useRef<{ ready: Promise<boolean>; isApplied: () => boolean } | null>(null);
  useLayoutEffect(() => {
    const registration = registerStudioBg3dRenderEffects(scene, stable);
    let viewport: ReturnType<typeof mountStudioBg3dRenderEffectsViewport> | undefined, ready = true;
    try {
      if (hasStudioBg3dRenderEffects(stable)) {
        assertStudioBg3dWebglEffectsSupported(gl, camera, stable, 1, 1);
        viewport = mountStudioBg3dRenderEffectsViewport(gl, scene, stable, reportError);
      }
    } catch (cause) { ready = false; reportError(cause instanceof Error ? cause.message : "화면 효과를 준비하지 못했어요."); }
    const current = { ready: Promise.resolve(ready), isApplied: () => registration.isCurrent() && ready && (!hasStudioBg3dRenderEffects(stable) || viewport?.isApplied() === true) };
    application.current = current; invalidate();
    return () => { if (application.current === current) application.current = null; viewport?.dispose(); registration.dispose(); invalidate(); };
  }, [camera, gl, invalidate, scene, stable]);
  useEffect(() => {
    const current = application.current;
    if (!stable || !current || !reporter) return undefined;
    return reporter.report("render-effects", current);
  }, [camera, gl, reporter, stable]);
  return null;
}
