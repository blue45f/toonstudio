import { OrbitControls } from "@react-three/drei/core/OrbitControls.js";
import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";

import { characterShaperOrbitMouseButtons, installCharacterShaperGaze } from "./character-sculpt-camera-runtime";
import { useCharacterShaperSessionSettings } from "./character-sculpt-session-settings";

import type { CharacterShaperGazeLease, CharacterShaperLookAtPort } from "./character-sculpt-camera-runtime";
import type { ComponentProps, ComponentRef } from "react";

/** 셰이퍼 밖의 기존 VRM 화면은 기존 OrbitControls 동작을 그대로 사용한다. */
export function CharacterShaperOrbitControls({ lookAt, gazePaused, captureFrozen = false, presentation, ...props }: ComponentProps<typeof OrbitControls> & {
  readonly presentation?: "shaper" | "poser";
  readonly lookAt?: CharacterShaperLookAtPort | null;
  readonly gazePaused?: boolean;
  readonly captureFrozen?: boolean;
}) {
  const settings = useCharacterShaperSessionSettings();
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, gl, invalidate } = useThree();
  const shaper = presentation === "shaper";
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const style = settings?.cameraStyle;
  const gazeMode = settings?.gazeMode;
  const gazeOffset = settings?.gazeOffset;
  const gazeLease = useRef<CharacterShaperGazeLease | null>(null);
  const gazeAvailable = gazeMode !== undefined;
  useEffect(() => {
    const orbit = controls.current;
    if (!orbit || (!style && !shaper)) return;
    const canvas = gl.domElement;
    const speed = props.rotateSpeed ?? 1;
    const update = (event?: PointerEvent) => {
      if (style) Object.assign(orbit.mouseButtons, characterShaperOrbitMouseButtons(style, event));
      if (!shaper) return;
      // OrbitControls는 높이만큼 밀면 한 바퀴 돈다. 짧고 넓은 터치 작업면에서는 긴 변에 맞춘다.
      const touch = event?.pointerType === "touch";
      orbit.rotateSpeed = touch && canvas.clientHeight > 0 && canvas.clientWidth > canvas.clientHeight
        ? speed * canvas.clientHeight / canvas.clientWidth : speed;
    };
    update();
    canvas.addEventListener("pointerdown", update, true);
    return () => {
      canvas.removeEventListener("pointerdown", update, true);
      if (shaper) orbit.rotateSpeed = speed;
    };
  }, [camera, gl, props.rotateSpeed, shaper, style]);
  useEffect(() => {
    if (!lookAt || !gazeAvailable || gazePaused) return;
    const lease = installCharacterShaperGaze(lookAt, camera);
    gazeLease.current = lease;
    return () => { lease.release(); gazeLease.current = null; invalidate(); };
  }, [camera, gazeAvailable, gazePaused, invalidate, lookAt]);
  useEffect(() => {
    if (!gazeMode || !lookAt || gazePaused) return;
    gazeLease.current?.update(gazeMode, captureFrozen, gazeOffset);
    invalidate();
  }, [camera, captureFrozen, gazeMode, gazeOffset, gazePaused, invalidate, lookAt]);
  // 기본 작업실은 매 갱신에 잔여 이동의 32%를 적용한다. 12회 안에 99% 이상 정착한다.
  return <OrbitControls {...props} ref={controls} enablePan={settings ? true : props.enablePan}
    enableDamping={!(shaper && reducedMotion) && (props.enableDamping ?? true)}
    dampingFactor={props.dampingFactor ?? (shaper ? 0.32 : 0.08)} />;
}
