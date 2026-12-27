import { Minus, Plus } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import {
  addCharacterGroomGroup, addCharacterGroomGuide, duplicateCharacterGroomGroup,
  duplicateCharacterGroomGuide, editCharacterGroomGroup,
} from "../groom/character-groom-edit";
import { validateCharacterGroomDocument } from "../groom/character-groom-document";
import { applyHairWheelProfileStep } from "../groom/character-groom-ribbon-physics";
import { shapeGroomLock, type GroomLockShape } from "../groom/character-groom-lock-shape";
import { CharacterGroomLockPicker } from "./CharacterGroomLockPicker";

import type { CharacterGroomDocument, CharacterGroomProfile } from "../groom/character-groom-document";
import type { CharacterGroomRuntimeState } from "../groom/use-character-groom-runtime";
import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterAuthoringAuthorityHookResult } from "./use-character-authoring-authority";

import { SwitchIndicator } from "@/shared/components/ui/switch";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "../character-platform-i18n";

const BUTTON = cn("min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40", STUDIO_FOCUS_RING);
const INPUT = cn("min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-sm text-fg disabled:opacity-40", STUDIO_FOCUS_RING);

interface LockPreview { readonly guideId: string; readonly shape: GroomLockShape }

type ProfileKey = keyof Pick<CharacterGroomProfile, "baseWidth" | "lengthScale" | "curl" | "wave" | "taper" | "rootRotation">;
type Direction = -1 | 1;
const DEGREES = 180 / Math.PI;
const STEP_BUTTON = cn(
  "inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-fg-2 hover:bg-raised hover:text-accent",
  "touch-manipulation disabled:cursor-not-allowed disabled:opacity-40", STUDIO_FOCUS_RING,
);

function isEditing(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || target.closest("input,textarea,select") !== null);
}

/** 원고의 미터·라디안·비율을 기준으로 증감한다. 표시용 반올림은 계산에 사용하지 않는다. */
function steppedValue(profile: CharacterGroomProfile, key: ProfileKey, direction: Direction) {
  const up = direction === 1;
  if (key === "lengthScale") {
    if (up ? profile.lengthScale >= 4 : profile.lengthScale <= 0.1) return profile.lengthScale;
    return applyHairWheelProfileStep(profile, up ? "shift-scroll-up" : "shift-scroll-down").lengthScale;
  }
  if (key === "baseWidth") {
    if (up ? profile.baseWidth >= 0.25 : profile.baseWidth <= 0.005) return profile.baseWidth;
    return applyHairWheelProfileStep(profile, up ? "width-inc" : "width-dec").baseWidth;
  }
  if (key === "curl") return applyHairWheelProfileStep(profile, up ? "alt-scroll-up" : "alt-scroll-down").curl;
  if (key === "rootRotation") {
    const next = profile[key] + direction * 5 / DEGREES;
    return up ? Math.max(profile[key], Math.min(Math.PI, next)) : Math.min(profile[key], Math.max(-Math.PI, next));
  }
  return Math.max(0, Math.min(1, (profile[key] * 100 + direction * 5) / 100));
}

interface GroomControl {
  readonly key: ProfileKey;
  readonly label: string;
  readonly unit: string;
  readonly scale: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly decrease: string;
  readonly increase: string;
}

