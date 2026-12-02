/**
 * Character Shaper — the precision inspector for the active slot.
 *
 * Header: the hovered-or-selected card enlarged, its intent, the availability badge and the
 * plan's own reason (`binding.plan(entry).availability.reason`) so a partial or unavailable
 * entry explains itself before anything is committed. Body: only the controls this slot actually
 * has on this model — a morph the VRM does not carry says so instead of drawing a dead slider.
 * Footer: a plain-language capability note for the whole model.
 *
 * Face, morph and hair edits go through the binding (one history step each); body proportions,
 * wardrobe, costume, props, expression, pose and hands write to the poser host directly, which
 * already owns their undo.
 */
import { Trash2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  AVATAR_FORGE_BODY_PRESETS,
  AVATAR_FORGE_FACE_LIMITS,
  DEFAULT_AVATAR_FORGE_STATE,
  applyAvatarForgeBodyPreset,
} from "../vrm/studio-vrm-avatar-forge";
import {
  STUDIO_VRM_FINGER_LABELS,
  STUDIO_VRM_FINGER_NAMES,
  readStudioVrmFingerCurlDegrees,
} from "../vrm/studio-vrm-finger-curl";
import {
  STUDIO_VRM_PROPORTION_KEYS,
  STUDIO_VRM_PROPORTION_LIMITS,
  createStudioVrmProportions,
} from "../vrm/studio-vrm-proportion-core";
import { propDefById } from "../vrm/studio-vrm-props";
import { frozenStatus3Text } from "../studio-frozen3-status-i18n";

import { CHARACTER_SEMANTIC_MORPH_LABELS } from "./character-shaper-capability";
import { characterSlotMeta } from "./character-shaper-catalog";
import {
  applyEyeballHighlightSettingsToVrm,
  DEFAULT_SHAPER_EYEBALL_HIGHLIGHT,
  SHAPER_EYEBALL_HIGHLIGHT_MODE_OPTIONS,
  type ShaperEyeballHighlightSettings,
} from "./character-shaper-custom-quality";
import { CharacterSlotPreview } from "./character-shaper-preview";
import {
  CHARACTER_HAND_SIDE_OPTIONS,
  characterSlotSelection,
  describeAvailabilityBadge,
} from "./character-shaper-ui-model";
import { CharacterShaperBlenderPackage } from "./CharacterShaperBlenderPackage";
import { CharacterChipGroup, CharacterColorControl, CharacterRangeControl } from "./CharacterShaperControls";
import { CharacterShaperGarmentSection } from "./CharacterShaperGarmentSection";
import { CharacterShaperHairInspector } from "./CharacterShaperHairInspector";
import { InspectorNote as Note, InspectorSection as Section } from "./CharacterShaperInspectorParts";
import { CharacterShaperPoseSection } from "./CharacterShaperPoseSection";
import { CharacterShaperSkinSection } from "./CharacterShaperSkinSection";
import { CharacterShaperStcSection } from "./CharacterShaperStcSection";
import { Studio3dHeadMixerPanel } from "./Studio3dHeadMixerPanel";
import { StudioBodyRatioMatrixPad } from "./StudioBodyRatioMatrixPad";
import { StudioVroidShaperProPanel } from "./StudioVroidShaperProPanel";
import {
  createDefaultHeadMixerState,
  resolveHeadMixerMorphTargets,
  toAvatarForgeSemanticFaceMorphs,
  type Studio3dHeadMixerState,
} from "./studio-3d-head-mixer";
import {
  WEBTOON_BODY_GIRTH_RIG_UNAVAILABLE_REASON,
  WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON,
  applyBodyMatrixChangeToForge,
  createDefaultBodyAndHairState,
  reseedBodyAndHairState,
  syncBodyAndHairStateToBodyShape,
  type StudioWebtoonBodyAndHairState,
} from "./studio-webtoon-21-body-and-3part-hair";

import type { CharacterSlotEntry, CharacterSlotKind } from "./character-shaper-contract";
import type { CharacterShaperInspectorProps } from "./character-shaper-ui-contract";
import type {
  AvatarForgeFaceParams,
  AvatarForgeSemanticFaceMorphId,
  AvatarForgeState,
} from "../vrm/studio-vrm-avatar-forge";
import type { ExpressionAction } from "../vrm/studio-vrm-poser-catalogs";
import type { StudioVrmProportionKey, StudioVrmProportions } from "../vrm/studio-vrm-proportion-core";
import type { StudioVrmProportionRigReceipt } from "../vrm/studio-vrm-proportion-rig-runtime";
import type { PropInstance } from "../vrm/studio-vrm-props";
import type { ReactNode } from "react";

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

