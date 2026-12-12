import { useMemo, useRef } from "react";

import { studioMannequinFingerPoseToHandPose } from "./studio-mannequin-hand-pose-adapter";
import { resolvePartnerHands, type StudioMannequinDuoPartnerController } from "./use-studio-mannequin-duo-partner";
import { createMannequinHandEditor } from "./use-studio-mannequin-hand-pose";
import { setMannequinGrip, type StudioFingerLockControls, type StudioGripTarget } from "./studio-mannequin-finger-locks";

import type { StudioMannequinHandState } from "./studio-mannequin-ecorche-anatomy";
import type { StudioMagicPoserScene } from "./StudioMagicPoserPanel";

/** 프리셋의 여러 setter와 드래그 중 연속 입력을 사용자가 시작한 조작 하나로 묶는다. */
export function useStudioMannequinHandGestures(input: {
  readonly duo: StudioMannequinDuoPartnerController;
  readonly fingerLocks: StudioFingerLockControls;
  readonly readLead: () => StudioMannequinHandState;
  readonly recordLead: (before: StudioMannequinHandState, edit: symbol) => void;
  readonly writeLead: (next: StudioMannequinHandState) => void;
}) {
  const latest = useRef(input);
  latest.current = input;
  const gesture = useRef<symbol | undefined>(undefined);
  const editor = useMemo(() => {
    function startLeadGesture() {
      if (!gesture.current) {
        gesture.current = Symbol("hand-edit");
        latest.current.recordLead(latest.current.readLead(), gesture.current);
      }
      return gesture.current;
    }
    function editHands(update: (hands: StudioMannequinHandState) => StudioMannequinHandState, sync = false) {
      const { duo, fingerLocks, readLead, writeLead } = latest.current;
      const linkedEdit = sync && duo.partner ? startLeadGesture() : undefined;
      const partnerEdited = duo.editPartner(({ pose }, hands) => ({ pose, hands: update(hands) }), { gesture: true, linkedEdit });
      if (partnerEdited && !linkedEdit) return;
      const before = readLead();
      const next = fingerLocks.protect("lead", before, update(before));
      if (next === before) return;
      startLeadGesture();
      writeLead(next);
    }
    const controls = createMannequinHandEditor(editHands);
    const setGrip = (side: StudioGripTarget, value: number, sync: boolean) =>
      editHands(hands => setMannequinGrip(hands, side, value), sync);
    const setFingerCurls: typeof controls.setFingerCurls = (side, curls) => {
      // 카드와 드롭은 굽힘 다음에 손목도 바꾼다. 모든 손가락이 잠겨도 한 단계로 묶는다.
      if (Object.keys(curls).length > 1 && latest.current.duo.activeFigure === "lead") startLeadGesture();
      controls.setFingerCurls(side, curls);
    };
    // 매직 포저에서 추가로 선택한 상대 손만 같은 실행 취소에 연결한다.
    const partners: Pick<StudioMagicPoserScene, "applyHandPresetToPartner" | "setPartnerFingerCurl"> = {
      applyHandPresetToPartner: (preset, sides, mirrored) =>
        latest.current.duo.applyHandPresetToPartner(preset, sides, mirrored, gesture.current),
      setPartnerFingerCurl: (side, finger, value) => {
        const { duo, fingerLocks } = latest.current;
        if (!duo.partner || (!gesture.current && fingerLocks.locks.has(`partner-${side}-${finger}`))) return false;
        return duo.setPartnerFingerCurl(side, finger, value, startLeadGesture());
      },
    };
    const reset = () => {
      gesture.current = undefined;
      latest.current.duo.resetPartnerHandHistoryGesture();
    };
    return { ...controls, ...partners, setFingerCurls, setGrip, reset };
  }, []);
  const { duo } = input;
  const lead = input.readLead();
  const partner = useMemo(() => duo.partner ? resolvePartnerHands(duo.partner) : null, [duo.partner]);
  const figure = partner ? duo.activeFigure : "lead";
  const hands = figure === "partner" && partner ? partner : lead;
  return {
    ...editor,
    fingerControls: { lead, partner, figure, fingerLocks: input.fingerLocks, setGrip: editor.setGrip } as const,
    hands,
    handScannerPose: studioMannequinFingerPoseToHandPose(hands.fingerPose, hands.rightSplayDeg),
  };
}
