import { ChevronDown, Compass, RotateCcw, ScanSearch, Search, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { StudioThreeDToggleControl } from "../scene-3d/StudioThreeDToggle";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";

import { useStudioVrmBilingual } from "./studio-vrm-i18n";
import { HAIR_CLIP_ANCHORS, primaryPropAnchor } from "./studio-vrm-prop-anchors";
import { studioVrmHairClipCopy } from "./studio-vrm-hair-clip-copy";
import { getStudioVrmHairClip } from "./studio-vrm-hair-clips";
import { availableHand, boneLabel, handPropLabel, heldOn, holdingHand, isHandBone, oppositeHand, type VrmHandReplacement } from "./studio-vrm-prop-hands";
import { CatalogButton, StudioVrmHandPrompt, StudioVrmPropAttachmentPoint, type PendingHandChoice } from "./StudioVrmPropHands";
import { StudioVrmHairClipSide } from "./StudioVrmHairClipSide";
import { useStudioVrmPropQualityNotice } from "./studio-vrm-prop-quality-i18n";
import { isStudioVrmPropSelectable } from "./studio-vrm-prop-quality-policy";
import {
  inspectAutoGripReadiness,
  type AutoGripReadiness,
  type VrmPropRigMetrics,
} from "./studio-vrm-prop-rig";
import {
  PROP_CATEGORY_LABELS,
  VRM_PROPS,
  VRM_PROP_GRIP_FIT_MAX,
  VRM_PROP_GRIP_FIT_MIN,
  VRM_PROPS_VERSION,
  propDefById,
  type PropAttachBone,
  type PropCategory,
  type PropDef,
  type PropGripKind,
  type PropHandBone,
  type PropInstance,
  type PropRigSecondary,
  type PropRigV2,
  type Vec3,
} from "./studio-vrm-props";

import { formatJosaTemplate } from "@/shared/lib/resolve-josa";
import { cn } from "@/shared/lib/utils";

const SELECTABLE_PROP_COUNT = VRM_PROPS.filter(({ id }) => isStudioVrmPropSelectable(id)).length;

export interface StudioVrmPropPanelProps {
  readonly vrmReady: boolean;
  readonly rigMetrics: VrmPropRigMetrics;
  readonly items: PropInstance[];
  readonly selectedUid: string | null;
  readonly onSelect: (uid: string | null) => void;
  readonly onAdd: (propId: string, replace?: VrmHandReplacement) => void | boolean;
  readonly onUpdate: (uid: string, patch: Partial<PropInstance>) => void | boolean;
  readonly onRemove: (uid: string) => void | boolean;
  readonly onClear: () => void | boolean;
  /** Moves the viewport to a socket-aware close-up without changing the prop itself. */
  readonly onInspect?: (item: PropInstance) => void;
}

type CatalogCategory = PropCategory | "all";
type TransformSection = "position" | "rotation" | "appearance";

const RECOMMENDED_PROP_IDS = [
  "smartphone",
  "mug",
  "book",
  "mic",
  "glasses",
  "cap",
  "backpack",
  "stethoscope",
] as const;

const CATALOG_CATEGORIES: readonly {
  readonly id: CatalogCategory;
  readonly label: string;
}[] = [
  { id: "all", label: "전체" },
  { id: "hand", label: "손" },
  { id: "head", label: "머리" },
  { id: "body", label: "몸" },
];

const TRANSFORM_SECTIONS: readonly {
  readonly id: TransformSection;
  readonly label: string;
}[] = [
  { id: "position", label: "위치" },
  { id: "rotation", label: "회전" },
  { id: "appearance", label: "모양" },
];

const AXIS_LABELS = ["X", "Y", "Z"] as const;

const GRIP_KIND_LABELS: Record<PropGripKind, string> = {
  cylinder: "원통형",
  handle: "손잡이형",
  flat: "평면형",
  pinch: "집게형",
  support: "받침형",
  wear: "착용형",
};

const DECIMAL_DRAFT_PATTERN = /^-?(?:\d+(?:[.,]\d*)?|[.,]\d*)?$/;
const CLEAR_CONFIRMATION_TIMEOUT_MS = 5_000;

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function replaceAxis(value: Vec3, axis: 0 | 1 | 2, next: number): Vec3 {
  return [
    axis === 0 ? next : value[0],
    axis === 1 ? next : value[1],
    axis === 2 ? next : value[2],
  ];
}

function secondaryAnchorOf(definition: PropDef) {
  return definition.anchors.find((anchor) => anchor.role === "secondary") ?? null;
}

function createSmartRig(definition: PropDef): PropRigV2 | null {
  const anchorId = primaryPropAnchor(definition)?.id;
  if (!anchorId) return null;
  return {
    version: VRM_PROPS_VERSION,
    mode: "auto",
    anchorId,
    autoScale: true,
    autoFingerPose: Boolean(definition.grip),
    gripFit: 1,
    deltaPosition: [0, 0, 0],
    deltaRotationDeg: [0, 0, 0],
    deltaScale: 1,
  };
}

function defaultSecondary(
  definition: PropDef,
  primaryBone: PropAttachBone
): PropRigSecondary | null {
  const anchor = secondaryAnchorOf(definition);
  if (!anchor) return null;
  return {
    enabled: false,
    anchorId: anchor.id,
    bone: oppositeHand(primaryBone),
    influence: Math.min(1, Math.max(0, definition.secondaryGripInfluence ?? 0.75)),
  };
}

function fitReferenceLabel(definition: PropDef): string {
  switch (definition.fit.reference) {
    case "hand":
      return "손 크기";
    case "avatarHeight":
      return "키";
    case "head":
      return "머리 크기";
    case "eyeDistance":
      return "눈 간격";
    case "shoulder":
      return "어깨 너비";
    case "hip":
      return "골반 너비";
    case "none":
      return "제작 기준";
  }
}

function autoGripDescription(
  definition: PropDef | null,
  item: PropInstance,
  readiness: AutoGripReadiness,
  bt: (ko: string, en: string) => string,
): string {
  if (!definition?.grip || !isHandBone(item.bone)) {
    return frozenStatus5Text("studio.frozenStatus5.vrmProp.gripNoProfile", "손 부착과 그립 프로필이 모두 있는 소품에서 사용할 수 있어요.");
  }
  if (readiness.kind === "ready") {
    return bt(`${GRIP_KIND_LABELS[definition.grip.kind]} 접촉점과 이 캐릭터의 손가락 길이를 실측해요. 켜면 이 손에서는 소품 그립이 현재 포즈보다 우선해요.`, "Fits the fingers to the prop, overriding the current hand pose.");
  }
  switch (readiness.reason) {
    case "incomplete-rig":
      return frozenStatus5Text("studio.frozenStatus5.vrmProp.gripIncompleteRig", "이 캐릭터에서 필요한 손가락 관절을 모두 찾지 못해 자동 그립을 적용할 수 없어요. 현재 손 포즈는 그대로 유지돼요.");
    case "contact-conflict":
      return frozenStatus5Text("studio.frozenStatus5.vrmProp.gripContactConflict", "같은 손에 자동 그립 소품이 둘 이상 연결되어 있어요. 한 소품만 켜면 손가락이 다시 맞춰져요.");
    case "invalid-contact":
      return frozenStatus5Text("studio.frozenStatus5.vrmProp.gripInvalidContact", "소품 접촉점이나 자동 크기 값을 안전하게 계산하지 못했어요. 스마트 소켓 맞춤을 초기화해 보세요.");
    case "not-hand":
      return frozenStatus5Text("studio.frozenStatus5.vrmProp.gripNotHand", "부착 부위를 왼손 또는 오른손으로 선택하면 사용할 수 있어요.");
    case "unsupported":
      return frozenStatus5Text("studio.frozenStatus5.vrmProp.gripUnsupported", "이 소품은 손가락 자동 그립을 지원하지 않아요.");
  }
}

function formattedNumber(value: number, precision: number, suffix: string): string {
  return `${value.toFixed(precision)}${suffix}`;
}

function editableNumber(value: number, precision: number): string {
  return String(Number(value.toFixed(precision)));
}

interface NumericDraftInputProps {
  readonly disabled: boolean;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onCommit: (value: number) => void;
  readonly precision: number;
  readonly step: number;
  readonly value: number;
}

function NumericDraftInput({
  disabled,
  label,
  max,
  min,
  onCommit,
  precision,
  step,
  value,
}: NumericDraftInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayedValue = draft ?? editableNumber(value, precision);

  function restore(): void {
    setDraft(null);
  }

  function commit(): void {
    if (draft === null) return;
    const normalizedDraft = draft.trim().replace(",", ".");
    if (!/\d/.test(normalizedDraft)) {
      restore();
      return;
    }
    const next = Number(normalizedDraft);
    if (!Number.isFinite(next)) {
      restore();
      return;
    }
    const bounded = Math.min(max, Math.max(min, next));
    if (bounded !== value) onCommit(bounded);
    restore();
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      value={displayedValue}
      disabled={disabled}
      aria-label={label}
      data-min={min}
      data-max={max}
      data-step={step}
      className={cn(
        "min-h-11 w-full rounded-lg border border-line bg-panel px-1.5 text-right text-xs tabular-nums text-fg disabled:cursor-not-allowed disabled:opacity-45",
        FOCUS_RING
      )}
      onChange={(event) => {
        const nextDraft = event.target.value;
        if (DECIMAL_DRAFT_PATTERN.test(nextDraft)) setDraft(nextDraft);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          restore();
        }
      }}
    />
  );
}