function GroomProfileValue({ control, profile, disabled, change, compact = false }: {
  readonly control: GroomControl;
  readonly compact?: boolean;
  readonly profile: CharacterGroomProfile;
  readonly disabled: boolean;
  readonly change: (value: number) => void;
}) {
  const { key, label, unit, min, max, step, scale, decrease, increase } = control;
  const id = useId();
  const [typing, setTyping] = useState<string | null>(null);
  const current = profile[key];
  const shown = typing ?? Number((current * scale).toFixed(3));
  const smaller = steppedValue(profile, key, -1), larger = steppedValue(profile, key, 1);
  function choose(value: number) {
    setTyping(null);
    change(value);
  }
  return <div className="min-w-0 space-y-1 text-xs text-fg-2">
    {!compact && <label htmlFor={id} className="block font-medium">{label}</label>}
    <div className="flex min-w-0 items-center rounded-xl border border-line bg-card focus-within:border-accent">
      <button type="button" className={STEP_BUTTON} title={decrease} aria-label={decrease}
        disabled={disabled || smaller >= current} onClick={() => choose(smaller)}>
        <Minus size={16} aria-hidden />
      </button>
      {compact ? <output aria-label={label} className="min-w-0 flex-1 text-center font-semibold tabular-nums text-fg">
        {shown}{unit}
      </output> : <input id={id} type="number" role="spinbutton" inputMode={min < 0 ? undefined : "decimal"} min={min} max={max} step={step}
        className={cn(INPUT, "min-w-0 flex-1 scroll-my-28 px-0 text-center font-semibold tabular-nums [appearance:textfield]",
          "[&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none")}
        value={shown} aria-valuetext={shown === "" ? undefined : `${shown}${unit}`}
        disabled={disabled} onBlur={() => setTyping(null)} onChange={({ currentTarget }) => {
          setTyping(currentTarget.value);
          if (Number.isFinite(currentTarget.valueAsNumber)) change(currentTarget.valueAsNumber / scale);
        }} />}
      <button type="button" className={STEP_BUTTON} title={increase} aria-label={increase}
        disabled={disabled || larger <= current} onClick={() => choose(larger)}>
        <Plus size={16} aria-hidden />
      </button>
    </div>
  </div>;
}

