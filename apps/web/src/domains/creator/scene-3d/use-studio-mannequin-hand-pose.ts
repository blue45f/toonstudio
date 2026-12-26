/** 손 패드와 손 포즈 프리셋을 같은 마네킹 손가락 상태에 적용한다. */
import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";

import type { StudioMannequinDuoPlacement } from "./studio-mannequin-duo-composition";
import type { StudioMannequinFigureId } from "./studio-mannequin-scene";
import {
  mergeHandPadIntoFingerPose,
  type StudioMannequinFingerSplayMap,
  type StudioMannequinHandState,
  type StudioMannequinHandPadOutput,
} from "./studio-mannequin-ecorche-anatomy";
import {
  clampStudioMannequinFingerPose, STUDIO_MANNEQUIN_FINGER_NAMES,
  studioMannequinFingerPoseFromCurls,
  type StudioMannequinFingerPose,
} from "./studio-mannequin-model";
import {
  createStudioMannequinHandPoseChangeHandler,
  studioMannequinFingerPoseToHandPose,
} from "./studio-mannequin-hand-pose-adapter";

import { getStudioMannequinHandPreset, type StudioHandFingerCurl, type StudioMannequinHandSide } from "./studio-mannequin-hand-presets";
import { protectMannequinFingers, type StudioFingerLockControls, type StudioFingerLocks } from "./studio-mannequin-finger-locks";

export function resolveStudioMannequinLibraryHandPreset(id: string) {
  const name = id.replace(/^hand-/u, "");
  return getStudioMannequinHandPreset(name === "chin" ? "chin-rest" : name === "call" ? "phone" : name);
}

export function resolveStudioMannequinLibraryHandState(id: string): StudioMannequinHandState | undefined {
  const preset = resolveStudioMannequinLibraryHandPreset(id);
  if (!preset) return undefined;
  return {
    fingerPose: studioMannequinFingerPoseFromCurls({ left: preset.curl, right: preset.curl }),
    leftSplayDeg: preset.splayDeg,
    rightSplayDeg: preset.splayDeg,
  };
}

export function relaxedMannequinHands(): StudioMannequinHandState {
  return { fingerPose: clampStudioMannequinFingerPose(undefined), leftSplayDeg: {}, rightSplayDeg: {} };
}

/** 배치할 때만 맞닿은 손을 편다. 손목은 접촉 계산이 정한 각도를 그대로 쓴다. */
export function highFiveHands(
  placement: StudioMannequinDuoPlacement,
  figure: StudioMannequinFigureId,
  current?: StudioMannequinHandState,
): StudioMannequinHandState | undefined {
  const { leadSide } = placement.corrections.handContacts;
  if (placement.compositionId !== "duo-high-five" || !leadSide) return undefined;
  const opened = resolveStudioMannequinLibraryHandState("high-five");
  if (!opened) return undefined;
  const side = figure === "lead" ? leadSide : leadSide === "left" ? "right" : "left";
  const splay = side === "left" ? "leftSplayDeg" : "rightSplayDeg";
  const hands = current ?? relaxedMannequinHands();
  return {
    ...hands,
    fingerPose: { ...hands.fingerPose, [side]: opened.fingerPose[side] },
    [splay]: opened[splay],
  };
}

/** 기본 손만 있는 기존 원고에는 새 필드를 추가하지 않는다. */
export function handsForMannequinDocument(hands: StudioMannequinHandState): StudioMannequinHandState | undefined {
  const edited = STUDIO_MANNEQUIN_FINGER_NAMES.some(name =>
    hands.fingerPose.left?.[name]?.some(Boolean) || hands.fingerPose.right?.[name]?.some(Boolean)
    || hands.leftSplayDeg[name] || hands.rightSplayDeg[name]);
  return edited ? hands : undefined;
}

type HandUpdate = (current: StudioMannequinHandState) => StudioMannequinHandState;

