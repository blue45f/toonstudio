/**
 * Character Shaper — the precision inspector for the active slot.
 *
 * Header: the hovered-or-selected card enlarged, its intent, the availability badge and the
 * plan's own reason (`binding.plan(entry).availability.reason`) so a partial or unavailable
 * entry explains itself before anything is committed. Body: only the controls this slot actually
 * has on this model — a morph the VRM does not carry says so instead of drawing a dead slider.
 * Footer: a plain-language capability note for the whole model.
 *
 * 얼굴·헤어·표정 정밀 조절은 문서 바인딩에서 조작 한 번을 실행 취소 한 단계로 기록한다.
 */
import { CharacterPrecisionRange } from "./CharacterPrecisionRange";
import { Trash2, X } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import {
  AVATAR_FORGE_BODY_PRESETS,
  AVATAR_FORGE_FACE_LIMITS,
  DEFAULT_AVATAR_FORGE_STATE,
  applyAvatarForgeBodyPreset,
} from "../../vrm/studio-vrm-avatar-forge";
import {
  STUDIO_VRM_FINGER_LABELS,
  STUDIO_VRM_FINGER_NAMES,
  readStudioVrmFingerCurlDegrees,
} from "../../vrm/studio-vrm-finger-curl";
import {
  STUDIO_VRM_PROPORTION_KEYS,
  STUDIO_VRM_PROPORTION_LIMITS,
  createStudioVrmProportions,
} from "../../vrm/studio-vrm-proportion-core";
import { characterAccessoryEntry, commitHostAccessory, type CharacterAccessoryEdit } from "./character-accessory-settings";
import { defaultPropRigScale } from "../../vrm/studio-vrm-prop-profile";
import { propDefById } from "../../vrm/studio-vrm-props";
import { StudioVrmHairClipSide } from "../../vrm/StudioVrmHairClipSide";
import { studioVrmHairClipCopy } from "../../vrm/studio-vrm-hair-clip-copy";
import { frozenStatus3Text } from "../../studio-authoring-tools-status-i18n";

import { CHARACTER_SEMANTIC_MORPH_LABELS } from "./character-sculpt-capability";
import { characterSlotMeta } from "./character-sculpt-catalog";
import { CharacterPresetSample } from "./CharacterPerformanceTile";
import {
  CHARACTER_HAND_SIDE_OPTIONS,
  characterSlotSelection,
  describeAvailabilityBadge,
} from "./character-sculpt-ui-model";
import { CharacterEyeHighlightSection } from "./CharacterEyeHighlightSection";
import { CharacterShaperBlenderPackage } from "./CharacterSculptBlenderPackage";
import { CharacterChipGroup, CharacterColorControl, CharacterRangeControl } from "./CharacterSculptControls";
import { CharacterShaperGarmentSection } from "./CharacterSculptGarmentSection";
import { CharacterShaperHairInspector } from "./CharacterSculptHairInspector";
import { InspectorNote as Note, InspectorSection as Section } from "./CharacterSculptInspectorParts";
import { CharacterFingerSpreadControl } from "./CharacterFingerSpreadControl";
import { CharacterShaperPoseSection } from "./CharacterSculptPoseSection";
import { CharacterShaperSkinSection } from "./CharacterSculptSkinSection";
import { CharacterShaperStcSection } from "./CharacterSculptStcSection";
import { Studio3dHeadMixerPanel } from "./Studio3dHeadMixerPanel";
import { useCharacterBodyPreview } from "./useCharacterBodyPreview";
import { StudioBodyRatioMatrixPad } from "./StudioBodyRatioMatrixPad";
import { StudioVroidShaperProPanel } from "./StudioVroidSculptPanel";
import {
  createDefaultHeadMixerState,
  resolveHeadMixerMorphTargets,
  toAvatarForgeSemanticFaceMorphs,
  type Studio3dHeadMixerState,
} from "./studio-3d-head-mixer";
import {
  WEBTOON_BODY_GIRTH_RIG_UNAVAILABLE_REASON,
  WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON,
  createDefaultBodyAndHairState,
  syncBodyAndHairStateToBodyShape,
  applyBodyMatrixEdit,
  currentBodyMatrix,
  type StudioWebtoonBodyAndHairState,
} from "./studio-webtoon-21-body-and-3part-hair";

import type { CharacterSlotEntry, CharacterSlotKind } from "./character-sculpt-contract";
import type { CharacterShaperInspectorProps } from "./character-sculpt-ui-contract";
import type {
  AvatarForgeFaceParams,
  AvatarForgeSemanticFaceMorphId,
  AvatarForgeState,
} from "../../vrm/studio-vrm-avatar-forge";
import type { ExpressionAction } from "../../vrm/studio-vrm-poser-catalogs";
import type { StudioVrmProportionKey, StudioVrmProportions } from "../../vrm/studio-vrm-proportion-core";
import type { StudioVrmProportionRigReceipt } from "../../vrm/studio-vrm-proportion-rig-runtime";
import type { PropInstance } from "../../vrm/studio-vrm-props";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/* -------------------------------------------------------------------------- */
/* Slot tables                                                                 */
/* -------------------------------------------------------------------------- */

