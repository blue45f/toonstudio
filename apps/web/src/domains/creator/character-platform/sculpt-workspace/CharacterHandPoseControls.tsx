import { LockKeyhole, LockKeyholeOpen } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { studioVrmFingerAccess } from "../../vrm/studio-vrm-finger-access";
import {
  STUDIO_VRM_FINGER_LABELS, STUDIO_VRM_FINGER_NAMES, readStudioVrmFingerCurlDegrees, type StudioVrmFingerName,
} from "../../vrm/studio-vrm-finger-curl";
import { readStudioVrmHandCurlDegrees } from "../../vrm/studio-vrm-hand-poses";
import { CharacterFingerSpreadControl } from "./CharacterFingerSpreadControl";
import { CharacterHandItems } from "./CharacterHandItems";
import { CharacterChipGroup, CharacterRangeControl } from "./CharacterSculptControls";
import { InspectorSection } from "./CharacterSculptInspectorParts";
import { CHARACTER_HAND_SIDE_OPTIONS } from "./character-sculpt-ui-model";

import type { CharacterOutputHost, CharacterShaperBinding } from "./character-sculpt-ui-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Side = "left" | "right";

function fingerState(h: CharacterOutputHost, side: Side, finger: StudioVrmFingerName) {
  const { present, editable, free, canRead } = studioVrmFingerAccess(
    h.vrm?.humanoid, side, finger, h.lockedPoseBones, h.fixedRotationBones,
  );
  const held = present.length - free.length;
  const pressed = !held ? false : free.length ? "mixed" : true;
  const missing = !present.length;
  const fixed = !missing && !editable.length;
  const toggle = () => {
    // 고급 편집에서 걸어 둔 잠금은 남기고 빈 마디만 채운다. 원고의 고정점은 해제하지 않는다.
    for (const bone of free.length ? free : editable) h.togglePoseBoneLock(bone);
  };
  return { finger, pressed, missing, fixed, canRead, held, total: present.length, toggle } as const;
}

