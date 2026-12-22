import { OrbitControls } from "@react-three/drei/core/OrbitControls.js";
import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";

import { bindCharacterCameraContacts, createCharacterCameraContacts } from "./character-camera-contacts";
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
  const { camera, events, gl, invalidate } = useThree();
  // 조작기는 자기가 받지 않은 접촉의 움직임도 따라가므로, 받아들인 접촉만 들려주는 입구를 거친다.
  const viewport: HTMLElement = events.connected ?? gl.domElement;
  const contacts = useMemo(() => createCharacterCameraContacts(viewport, () => controls.current?.enabled !== false), [viewport]);
  useLayoutEffect(() => bindCharacterCameraContacts(gl.domElement, contacts), [contacts, gl]);
  const shaper = presentation === "shaper";
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const style = settings?.cameraStyle;
  const primaryMouseOrbit = shaper && settings?.primaryMouseOrbit && !captureFrozen
    && props.enabled !== false && props.enableRotate !== false;
  const gazeMode = settings?.gazeMode;
  const gazeOffset = settings?.gazeOffset;
  const gazeLease = useRef<CharacterShaperGazeLease | null>(null);
  const gazeAvailable = gazeMode !== undefined;
  useLayoutEffect(() => {
    const orbit = controls.current;
    if (!orbit || (!style && !shaper)) return;
    const canvas = gl.domElement;
    const speed = props.rotateSpeed ?? 1;
    const update = (event?: PointerEvent) => {
      // 실제 캔버스에서 시작한 단독 왼쪽 마우스만 추가한다. 펜·터치와 편집용 오버레이는 기존 경로를 쓴다.
      const primary = primaryMouseOrbit && event?.pointerType === "mouse" && event.target === canvas
        && event.isPrimary && event.button === 0 && event.buttons === 1 && !event.defaultPrevented
        && orbit.enabled && orbit.enableRotate;
      if (style) Object.assign(orbit.mouseButtons, characterShaperOrbitMouseButtons(style, event, primary));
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
  }, [camera, gl, primaryMouseOrbit, props.rotateSpeed, shaper, style]);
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
  return <OrbitControls {...props} ref={controls} domElement={contacts.element} enablePan={settings ? true : props.enablePan}
    enableDamping={!(shaper && reducedMotion) && (props.enableDamping ?? true)}
    dampingFactor={props.dampingFactor ?? (shaper ? 0.32 : 0.08)} />;
}