const FACE_KEYS: readonly (keyof AvatarForgeFaceParams)[] = ["headWidth", "headHeight", "headDepth", "cheekVolume", "chinLength"];

const MORPH_IDS_BY_SLOT: Partial<Record<CharacterSlotKind, readonly AvatarForgeSemanticFaceMorphId[]>> = {
  eyes: ["eyeSize", "eyeSpacing", "eyeTilt"],
  nose: ["noseHeight", "noseWidth"],
  mouth: ["mouthWidth", "lipFullness"],
  ears: ["earSize"],
  irises: ["irisSize"],
};

const MORPH_HINTS: Readonly<Record<AvatarForgeSemanticFaceMorphId, string>> = {
  eyeSize: "왼쪽은 작게, 오른쪽은 크게",
  eyeSpacing: "왼쪽은 모으고, 오른쪽은 벌려요",
  eyeTilt: "왼쪽은 처진 눈, 오른쪽은 올라간 눈",
  irisSize: "홍채가 차지하는 비율",
  noseHeight: "콧대 높이",
  noseWidth: "콧볼 너비",
  mouthWidth: "입 좌우 폭",
  lipFullness: "입술 두께",
  earSize: "귀 크기",
};

/* -------------------------------------------------------------------------- */
/* Inspector                                                                   */
/* -------------------------------------------------------------------------- */