function GroomPointCoordinate({ axis, value, change }: {
  readonly axis: string;
  readonly value: number;
  readonly change: (next: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  return <label className="min-w-0 text-xs text-fg-2"><span>{axis} (cm)</span>
    <input type="number" className={cn(INPUT, "min-w-0 scroll-my-28 tabular-nums")} min={-200} max={200} step={0.5}
      value={text ?? Number((value * 100).toFixed(3))} onBlur={() => setText(null)} onChange={(event) => {
        const input = event.currentTarget;
        setText(input.value);
        // 음수 부호와 소수점까지 입력할 수 있게 두고 완성된 수치만 가이드에 반영한다.
        if (Number.isFinite(input.valueAsNumber) && !input.validity.rangeOverflow && !input.validity.rangeUnderflow) {
          change(input.valueAsNumber / 100);
        }
      }} />
  </label>;
}

export function CharacterGroomPanel({ authoring, runtime, previewPrefix, compactPreview }: {
  readonly authoring: CharacterAuthoringAuthorityHookResult;
  readonly runtime: CharacterGroomRuntimeState;
  readonly previewPrefix: string;
  readonly compactPreview: boolean;
}) {
  const t = useT();
  const ownerPrefix = `${previewPrefix}${useId()}/`;
  const sequence = useRef(0);
  const panel = useRef<HTMLElement>(null);
  const [draft, setDraft] = useState<{ readonly base: CharacterDocumentV3; readonly groom: CharacterGroomDocument; readonly lock?: LockPreview } | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedGuideId, setSelectedGuideId] = useState<string | null>(null);
  const [pointIndex, setPointIndex] = useState(0);
  const [previewKey, setPreviewKey] = useState<ProfileKey>("lengthScale");
  const [error, setError] = useState<string | null>(null);
  const snapshot = authoring.snapshot;
  const activeDraft = draft?.base === snapshot.document ? draft : null;
  const groom = activeDraft?.groom ?? snapshot.document.groom;
  const group = groom.groups.find((candidate) => candidate.groupId === selectedGroupId) ?? groom.groups[0];
  const guide = group?.guides.find((candidate) => candidate.guideId === selectedGuideId) ?? group?.guides[0];
  const selectedPointIndex = guide ? Math.min(pointIndex, guide.points.length - 1) : 0;
  const point = guide?.points[selectedPointIndex];
  const ownPreview = snapshot.previewCommandId?.startsWith(ownerPrefix) === true;
  const foreignPreview = snapshot.previewDocument !== null && !ownPreview;
  const disabled = !authoring.hydrated || !runtime.supported || foreignPreview;
  const groupDisabled = disabled || !group || group.locked;
  const anchored = guide?.points.some((entry) => entry.surfaceAnchor) === true;
  const anchorAttached = guide !== undefined && runtime.attachedGuideIds?.includes(guide.guideId) === true;
  useEffect(() => () => {
    if (authoring.authority.getSnapshot().previewCommandId?.startsWith(ownerPrefix)) {
      authoring.authority.cancelPreview();
    }
  }, [authoring.authority, ownerPrefix]);

  function preview(next: CharacterGroomDocument): boolean {
    if (ownPreview) authoring.cancelPreview();
    const receipt = authoring.beginPreview({
      commandId: `${ownerPrefix}${++sequence.current}`,
      label: t("studio.character.groom.editLabel", "헤어 가이드 편집"),
      source: "user",
      expectedDocumentId: snapshot.document.documentId,
      expectedRevision: snapshot.document.revision,
      operations: [{ kind: "replace-groom", groom: next }],
    });
    if (receipt.status !== "applied") {
      setError(receipt.reason ?? t("studio.character.groom.previewFailure", "헤어를 미리 볼 수 없어요."));
      return false;
    }
    setError(null);
    return true;
  }

  function change(edit: (value: CharacterGroomDocument) => CharacterGroomDocument, lock?: LockPreview) {
    if (disabled) return;
    try {
      const next = validateCharacterGroomDocument(edit(groom));
      setDraft({ base: snapshot.document, groom: next, lock });
      setError(null);
      if (ownPreview || lock) preview(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("studio.character.groom.editFailure", "헤어를 수정하지 못했어요. 다시 시도해 주세요."));
    }
  }

  function profileChange(key: ProfileKey, value: number) {
    if (!group || groupDisabled) return;
    change((current) => editCharacterGroomGroup(current, group.groupId, (entry) => ({
      ...entry, profile: { ...entry.profile, [key]: value },
    })), ownPreview ? activeDraft?.lock : undefined);
  }

  function cancel() {
    if (ownPreview) authoring.cancelPreview();
    setDraft(null);
    setError(null);
  }

  function adjust(key: ProfileKey, direction: Direction) {
    if (!group || groupDisabled || compactPreview) return;
    const next = steppedValue(group.profile, key, direction);
    if ((next - group.profile[key]) * direction > 0) profileChange(key, next);
  }

  // 헤어 영역에서만 단축키를 받는다. 일반 스크롤·브라우저 확대와 입력란의 편집 키를 가로채지 않는다.
  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (!group || groupDisabled || compactPreview || !event.cancelable || event.defaultPrevented
      || event.ctrlKey || event.metaKey || event.shiftKey === event.altKey || isEditing(event.target)
      || (panel.current?.contains(document.activeElement) && isEditing(document.activeElement))) return;
    const delta = event.deltaY || event.deltaX;
    if (!delta) return;
    event.preventDefault();
    adjust(event.shiftKey ? "lengthScale" : "curl", delta < 0 ? 1 : -1);
  });
  const onWidthKey = useEffectEvent((event: KeyboardEvent) => {
    if (!group || groupDisabled || compactPreview || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented
      || event.isComposing || isEditing(event.target)) return;
    if (event.key !== "=" && event.key !== "+" && event.key !== "-") return;
    event.preventDefault();
    adjust("baseWidth", event.key === "-" ? -1 : 1);
  });
  useEffect(() => {
    const region = panel.current;
    if (!region || groupDisabled || compactPreview) return;
    region.addEventListener("wheel", onWheel, { passive: false });
    region.addEventListener("keydown", onWidthKey);
    return () => {
      region.removeEventListener("wheel", onWheel);
      region.removeEventListener("keydown", onWidthKey);
    };
  }, [compactPreview, groupDisabled]);

  const wave = t("studio.character.groom.wave", "물결");
  const taper = t("studio.character.groom.taper", "끝 가늘기");
  const percent = { unit: "%", scale: 100, min: 0, max: 100, step: 5 };
  const profileControls: readonly GroomControl[] = [
    { key: "lengthScale", label: t("studio.character.groom.length", "길이 배율"), unit: "×", scale: 1, min: 0.1, max: 4, step: 0.05,
      decrease: t("studio.character.groom.lockShorten", "길이 -0.2"), increase: t("studio.character.groom.lockLength", "길이 +0.2") },
    { key: "baseWidth", label: t("studio.character.groom.lockWidthCm", "가닥 폭 (cm)"), unit: " cm", scale: 100, min: 0.5, max: 25, step: 0.5,
      decrease: t("studio.character.groom.lockNarrow", "폭 -1cm"), increase: t("studio.character.groom.lockWidth", "폭 +1cm") },
    { key: "curl", label: `${t("studio.character.groom.curl", "말림")} (%)`, ...percent,
      decrease: t("studio.character.groom.lockUncurl", "말림 -5%"), increase: t("studio.character.groom.lockCurl", "말림 +5%") },
    { key: "wave", label: `${wave} (%)`, ...percent, decrease: `${wave} -5%`, increase: `${wave} +5%` },
    { key: "taper", label: `${taper} (%)`, ...percent, decrease: `${taper} -5%`, increase: `${taper} +5%` },
    { key: "rootRotation", label: t("studio.character.groom.lockRootDegrees", "뿌리 회전 (°)"), unit: "°", scale: DEGREES,
      min: -180, max: 180, step: 1, decrease: t("studio.character.groom.lockRotateBack", "뿌리 회전 -5°"),
      increase: t("studio.character.groom.lockRotateForward", "뿌리 회전 +5°") },
  ];

  const previewControl = profileControls.find(control => control.key === previewKey);

  return <section ref={panel} aria-label={t("studio.character.groom.panel", "헤어 가이드 편집")}
    className="min-w-0 space-y-3 [word-break:keep-all]">
    {!compactPreview ? <><p className="text-xs leading-relaxed text-fg-3">{t("studio.character.groom.description", "머리카락 가닥의 시작점을 머리에 붙인 채로 모양을 다듬을 수 있어요. 미리보기에서 적용하면 지금 다듬은 모양이 저장돼요.")}</p>
    {!authoring.hydrated ? <p role="status" className="text-xs text-fg-3">{t("studio.character.groom.restoring", "저장된 캐릭터 원본을 복원하는 중이에요.")}</p> : null}
    {!runtime.supported ? <p role="status" className="text-xs text-warn">{t("studio.character.groom.unsupported", "실제 머리 본이 있는 VRM 모델에서 헤어를 편집할 수 있어요.")}</p> : null}
    {foreignPreview ? <p role="status" className="text-xs text-warn">{t("studio.character.groom.otherPreview", "다른 도구의 미리보기를 적용하거나 취소한 뒤 편집할 수 있어요.")}</p> : null}
    <label className="block space-y-1 text-xs text-fg-2">
      <span>{t("studio.character.groom.group", "헤어 그룹")}</span>
      <select className={INPUT} value={group?.groupId ?? ""} disabled={disabled || groom.groups.length === 0} onChange={(event) => { setSelectedGroupId(event.currentTarget.value); setSelectedGuideId(null); setPointIndex(0); }}>
        {groom.groups.length === 0 ? <option value="">{t("studio.character.groom.empty", "그룹을 추가해 시작하세요")}</option> : null}
        {groom.groups.map((entry) => <option key={entry.groupId} value={entry.groupId}>{entry.name}</option>)}
      </select>
    </label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled} onClick={() => change((current) => {
        const next = addCharacterGroomGroup(current, `${t("studio.character.groom.newGroup", "헤어 그룹")} ${current.groups.length + 1}`, runtime.readGuideHeadFit?.());
        setSelectedGroupId(next.groups.at(-1)?.groupId ?? null); setSelectedGuideId(null); setPointIndex(0); return next;
      })}>{t("studio.character.groom.addGroup", "그룹 추가")}</button>
      <button type="button" className={BUTTON} disabled={groupDisabled} onClick={() => group && change((current) => {
        const next = duplicateCharacterGroomGroup(current, group.groupId);
        setSelectedGroupId(next.groups.at(-1)?.groupId ?? null); setSelectedGuideId(null); return next;
      })}>{t("studio.character.groom.duplicateGroup", "그룹 복제")}</button>
      <button type="button" className={BUTTON} disabled={groupDisabled} onClick={() => group && change((current) => ({ ...current, groups: current.groups.filter((entry) => entry.groupId !== group.groupId) }))}>{t("studio.character.groom.deleteGroup", "그룹 삭제")}</button>
    </div>
    {group ? <>
      <label className="block space-y-1 text-xs text-fg-2"><span>{t("studio.character.groom.name", "그룹 이름")}</span><input className={INPUT} value={group.name} maxLength={100} disabled={groupDisabled} onChange={(event) => { const name = event.currentTarget.value; change((current) => editCharacterGroomGroup(current, group.groupId, (entry) => ({ ...entry, name }))); }} /></label>
      <button type="button" role="switch" aria-checked={group.visible} className={cn(BUTTON, "inline-flex w-full items-center justify-between gap-2")} disabled={groupDisabled} onClick={() => change((current) => editCharacterGroomGroup(current, group.groupId, (entry) => ({ ...entry, visible: !entry.visible })))}><span className="truncate">{t("studio.character.groom.visible", "그룹 표시")}</span><SwitchIndicator checked={group.visible} /></button>
      {group.locked ? <p className="text-xs text-warn">{t("studio.character.groom.locked", "잠긴 그룹이에요. 원본을 지키려고 편집을 막아 두었어요.")}</p> : null}
      <label className="block space-y-1 text-xs text-fg-2"><span>{t("studio.character.groom.guide", "헤어 가이드")}</span><select className={INPUT} value={guide?.guideId ?? ""} disabled={groupDisabled || group.guides.length === 0} onChange={(event) => { setSelectedGuideId(event.currentTarget.value); setPointIndex(0); }}>
        {group.guides.length === 0 ? <option value="">{t("studio.character.groom.emptyGuide", "가이드를 추가하세요")}</option> : null}
        {group.guides.map((entry, index) => <option key={entry.guideId} value={entry.guideId}>{t("studio.character.groom.guideLabel", "가이드")} {index + 1}</option>)}
      </select></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={groupDisabled || group.scalpRegionId !== "scalp:head-local"} onClick={() => change((current) => {
          const next = addCharacterGroomGuide(current, group.groupId, runtime.readGuideHeadFit?.()); setSelectedGuideId(next.groups.find((entry) => entry.groupId === group.groupId)?.guides.at(-1)?.guideId ?? null); setPointIndex(0); return next;
        })}>{t("studio.character.groom.addGuide", "가이드 추가")}</button>
        <button type="button" className={BUTTON} disabled={groupDisabled || !guide || anchored} onClick={() => guide && change((current) => {
          const next = duplicateCharacterGroomGuide(current, group.groupId, guide.guideId, runtime.readGuideHeadFit?.()); setSelectedGuideId(next.groups.find((entry) => entry.groupId === group.groupId)?.guides.at(-1)?.guideId ?? null); return next;
        })}>{t("studio.character.groom.duplicateGuide", "가이드 복제")}</button>
        <button type="button" className={BUTTON} disabled={groupDisabled || !guide} onClick={() => guide && change((current) => editCharacterGroomGroup(current, group.groupId, (entry) => ({ ...entry, guides: entry.guides.filter((candidate) => candidate.guideId !== guide.guideId) })))}>{t("studio.character.groom.deleteGuide", "가이드 삭제")}</button>
      </div>
      {guide && runtime.readGuideHeadFit && !anchored && group.scalpRegionId === "scalp:head-local" && guide.status === "valid"
        ? <CharacterGroomLockPicker disabled={groupDisabled}
            selected={activeDraft?.lock?.guideId === guide.guideId ? activeDraft.lock.shape : undefined}
            onShape={(shape) => {
              const fit = runtime.readGuideHeadFit?.();
              if (!fit) return;
              setPointIndex(0);
              change((current) => shapeGroomLock(current, group.groupId, guide.guideId, shape, fit),
                { guideId: guide.guideId, shape });
            }} /> : null}
      <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,9.75rem),1fr))] gap-2"
        role="group" aria-label={t("studio.character.groom.lockAdjust", "가닥 빠른 조절")}>
        {profileControls.map(control => <GroomProfileValue
          key={`${snapshot.document.documentId}:${group.groupId}:${control.key}`} control={control}
          profile={group.profile} disabled={groupDisabled} change={value => profileChange(control.key, value)} />)}
      </div>
      {guide && point ? <details className="rounded-lg border border-line px-2">
        <summary className={cn("min-h-11 cursor-pointer content-center py-2 text-xs font-semibold leading-7 text-fg-2", STUDIO_FOCUS_RING)}>
          {t("studio.character.groom.lockFocus", "제어점 좌표")}
        </summary>
        <fieldset disabled={groupDisabled || anchored} className="space-y-2 rounded-xl border border-line p-2">
        <legend className="px-1 text-xs text-fg-2">{t("studio.character.groom.curve", "선택 가이드 곡선")}</legend>
        <label className="block text-xs text-fg-2"><span>{t("studio.character.groom.controlPoint", "제어점")}</span><select className={INPUT} value={selectedPointIndex} onChange={(event) => setPointIndex(Number(event.currentTarget.value))}>{guide.points.map((entry, index) => <option key={index} value={index}>{index === 0 ? t("studio.character.groom.root", "뿌리") : `${t("studio.character.groom.point", "점")} ${index + 1}`}</option>)}</select></label>
        <div className="grid grid-cols-3 gap-2">{(["X", "Y", "Z"] as const).map((axis, axisIndex) => <GroomPointCoordinate
          key={`${guide.guideId}-${selectedPointIndex}-${axis}`} axis={axis} value={point.position[axisIndex]} change={(value) => {
          change((current) => editCharacterGroomGroup(current, group.groupId, (entry) => ({ ...entry, guides: entry.guides.map((candidate) => candidate.guideId !== guide.guideId ? candidate : { ...candidate, points: candidate.points.map((control, index) => {
            if (index !== selectedPointIndex) return control;
            const position: [number, number, number] = [...control.position]; position[axisIndex] = value; return { ...control, position };
          }) }) })));
        }} />)}</div>
        </fieldset>
      </details> : null}
      {anchored || group.scalpRegionId !== "scalp:head-local" ? <p role="status" className="text-xs text-warn">{anchorAttached
        ? t("studio.character.groom.anchorAttached", "머리카락이 머리에 붙었어요. 포즈나 표정을 바꿔도 함께 움직여요. 길이, 폭, 표시는 계속 편집할 수 있어요. 앵커 좌표 재배치와 자동 재투영은 지원하지 않아요.")
        : t("studio.character.groom.anchorPending", "머리카락 붙일 위치를 확인하고 있어요. 확인이 끝나면 머리카락이 표시돼요. 토폴로지가 다르거나 앵커가 여러 점이거나 프리미티브가 따로 있으면 원본을 그대로 둬요.")}</p> : null}
    </> : null}</> : null}
    {compactPreview && ownPreview && group?.visible && guide && previewControl && (
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_10rem] items-center gap-2">
        <select aria-label={t("studio.character.groom.previewControl", "미리보기에서 조절할 값")}
          className={cn(INPUT, "min-w-0 bg-card px-1 text-xs font-semibold")} disabled={groupDisabled} value={previewKey}
          onChange={({ currentTarget }) => {
            const control = profileControls.find(item => item.key === currentTarget.value);
            if (control) setPreviewKey(control.key);
          }}>
          {profileControls.map(control => <option key={control.key} value={control.key}>{control.label}</option>)}
        </select>
        <GroomProfileValue compact control={previewControl} profile={group.profile} disabled={groupDisabled}
          change={value => profileChange(previewControl.key, value)} />
      </div>
    )}
    <div className={cn("flex flex-wrap gap-2", !compactPreview && "sticky bottom-0 z-10 gap-1 border-t border-line bg-panel py-2 [&>button]:min-w-11 [&>button]:flex-1 [&>button]:px-1 [&>button]:py-1")}>
      {!compactPreview ? <button type="button" className={BUTTON} disabled={disabled || !activeDraft} onClick={() => preview(groom)}>{t("studio.character.groom.preview", "헤어 미리보기")}</button> : null}
      <button type="button" className={cn(BUTTON, "border-accent/50 text-accent")} disabled={disabled || !ownPreview || runtime.status !== "ready"} onClick={() => {
        const receipt = authoring.commitPreview();
        if (receipt?.status === "applied") { setDraft(null); setError(null); }
        else setError(receipt?.reason ?? t("studio.character.groom.applyFailure", "헤어를 적용하지 못했어요. 다시 시도해 주세요."));
      }}>{t("studio.character.groom.apply", "헤어 적용")}</button>
      <button type="button" className={BUTTON} disabled={!activeDraft && !ownPreview} onClick={cancel}>{t("studio.character.groom.cancel", "헤어 취소")}</button>
      {compactPreview
        ? <button type="button" className={BUTTON} onClick={authoring.cancelPreview}>{t("studio.character.groom.editLabel", "헤어 가이드 편집")}</button>
        : <button type="button" className={BUTTON} disabled={!authoring.hydrated || foreignPreview || !snapshot.canUndo} onClick={() => { cancel(); authoring.undo(); }}>{t("studio.character.groom.undo", "저작 실행 취소")}</button>}
      {!compactPreview && snapshot.canRedo && !activeDraft ? <button type="button" className={BUTTON}
        disabled={!authoring.hydrated || foreignPreview || ownPreview} onClick={() => authoring.redo()}>
        {t("studio.character.groom.lockRedo", "다시 실행")}
      </button> : null}
    </div>
    <p role="status" className="text-xs text-fg-2">{runtime.status === "building" ? t("studio.character.groom.building", "실제 헤어 메시 생성 중…") : ownPreview ? t("studio.character.groom.previewing", "미리보기 중 · 적용 전 원본은 유지돼요.") : activeDraft ? t("studio.character.groom.draft", "수정 중 · 헤어 미리보기로 실제 모양을 확인하세요.") : t("studio.character.groom.saved", "적용한 원본 가이드는 캐릭터 저장·내보내기에 포함돼요.")} {runtime.guideCount} {t("studio.character.groom.guideCount", "가이드")} · {runtime.triangleCount} {t("studio.character.groom.triangleCount", "삼각형")}</p>
    {runtime.notices?.map((notice) => <p key={notice} role="status" className="text-xs text-warn">{notice}</p>)}
    {runtime.skippedGuideCount > 0 ? <p role="status" className="text-xs text-warn">{runtime.skippedGuideCount} {t("studio.character.groom.skipped", "머리카락 모양을 확인할 수 없어 미리보기를 건너뛰었어요. 원본 머리카락은 그대로 남아 있어요.")}</p> : null}
    {runtime.skippedGuideCount > 0 ? <button type="button" className={BUTTON} disabled={runtime.status === "building"} onClick={runtime.retry}>{t("studio.character.groom.retrySurface", "표면 다시 확인")}</button> : null}
    {error || runtime.error ? <div className="space-y-2"><p role="alert" className="text-xs text-bad">{error ?? runtime.error}</p>{runtime.error ? <button type="button" className={BUTTON} onClick={runtime.retry}>{t("studio.character.groom.retry", "메시 생성 다시 시도")}</button> : null}</div> : null}
  </section>;
}