export function CharacterShaperInspector({ h, binding, slot, hoveredEntryId, onClose }: CharacterShaperInspectorProps) {
  const headingId = useId();
  const [headMixerState, setHeadMixerState] = useState<Studio3dHeadMixerState>(() =>
    createDefaultHeadMixerState("modern-drama"),
  );
  // 패드의 둘레 12개는 저장된 `proportions.bodyShape` 에서 시작하고, 밖(프리셋 · 고급 편집)에서 둘레가 바뀌면 다시
  // 맞춘다. 패드 자신의 커밋은 같은 값이라 그대로 둔다. 다른 모델이 열리면 2D 점까지 처음으로 돌린다.
  const persistedBodyShapeKey = JSON.stringify(
    ((h.avatarForgeState ?? null) as AvatarForgeState | null)?.proportions.bodyShape ?? null,
  );
  const [bodyMatrixState, setBodyMatrixState] = useState<StudioWebtoonBodyAndHairState>(() =>
    syncBodyAndHairStateToBodyShape(createDefaultBodyAndHairState(), JSON.parse(persistedBodyShapeKey)),
  );
  const padModel = useRef<readonly unknown[]>([h.activeModelId, h.vrm]);
  useEffect(() => {
    const switched = padModel.current[0] !== h.activeModelId || padModel.current[1] !== h.vrm;
    padModel.current = [h.activeModelId, h.vrm];
    const persisted = JSON.parse(persistedBodyShapeKey);
    setBodyMatrixState((current) => (switched ? reseedBodyAndHairState : syncBodyAndHairStateToBodyShape)(current, persisted));
  }, [persistedBodyShapeKey, h.activeModelId, h.vrm]);
  const [eyeHighlight, setEyeHighlight] = useState<ShaperEyeballHighlightSettings>(DEFAULT_SHAPER_EYEBALL_HIGHLIGHT);
  const [showAllExpressions, setShowAllExpressions] = useState(false);
  const meta = binding.catalog.slots.find((item) => item.id === slot) ?? characterSlotMeta(slot);
  const slotEntries = binding.catalog.entries.filter((entry) => entry.slot === slot);
  const selection = characterSlotSelection(binding.recipe, slot);
  const selectedEntry = slotEntries.find((entry) => entry.id === selection[selection.length - 1]) ?? null;
  const hovered = hoveredEntryId ? slotEntries.find((entry) => entry.id === hoveredEntryId) ?? null : null;
  const focus: CharacterSlotEntry | null = hovered ?? selectedEntry;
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
  const proportionStatus: string = typeof h.proportionRigStatus === "string" ? h.proportionRigStatus : "idle";
  const proportionBusy = proportionStatus === "applying" || proportionStatus === "reload-required";
  const proportionMessage: string = typeof h.proportionRigMessage === "string" ? h.proportionRigMessage : "";
  // 둘레를 적용할 수 없으면 둘레 12개를 이유와 함께 잠근다 — 체형 리그를 만들 수 없는 모델(포저가 체형을 아예 바꾸지
  // 못한다)이거나, 스킨 메시가 없어 리그 영수증이 둘레 단계를 "unavailable" 로 남긴 모델.
  const proportionReceipt = (h.proportionRigReceipt ?? null) as StudioVrmProportionRigReceipt | null;
  const girthLockReason = proportionStatus === "unavailable" ? WEBTOON_BODY_GIRTH_RIG_UNAVAILABLE_REASON
    : proportionReceipt?.stages.includes("body-shape-unavailable") === true ? WEBTOON_BODY_GIRTH_UNAVAILABLE_REASON : null;

  const face = binding.snapshot.forgeFace ?? DEFAULT_AVATAR_FORGE_STATE.face;
  const morphs = binding.snapshot.semanticMorphs ?? {};

  const commitForge = (next: AvatarForgeState, feedbackLabel?: string) => {
    binding.cancelPreview?.();
    h.handleAvatarForgeChange(next);
    if (typeof h.invalidateViewport === "function") h.invalidateViewport();
    if (feedbackLabel) setLastInspectorChange(feedbackLabel);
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

  // 둘레만 움직인 편집은 저장된 관절 비율 · 프리셋을 그대로 두고, 관절 값이 바뀐 편집만 관절 9개를 다시 쓴다.
  const handleBodyMatrixChange = (next: StudioWebtoonBodyAndHairState) => {
    setBodyMatrixState(next);
    commitForge(applyBodyMatrixChangeToForge(effectiveForgeState, bodyMatrixState, next), "체형 매트릭스 적용됨");
  };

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
            <CharacterRangeControl
              key={key}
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
              <p className="text-[0.72rem] font-bold text-fg-3">{CHARACTER_SEMANTIC_MORPH_LABELS[id]}</p>
              <p className="mt-0.5 text-[0.64rem] leading-relaxed text-fg-3">{frozenStatus3Text("studio.frozenStatus3.shaper.unsupportedModel", "이 모델은 지원하지 않아요")}</p>
            </div>
          );
        }
        return (
          <CharacterRangeControl
            key={id}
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

  const commitEyeHighlight = (patch: Partial<ShaperEyeballHighlightSettings>) => {
    const next = { ...eyeHighlight, ...patch };
    setEyeHighlight(next);
    applyEyeballHighlightSettingsToVrm(h.vrm, next);
    if (typeof h.invalidateViewport === "function") h.invalidateViewport();
  };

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
        <Section
          title="눈동자 하이라이트 (4모드)"
          hint="눈빛이 카메라, 광원, 정면 중 어디를 따라갈지 정하고 밝기와 위치를 미세 조절해요."
          collapsible
          defaultOpen={false}
        >
          <div data-testid="shaper-eyeball-highlight-controls" className="space-y-2">
            <CharacterChipGroup
              label="하이라이트 추적 방식"
              value={eyeHighlight.mode}
              disabled={locked}
              columns={2}
              options={SHAPER_EYEBALL_HIGHLIGHT_MODE_OPTIONS.map((opt) => ({ id: opt.id, label: opt.labelKo, hint: opt.hintKo }))}
              onSelect={(id) => commitEyeHighlight({ mode: id as ShaperEyeballHighlightSettings["mode"] })}
            />
            <CharacterRangeControl
              label="하이라이트 밝기"
              value={eyeHighlight.alpha}
              min={0}
              max={1}
              step={0.05}
              defaultValue={0.9}
              disabled={locked}
              onCommit={(alpha) => commitEyeHighlight({ alpha })}
            />
          </div>
        </Section>
      </>
    );
  };

  // 헤어 구역은 CharacterShaperHairInspector(형태·팔레트·그라데이션·하이라이트)가 맡는다.
  const renderHair = () => <CharacterShaperHairInspector h={h} binding={binding} locked={locked} />;

  const renderBody = () => {
    const proportions: StudioVrmProportions =
      forgeState?.proportions ?? createStudioVrmProportions(binding.snapshot.proportionPresetId ?? undefined);
    const disabled = locked || proportionBusy;
    return (
      <>
        <Section title="실루엣 프리셋" hint="두신 비율은 그대로 두고 어깨, 몸통, 팔, 다리만 바꿔요.">
          <CharacterChipGroup
            label="실루엣 프리셋"
            value={binding.snapshot.bodyPresetId ?? forgeState?.bodyPresetId ?? null}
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
          {proportionBusy ? <Note tone="warn">{proportionMessage || "체형 리그를 적용하는 중이에요."}</Note> : null}
          {STUDIO_VRM_PROPORTION_KEYS.map((key: StudioVrmProportionKey) => {
            const limit = STUDIO_VRM_PROPORTION_LIMITS[key];
            return (
              <CharacterRangeControl
                key={key}
                label={limit.label}
                hint={limit.hint}
                value={proportions[key]}
                min={limit.min}
                max={limit.max}
                step={limit.step}
                unit={limit.unit}
                defaultValue={1}
                disabled={disabled}
                onCommit={(value) => {
                  commitForge(
                    {
                      ...effectiveForgeState,
                      presetId: undefined,
                      proportions: { ...proportions, presetId: undefined, [key]: value },
                    },
                    `${limit.label} · ${value.toFixed(2)}${limit.unit} 적용됨`,
                  );
                }}
              />
            );
          })}
        </Section>
        <Section
          title="2D 체형 매트릭스 · 21슬라이더 · 3분할 헤어"
          hint="마름과 근육, 슬림과 볼륨을 오가는 2D 패드와 21개 슬라이더를 체형에 바로 반영해요. 길이·크기 9개는 관절을 옮기고, 굵기·볼륨·어깨 기울기·허리선 높이 12개는 몸 메시의 둘레를 바꿔요. 이 값은 셰이퍼의 실행 취소·처음 상태로 되돌리기·비교·변형 불러오기로는 되돌아가지 않아요."
          collapsible
          defaultOpen={false}
        >
          <StudioBodyRatioMatrixPad state={bodyMatrixState} disabled={disabled} onChange={handleBodyMatrixChange}
            girthLockReason={girthLockReason}
            hairEditor={<CharacterShaperHairInspector h={h} binding={binding} locked={locked} />} />
        </Section>
        <CharacterShaperSkinSection h={h} binding={binding} locked={locked} />
        <Section title="정밀 제작" hint="Blender 파이프라인으로 만든 캐릭터 패키지를 이 셰이퍼로 가져와요.">
          <CharacterShaperBlenderPackage h={h} disabled={locked} />
        </Section>
      </>
    );
  };

  const renderGarment = () => <CharacterShaperGarmentSection h={h} binding={binding} slot={slot} locked={locked} />;

  const renderAccessory = () => {
    const items: readonly PropInstance[] = Array.isArray(h.vrmPropItems) ? h.vrmPropItems : [];
    return (
      <Section title="장착한 액세서리" hint="여러 개를 함께 달 수 있어요. 카드로 추가하고 여기서 다듬어요.">
        {items.length === 0 ? (
          <Note>{frozenStatus3Text("studio.frozenStatus3.shaper.emptyNoAccessory", "아직 장착한 액세서리가 없어요.")}</Note>
        ) : (
          items.map((item) => {
            const label = propDefById(item.propId)?.label ?? item.propId;
            const scale = item.rig ? item.rig.deltaScale : item.scale;
            return (
              <div key={item.uid} className="space-y-2 rounded-xl border border-line/80 bg-card/70 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-[0.74rem] font-bold text-fg">{label}</p>
                  <button
                    type="button"
                    disabled={locked}
                    aria-label={`${label} 빼기`}
                    title={`${label} 빼기`}
                    onClick={() => h.removeVrmProp(item.uid)}
                    className={cn(
                      "grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg-3",
                      "transition-colors hover:border-bad/50 hover:text-bad disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
                      STUDIO_FOCUS_RING,
                    )}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
                {typeof scale === "number" ? (
                  <CharacterRangeControl
                    label={`${label} 크기`}
                    value={scale}
                    min={0.2}
                    max={4}
                    step={0.05}
                    unit="×"
                    defaultValue={propDefById(item.propId)?.defaultScale ?? 1}
                    disabled={locked}
                    onCommit={(value) =>
                      h.updateVrmProp(
                        item.uid,
                        item.rig ? { rig: { ...item.rig, deltaScale: value } } : { scale: value },
                      )}
                  />
                ) : null}
                {item.color !== null ? (
                  <CharacterColorControl
                    label={`${label} 색`}
                    value={item.color}
                    disabled={locked}
                    onCommit={(color) => {
                      if (color === null) return;
                      h.updateVrmProp(item.uid, { color });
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
    const weights = (h.expressionWeights ?? {}) as Readonly<Record<string, number>>;
    const named = actions.filter((action) => typeof action.name === "string" && action.name.length > 0);
    const active = named.filter((action) => (weights[action.name as string] ?? 0) > 0);
    const shown = showAllExpressions ? named : (active.length > 0 ? active : named.slice(0, 6));
    const resetAllExpressions = () => {
      for (const action of named) {
        if ((weights[action.name as string] ?? 0) > 0) h.updateExpressionWeight(action.name as string, 0);
      }
    };
    return (
      <Section title="표정 세기" hint="표정을 섞어 감정 강도를 맞추거나 한 번에 기본 표정으로 되돌려요.">
        {named.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="shaper-expression-mixer-bar">
            {named.length > shown.length || showAllExpressions ? (
              <button
                type="button"
                disabled={locked}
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
                disabled={locked}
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
          shown.map((action) => {
            const name = action.name as string;
            return (
              <CharacterRangeControl
                key={action.id}
                label={action.label}
                hint={action.tone}
                value={weights[name] ?? 0}
                min={0}
                max={1}
                step={0.05}
                unit="%"
                defaultValue={0}
                disabled={locked}
                onPreview={(value) => h.updateExpressionWeight(name, value)}
                onCommit={(value) => h.updateExpressionWeight(name, value)}
              />
            );
          })
        )}
      </Section>
    );
  };

  const renderPose = () => <CharacterShaperPoseSection h={h} binding={binding} locked={locked} />;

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
                onCommit={(value) => h.updateFingerCurl(side, value, finger)}
              />
            ))}
          </Section>
        ))}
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
              <CharacterSlotPreview spec={focus.preview} size={96} selected={focus.id === selectedEntry?.id} title={focus.label} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.8rem] font-bold text-fg [word-break:keep-all]">{focus.label}</p>
              <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{focus.hint}</p>
              {badge ? (
                <p className={cn("mt-1.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-semibold [word-break:keep-all]", badge.tone === "good" && "border-good/40 bg-good/10 text-good", badge.tone === "warn" && "border-warn/45 bg-warn/15 text-warn", badge.tone === "bad" && "border-bad/45 bg-bad/15 text-bad")}>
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
              <div key={line.label} className="flex items-start justify-between gap-2 text-[0.66rem] leading-relaxed">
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