export function CharacterHandPoseControls({ h, binding, locked }: {
  readonly h: CharacterOutputHost;
  readonly binding: Pick<CharacterShaperBinding, "handSide" | "setHandSide" | "previewEntryId" | "compareActive">;
  readonly locked: boolean;
}) {
  const bt = useBilingual("CharacterHandPoseControls");
  const sides: readonly Side[] = binding.handSide === "both" ? ["left", "right"] : [binding.handSide];
  const disabled = Boolean(locked || h.vrmCreativeReadOnly || h.webcamActive || h.isCapturing
    || h.isThumbnailCapturing || binding.compareActive || binding.previewEntryId);
  const canHold = typeof h.togglePoseBoneLock === "function" && typeof h.vrm?.humanoid?.getNormalizedBoneNode === "function";
  const edits = h.fingerEdits ?? {};
  const hands = sides.map(side => {
    const hand = side === "left" ? bt("왼손", "Left") : bt("오른손", "Right");
    const controls = STUDIO_VRM_FINGER_NAMES.map(finger => fingerState(h, side, finger));
    const free = controls.filter(control => control.canRead).map(control => control.finger);
    const value = readStudioVrmHandCurlDegrees(edits, side, free);
    return { side, hand, controls, value };
  });
  const strings = { thumb: "Thumb", index: "Index", middle: "Middle", ring: "Ring", little: "Little" };
  const label = (finger: StudioVrmFingerName) => bt(STUDIO_VRM_FINGER_LABELS[finger], strings[finger]);
  const fromStage = h.returningToStage && h.stageEditFocus === "hand-pose";
  const items = typeof h.changeHandItem === "function" ? (
    <CharacterHandItems hands={hands} items={h.vrmPropItems ?? []} changeHandItem={h.changeHandItem}
      propFileFailures={h.propFileFailures} disabled={disabled} />
  ) : null;
  return (
    <>
      {fromStage && (items ?? <p role="status" className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
        {bt("손 관절을 인식하고 편집할 수 있을 때 소품이 표시돼요.",
          "Hand props appear when hand joints are available for editing.")}
      </p>)}
      <InspectorSection title={bt("어느 손에 적용할지", "Choose a hand")} hint={bt("카드로 고른 손 모양이 이 선택을 따라요.", "Hand cards use this selection.")}>
        <CharacterChipGroup
          label={bt("적용할 손", "Apply to")}
          value={binding.handSide}
          disabled={locked}
          columns={3}
          options={CHARACTER_HAND_SIDE_OPTIONS.map(option => ({ id: option.value, label: option.label }))}
          onSelect={id => binding.setHandSide(id as typeof binding.handSide)}
        />
      </InspectorSection>
      <InspectorSection title={bt("손가락 말아쥐기", "Finger curl")}
        hint={canHold ? bt("유지할 손가락을 잠그면 손 카드나 전체 굽힘을 바꿔도 그대로예요.", "Lock a finger to keep its pose when using a hand card or curling the hand.")
          : bt("다섯 손가락을 함께 굽히거나, 아래에서 손가락 하나씩 따로 굽혀요.", "Curl the hand or adjust one finger below.")}>
        {hands.map(({ side, hand, controls, value }) =>
          <div key={side} className="space-y-2">
            {canHold ? (
              <div role="group" aria-label={hand + " " + bt("손가락 잠금", "finger locks")} className="space-y-1">
                <p className="text-xs font-semibold text-fg-2">{hand} · {bt("손가락 잠금", "Finger locks")}</p>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(44px,1fr))] gap-1">
                  {controls.map(({ finger, fixed, missing, pressed, toggle, held, total }) => {
                    const Icon = pressed ? LockKeyhole : LockKeyholeOpen;
                    const action = missing ? bt("마디 없음", "Missing joints") : fixed ? bt("원고에 고정", "Fixed in document")
                      : pressed === "mixed" ? bt("나머지 마디 잠금", "Lock remaining joints") : bt("잠금", "Lock");
                    const name = [hand, label(finger), action].join(" ");
                    return (
                      <button key={finger} type="button" aria-pressed={pressed} aria-label={name} title={name}
                        disabled={disabled || missing || fixed} onClick={toggle}
                        className={cn("flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 rounded-lg border py-1 text-xs font-semibold text-fg disabled:cursor-not-allowed",
                          missing || fixed ? "border-dashed border-line bg-panel text-fg-2" : pressed ? "border-accent/55 bg-accent-soft" : "border-line bg-card enabled:hover:bg-raised", STUDIO_FOCUS_RING)}>
                        {missing ? <span>{bt("없음", "N/A")}</span> : fixed ? <span>{bt("고정", "Fixed")}</span>
                          : pressed === "mixed" ? <span className="tabular-nums">{held}/{total}</span> : <Icon size={14} aria-hidden />}
                        {label(finger)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <CharacterRangeControl label={hand + " " + bt("전체 굽힘", "hand curl")} value={value ?? readStudioVrmFingerCurlDegrees(edits, side, "index")}
              min={0} max={60} step={1} unit="°" defaultValue={0} disabled={disabled || value === null}
              editOwner={h.fingerEditOwner} onCommit={degrees => h.updateFingerCurl(side, degrees)} />
          </div>
        )}
      </InspectorSection>
      {!fromStage && items}
      {hands.map(({ side, hand, controls }) => (
        <InspectorSection key={side} title={hand + " " + bt("손가락 하나씩", "individual fingers")}
          hint={bt("검지만 펴는 손짓처럼 손가락마다 각도가 달라야 하는 포즈를 만들어요.", "For a pointing gesture, straighten just the index finger.")}
          collapsible defaultOpen={false}>
          {controls.map(({ finger, canRead }) => (
            <CharacterRangeControl key={finger}
              label={hand + " " + label(finger)} value={readStudioVrmFingerCurlDegrees(edits, side, finger)}
              min={0} max={60} step={1} unit="°" defaultValue={0} disabled={disabled || !canRead}
              editOwner={h.fingerEditOwner} onCommit={degrees => h.updateFingerCurl(side, degrees, finger)} />
          ))}
        </InspectorSection>
      ))}
      <CharacterFingerSpreadControl h={h} sides={sides} disabled={disabled} />
    </>
  );
}