interface AxisFieldProps {
  readonly axis: 0 | 1 | 2;
  readonly disabled: boolean;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly precision: number;
  readonly step: number;
  readonly suffix: string;
  readonly value: number;
}

function AxisField({
  axis,
  disabled,
  label,
  max,
  min,
  onChange,
  precision,
  step,
  suffix,
  value,
}: AxisFieldProps) {
  const bt = useStudioVrmBilingual("StudioVrmPropAxis");
  const rangeId = useId();
  const axisLabel = AXIS_LABELS[axis];
  const accessibleLabel = bt("{label} {axis}축", "{label} {axis} axis").replace("{label}", label).replace("{axis}", axisLabel);
  const valueText = formattedNumber(value, precision, suffix);

  return (
    <div className="grid min-h-11 grid-cols-[1.25rem_minmax(0,1fr)_4.5rem] items-center gap-2">
      <label htmlFor={rangeId} className="text-xs font-bold text-fg-3">
        {axisLabel}
      </label>
      <input
        id={rangeId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={accessibleLabel}
        aria-valuetext={valueText}
        className="h-11 min-w-0 cursor-pointer touch-pan-y accent-accent disabled:cursor-not-allowed disabled:opacity-45"
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <NumericDraftInput
        min={min}
        max={max}
        step={step}
        precision={precision}
        value={value}
        disabled={disabled}
        label={`${accessibleLabel} ${bt("직접 입력", "value")}`}
        onCommit={onChange}
      />
    </div>
  );
}

interface ScalarFieldProps {
  readonly disabled: boolean;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly precision: number;
  readonly step: number;
  readonly suffix: string;
  readonly value: number;
}

function ScalarField({
  disabled,
  label,
  max,
  min,
  onChange,
  precision,
  step,
  suffix,
  value,
}: ScalarFieldProps) {
  const bt = useStudioVrmBilingual("StudioVrmPropScalar");
  const rangeId = useId();
  const valueText = formattedNumber(value, precision, suffix);
  return (
    <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-2">
      <div className="min-w-0">
        <label htmlFor={rangeId} className="block text-xs font-semibold text-fg-2">
          {label}
        </label>
        <input
          id={rangeId}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={valueText}
          className="h-11 w-full cursor-pointer touch-pan-y accent-accent disabled:cursor-not-allowed disabled:opacity-45"
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
      <NumericDraftInput
        min={min}
        max={max}
        step={step}
        precision={precision}
        value={value}
        disabled={disabled}
        label={`${label} ${bt("직접 입력", "value")}`}
        onCommit={onChange}
      />
    </div>
  );
}

interface ToggleRowProps {
  readonly checked: boolean;
  readonly description: string;
  readonly disabled?: boolean;
  readonly label: string;
  readonly onChange: (checked: boolean) => void;
}

function ToggleRow({
  checked,
  description,
  disabled = false,
  label,
  onChange,
}: ToggleRowProps) {
  return (
    <StudioThreeDToggleControl
      checked={checked}
      disabled={disabled}
      label={label}
      description={description}
      className="border-b border-line/60 py-1.5 last:border-b-0"
      labelClassName="text-xs font-semibold text-fg-2 group-hover:text-fg"
      descriptionClassName="text-xs leading-relaxed text-fg-3"
      onChange={onChange}
    />
  );
}

interface SelectedEditorProps {
  readonly clip: ReturnType<typeof studioVrmHairClipCopy>;
  readonly allItems: readonly PropInstance[];
  readonly definition: PropDef | null;
  readonly disabled: boolean;
  readonly editorHeadingRef: RefObject<HTMLHeadingElement | null>;
  readonly editorId: string;
  readonly item: PropInstance;
  readonly rigMetrics: VrmPropRigMetrics;
  readonly onUpdate: (uid: string, patch: Partial<PropInstance>) => void | boolean;
  readonly onStatus: (message: string) => void;
  readonly onInspect?: () => void;
}

function SelectedEditor({
  allItems,
  clip,
  definition,
  disabled,
  editorHeadingRef,
  editorId,
  item,
  rigMetrics,
  onUpdate,
  onStatus,
  onInspect,
}: SelectedEditorProps) {
  const qualityNotice = useStudioVrmPropQualityNotice(item.propId);
  const editorTitleId = useId();
  const sectionBaseId = useId();
  const bt = useStudioVrmBilingual("StudioVrmPropEditor");
  const name = clip?.label ?? handPropLabel(item.propId, bt);
  const secondaryBoneSelectId = useId();
  const [transformSection, setTransformSection] = useState<TransformSection>("position");
  const rig = item.rig;
  const secondaryAnchor = definition ? secondaryAnchorOf(definition) : null;
  const secondary = rig?.secondary ??
    (definition ? defaultSecondary(definition, item.bone) : null);
  const position = rig?.deltaPosition ?? item.position;
  const rotation = rig?.deltaRotationDeg ?? item.rotationDeg;
  const scale = rig?.deltaScale ?? item.scale;
  const smartAvailable = Boolean(definition && primaryPropAnchor(definition));
  const gripReadiness = inspectAutoGripReadiness(item, allItems, propDefById, rigMetrics);
  const gripAvailable = gripReadiness.kind === "ready";
  const occupied = isHandBone(item.bone) && heldOn(allItems, oppositeHand(item.bone)).length > 0;

  function updateRig(patch: Partial<PropRigV2>): void {
    const base = item.rig ?? (definition ? createSmartRig(definition) : null);
    if (!base) return;
    onUpdate(item.uid, { rig: { ...base, ...patch } });
  }

  function enableSmartSocket(): void {
    if (item.rig || !definition) return;
    const nextRig = createSmartRig(definition);
    if (!nextRig) return;
    onUpdate(item.uid, { rig: nextRig });
    onStatus(clip?.action("{clip}을(를) 스마트 소켓에 연결했어요.", "Attached {clip} to the smart socket.") ?? formatJosaTemplate(bt("{name}을(를) 스마트 소켓에 연결했어요.", "Attached {name} to the smart socket."), /\{(name)\}/gu, () => name));
  }

  function updateBone(bone: PropAttachBone): void {
    const hand = isHandBone(bone);
    const patch: Partial<PropInstance> = { bone };
    if (rig) {
      const next = { ...rig, autoFingerPose: hand && rig.autoFingerPose };
      if (rig.secondary) {
        next.secondary = {
          ...rig.secondary,
          enabled: hand && rig.secondary.enabled,
          bone: hand ? oppositeHand(bone) : rig.secondary.bone,
        };
      }
      patch.rig = next;
    }
    if (onUpdate(item.uid, patch) === false) {
      onStatus(bt("소품의 위치를 바꾸지 못했어요. 다시 시도해 주세요.", "Could not move this prop. Please try again."));
    } else if (hand) {
      onStatus(bt("{name} · {hand}으로 이동했어요.", "Moved {name} to {hand}.")
        .replace("{name}", name).replace("{hand}", boneLabel(bone, bt)));
    }
  }

  function updatePosition(axis: 0 | 1 | 2, value: number): void {
    if (rig) updateRig({ deltaPosition: replaceAxis(rig.deltaPosition, axis, value) });
    else onUpdate(item.uid, { position: replaceAxis(item.position, axis, value) });
  }

  function updateRotation(axis: 0 | 1 | 2, value: number): void {
    if (rig) updateRig({ deltaRotationDeg: replaceAxis(rig.deltaRotationDeg, axis, value) });
    else onUpdate(item.uid, { rotationDeg: replaceAxis(item.rotationDeg, axis, value) });
  }

  function updateScale(value: number): void {
    if (rig) updateRig({ deltaScale: value });
    else onUpdate(item.uid, { scale: value });
  }

  function resetSmartFit(): void {
    if (!definition) return;
    const nextRig = createSmartRig(definition);
    if (!nextRig) return;
    onUpdate(item.uid, {
      bone: holdingHand(item) ?? definition.defaultBone,
      position: definition.defaultPosition,
      rotationDeg: definition.defaultRotationDeg,
      scale: definition.defaultScale,
      rig: nextRig,
    });
    onStatus(clip?.action("{clip}의 스마트 소켓 맞춤을 기본값으로 되돌렸어요.", "Reset the fit of {clip}.") ?? bt("{name}의 스마트 소켓 맞춤을 기본값으로 되돌렸어요.", "Reset the fit of {name}.").replace("{name}", name));
  }

  function handleTransformTabKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    const currentIndex = TRANSFORM_SECTIONS.findIndex(
      (section) => section.id === transformSection
    );
    let nextIndex: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % TRANSFORM_SECTIONS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex =
        (currentIndex - 1 + TRANSFORM_SECTIONS.length) % TRANSFORM_SECTIONS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TRANSFORM_SECTIONS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextSection = TRANSFORM_SECTIONS[nextIndex];
    if (!nextSection) return;
    setTransformSection(nextSection.id);
    document.getElementById(`${sectionBaseId}-${nextSection.id}-tab`)?.focus();
  }

  return (
    <div
      id={editorId}
      className="border-t border-line/70 bg-panel/45 px-2.5 py-3"
      aria-labelledby={editorTitleId}
    >
      {qualityNotice ? (
        <p role="note" aria-label={bt("소품 품질 안내", "Prop quality")} className="mb-3 rounded-lg border border-line bg-panel p-3 text-xs leading-relaxed text-fg-2">{qualityNotice}</p>
      ) : null}
      {item.bone === "head" && rigMetrics.faceSocket.hairClearanceRequired ? (
        <p role="note" aria-label={bt("헤어 간섭 안내", "Hair clearance")} className="mb-3 rounded-lg border border-line bg-panel p-3 text-xs leading-relaxed text-fg-2">
          {bt("볼륨 헤어나 기본 머리장식이 소품과 겹칠 수 있어요. 측면에서 확인하고 소품 위치와 크기를 조정해 주세요.", "Check the side view and adjust the size or position if the hair overlaps.")}
        </p>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-[1_0_7.5rem]">
          <h4
            ref={editorHeadingRef}
            id={editorTitleId}
            tabIndex={-1}
            className="text-xs font-bold text-fg outline-none"
          >
            {bt("{name} 편집", "Edit {name}").replace("{name}", name)}
          </h4>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {clip?.hint ?? bt(definition?.hint ?? "기존 소품의 부착 위치와 모양을 조정해요.", "Adjust the placement and fit.")}
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full border px-2 py-1 text-xs font-bold",
            rig
              ? "border-accent/35 bg-accent-soft text-accent"
              : "border-line bg-card text-fg-3"
          )}
        >
          {rig ? bt("스마트 소켓", "Smart socket") : bt("기존 부착", "Manual")}
        </span>
      </div>

      {onInspect ? (
        <button
          type="button"
          disabled={disabled}
          aria-label={bt("{name} 부착부 확대 확인", "Inspect placement of {name}").replace("{name}", name)}
          className={cn(
            "mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft/45 px-3 text-xs font-bold text-accent transition-colors hover:border-accent/60 hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-45",
            FOCUS_RING
          )}
          onClick={onInspect}
        >
          <ScanSearch size={15} aria-hidden />
          {bt("부착부 확대 확인", "Inspect placement")}
        </button>
      ) : null}

      <div
        role="note"
        aria-label={bt("소품 부착 안내", "Attachment details")}
        className="mt-3 rounded-lg border border-line/70 bg-card/55 p-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-1">
          <p className="text-xs font-bold text-fg-2">
            {rig ? bt("스마트 소켓으로 부착됨", "Smart socket") : bt("기존 관절 기준으로 부착됨", "Attached to joint")}
          </p>
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-1 text-xs font-bold",
              rig ? "bg-accent-soft text-accent" : "bg-raised text-fg-3"
            )}
          >
            {rig ? bt("정밀 조정 가능", "Adjustable") : bt("변환 가능", "Can convert")}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-fg-3">
          {rig
            ? bt("캐릭터의 접촉점을 따라 자동 배치하며, 아래 위치, 회전, 모양 값은 그 결과에 더하는 정밀 보정이에요.", "The prop follows the character. Fine-tune its position, angle and size below.")
            : bt("현재 값은 그대로 유지돼요. 스마트 소켓을 사용하면 캐릭터 크기와 접촉점을 기준으로 배치한 뒤 정밀하게 보정할 수 있어요.", "Your settings are preserved. Use a smart socket to fit the prop to this character.")}
        </p>
        {!rig ? (
          <button
            type="button"
            disabled={disabled || !smartAvailable}
            className={cn(
              "mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3 text-xs font-bold text-accent transition-colors hover:border-accent/65 disabled:cursor-not-allowed disabled:opacity-45",
              FOCUS_RING
            )}
            onClick={enableSmartSocket}
          >
            <Compass size={14} aria-hidden />
            {bt("스마트 소켓 사용", "Use smart socket")}
          </button>
        ) : null}
      </div>

      <StudioVrmPropAttachmentPoint item={item} items={allItems} disabled={disabled} onChange={updateBone} />

      {rig && definition ? (
        <div className="mt-3 rounded-lg border border-line/70 bg-card/45 px-2.5">
          <StudioVrmHairClipSide item={item} label={clip?.label ?? definition.label} disabled={disabled}
            onSelect={side => updateRig({ anchorId: HAIR_CLIP_ANCHORS[side] })} />
          <ToggleRow
            checked={rig.autoScale}
            disabled={disabled}
            label={bt("모델 크기 자동 맞춤", "Fit to model")}
            description={bt(`${fitReferenceLabel(definition)} 실측값을 기준으로 안전 범위 안에서 배율을 맞춰요.`, "Uses the character’s measurements to size this prop.")}
            onChange={(autoScale) => updateRig({ autoScale })}
          />
          {item.propId === "pencil" && isHandBone(item.bone) && (
            <ToggleRow
              label={bt("연필심 쪽 잡기", "Hold near the pencil tip")}
              description={bt("끄면 지우개 쪽을 잡아요. 조정한 위치와 각도는 그대로 유지돼요.", "Turn off to hold the eraser end. Your position and angle adjustments stay in place.")}
              checked={rig.anchorId === "writing-grip"}
              disabled={disabled}
              onChange={(writing) => updateRig({ anchorId: writing ? "writing-grip" : "primary" })}
            />
          )}
          {item.propId === "mic" && isHandBone(item.bone) && (
            <ToggleRow
              label={bt("마이크 손바닥 맞춤", "Fit to palm")}
              description={bt("손잡이를 손가락 너비 방향으로 놓아요. 위치·회전 보정값은 유지돼요.", "Aligns the handle across the fingers and keeps your offsets.")}
              checked={rig.anchorId === "palm-grip"}
              disabled={disabled || (rig.anchorId !== "palm-grip" && rigMetrics.handSockets[item.bone].source !== "measured")}
              onChange={(fitted) => updateRig({ anchorId: fitted ? "palm-grip" : "primary" })}
            />
          )}
          <ToggleRow
            checked={rig.autoFingerPose}
            disabled={disabled || (!rig.autoFingerPose && !gripAvailable)}
            label={bt("손가락 자동 그립", "Auto grip")}
            description={autoGripDescription(definition, item, gripReadiness, bt)}
            onChange={(autoFingerPose) => updateRig({ autoFingerPose })}
          />
          {rig.autoFingerPose && definition.grip && isHandBone(item.bone) ? (
            <div className="border-t border-line/60 py-2">
              <ScalarField
                disabled={disabled || !gripAvailable}
                label={bt("손가락 맞춤 강도", "Grip strength")}
                min={VRM_PROP_GRIP_FIT_MIN * 100}
                max={VRM_PROP_GRIP_FIT_MAX * 100}
                step={5}
                precision={0}
                suffix="%"
                value={Math.round(rig.gripFit * 100)}
                onChange={(percent) => updateRig({ gripFit: percent / 100 })}
              />
              <div
                aria-hidden
                className="mt-0.5 flex items-center justify-between text-xs font-semibold text-fg-3"
              >
                <span>{bt("느슨하게", "Loose")}</span>
                <span>{bt("기본 100%", "100%")}</span>
                <span>{bt("단단하게", "Firm")}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-fg-3">
                {bt("손가락이 소품을 뚫으면 낮추고, 소품에서 떠 보이면 높이세요. 직접 손가락을 편집하려면 자동 그립을 끄면 돼요.", "Loosen if the fingers clip through, tighten if they float. Turn off auto grip to pose them yourself.")}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {rig && definition && secondaryAnchor && secondary ? (
        <div className="mt-3 rounded-lg border border-line/70 bg-card/45 px-2.5 pb-2.5">
          <ToggleRow
            checked={secondary.enabled}
            disabled={disabled || !isHandBone(item.bone) || (occupied && !secondary.enabled)}
            label={bt("보조 손 연결", "Hold with both hands")}
            description={
              occupied ? bt("반대 손의 소품을 놓으면 두 손으로 잡을 수 있어요.", "Free the other hand to hold this item with both hands.")
                : isHandBone(item.bone)
                  ? bt("반대 손으로도 이 소품을 받쳐요.", "Use the other hand to support this item.")
                  : bt("왼손 또는 오른손에 부착하면 사용할 수 있어요.", "Attach to a hand to use this option.")
            }
            onChange={(enabled) =>
              updateRig({
                secondary: {
                  ...secondary,
                  enabled,
                  anchorId: secondaryAnchor.id,
                  bone:
                    secondary.bone === item.bone
                      ? oppositeHand(item.bone)
                      : secondary.bone,
                },
              })
            }
          />
          {secondary.enabled && isHandBone(item.bone) ? (
            <div className="pt-2">
              <label
                htmlFor={secondaryBoneSelectId}
                className="block text-xs font-semibold text-fg-2"
              >
                {bt("보조 손", "Supporting hand")}
                <select
                  id={secondaryBoneSelectId}
                  value={secondary.bone}
                  disabled={disabled}
                  className={cn(
                    "mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg disabled:cursor-not-allowed disabled:opacity-45",
                    FOCUS_RING
                  )}
                  onChange={(event) =>
                    updateRig({
                      secondary: {
                        ...secondary,
                        bone: event.target.value as PropHandBone,
                      },
                    })
                  }
                >
                  <option value="leftHand" disabled={item.bone === "leftHand"}>
                    {bt("왼손", "Left hand")}
                  </option>
                  <option value="rightHand" disabled={item.bone === "rightHand"}>
                    {bt("오른손", "Right hand")}
                  </option>
                </select>
              </label>
              <ScalarField
                disabled={disabled}
                label={bt("보조 손 영향도", "Support strength")}
                min={0}
                max={1}
                step={0.05}
                precision={2}
                suffix=""
                value={secondary.influence}
                onChange={(influence) =>
                  updateRig({
                    secondary: {
                      ...secondary,
                      influence,
                    },
                  })
                }
              />
              <p className="text-right text-xs tabular-nums text-fg-3">
                {bt("실제 영향", "Influence")} {Math.round(secondary.influence * 100)}%
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label={bt("소품 미세 조정", "Fine-tune prop")}
        className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-card p-1"
      >
        {TRANSFORM_SECTIONS.map((section) => {
          const active = transformSection === section.id;
          return (
            <button
              key={section.id}
              id={`${sectionBaseId}-${section.id}-tab`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${sectionBaseId}-${section.id}-panel`}
              tabIndex={active ? 0 : -1}
              className={cn(
                "min-h-11 rounded-lg border px-2 text-xs font-bold",
                FOCUS_RING,
                active
                  ? "border-accent/55 bg-accent-soft text-accent"
                  : "border-transparent text-fg-3 hover:bg-raised hover:text-fg"
              )}
              onKeyDown={handleTransformTabKeyDown}
              onClick={() => setTransformSection(section.id)}
            >
              {bt(section.label, { position: "Move", rotation: "Turn", appearance: "Style" }[section.id])}
            </button>
          );
        })}
      </div>

      <div
        id={`${sectionBaseId}-position-panel`}
        role="tabpanel"
        aria-labelledby={`${sectionBaseId}-position-tab`}
        hidden={transformSection !== "position"}
        className="mt-2"
      >
        <p className="mb-1 text-xs leading-relaxed text-fg-3">
          {rig ? bt("자동 소켓 위치 위에 더할 미세 이동이에요.", "Offset from the automatic position.") : bt("관절 기준 기존 절대 위치예요.", "Position relative to the joint.")}
        </p>
        {([0, 1, 2] as const).map((axis) => (
          <AxisField
            key={axis}
            axis={axis}
            disabled={disabled}
            label={rig ? bt("미세 위치", "Position offset") : bt("위치", "Position")}
            min={-1}
            max={1}
            step={0.001}
            precision={3}
            suffix=" m"
            value={position[axis]}
            onChange={(value) => updatePosition(axis, value)}
          />
        ))}
      </div>

      <div
        id={`${sectionBaseId}-rotation-panel`}
        role="tabpanel"
        aria-labelledby={`${sectionBaseId}-rotation-tab`}
        hidden={transformSection !== "rotation"}
        className="mt-2"
      >
        <p className="mb-1 text-xs leading-relaxed text-fg-3">
          {rig ? bt("자동 소켓 정렬 뒤에 더할 회전 보정이에요.", "Rotate from the automatic alignment.") : bt("기존 관절 기준 절대 회전이에요.", "Rotation relative to the joint.")}
        </p>
        {([0, 1, 2] as const).map((axis) => (
          <AxisField
            key={axis}
            axis={axis}
            disabled={disabled}
            label={rig ? bt("미세 회전", "Rotation offset") : bt("회전", "Rotation")}
            min={-180}
            max={180}
            step={1}
            precision={0}
            suffix="°"
            value={rotation[axis]}
            onChange={(value) => updateRotation(axis, value)}
          />
        ))}
      </div>

      <div
        id={`${sectionBaseId}-appearance-panel`}
        role="tabpanel"
        aria-labelledby={`${sectionBaseId}-appearance-tab`}
        hidden={transformSection !== "appearance"}
        className="mt-2 space-y-2"
      >
        <ScalarField
          disabled={disabled}
          label={rig ? bt("자동 맞춤 추가 배율", "Scale adjustment") : bt("크기 배율", "Scale")}
          min={0.2}
          max={4}
          step={0.05}
          precision={2}
          suffix={bt("배", "×")}
          value={scale}
          onChange={updateScale}
        />
        {item.color !== null ? (
          <label className="flex min-h-11 flex-wrap items-center justify-between gap-3 border-t border-line/60 pt-2 text-xs font-semibold text-fg-2 break-keep">
            {clip?.colorLabel ?? bt("소품 색상", "Prop color")}
            <span className="flex items-center gap-2">
              <span className="font-mono text-xs uppercase text-fg-3">{item.color}</span>
              <input
                type="color"
                value={item.color}
                disabled={disabled}
                aria-label={clip ? `${clip.label} ${clip.colorLabel}` : bt("{name} 색상", "Prop color for {name}").replace("{name}", name)}
                className="size-11 cursor-pointer rounded-lg border border-line bg-card p-1 disabled:cursor-not-allowed disabled:opacity-45"
                onChange={(event) => onUpdate(item.uid, { color: event.target.value })}
              />
            </span>
          </label>
        ) : (
          <p className="rounded-lg border border-dashed border-line px-2.5 py-3 text-center text-xs text-fg-3">
            {bt("이 소품은 고정 재질을 사용해요.", "This prop uses a fixed material.")}
          </p>
        )}
      </div>

      {rig ? (
        <button
          type="button"
          disabled={disabled || !definition}
          className={cn(
            "mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-45",
            FOCUS_RING
          )}
          onClick={resetSmartFit}
        >
          <RotateCcw size={14} aria-hidden />
          {bt("스마트 소켓 맞춤 초기화", "Reset socket fit")}
        </button>
      ) : null}
    </div>
  );
}

export function StudioVrmPropPanel({
  vrmReady,
  rigMetrics,
  items,
  selectedUid,
  onSelect,
  onAdd,
  onUpdate,
  onRemove,
  onClear,
  onInspect,
}: StudioVrmPropPanelProps) {
  const bt = useStudioVrmBilingual("StudioVrmPropPanel");
  const clipCopy = (id: string) => studioVrmHairClipCopy(id, bt);
  const labelOf = (id: string) => clipCopy(id)?.label ?? handPropLabel(id, bt);
  const free = availableHand(items, "rightHand");
  const supporting = free && items.some(item => holdingHand(item) && item.rig?.secondary?.enabled && item.rig.secondary.bone === free);
  const headingId = useId();
  const catalogContentId = useId();
  const selectedEditorId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const currentItemsHeadingRef = useRef<HTMLHeadingElement>(null);
  const clearButtonRef = useRef<HTMLButtonElement>(null);
  const selectedEditorHeadingRef = useRef<HTMLHeadingElement>(null);
  const itemButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocusFrameRef = useRef<number | null>(null);
  const previousSelectedUidRef = useRef(selectedUid);
  const [query, setQuery] = useState("");
  const [choice, setChoice] = useState<PendingHandChoice | null>(null);
  const [category, setCategory] = useState<CatalogCategory>("all");
  const [recentPropIds, setRecentPropIds] = useState<readonly string[]>(
    RECOMMENDED_PROP_IDS
  );
  const [clearConfirmation, setClearConfirmation] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  const quickDefinitions = recentPropIds
    .filter(isStudioVrmPropSelectable)
    .map((id) => propDefById(id))
    .filter((definition): definition is PropDef => Boolean(definition))
    .slice(0, 8);
  const normalizedQuery = query.trim().toLocaleLowerCase("ko-KR");
  const filteredDefinitions = VRM_PROPS.filter((definition) => {
    if (!isStudioVrmPropSelectable(definition.id)) return false;
    if (category !== "all" && definition.category !== category) return false;
    if (!normalizedQuery) return true;
    const clip = getStudioVrmHairClip(definition.id);
    const searchText = [definition.label, handPropLabel(definition.id, bt), definition.hint, PROP_CATEGORY_LABELS[definition.category],
      clip?.labelEn, clip?.hintEn, ...(clip?.keywords ?? [])].join(" ").toLocaleLowerCase("ko-KR");
    return searchText.includes(normalizedQuery);
  });

  useEffect(() => {
    const previousUid = previousSelectedUidRef.current;
    previousSelectedUidRef.current = selectedUid;
    if (!selectedUid || selectedUid === previousUid) return;

    const frame = requestAnimationFrame(() => {
      const heading = selectedEditorHeadingRef.current;
      if (!heading) return;
      heading.scrollIntoView({ block: "nearest" });
      heading.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedUid]);

  useEffect(() => {
    if (!clearConfirmation) return;
    const timeout = window.setTimeout(() => {
      setClearConfirmation(false);
      setStatusMessage(bt("전체 제거 확인 시간이 지나 취소됐어요.", "Remove all timed out."));
      if (pendingFocusFrameRef.current !== null) {
        cancelAnimationFrame(pendingFocusFrameRef.current);
      }
      pendingFocusFrameRef.current = requestAnimationFrame(() => {
        pendingFocusFrameRef.current = null;
        clearButtonRef.current?.focus();
      });
    }, CLEAR_CONFIRMATION_TIMEOUT_MS);
    return () => window.clearTimeout(timeout);
  }, [clearConfirmation, bt]);

  useEffect(
    () => () => {
      if (pendingFocusFrameRef.current !== null) {
        cancelAnimationFrame(pendingFocusFrameRef.current);
      }
    },
    []
  );

  function scheduleListFocus(uid: string | null): void {
    if (pendingFocusFrameRef.current !== null) {
      cancelAnimationFrame(pendingFocusFrameRef.current);
    }
    pendingFocusFrameRef.current = requestAnimationFrame(() => {
      pendingFocusFrameRef.current = null;
      const itemButton = uid ? itemButtonRefs.current.get(uid) : null;
      (itemButton ?? currentItemsHeadingRef.current ?? headingRef.current)?.focus();
    });
  }

  const retry = bt("관절 보정이 끝나면 다시 시도해 주세요.", "Try again when the pose is ready.");
  function handleAdd(definition: PropDef, replace?: VrmHandReplacement): void {
    if (!vrmReady || !isStudioVrmPropSelectable(definition.id)) return;
    const added = replace ? onAdd(definition.id, replace) : onAdd(definition.id);
    if (added === false) { setStatusMessage(retry); return; }
    setRecentPropIds((current) => [
      definition.id,
      ...current.filter((id) => id !== definition.id),
    ].slice(0, 8));
    setClearConfirmation(false);
    const hand = definition.category === "hand" && isHandBone(definition.defaultBone)
      ? replace?.hand ?? availableHand(items, definition.defaultBone) : null;
    setStatusMessage((hand
      ? bt("{name} · {hand}에 들었어요.", "Placed {name} in {hand}.").replace("{hand}", boneLabel(hand, bt))
      : bt("{name} 추가를 요청했어요.", "Requested {name}.")).replace("{name}", labelOf(definition.id)));
  }
  function choose(definition: PropDef, origin: HTMLButtonElement) {
    if (!vrmReady) return;
    setClearConfirmation(false);
    const bone = definition.defaultBone;
    if (definition.category === "hand" && isHandBone(bone) && !availableHand(items, bone)) {
      setChoice({ definition, origin, items });
    } else {
      setChoice(null);
      handleAdd(definition);
    }
  }

  function handleSelect(item: PropInstance): void {
    const nextUid = selectedUid === item.uid ? null : item.uid;
    setChoice(null);
    setClearConfirmation(false);
    setStatusMessage(
      nextUid
        ? bt("{name} 편집기를 열었어요.", "Editing {name}.").replace("{name}", labelOf(item.propId))
        : bt("소품 편집기를 닫았어요.", "Prop editor closed.")
    );
    onSelect(nextUid);
  }

  function handleRemove(item: PropInstance): void {
    const label = labelOf(item.propId);
    const removedIndex = items.findIndex((candidate) => candidate.uid === item.uid);
    const nextFocusUid =
      items[removedIndex + 1]?.uid ?? items[removedIndex - 1]?.uid ?? null;
    if (onRemove(item.uid) === false) { setStatusMessage(retry); return; }
    if (selectedUid === item.uid) onSelect(null);
    setClearConfirmation(false);
    setStatusMessage(bt("{name} 제거를 마쳤어요.", "Removed {name}.").replace("{name}", label));
    scheduleListFocus(nextFocusUid);
  }

  function handleCancelClear(): void {
    setClearConfirmation(false);
    setStatusMessage(bt("전체 제거를 취소했어요.", "All props kept."));
    if (pendingFocusFrameRef.current !== null) {
      cancelAnimationFrame(pendingFocusFrameRef.current);
    }
    pendingFocusFrameRef.current = requestAnimationFrame(() => {
      pendingFocusFrameRef.current = null;
      clearButtonRef.current?.focus();
    });
  }

  function handleClear(): void {
    setChoice(null);
    if (!clearConfirmation) {
      setClearConfirmation(true);
      setStatusMessage(bt("5초 안에 한 번 더 누르면 모든 소품을 제거해요.", "Press again within five seconds to remove all props."));
      return;
    }
    if (onClear() === false) { setStatusMessage(retry); return; }
    onSelect(null);
    setClearConfirmation(false);
    setStatusMessage(bt("장착된 모든 소품을 제거했어요.", "All props removed."));
    scheduleListFocus(null);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-xl border border-line bg-card/45 p-3 text-fg [word-break:keep-all] [overflow-wrap:anywhere]"
    >
      <div className="flex min-h-11 items-center justify-between gap-3">
        <div className="min-w-0">
          <h3
            ref={headingRef}
            id={headingId}
            tabIndex={-1}
            className="flex items-center gap-1.5 text-sm font-bold text-fg outline-none"
          >
            <Compass size={15} className="shrink-0 text-accent" aria-hidden />
            {bt("소품 부착", "Attach props")}
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {!free
              ? bt("양손에 소품이 있어요. 새 소품을 고르고 교체할 손을 선택하세요.", "Both hands are full. Pick a prop, then choose the hand you want to use.")
              : !items.some(holdingHand)
                ? bt("손에 드는 소품은 빈손에 자동으로 배치해요.", "Handheld props go to a free hand automatically.")
                : (supporting
                  ? bt("다음 소품은 {hand}에 들어요. 보조 손 연결은 풀려요.", "The {hand} will release its supporting grip to hold the next prop.")
                  : bt("다음 소품은 {hand}에 들어요.", "The next handheld prop goes in the {hand}.")).replace("{hand}", boneLabel(free, bt))}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-1 text-xs font-bold tabular-nums text-fg-3">
          {bt("{n}개", "{n}").replace("{n}", String(items.length))}
        </span>
      </div>

      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusMessage}
      </p>

      {!vrmReady ? (
        <p className="mt-2 rounded-lg border border-warn/35 bg-warn/10 px-2.5 py-2 text-xs leading-relaxed text-warn">
          {bt("캐릭터 모델 준비가 끝나면 소품을 추가하고 맞춤 값을 조정할 수 있어요.", "Wait for the character to load before editing props.")}
        </p>
      ) : null}

      <div className="mt-3">
        <div className="mb-1.5 flex min-h-11 flex-wrap items-center justify-between gap-2">
          <h4
            ref={currentItemsHeadingRef}
            tabIndex={-1}
            className="text-xs font-bold text-fg-2 outline-none"
          >
            {bt("현재 장착", "Equipped")}
          </h4>
          {items.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              <button
                ref={clearButtonRef}
                disabled={!vrmReady}
                type="button"
                aria-label={
                  clearConfirmation ? bt("장착된 모든 소품 제거 확인", "Confirm removal of all props") : bt("장착된 모든 소품 제거", "Remove all props")
                }
                className={cn(
                  "min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                  FOCUS_RING,
                  clearConfirmation
                    ? "border-bad/50 bg-bad/10 text-bad"
                    : "border-line bg-card text-fg-3 hover:bg-raised hover:text-bad"
                )}
                onClick={handleClear}
              >
                {clearConfirmation ? bt("모든 소품 제거 확인", "Confirm removal") : bt("모든 소품 제거", "Remove all")}
              </button>
              {clearConfirmation ? (
                <button
                  type="button"
                  aria-label={bt("장착된 모든 소품 제거 취소", "Cancel removal of all props")}
                  className={cn(
                    "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-3 transition-colors hover:bg-raised hover:text-fg",
                    FOCUS_RING
                  )}
                  onClick={handleCancelClear}
                >
                  {bt("취소", "Cancel")}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line bg-panel/35 px-3 py-4 text-center">
            <p className="text-xs font-semibold text-fg-2">{frozenStatus5Text("studio.frozenStatus5.vrmProp.equippedEmpty", "아직 장착된 소품이 없어요.")}</p>
            <p className="mt-1 text-xs leading-relaxed text-fg-3">
              {bt("아래 추천에서 빠르게 추가하거나 전체 카탈로그를 검색하세요.", "Choose a suggestion or search the catalog.")}
            </p>
          </div>
        ) : (
          <ul className="space-y-2" aria-label={bt("현재 장착된 소품 {n}개", "Equipped props ({n})").replace("{n}", String(items.length))}>
            {items.map((item) => {
              const definition = propDefById(item.propId) ?? null;
              const clip = clipCopy(item.propId);
              const selected = selectedUid === item.uid;
              return (
                <li
                  key={item.uid}
                  className={cn(
                    "overflow-hidden rounded-lg border bg-card/70",
                    selected ? "border-accent/50" : "border-line"
                  )}
                >
                  <div className="flex min-h-11 items-stretch gap-1.5 p-1">
                    <button
                      ref={(node) => {
                        if (node) itemButtonRefs.current.set(item.uid, node);
                        else itemButtonRefs.current.delete(item.uid);
                      }}
                      type="button"
                      aria-expanded={selected}
                      aria-controls={selected ? selectedEditorId : undefined}
                      className={cn(
                        "min-h-11 min-w-0 flex-1 rounded-lg px-2 text-left transition-colors",
                        FOCUS_RING,
                        selected
                          ? "bg-accent-soft text-accent"
                          : "text-fg hover:bg-raised"
                      )}
                      onClick={() => handleSelect(item)}
                    >
                      <span className="flex min-w-0 flex-wrap items-center justify-between gap-1.5">
                        <span className="text-xs font-bold break-keep [overflow-wrap:anywhere]">
                          {clip?.label ?? handPropLabel(item.propId, bt)}
                        </span>
                        <span className="shrink-0 text-xs font-normal text-fg-3">
                          {boneLabel(item.bone, bt)} · {item.rig ? bt("스마트 소켓", "Smart socket") : bt("기존 부착", "Manual")}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={bt("{name} 제거", "Remove {name}").replace("{name}", labelOf(item.propId))}
                      className={cn(
                        "grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-bad",
                        FOCUS_RING
                      )}
                      disabled={!vrmReady}
                      onClick={() => handleRemove(item)}
                    >
                      <Trash2 size={15} aria-hidden />
                    </button>
                  </div>
                  {selected ? (
                    <SelectedEditor
                      allItems={items}
                      clip={clip}
                      item={item}
                      definition={definition}
                      disabled={!vrmReady}
                      rigMetrics={rigMetrics}
                      editorHeadingRef={selectedEditorHeadingRef}
                      editorId={selectedEditorId}
                      onUpdate={onUpdate}
                      onStatus={setStatusMessage}
                      onInspect={onInspect ? () => onInspect(item) : undefined}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-4">
        <div className="mb-1.5 flex min-h-11 flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-fg-2">{bt("최근 · 추천", "Recent & suggested")}</p>
            <p className="text-xs text-fg-3">{bt("자주 쓰는 8종을 바로 추가해요.", "Add a prop in one tap.")}</p>
          </div>
          <span className="text-xs tabular-nums text-fg-3">{quickDefinitions.length}/8</span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.25rem),1fr))] gap-1.5">
          {quickDefinitions.map((definition) => (
            <CatalogButton
              bt={bt}
              key={`quick-${definition.id}`}
              clip={clipCopy(definition.id)}
              definition={definition}
              disabled={!vrmReady}
              onAdd={choose}
            />
          ))}
        </div>
      </div>

      {vrmReady && choice?.items === items && (
        <StudioVrmHandPrompt active={choice} close={() => setChoice(null)} add={handleAdd} />
      )}
      <details className="group mt-4 rounded-xl border border-line bg-panel/45">
        <summary
          aria-controls={catalogContentId}
          className={cn(
            "flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs font-bold text-fg [&::-webkit-details-marker]:hidden",
            FOCUS_RING
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Search size={14} className="shrink-0 text-accent" aria-hidden />
            {bt("전체 소품 찾기", "Find props")}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-normal tabular-nums text-fg-3">
            {bt("{n}종", "{n}").replace("{n}", String(SELECTABLE_PROP_COUNT))}
            <ChevronDown
              size={14}
              className="transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
          </span>
        </summary>

        <div id={catalogContentId} className="border-t border-line/70 px-3 py-3">
          <label htmlFor={`${catalogContentId}-search`} className="sr-only">
            {bt("소품 검색", "Search props")}
          </label>
          <div className="relative">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3"
              aria-hidden
            />
            <input
              id={`${catalogContentId}-search`}
              type="search"
              value={query}
              placeholder={bt("이름·용도 검색", "Name or use")}
              className={cn(
                "min-h-11 w-full rounded-lg border border-line bg-card py-2 pl-9 pr-3 text-xs text-fg placeholder:text-fg-3",
                FOCUS_RING
              )}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          <div
            role="group"
            aria-label={bt("소품 카테고리", "Prop categories")}
            className="mt-2 grid grid-cols-4 gap-1"
          >
            {CATALOG_CATEGORIES.map((option) => {
              const active = category === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  className={cn(
                    "min-h-11 rounded-lg border px-1 text-xs font-bold",
                    FOCUS_RING,
                    active
                      ? "border-accent/55 bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg"
                  )}
                  onClick={() => setCategory(option.id)}
                >
                  {bt(option.label, { all: "All", hand: "Hand", head: "Head", body: "Body" }[option.id])}
                </button>
              );
            })}
          </div>

          <p
            className="my-2 text-xs font-semibold tabular-nums text-fg-3"
            role="status"
            aria-live="polite"
          >
            {bt("검색 결과 {n}종", "Results ({n})").replace("{n}", String(filteredDefinitions.length))}
          </p>

          {filteredDefinitions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line px-3 py-5 text-center">
              <p className="text-xs font-semibold text-fg-2">{frozenStatus5Text("studio.frozenStatus5.vrmProp.searchEmpty", "검색 결과가 없어요.")}</p>
              <button
                type="button"
                className={cn("mt-2 min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg", FOCUS_RING)}
                onClick={() => {
                  setQuery("");
                  setCategory("all");
                }}
              >
                {bt("검색 초기화", "Clear search")}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.25rem),1fr))] gap-1.5">
              {filteredDefinitions.map((definition) => (
                <CatalogButton
                  bt={bt}
                  key={`catalog-${definition.id}`}
                  clip={clipCopy(definition.id)}
                  definition={definition}
                  disabled={!vrmReady}
                  onAdd={choose}
                />
              ))}
            </div>
          )}
        </div>
      </details>
    </section>
  );
}

export default StudioVrmPropPanel;
