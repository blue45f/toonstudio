import { useState } from "react";

import type { WebcamSessionRefs } from "./studio-webcam";
import type { CharacterShaperBinding, CharacterShaperReferenceDrawerProps } from "@/domains/creator/character-platform/sculpt-workspace/character-sculpt-ui-contract";

import { CHARACTER_SLOT_KINDS, type CharacterCapabilityProfile, type CharacterHostSnapshot, type CharacterRecipe } from "@/domains/creator/character-platform/sculpt-workspace/character-sculpt-contract";
import { CharacterShaperReferenceDrawer } from "@/domains/creator/character-platform/sculpt-workspace/CharacterSculptReferenceDrawer";
import { poserTestHost } from "@/domains/creator/vrm/studio-vrm-poser-host.test-fixture";
import { useStudioVrmCameraPermission } from "@/domains/creator/vrm/use-studio-vrm-camera-permission";
import { useStudioVrmWebcamSession } from "@/domains/creator/vrm/use-studio-vrm-webcam-session";


// A minimal host for the actual drawer/session hooks, not a rendered VRM or document editor.
// Any unrequested document mutation would fail rather than silently succeed.
const unexpected = (): never => { throw new Error("참고 도구 검사에서 문서를 수정할 수 없습니다."); };
const model = { scene: {} };
const recipe: CharacterRecipe = {
  version: 1,
  slots: Object.fromEntries(CHARACTER_SLOT_KINDS.map(slot => [slot, slot === "accessory" ? [] : null])) as unknown as CharacterRecipe["slots"],
  colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null },
  handSide: "both",
};
const binding: CharacterShaperBinding = {
  catalog: { version: 1, slots: [], entries: [] },
  profile: {} as CharacterCapabilityProfile,
  snapshot: {} as CharacterHostSnapshot,
  recipe, baselineRecipe: recipe,
  history: { canUndo: false, canRedo: false, recentLabels: [], length: 0 },
  busyReason: null, handSide: "both", compareActive: false,
  evaluate: unexpected, plan: unexpected, commitPreset: unexpected, commit: unexpected,
  clear: unexpected, remove: unexpected, setHandSide: unexpected, undo: unexpected, redo: unexpected,
  setCompareActive: unexpected, resetToBaseline: unexpected, commitFaceParams: unexpected,
  commitSemanticMorphs: unexpected, commitHairParams: unexpected, commitColor: unexpected,
};

export function WebcamReferenceDrawer({ refs, onClose }: {
  refs: WebcamSessionRefs;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<CharacterShaperReferenceDrawerProps["mode"]>("webcam");
  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamLoading, setWebcamLoading] = useState(false);
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const [showConsent, setShowConsent] = useState(false);
  const [webcamConsentGranted, setWebcamConsentGranted] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [trackingOptions, setTrackingOptions] = useState(refs.trackingOptions);
  const [, setBrowserPermissionState] = useState<PermissionState | "unsupported">("prompt");
  useStudioVrmCameraPermission(webcamActive, setBrowserPermissionState);
  const { bodyDetected, handDetected } = useStudioVrmWebcamSession({
    ...refs, trackingOptions, webcamActive, setWebcamActive, setWebcamLoading, setWebcamError,
    setFaceDetected, setBrowserPermissionState, lockedPoseBones: [],
  });
  const h = poserTestHost({
    vrm: model, status: "ready", activePanelTab: "pose", activeCharacterSection: "library",
    avatarForgeReferenceCatalogue: { catalogue: null, status: "idle", diagnosticCode: null },
    avatarForgeReferenceInteractionBlocked: () => false,
    webcamActive, webcamLoading, webcamError, showConsent, webcamConsentGranted,
    faceDetected, bodyDetected, handDetected, trackingOptions, videoRef: refs.videoRef,
    setWebcamActive, setWebcamError, setShowConsent, setWebcamConsentGranted, setTrackingOptions,
    handleCapturePose: unexpected, handlePhotoPoseApply: unexpected,
  });
  return <CharacterShaperReferenceDrawer h={h} binding={binding} mode={mode} onModeChange={setMode} onClose={onClose} />;
}
