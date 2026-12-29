import { useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useTheme } from "@/shared/lib/theme";
import { getThemePreset } from "@/shared/lib/theme-presets";
import { getSpectrumPaletteSpec, oklchToLinearSrgb, parseOklchColor } from "@/shared/lib/spectrum-editorial-tokens";
import { parseStudioBg3dSectionPlanes, type StudioBg3dSectionPlane, type StudioBg3dSectionVector } from "../contracts/studio-bg3d-section-planes";
import { useStudioBg3dCaptureEnvironmentReporter } from "./studio-bg3d-capture-environment-context";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { mountStudioBg3dSectionRuntime, type StudioBg3dSectionStatus } from "./studio-bg3d-section-runtime";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";

function PlaneIndicator({ plane }: { readonly plane: StudioBg3dSectionPlane }) {
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { tint: { value: new THREE.Color(plane.color) } }, transparent: true, depthWrite: false, depthTest: !plane.inFront, side: THREE.DoubleSide,
    vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform vec3 tint; void main() { gl_FragColor = vec4(tint, 0.16);\n #include <tonemapping_fragment>\n #include <colorspace_fragment>\n }",
  }), [plane.color, plane.inFront]);
  const rotation = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...plane.normal)), [plane.normal]);
  useEffect(() => () => material.dispose(), [material]);
  return <mesh position={[...plane.origin]} quaternion={rotation} material={material} renderOrder={plane.inFront ? 1000 : 0} raycast={() => {}}>
    <planeGeometry args={[3, 3]} />
  </mesh>;
}

export function StudioBg3dSectionPlanes({ planes, points = [], transient = false, onStatus }: {
  readonly planes?: readonly StudioBg3dSectionPlane[];
  readonly points?: readonly StudioBg3dSectionVector[];
  readonly transient?: boolean;
  readonly onStatus: (status: StudioBg3dSectionStatus) => void;
}) {
  const scene = useThree((state) => state.scene), gl = useThree((state) => state.gl), invalidate = useThree((state) => state.invalidate);
  const theme = useTheme((state) => state.resolvedTheme);
  const pointColor = useMemo(() => {
    const ownerWindow = gl.domElement.ownerDocument.defaultView;
    const fallback = getSpectrumPaletteSpec(getThemePreset(theme).mode === "light" ? "editorial-paper" : "editorial-vivid").ink.accent;
    const css = ownerWindow?.getComputedStyle(gl.domElement).getPropertyValue("--color-accent").trim() || fallback;
    const parsed = parseOklchColor(css);
    // Three 색상은 CSS 변수를 직접 읽지 않으므로 실제 테마 안료를 선형 sRGB로 전달한다.
    return parsed ? new THREE.Color().setRGB(...oklchToLinearSrgb(parsed)) : new THREE.Color(css);
  }, [gl, theme]);
  const reporter = useStudioBg3dCaptureEnvironmentReporter(), reportStatus = useEffectEvent(onStatus);
  const json = JSON.stringify(planes ?? []), stable = useMemo(() => parseStudioBg3dSectionPlanes(JSON.parse(json)), [json]);
  const runtime = useRef<ReturnType<typeof mountStudioBg3dSectionRuntime> | null>(null);
  useLayoutEffect(() => {
    const current = mountStudioBg3dSectionRuntime(scene, gl, stable, reportStatus, { transient }); runtime.current = current; markStudioBg3dShadowMapDirty(gl); invalidate();
    return () => { if (runtime.current === current) runtime.current = null; current.dispose(); markStudioBg3dShadowMapDirty(gl); invalidate(); };
  }, [gl, invalidate, scene, stable, transient]);
  useEffect(() => {
    const current = runtime.current;
    if (!current || !stable.length || !reporter) return undefined;
    return reporter.report("section-planes", { ready: Promise.resolve(current.isApplied()), isApplied: () => current.isApplied() });
  }, [gl, reporter, scene, stable, transient]);
  return <group ref={registerStudioBg3dCaptureExcludedObject} name="studio-section-editing-planes" visible={"isWebGLRenderer" in gl && gl.isWebGLRenderer === true && !gl.xr?.isPresenting}>
    {stable.filter((plane) => plane.showPlane).map((plane) => <PlaneIndicator key={plane.id} plane={plane} />)}
    {points.map((point, index) => <mesh key={index} position={[...point]} raycast={() => {}}><sphereGeometry args={[0.045, 8, 6]} /><meshBasicMaterial color={pointColor} depthTest={false} depthWrite={false} /></mesh>)}
  </group>;
}
