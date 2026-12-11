import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { readStudioBg3dAtmosphereSun } from "./studio-bg3d-atmosphere-command";
import type { StudioBg3dAtmosphereCommand } from "./studio-bg3d-atmosphere-command";
import type { StudioBg3dAtmospherePorts, StudioBg3dAtmosphereResult } from "./studio-bg3d-atmosphere-ports";
import { studioBg3dAtmosphereSunsEqual, type StudioBg3dAtmosphereSun } from "./studio-bg3d-atmosphere-compass";

type Sun = StudioBg3dAtmosphereSun;
interface Draft { readonly owner: StudioBg3dAtmospherePorts; readonly sun: Sun; readonly initialSun: Sun; readonly pointerId: number | null }
const EMPTY_SUN: Sun = { azimuthDeg: 0, elevationDeg: 0 };

function sameScope(owner: StudioBg3dAtmospherePorts, current: StudioBg3dAtmospherePorts | undefined): boolean {
  return current !== undefined && owner.document === current.document && owner.revision === current.revision && owner.session === current.session
    && owner.camera.api === current.camera.api && owner.camera.revision === current.camera.revision && owner.camera.readback === current.camera.readback;
}

/** 태양 입력은 로컬 초안이다. 실제 문서는 놓기/키 누름 완료 시 기존 명령 한 번으로만 변경한다. */
export function useStudioBg3dAtmosphereInput(ports: StudioBg3dAtmospherePorts | undefined, disabled: boolean) {
  const latest = useRef({ ports, disabled });
  const draftRef = useRef<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [result, setResult] = useState<{ readonly owner: StudioBg3dAtmospherePorts; readonly value: StudioBg3dAtmosphereResult } | null>(null);
  const locked = disabled || !ports?.available;
  const canonicalSun = ports?.document ? readStudioBg3dAtmosphereSun(ports.document) : EMPTY_SUN;
  const sun = !locked && draft && sameScope(draft.owner, ports) ? draft.sun : canonicalSun;

  const cancel = useCallback(() => {
    draftRef.current = null;
    setDraft(null);
  }, []);
  useLayoutEffect(() => {
    latest.current = { ports, disabled };
    const pending = draftRef.current;
    if (pending && (locked || !sameScope(pending.owner, ports))) cancel();
  }, [ports, disabled, locked, cancel]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !draftRef.current) return;
      event.preventDefault(); event.stopPropagation(); cancel();
    };
    const hidden = () => { if (document.visibilityState === "hidden") cancel(); };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape, true);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape, true);
      document.removeEventListener("visibilitychange", hidden);
      draftRef.current = null;
    };
  }, [cancel]);

  const begin = (pointerId: number | null = null) => {
    const current = latest.current;
    if (current.disabled || !current.ports?.available || !current.ports.document) return false;
    if (draftRef.current) return sameScope(draftRef.current.owner, current.ports) && draftRef.current.pointerId === pointerId;
    const initialSun = readStudioBg3dAtmosphereSun(current.ports.document);
    const pending = { owner: current.ports, sun: initialSun, initialSun, pointerId };
    draftRef.current = pending;
    setDraft(pending);
    setResult(null);
    return true;
  };
  const update = (patch: Partial<Sun>, pointerId: number | null = null) => {
    const current = draftRef.current;
    if (!current || current.pointerId !== pointerId) return;
    const pending = { ...current, sun: { ...current.sun, ...patch } };
    draftRef.current = pending;
    setDraft(pending);
  };
  // range의 change에는 pointerId가 없으므로 이미 소유한 native 입력만 갱신한다.
  const updateRange = (patch: Partial<Sun>) => {
    const pending = draftRef.current;
    if (!pending) return;
    // 입력창의 소수 여섯 자리 표기값으로 되돌아온 경우 원래 정밀도를 유지한다.
    const original = (value: number, initial: number) => value === Number(initial.toFixed(6)) ? initial : value;
    update({
      ...(patch.azimuthDeg === undefined ? {} : { azimuthDeg: original(patch.azimuthDeg, pending.initialSun.azimuthDeg) }),
      ...(patch.elevationDeg === undefined ? {} : { elevationDeg: original(patch.elevationDeg, pending.initialSun.elevationDeg) }),
    }, pending.pointerId);
  };
  const cancelPointer = (pointerId: number) => {
    if (draftRef.current?.pointerId === pointerId) cancel();
  };
  const finish = (pointerId: number | null = null) => {
    const pending = draftRef.current;
    if (!pending || pending.pointerId !== pointerId) return;
    cancel();
    const current = latest.current;
    if (current.disabled || !current.ports?.available || !sameScope(pending.owner, current.ports)) return;
    if (studioBg3dAtmosphereSunsEqual(pending.sun, pending.initialSun)) return;
    setResult({ owner: pending.owner, value: pending.owner.apply({ kind: "sun", ...pending.sun }) });
  };
  const apply = (command: StudioBg3dAtmosphereCommand) => {
    cancel();
    const current = latest.current;
    if (current.disabled || !current.ports?.available) return;
    setResult({ owner: current.ports, value: current.ports.apply(command) });
  };
  return { sun, result: result && sameScope(result.owner, ports) ? result.value : null,
    locked, drafting: draft !== null, begin, update, updateRange, finish, cancel, cancelPointer, apply };
}
