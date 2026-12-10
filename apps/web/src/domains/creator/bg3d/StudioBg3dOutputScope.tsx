import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { parseStudioBg3dOutputObjectScope, type StudioBg3dOutputObjectScope } from "../contracts/studio-bg3d-output-object-scope";
import { registerStudioBg3dOutputObjectScope } from "./studio-bg3d-output-object-scope";
import { useStudioBg3dCaptureEnvironmentReporter } from "./studio-bg3d-capture-environment-context";

export function StudioBg3dOutputScope({ settings }: { readonly settings?: StudioBg3dOutputObjectScope | null }) {
  const scene = useThree((state) => state.scene), reporter = useStudioBg3dCaptureEnvironmentReporter();
  const json = JSON.stringify(settings ?? null), stable = useMemo(() => parseStudioBg3dOutputObjectScope(JSON.parse(json)), [json]);
  const registration = useRef<ReturnType<typeof registerStudioBg3dOutputObjectScope> | null>(null);
  useLayoutEffect(() => {
    const current = registerStudioBg3dOutputObjectScope(scene, stable); registration.current = current;
    return () => { if (registration.current === current) registration.current = null; current.dispose(); };
  }, [scene, stable]);
  useEffect(() => {
    const current = registration.current;
    if (!stable || !current || !reporter) return;
    return reporter.report("object-scope", { ready: Promise.resolve(true), isApplied: current.isCurrent });
  }, [reporter, scene, stable]);
  return null;
}