/** 한 번의 패드·스캐너 조작에서 양손의 굽힘과 벌림을 계산한 뒤 한 번만 전달한다. */
export function createMannequinHandEditor(edit: (update: HandUpdate) => void) {
  function setFingerPose(update: SetStateAction<StudioMannequinFingerPose>) {
    edit(current => ({ ...current, fingerPose: typeof update === "function" ? update(current.fingerPose) : update }));
  }

  function setFingerCurls(side: StudioMannequinHandSide, curls: Partial<StudioHandFingerCurl>) {
    const patch = studioMannequinFingerPoseFromCurls({ [side]: curls })[side];
    setFingerPose(previous => ({ ...previous, [side]: { ...previous[side], ...patch } }));
  }

  function setFingerSpread(side: StudioMannequinHandSide, spread: Partial<StudioMannequinFingerSplayMap>) {
    edit(current => ({ ...current, [side === "left" ? "leftSplayDeg" : "rightSplayDeg"]: spread }));
  }

  function handleApplyHandPad(side: StudioMannequinHandSide | "both", output: StudioMannequinHandPadOutput) {
    edit(current => ({
      fingerPose: mergeHandPadIntoFingerPose(current.fingerPose, side, output),
      leftSplayDeg: side === "right" ? current.leftSplayDeg : output.splayDeg,
      rightSplayDeg: side === "left" ? current.rightSplayDeg : output.splayDeg,
    }));
  }

  const handleScannerHandPoseChange: ReturnType<typeof createStudioMannequinHandPoseChangeHandler> = (pose, change) => {
    edit(current => {
      let { fingerPose, leftSplayDeg, rightSplayDeg } = current;
      createStudioMannequinHandPoseChangeHandler(
        update => { fingerPose = update(fingerPose); },
        update => { leftSplayDeg = update(leftSplayDeg); },
        update => { rightSplayDeg = update(rightSplayDeg); },
      )(pose, change);
      return { fingerPose, leftSplayDeg, rightSplayDeg };
    });
  };

  return { setFingerPose, setFingerCurls, setFingerSpread, handleApplyHandPad, handleScannerHandPoseChange };
}

/** 잠금은 현재 편집 세션의 도구다. 원고나 실행 취소 스냅샷에는 실제 손 모양만 들어간다. */
function useFingerLocks(open: boolean): StudioFingerLockControls {
  const [locks, setLocks] = useState<StudioFingerLocks>(() => new Set());
  const latest = useRef(locks);
  const toggle = useCallback<StudioFingerLockControls["toggle"]>(key => {
    const next = new Set(latest.current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    latest.current = next;
    setLocks(next);
  }, []);
  const clear = useCallback<StudioFingerLockControls["clear"]>(figure => {
    const next = new Set([...latest.current].filter(key => figure && !key.startsWith(`${figure}-`)));
    if (next.size === latest.current.size) return;
    // 전체 초기화는 해제 직후 같은 이벤트에서 손을 복원한다.
    latest.current = next;
    setLocks(next);
  }, []);
  const protect = useCallback<StudioFingerLockControls["protect"]>(
    (figure, before, next) => protectMannequinFingers(latest.current, figure, before, next), [],
  );
  useEffect(() => { if (!open) clear(); }, [open, clear]);
  return useMemo(() => ({ locks, toggle, clear, protect }), [locks, toggle, clear, protect]);
}

export function useStudioMannequinHandPose(open = true) {
  const [hands, setHands] = useState<StudioMannequinHandState>(relaxedMannequinHands);
  const handsRef = useRef(hands);
  const fingerLocks = useFingerLocks(open);
  const { protect } = fingerLocks;
  const lockLead = useCallback((next: StudioMannequinHandState) => protect("lead", handsRef.current, next), [protect]);
  // 같은 이벤트에서 이어지는 명령도 React 렌더를 기다리지 않고 직전 손 상태를 읽는다.
  const commitHands = useCallback((next: StudioMannequinHandState) => {
    handsRef.current = next;
    setHands(next);
  }, []);
  const editor = useMemo(() => createMannequinHandEditor(update => commitHands(lockLead(update(handsRef.current)))), [commitHands, lockLead]);
  return {
    ...hands, handsRef, commitHands, fingerLocks, lockLead, ...editor,
    handScannerPose: studioMannequinFingerPoseToHandPose(hands.fingerPose, hands.rightSplayDeg),
  };
}