export function CharacterShaperInspector({ h, binding, slot, hoveredEntryId, onClose, onOpenCast }: CharacterShaperInspectorProps) {
  const bt = useBilingual("CharacterShaperInspector");
  const headingId = useId();
  const [headMixerState, setHeadMixerState] = useState<Studio3dHeadMixerState>(() =>
    createDefaultHeadMixerState("modern-drama"),
  );
  const [showAllExpressions, setShowAllExpressions] = useState(false);
  const [accessoryError, setAccessoryError] = useState<string | null>(null);
  const meta = binding.catalog.slots.find((item) => item.id === slot) ?? characterSlotMeta(slot);
  const slotEntries = binding.catalog.entries.filter((entry) => entry.slot === slot);
  const selection = characterSlotSelection(binding.recipe, slot);
  const selectedEntry = slotEntries.find((entry) => entry.id === selection[selection.length - 1]) ?? null;
  const hovered = hoveredEntryId ? slotEntries.find((entry) => entry.id === hoveredEntryId) ?? null : null;
  const focus: CharacterSlotEntry | null = hovered ?? selectedEntry;
  const focusedClip = focus?.apply.kind === "prop" ? studioVrmHairClipCopy(focus.apply.propId, bt) : undefined;
  const plan = focus ? binding.plan(focus) : null;
  const availability = plan?.availability ?? (focus ? binding.evaluate(focus) : null);
  const badge = availability ? describeAvailabilityBadge(availability) : null;
  const reason = availability?.reason ?? null;

  const [lastInspectorChange, setLastInspectorChange] = useState<string | null>(null);
  const busyReason = binding.busyReason;
  const modelReady = h.status === "ready";
  const locked = busyReason !== null || !modelReady;
  const forgeState = (h.avatarForgeState ?? null) as AvatarForgeState | null;
  const effectiveForgeState = forgeState ?? DEFAULT_AVATAR_FORGE_STATE;
  const bodyPreview = useCharacterBodyPreview(h, binding);
  const effectiveBody = forgeState?.proportions.presetId && h.proportionRigReceipt?.authoredProportions?.presetId === forgeState.proportions.presetId
    ? h.proportionRigReceipt.runtimeProportions as StudioVrmProportions : forgeState?.proportions;
  const savedMatrix = forgeState ? currentBodyMatrix(forgeState) : undefined;
  const bodyMatrixState = createDefaultBodyAndHairState();
  const matrixDraft = syncBodyAndHairStateToBodyShape(
    savedMatrix ? { ...bodyMatrixState, matrix: savedMatrix.matrix, sliderOffsets: savedMatrix.sliderOffsets } : bodyMatrixState,
    forgeState?.proportions.bodyShape,
  );
  const proportionStatus: string = typeof h.proportionRigStatus === "string" ? h.proportionRigStatus : "idle";
  const proportionBusy = proportionStatus === "applying" || proportionStatus === "reload-required";
  const proportionMessage: string = typeof h.proportionRigMessage === "string" ? h.proportionRigMessage : "";
  // 둘레를 적용할 수 없으면 둘레 12개를 이유와 함께 잠근다 — 체형 리그를 만들 수 없는 모델(포저가 체형을 아예 바꾸지
  // 못한다)이거나, 스킨 메시가 없어 리그 영수증이 둘레 단계를 "unavailable" 로 남긴 모델.
  const proportionReceipt = (h.proportionRigReceipt ?? null) as StudioVrmProportionRigReceipt | null;
  const girthLockReason = proportionStatus === "unavailable" ? WEBTOON_BODY_GIRTH_RIG_UNAVAILABLE_REASON
    : proportionReceipt?.stages?.includes("body-shape-unavailable") === true ? WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON : null;

  const face = binding.snapshot.forgeFace ?? DEFAULT_AVATAR_FORGE_STATE.face;
  const morphs = binding.snapshot.semanticMorphs ?? {};

  const commitForge = (next: AvatarForgeState, feedbackLabel?: string) => {
    const applied = bodyPreview.commit(next);
    if (applied && feedbackLabel) setLastInspectorChange(feedbackLabel);
  };

  const handleHeadMixerChange = (next: Studio3dHeadMixerState) => {
    setHeadMixerState(next);
    const resolved = resolveHeadMixerMorphTargets(next);
    const c = resolved.centerParts;
    binding.commitFaceParams(
      {
        headWidth: Number((1 + c.headWidth * 0.14).toFixed(3)),
        headHeight: Number((1 + c.headHeight * 0.12).toFixed(3)),
        headDepth: Number((1 + c.headDepth * 0.12).toFixed(3)),
        cheekVolume: Number(Math.min(1, Math.max(0, 0.35 + c.cheekFullness * 0.45)).toFixed(3)),
        chinLength: Number((1 + c.chinLength * 0.12).toFixed(3)),
      },
      "3D 두상 믹서: 비율",
    );
    const semantic = toAvatarForgeSemanticFaceMorphs(resolved);
    if (Object.keys(semantic).length > 0) {
      binding.commitSemanticMorphs(semantic, "3D 두상 믹서: 이목구비");
    }
  };

  const matrixEdit = (next: StudioWebtoonBodyAndHairState) => applyBodyMatrixEdit(
    effectiveForgeState,
    girthLockReason ? syncBodyAndHairStateToBodyShape(next, forgeState?.proportions.bodyShape) : next,
    effectiveBody,
  );

  /* ---------------------------------------------------------------------- */
  /* Per-slot sections                                                       */
  /* ---------------------------------------------------------------------- */

  const renderFaceShape = () => (
    <>
      <CharacterShaperSkinSection h={h} binding={binding} locked={locked} />
      <Section title="얼굴 비율" hint="두상, 볼, 턱을 직접 조절해요. 카드 프리셋 위에 그대로 얹혀요.">
        {FACE_KEYS.map((key) => {
          const limit = AVATAR_FORGE_FACE_LIMITS[key];
          return (
            <CharacterPrecisionRange
              key={key}
              binding={binding}
              editLabel={`얼굴형: ${limit.label}`}
              stepForValue={(value) => ({ kind: "forge-face", face: { [key]: value } })}
              label={limit.label}
              value={face[key]}
              min={limit.min}
              max={limit.max}
              step={limit.step}
              unit={limit.unit}
              defaultValue={DEFAULT_AVATAR_FORGE_STATE.face[key]}
              disabled={locked}
              onCommit={(value) => binding.commitFaceParams({ [key]: value }, `얼굴형: ${limit.label}`)}
            />
          );
        })}
      </Section>
      <Section
        title="3D 두상 모델 믹서 (9스타일 · 34부위 · 루미스 가이드)"
        hint="9종 웹툰 기본 두상을 비율 혼합하고 좌우 비대칭·루미스 3D 가이드를 실시간 적용해요."
        collapsible
        defaultOpen={false}
      >
        <Studio3dHeadMixerPanel state={headMixerState} disabled={locked} onChange={handleHeadMixerChange} />
      </Section>
      <CharacterShaperStcSection binding={binding} locked={locked} />
    </>
  );

  const renderMorphs = (ids: readonly AvatarForgeSemanticFaceMorphId[]) => (
    <Section
      title={`${meta.label} 세부 조절`}
      hint="모델이 가진 셰이프키(또는 적응형 얼굴 메시)를 직접 써요. −1은 줄이기, +1은 키우기예요."
    >
      {ids.map((id) => {
        const supported = binding.profile.semanticMorphs?.[id] != null;
        if (!supported) {
          return (
            <div key={id} className="rounded-xl border border-dashed border-line bg-card/50 px-2.5 py-2">
              <p className="text-xs font-bold text-fg-3">{CHARACTER_SEMANTIC_MORPH_LABELS[id]}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{frozenStatus3Text("studio.frozenStatus3.shaper.unsupportedModel", "이 모델은 지원하지 않아요")}</p>
            </div>
          );
        }
        return (
          <CharacterPrecisionRange
            key={id}
            binding={binding}
            editLabel={`${meta.label}: ${CHARACTER_SEMANTIC_MORPH_LABELS[id]}`}
            stepForValue={(value) => ({ kind: "semantic-morph", morphs: { [id]: value } })}
            label={CHARACTER_SEMANTIC_MORPH_LABELS[id]}
            hint={MORPH_HINTS[id]}
            value={morphs[id] ?? 0}
            min={-1}
            max={1}
            step={0.01}
            defaultValue={0}
            disabled={locked}
            onCommit={(value) =>
              binding.commitSemanticMorphs({ [id]: value }, `${meta.label}: ${CHARACTER_SEMANTIC_MORPH_LABELS[id]}`)}
          />
        );
      })}
    </Section>
  );

  const renderIrisColor = () => {
    const swatches = slotEntries
      .filter((entry) => entry.apply.kind === "iris" && typeof entry.apply.color === "string")
      .map((entry) => ({ color: entry.apply.kind === "iris" ? entry.apply.color ?? "" : "", label: entry.label }))
      .filter((swatch, index, list) => swatch.color !== "" && list.findIndex((item) => item.color === swatch.color) === index)
      .slice(0, 8);
    return (
      <>
        <Section title="눈동자 색" hint="텍스처를 유지한 채 홍채 메시만 물들여요. 비우면 모델 원본 색으로 돌아가요.">
          {binding.profile.irisTintable ? null : <Note tone="warn">{frozenStatus3Text("studio.frozenStatus3.shaper.irisNotFoundNote", "이 모델에서는 홍채 메시를 찾지 못해 색을 바꿀 수 없어요.")}</Note>}
          <CharacterColorControl
            label="눈동자 색"
            value={binding.recipe.colors.iris}
            swatches={swatches}
            allowClear
            disabled={locked || !binding.profile.irisTintable}
            onCommit={(color) => binding.commitColor("iris", color)}
          />
        </Section>
        <CharacterEyeHighlightSection h={h} binding={binding} locked={locked} />
      </>
    );
  };

  // 헤어 구역은 CharacterShaperHairInspector(형태·팔레트·그라데이션·하이라이트)가 맡는다.
  const renderHair = () => <CharacterShaperHairInspector h={h} binding={binding} locked={locked} />;

  const renderBody = () => {
    const proportions: StudioVrmProportions =
      forgeState?.proportions ?? createStudioVrmProportions(binding.snapshot.proportionPresetId ?? undefined);
    const sourceBodyOnly = proportionStatus === "unavailable" || h.proportionRigRuntimeRef?.current?.sourceProportionsOnly === true;
    const disabled = locked || proportionBusy || sourceBodyOnly;
    const controlDisabled = (key: string) => proportionBusy || sourceBodyOnly || !forgeState || (locked && bodyPreview.activeControl !== key);
    return (
      <>
        <Section title="실루엣 프리셋" hint="두신 비율은 그대로 두고 어깨, 몸통, 팔, 다리만 바꿔요.">
          <CharacterChipGroup
            label="실루엣 프리셋"
            value={binding.snapshot.bodyPresetId}
            disabled={disabled}
            columns={2}
            options={AVATAR_FORGE_BODY_PRESETS.map((preset) => ({
              id: preset.id,
              label: preset.label,
              hint: preset.hint,
            }))}
            onSelect={(id) => {
              const presetLabel = AVATAR_FORGE_BODY_PRESETS.find((preset) => preset.id === id)?.label ?? id;
              commitForge(
                applyAvatarForgeBodyPreset(effectiveForgeState, id as (typeof AVATAR_FORGE_BODY_PRESETS)[number]["id"]),
                `실루엣 · ${presetLabel} 적용됨`,
              );
            }}
          />
        </Section>
        <Section title="비율 정밀 조절" hint="관절 간격을 직접 옮겨요. 두신 수는 머리 크기 배수로 정해져요.">
          {sourceBodyOnly ? <Note>이 모델은 원본 관절 비율을 사용해요.</Note> : null}
          {proportionBusy ? <Note tone="warn">{proportionMessage || "체형 리그를 적용하는 중이에요."}</Note> : null}
          {STUDIO_VRM_PROPORTION_KEYS.map((key: StudioVrmProportionKey) => {
            const limit = STUDIO_VRM_PROPORTION_LIMITS[key];
            return (
              <CharacterRangeControl
                key={`${h.activeModelId}/${key}`}
                label={limit.label}
                hint={limit.hint}
                value={proportions[key]}
                min={limit.min}
                max={limit.max}
                step={limit.step}
                unit={limit.unit}
                defaultValue={1}
                disabled={controlDisabled(key)}
                onPreview={value => { if (forgeState && effectiveBody) bodyPreview.preview({ ...forgeState, presetId: undefined, bodyMatrix: undefined, proportions: { ...effectiveBody, presetId: undefined, [key]: value } }, key); }}
                onCancel={bodyPreview.clear}
                onCommit={(value) => {
                  if (!forgeState) return;
                  commitForge({
                    ...forgeState,
                    presetId: undefined,
                    bodyMatrix: undefined, proportions: { ...(effectiveBody ?? proportions), presetId: undefined, [key]: value },
                  }, `${limit.label} · ${value.toFixed(2)}${limit.unit} 적용됨`);
                }}
              />
            );
          })}
        </Section>
        <Section
          title="2D 체형 매트릭스 · 21슬라이더 · 3분할 헤어"
          hint="현재 체형을 기준으로 관절 비율 9개와 굵기·볼륨 등 몸 메시 12곳을 조절해요. 편집한 값은 캐릭터 원고에 저장해요."
          collapsible
          defaultOpen={false}
        >
          <StudioBodyRatioMatrixPad
            key={h.activeModelId}
            state={matrixDraft}
            girthLockReason={girthLockReason}
            jointsLocked={sourceBodyOnly}
            disabled={proportionBusy || !forgeState || (locked && bodyPreview.activeControl !== "matrix")}
            onCancel={bodyPreview.clear}
            onPreview={next => bodyPreview.preview(matrixEdit(next), "matrix")}
            onChange={next => commitForge(matrixEdit(next), "체형 매트릭스 적용됨")}
            hairEditor={<CharacterShaperHairInspector h={h} binding={binding} locked={locked} />}
          />
        </Section>
        <CharacterShaperSkinSection h={h} binding={binding} locked={locked} />
        <Section title="정밀 제작" hint="Blender 파이프라인으로 만든 캐릭터 패키지를 작업실로 가져와요.">
          <CharacterShaperBlenderPackage h={h} disabled={locked} />
        </Section>
      </>
    );
  };

  const renderGarment = () => <CharacterShaperGarmentSection h={h} binding={binding} slot={slot} locked={locked} />;

  const renderAccessory = () => {
    const items: readonly PropInstance[] = Array.isArray(h.vrmPropItems) ? h.vrmPropItems : [];
    const clips = items.map(item => studioVrmHairClipCopy(item.propId, bt));
    const names = items.map((item, index) => clips[index]?.label ?? propDefById(item.propId)?.label ?? item.propId);
    const seen = new Map<string, number>();
    const accessoryLocked = locked || binding.compareActive || Boolean(binding.previewEntryId);
    return (
      <Section title="장착한 액세서리" hint="여러 개를 함께 달 수 있어요. 카드로 추가하고 여기서 다듬어요.">
        {accessoryError ? <p role="alert" className="text-xs text-bad [word-break:keep-all]">{accessoryError}</p> : null}
        {items.length === 0 ? (
          <Note>{frozenStatus3Text("studio.frozenStatus3.shaper.emptyNoAccessory", "아직 장착한 액세서리가 없어요.")}</Note>
        ) : (
          items.map((item, index) => {
            const clip = clips[index];
            const name = names[index];
            const ordinal = (seen.get(name) ?? 0) + 1;
            seen.set(name, ordinal);
            const label = ordinal > 1 || names.includes(name, index + 1) ? `${name} ${ordinal}` : name;
            const removeLabel = clip?.action("{clip} 빼기", "Remove {clip}", label) ?? `${label} 빼기`;
            const scale = item.rig ? item.rig.deltaScale : item.scale;
            const commit = (edit: CharacterAccessoryEdit, action: string) => {
              // 귀·손 소품은 별도 슬롯에서 관리한다.
              const result = binding.commitAccessory && characterAccessoryEntry(item.propId)
                ? binding.commitAccessory(item, edit, `${label} ${action}`)
                : commitHostAccessory(h, item, edit);
              setAccessoryError(result.ok ? null : result.reason ?? bt("액세서리를 변경하지 못했어요.", "Could not edit the accessory."));
            };
            return (
              <div key={item.uid} className="space-y-2 rounded-xl border border-line/80 bg-card/70 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className={cn("min-w-0 text-xs font-bold text-fg", clip ? "break-keep [overflow-wrap:anywhere]" : "truncate")}>{label}</p>
                  <button
                    type="button"
                    disabled={accessoryLocked}
                    aria-label={removeLabel}
                    title={removeLabel}
                    onClick={() => commit({ kind: "remove" }, bt("빼기", "Remove"))}
                    className={cn(
                      "grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg-3",
                      "transition-colors hover:border-bad/50 hover:text-bad disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
                      STUDIO_FOCUS_RING,
                    )}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
                <StudioVrmHairClipSide item={item} label={label} disabled={accessoryLocked}
                  onSelect={(side, action) => commit({ kind: "clip-side", side }, action)} />
                {typeof scale === "number" ? (
                  <CharacterRangeControl
                    label={clip?.action("{clip} 크기", "{clip} scale", label) ?? `${label} 크기`}
                    value={scale}
                    min={0.2}
                    max={4}
                    step={0.05}
                    unit="×"
                    defaultValue={item.rig ? defaultPropRigScale(item.propId) : propDefById(item.propId)?.defaultScale ?? 1}
                    disabled={accessoryLocked}
                    onCommit={(scale) => commit({ kind: "scale", scale }, bt("크기", "Scale"))}
                  />
                ) : null}
                {item.color !== null ? (
                  <CharacterColorControl
                    label={`${label} ${clip?.colorLabel ?? "색"}`}
                    hint={clip?.hint}
                    value={item.color}
                    disabled={accessoryLocked}
                    onCommit={(color) => {
                      if (color === null) return;
                      commit({ kind: "color", color }, bt("색", "Color"));
                    }}
                  />
                ) : null}
              </div>
            );
          })
        )}
      </Section>
    );
  };

  const renderExpression = () => {
    const actions: readonly ExpressionAction[] = Array.isArray(h.availableExpressionActions)
      ? h.availableExpressionActions
      : [];
    const commitExpression = binding.commitExpression;
    // 미리보기가 0을 지나도 드래그 중인 슬라이더를 제거하지 않도록 확정된 값으로 목록을 만든다.
    const weights: Readonly<Record<string, number>> = commitExpression ? binding.snapshot.expressionWeights : h.expressionWeights ?? {};
    const named = actions.filter((action): action is ExpressionAction & { name: string } => typeof action.name === "string" && action.name.length > 0);
    const active = named.filter((action) => (weights[action.name] ?? 0) > 0);
    const shown = showAllExpressions ? named : (active.length > 0 ? active : named.slice(0, 6));
    const expressionLocked = locked || binding.compareActive || binding.previewEntryId != null;
    const resetAllExpressions = () => {
      if (commitExpression) commitExpression(null, bt("표정 모두 초기화", "Reset all expressions"));
      else for (const action of active) h.updateExpressionWeight(action.name, 0);
    };
    return (
      <Section title="표정 세기" hint="표정을 섞어 감정 강도를 맞추거나 한 번에 기본 표정으로 되돌려요.">
        {named.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="shaper-expression-mixer-bar">
            {named.length > shown.length || showAllExpressions ? (
              <button
                type="button"
                disabled={expressionLocked}
                aria-pressed={showAllExpressions}
                aria-label={showAllExpressions ? "활성 표정만 보기" : "전체 표정 믹서 펼치기"}
                onClick={() => setShowAllExpressions((prev) => !prev)}
                className={cn("min-h-11 flex-1 rounded-xl border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45", STUDIO_FOCUS_RING)}
              >
                {showAllExpressions ? "활성 표정만 보기" : `전체 표정 믹서 (${named.length}개)`}
              </button>
            ) : null}
            {active.length > 0 ? (
              <button
                type="button"
                disabled={expressionLocked}
                aria-label="표정 모두 초기화"
                onClick={resetAllExpressions}
                className={cn("min-h-11 rounded-xl border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-45", STUDIO_FOCUS_RING)}
              >
                기본 표정으로
              </button>
            ) : null}
          </div>
        ) : null}
        {shown.length === 0 ? (
          <Note>{frozenStatus3Text("studio.frozenStatus3.shaper.emptyNoExpression", "이 모델에는 조절할 수 있는 표정이 없어요.")}</Note>
        ) : (
          shown.map(({ name, label, tone, id }) => {
            const range = { label, hint: tone, value: weights[name] ?? 0, min: 0, max: 1, step: 0.05, unit: "%", defaultValue: 0, disabled: expressionLocked };
            if (!commitExpression) {
              const update = (value: number) => h.updateExpressionWeight(name, value);
              return <CharacterRangeControl key={id} {...range} onPreview={update} onCommit={update} />;
            }
            const editLabel = `${bt("표정 세기", "Expression strength")} · ${label}`;
            const stepForValue = (value: number) => ({ kind: "expression-weight" as const, name, value });
            return <CharacterPrecisionRange key={id} {...range} binding={binding} editLabel={editLabel}
              stepForValue={stepForValue} onCommit={(value) => commitExpression(stepForValue(value), editLabel)} />;
          })
        )}
      </Section>
    );
  };

  const renderPose = () => <CharacterShaperPoseSection h={h} binding={binding} locked={locked} onOpenCast={onOpenCast} />;

  const renderHandPose = () => {
    const fingerEdits = (h.fingerEdits ?? {}) as Record<string, readonly number[] | undefined>;
    const sides: readonly ("left" | "right")[] =
      binding.handSide === "both" ? ["left", "right"] : [binding.handSide];
    const sideLabel = (side: "left" | "right") => (side === "left" ? "왼손" : "오른손");
    return (
      <>
        <Section title="어느 손에 적용할지" hint="카드로 고른 손 모양이 이 선택을 따라요.">
          <CharacterChipGroup
            label="적용할 손"
            value={binding.handSide}
            disabled={locked}
            columns={3}
            options={CHARACTER_HAND_SIDE_OPTIONS.map((option) => ({ id: option.value, label: option.label }))}
            onSelect={(id) => binding.setHandSide(id as typeof binding.handSide)}
          />
        </Section>
        <Section
          title="손가락 말아쥐기"
          hint="다섯 손가락을 함께 굽히거나, 아래에서 손가락 하나씩 따로 굽혀요."
        >
          {sides.map((side) => (
            <CharacterRangeControl
              key={side}
              label={`${sideLabel(side)} 전체 굽힘`}
              value={readStudioVrmFingerCurlDegrees(fingerEdits, side, "index")}
              min={0}
              max={60}
              step={1}
              unit="°"
              defaultValue={0}
              disabled={locked}
              editOwner={h.fingerEditOwner}
              onCommit={(value) => h.updateFingerCurl(side, value)}
            />
          ))}
        </Section>
        {sides.map((side) => (
          <Section
            key={`fingers-${side}`}
            title={`${sideLabel(side)} 손가락 하나씩`}
            hint="검지만 펴는 손짓처럼 손가락마다 각도가 달라야 하는 포즈를 만들어요."
            collapsible
            defaultOpen={false}
          >
            {STUDIO_VRM_FINGER_NAMES.map((finger) => (
              <CharacterRangeControl
                key={finger}
                // 양손을 함께 보여 줄 때 두 슬라이더가 똑같이 "검지"라 불리면 스크린 리더에서
                // 어느 손인지 알 수 없다. 이름에 손을 넣어 각 컨트롤을 유일하게 만든다.
                label={`${sideLabel(side)} ${STUDIO_VRM_FINGER_LABELS[finger]}`}
                value={readStudioVrmFingerCurlDegrees(fingerEdits, side, finger)}
                min={0}
                max={60}
                step={1}
                unit="°"
                defaultValue={0}
                disabled={locked}
                editOwner={h.fingerEditOwner}
                onCommit={(value) => h.updateFingerCurl(side, value, finger)}
              />
            ))}
          </Section>
        ))}
        <CharacterFingerSpreadControl h={h} sides={sides} disabled={locked || binding.compareActive || !!binding.previewEntryId} />
      </>
    );
  };

  const renderSection = (): ReactNode => {
    const morphIds = MORPH_IDS_BY_SLOT[slot];
    switch (slot) {
      case "face-shape":
        return renderFaceShape();
      case "irises":
        return (
          <>
            {morphIds ? renderMorphs(morphIds) : null}
            {renderIrisColor()}
          </>
        );
      case "eyes":
      case "nose":
      case "mouth":
      case "ears":
        return morphIds ? renderMorphs(morphIds) : null;
      case "hair":
        return renderHair();
      case "body":
        return renderBody();
      case "top":
      case "bottom":
      case "shoes":
        return renderGarment();
      case "accessory":
        return renderAccessory();
      case "expression":
        return renderExpression();
      case "pose":
        return renderPose();
      case "hand-pose":
        return renderHandPose();
      default:
        return null;
    }
  };

  /* ---------------------------------------------------------------------- */
  /* Capability note                                                         */
  /* ---------------------------------------------------------------------- */

  const profile = binding.profile;
  const morphIdList = Object.keys(CHARACTER_SEMANTIC_MORPH_LABELS) as AvatarForgeSemanticFaceMorphId[];
  const missingMorphs = morphIdList.filter((id) => profile.semanticMorphs?.[id] == null);
  const capabilityLines: readonly { readonly label: string; readonly value: string; readonly ok: boolean }[] = [
    {
      label: "얼굴 셰이프키",
      value:
        missingMorphs.length === 0
          ? `${morphIdList.length}개 모두 사용 가능`
          : `${morphIdList.length - missingMorphs.length}/${morphIdList.length}개 · 없음: ${missingMorphs
              .map((id) => CHARACTER_SEMANTIC_MORPH_LABELS[id])
              .join(", ")}`,
      ok: missingMorphs.length === 0,
    },
    {
      label: "표정",
      value: profile.expressions.length > 0 ? `${profile.expressions.length}개` : "없음",
      ok: profile.expressions.length > 0,
    },
    {
      label: "눈동자 틴트",
      value: profile.irisTintable ? "가능" : frozenStatus3Text("studio.frozenStatus3.shaper.capabilityIrisNotFound", "홍채 메시를 찾지 못했어요"),
      ok: profile.irisTintable,
    },
    {
      label: "원본 헤어",
      value: profile.originalHairMeshCount > 0 ? `메시 ${profile.originalHairMeshCount}개` : "없음",
      ok: profile.originalHairMeshCount > 0,
    },
    {
      label: "옷 치수",
      value: profile.wardrobeMetricsReady ? "측정 완료" : frozenStatus3Text("studio.frozenStatus3.shaper.capabilityMetricsFailed", "측정 중이거나 실패했어요"),
      ok: profile.wardrobeMetricsReady,
    },
    { label: "소품", value: profile.propsReady ? "부착 가능" : frozenStatus3Text("studio.frozenStatus3.shaper.capabilityBoneNotFound", "본을 찾지 못했어요"), ok: profile.propsReady },
    {
      label: "표면 드로잉",
      value: profile.surfacePaintReady ? "사용 가능" : frozenStatus3Text("studio.frozenStatus3.shaper.capabilityNotYetAvailable", "이 모델에서는 아직 사용할 수 없어요"),
      ok: profile.surfacePaintReady,
    },
  ];

  const activeFeedback = lastInspectorChange ?? binding.history.recentLabels[0] ?? null;

  return (
    <div
      data-character-shaper-inspector-body={slot}
      onPointerDownCapture={() => binding.cancelPreview?.()}
      className="flex min-h-0 flex-col bg-panel"
      aria-labelledby={headingId}
    >
      <header className="sticky top-0 z-10 shrink-0 border-b border-line bg-panel/95 px-3 py-3 backdrop-blur">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id={headingId} className="text-sm font-bold text-fg [word-break:keep-all]">{meta.label}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{meta.hint}</p>
          </div>
          {onClose ? (
            <button type="button" aria-label="정밀 조절 닫기" onClick={onClose} className={cn("grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none", STUDIO_FOCUS_RING)}>
              <X size={16} aria-hidden />
            </button>
          ) : null}
        </div>
        {focus ? (
          <div className="mt-2.5 flex gap-2.5">
            <span className="shrink-0 overflow-hidden rounded-xl border border-line bg-canvas/70">
              <CharacterPresetSample entry={focusedClip ? { ...focus, label: focusedClip.label } : focus} size={96} handSide={binding.handSide} selected={focus.id === selectedEntry?.id} />
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("text-[0.8rem] font-bold text-fg [word-break:keep-all]", focusedClip ? "[overflow-wrap:anywhere]" : "truncate")}>{focusedClip?.label ?? focus.label}</p>
              <p className={cn("mt-0.5 text-xs leading-relaxed text-fg-3 [word-break:keep-all]", !focusedClip && "line-clamp-2")}>{focusedClip?.hint ?? focus.hint}</p>
              {badge ? (
                <p className={cn("mt-1.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-semibold [word-break:keep-all]", badge.tone === "good" && "border-good/40 bg-good/10 text-good", badge.tone === "warn" && "border-warn/45 bg-warn/15 text-warn", badge.tone === "bad" && "border-bad/55 bg-panel text-bad")}>
                  {badge.label}
                </p>
              ) : null}
              {reason ? <p className="mt-1 text-xs leading-relaxed text-warn [word-break:keep-all]">{reason}</p> : null}
            </div>
          </div>
        ) : (
          <p className="mt-2.5 rounded-xl border border-dashed border-line bg-card/50 px-2.5 py-3 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            카드에 마우스를 올리거나 하나 선택하면 여기에서 크게 볼 수 있어요.
          </p>
        )}
        {activeFeedback && modelReady ? (
          <p role="status" data-testid="character-shaper-inspector-feedback" className="mt-2 truncate rounded-lg border border-accent/35 bg-accent-soft/60 px-2.5 py-1 text-xs font-semibold text-accent">
            방금 반영: {activeFeedback}
          </p>
        ) : null}
        {busyReason ? (
          <p role="status" className="mt-2 text-xs font-semibold leading-relaxed text-warn [word-break:keep-all]">{busyReason}</p>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 pb-3">
        {modelReady ? (
          <>
            {renderSection()}
            <StudioVroidShaperProPanel h={h} binding={binding} locked={locked} slot={slot} collapsible defaultOpen={false} />
          </>
        ) : (
          <div className="px-3 py-3">
            <Note>{frozenStatus3Text("studio.frozenStatus3.shaper.emptyModelNotLoaded", "모델을 불러오면 이 슬롯의 정밀 조절이 열려요.")}</Note>
          </div>
        )}

        <section className="border-t border-line/60 px-3 py-3" aria-label="이 모델에서 되는 것">
          <h3 className="text-[0.78rem] font-bold text-fg [word-break:keep-all]">이 모델에서 되는 것</h3>
          <dl className="mt-2 space-y-1">
            {capabilityLines.map((line) => (
              <div key={line.label} className="flex items-start justify-between gap-2 text-xs leading-relaxed">
                <dt className="shrink-0 font-semibold text-fg-2 [word-break:keep-all]">{line.label}</dt>
                <dd className={cn("min-w-0 text-right tabular-nums [word-break:keep-all]", line.ok ? "text-fg-3" : "text-warn")}>
                  {line.ok ? "" : "제한: "}
                  {line.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
