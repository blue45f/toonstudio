import { useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent, useMemo } from "react";
import { WebGLRenderer } from "three";
import { parseStudioBg3dBackplateSettings, type StudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";
import { mountStudioBg3dBackplate } from "./studio-bg3d-backplate-binding";
import { useStudioBg3dCaptureEnvironmentReporter } from "./studio-bg3d-capture-environment-context";

/** 장면 노드를 만들지 않는 2D 배경 슬롯 생산자. IBL·그림자·기하 깊이를 만들지 않는다. */
export function StudioBg3dBackplate({ settings, color, onError }: {
  readonly settings?: StudioBg3dBackplateSettings | null;
  readonly color: string;
  readonly onError: (message: string) => void;
}) {
  const scene = useThree((state) => state.scene), gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const reporter = useStudioBg3dCaptureEnvironmentReporter();
  const serialized = JSON.stringify(settings ?? null);
  const stable = useMemo(() => parseStudioBg3dBackplateSettings(JSON.parse(serialized)), [serialized]);
  const reportError = useEffectEvent(onError);
  useEffect(() => {
    if (!stable?.enabled || reporter?.intent.background !== "backplate") return undefined;
    if (!(gl instanceof WebGLRenderer)) {
      reportError("이미지 배경은 현재 WebGL 화면·출력에서 지원해요. WebGL 렌더러를 선택해 주세요.");
      return reporter.report("backplate", { ready: Promise.resolve(false), isApplied: () => false });
    }
    const binding = mountStudioBg3dBackplate(scene, gl, stable, color, reportError);
    const stopReport = reporter.report("backplate", { ready: binding.ready, isApplied: () => binding.isApplied() });
    void binding.ready.then(() => invalidate());
    return () => { stopReport(); binding.dispose(); invalidate(); };
  }, [color, gl, invalidate, reporter, scene, stable]);
  return null;
}
