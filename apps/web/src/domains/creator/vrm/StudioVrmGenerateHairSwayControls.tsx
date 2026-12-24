import { RotateCcw } from "lucide-react";
import { useState } from "react";

import { vrmGenerateStatusText } from "../status-i18n/studio-vrm-generate-status-i18n";
import { readAvatarForgeVrmAuthoring, withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { useAvatarGenerateText, WRAP_UNLESS_KOREAN } from "./studio-vrm-avatar-generate-i18n";
import { useAvatarGenerateNames } from "./studio-vrm-avatar-generate-names-i18n";
import {
  applyStudioVrmHairSwayPreset,
  inheritedStudioVrmHairSwayBones,
  keepStudioVrmHairSwayChains,
  matchStudioVrmHairSwayPreset,
  resetStudioVrmHairSwayScope,
  resolveStudioVrmHairSwayScope,
  resolveStudioVrmHairSwayScopeBones,
  setStudioVrmHairSwayBones,
  setStudioVrmHairSwayParam,
  STUDIO_VRM_HAIR_SWAY_BONES,
  STUDIO_VRM_HAIR_SWAY_GROUPS,
  studioVrmHairSwayPatchApplies,
  studioVrmHairSwayTakesBones,
  STUDIO_VRM_HAIR_SWAY_LIMITS,
  STUDIO_VRM_HAIR_SWAY_PARAM_KEYS,
  STUDIO_VRM_HAIR_SWAY_PRESETS,
  studioVrmHairSwayChainScope,
  type StudioVrmHairSwayAuthoring,
  type StudioVrmHairSwayGroupId,
  type StudioVrmHairSwayScope,
} from "./studio-vrm-generate-hair-sway";
import { StudioVrmForgeRangeControl } from "./StudioVrmForgeRangeControl";

import type { AvatarForgeState } from "./studio-vrm-avatar-forge";
import type { StudioVrmGenerateHairSwayChain } from "./studio-vrm-generate-recipe";

function chipClass(selected: boolean): string {
  return `min-h-9 rounded-lg border px-2.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 ${
    selected ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"
  }`;
}

export interface StudioVrmGenerateHairSwayControlsProps {
  readonly state: AvatarForgeState;
  /**
   * 실제로 생성될 상태. 아무 스타일도 고르지 않았으면 기본 스타일 헤어가 대신 들어가므로, 흔들릴 헤어가
   * 있는지는 이 상태로 판단한다. 편집은 언제나 `state` 에 건다.
   */
  readonly previewState?: AvatarForgeState;
  /**
   * `previewState` 로 생성될 VRM 에서 실제로 흔들리는 가닥(`listStudioVrmGenerateHairSwayChains`).
   * 생성 구역이 한 번 세워 요약 배지와 함께 쓴다.
   */
  readonly chains: readonly StudioVrmGenerateHairSwayChain[];
  readonly disabled?: boolean;
  readonly onChange: (state: AvatarForgeState) => void;
}

/**
 * 생성 VRM 헤어의 흔들림 조율. VRoid Studio 처럼 헤어 묶음과 가닥(덩어리)마다 단단함·처짐·충돌 반경을 정하되,
 * 값은 가닥 길이로 자동 조율된 스프링본 값에 곱하는 배율이다(전체 → 묶음 → 가닥 순으로 곱한다).
 * 본 수만은 곱하지 않고 가닥 → 묶음 → 전체 순으로 가장 가까운 범위의 값을 쓴다. 땋은 머리는 받지 않는다.
 */
export function StudioVrmGenerateHairSwayControls({
  state,
  previewState = state,
  chains,
  disabled = false,
  onChange,
}: StudioVrmGenerateHairSwayControlsProps) {
  "use no memo"; // 상태 문구가 언어를 스스로 읽어, 기억해 두면 언어를 바꿔도 예전 글이 남는다.
  const text = useAvatarGenerateText();
  const names = useAvatarGenerateNames();
  const groupLabel = (id: StudioVrmHairSwayGroupId) => names(`swayGroup.${id}`);
  const [scope, setScope] = useState<StudioVrmHairSwayScope>("global");
  // 이전 헤어에만 있던 가닥의 조정은 걷어 낸 값에서 편집한다. 그래야 저장되는 가닥 조정이 지금 헤어의
  // 가닥 수를 넘지 않고, 쌓인 조정에 밀려 새 조정이 버려지지 않는다.
  const authoring = keepStudioVrmHairSwayChains(
    readAvatarForgeVrmAuthoring(state)?.hairSway,
    chains.map((chain) => chain.id),
  );
  const activePreset = matchStudioVrmHairSwayPreset(authoring);
  // 생성될 VRM 에서 스프링 체인이 실제로 달리는 가닥·묶음만 보여 준다. 정수리에 얹힌 번이나 짧은 덩어리는
  // 체인이 없어 배율을 바꿔도 그대로다.
  const presentGroups = STUDIO_VRM_HAIR_SWAY_GROUPS.filter((group) => chains.some((chain) => chain.group === group.id));
  const selectedChain = chains.find((chain) => studioVrmHairSwayChainScope(chain.id) === scope);
  const resolvedScope: StudioVrmHairSwayScope = scope === "global" || selectedChain || presentGroups.some((group) => group.id === scope)
    ? scope
    : "global";
  const activeGroup: StudioVrmHairSwayGroupId | null = selectedChain?.group
    ?? (resolvedScope === "global" ? null : (resolvedScope as StudioVrmHairSwayGroupId));
  const groupChains = activeGroup ? chains.filter((chain) => chain.group === activeGroup) : [];
  // 가닥이 하나뿐인 묶음은 묶음 배율이 곧 그 가닥 배율이라 가닥 번호 줄을 그리지 않는다. 안내 문구도 이 값을 따른다.
  const showStrandChips = groupChains.length > 1;
  const values = resolveStudioVrmHairSwayScope(authoring, resolvedScope);
  // 본 수는 땋은 머리가 아닌 가닥에만 걸린다. 범위 안에 그런 가닥이 없으면 슬라이더 대신 안내를 둔다.
  const scopeChains = selectedChain ? [selectedChain] : activeGroup ? groupChains : chains;
  const scopeHasStrands = scopeChains.some((chain) => chain.kind !== "braid");
  const scopeHasBraids = scopeChains.some((chain) => chain.kind === "braid");
  const scopeGroup = activeGroup ?? undefined;
  const scopeLabel = selectedChain
    ? text("strand", { group: groupLabel(selectedChain.group), order: selectedChain.order })
    : activeGroup ? groupLabel(activeGroup) : text("allHair");
  // 땋은 머리만 있는 범위의 본 수는 그 헤어에 닿지 않아 조정으로 보지 않는다(묶은 머리 → 땋은 머리로 바꾼 경우).
  const chainEdited = (chain: StudioVrmGenerateHairSwayChain) =>
    studioVrmHairSwayPatchApplies(authoring?.chains?.[chain.id], chain.kind !== "braid");
  const groupEdited = (id: StudioVrmHairSwayGroupId) => {
    const members = chains.filter((chain) => chain.group === id);
    return studioVrmHairSwayPatchApplies(authoring?.groups?.[id], studioVrmHairSwayTakesBones(members))
      || members.some(chainEdited);
  };
  const scopeEdited = selectedChain
    ? chainEdited(selectedChain)
    : activeGroup
      ? studioVrmHairSwayPatchApplies(authoring?.groups?.[activeGroup], scopeHasStrands)
      : Boolean(authoring?.global);

  const emit = (hairSway: StudioVrmHairSwayAuthoring | undefined) => {
    onChange(withAvatarForgeVrmAuthoring(state, { hairSway }));
  };

  if (presentGroups.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-line bg-card/55 p-3 text-xs text-fg-3" data-studio-vrm-hair-sway="empty">
        {previewState.hair.style === "none"
          ? vrmGenerateStatusText(
            "studio.vrmGenerateStatus.hairSwayNoHair",
            "흔들릴 헤어가 없어요. 헤어 탭에서 실루엣을 고르면 흔들림을 조율할 수 있어요.",
          )
          : vrmGenerateStatusText(
            "studio.vrmGenerateStatus.hairSwayNoChains",
            "이 헤어에는 흔들리는 가닥이 없어요. 더 긴 실루엣을 고르면 흔들림을 조율할 수 있어요.",
          )}
      </p>
    );
  }

  return (
    <div className="space-y-3" data-studio-vrm-hair-sway="">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3" role="group" aria-label={text("swayPresets")}>
        {STUDIO_VRM_HAIR_SWAY_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={disabled}
            aria-pressed={activePreset === preset.id}
            title={names(`swayPreset.${preset.id}.hint`)}
            data-studio-vrm-hair-sway-preset={preset.id}
            className={`${chipClass(activePreset === preset.id)} text-left`}
            onClick={() => emit(applyStudioVrmHairSwayPreset(authoring, preset.id))}
          >
            <span className="block">{names(`swayPreset.${preset.id}`)}</span>
            <span className={`block truncate text-xs font-semibold text-fg-3 ${WRAP_UNLESS_KOREAN}`}>{names(`swayPreset.${preset.id}.hint`)}</span>
          </button>
        ))}
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-bold text-fg-3">
          {text("swayScope")} {activePreset === null ? text("swayScopeCustom") : ""}
        </p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={text("swayScopeGroup")}>
          {[{ id: "global" as const }, ...presentGroups].map((group) => {
            const selected = group.id === "global" ? activeGroup === null : activeGroup === group.id;
            return (
              <button
                key={group.id}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                className={chipClass(selected)}
                onClick={() => setScope(group.id)}
              >
                {group.id === "global" ? text("allHair") : groupLabel(group.id)}
                {group.id !== "global" && groupEdited(group.id) ? (
                  <>
                    <span className="ml-1 inline-block size-1.5 rounded-full bg-accent align-middle" aria-hidden />
                    <span className="sr-only">{text("adjustedMark")}</span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
        {activeGroup && showStrandChips ? (
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label={text("strandsOf", { group: groupLabel(activeGroup) })}
            data-studio-vrm-hair-sway-chains=""
          >
            <span className="text-xs font-bold text-fg-3">{text("strandsHint")}</span>
            <button
              type="button"
              disabled={disabled}
              aria-pressed={resolvedScope === activeGroup}
              className={chipClass(resolvedScope === activeGroup)}
              onClick={() => setScope(activeGroup)}
            >
              {text("wholeGroup", { group: groupLabel(activeGroup) })}
            </button>
            {groupChains.map((chain) => {
              const chainScope = studioVrmHairSwayChainScope(chain.id);
              return (
                <button
                  key={chain.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={resolvedScope === chainScope}
                  aria-label={text(chainEdited(chain) ? "strandAdjusted" : "strand", { group: groupLabel(chain.group), order: chain.order })}
                  data-studio-vrm-hair-sway-chain={chain.id}
                  className={`${chipClass(resolvedScope === chainScope)} min-w-9`}
                  onClick={() => setScope(chainScope)}
                >
                  {chain.order}
                  {chainEdited(chain) ? (
                    <span className="ml-1 inline-block size-1.5 rounded-full bg-accent align-middle" aria-hidden />
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="grid gap-1.5 sm:grid-cols-2">
        {STUDIO_VRM_HAIR_SWAY_PARAM_KEYS.map((key) => {
          const limit = STUDIO_VRM_HAIR_SWAY_LIMITS[key];
          return (
            <StudioVrmForgeRangeControl
              key={key}
              label={text("parameterOf", { target: scopeLabel, parameter: names(`swayParam.${key}`) })}
              hint={names(`swayParam.${key}.hint`)}
              value={values[key]}
              minimum={limit.min}
              maximum={limit.max}
              step={limit.step}
              defaultValue={1}
              unit="×"
              disabled={disabled}
              onChange={(value) => emit(setStudioVrmHairSwayParam(authoring, resolvedScope, key, value))}
            />
          );
        })}
      </div>

      <div className="space-y-1.5" data-studio-vrm-hair-sway-structure="">
        {scopeHasStrands ? (
          <StudioVrmForgeRangeControl
            label={text("parameterOf", { target: scopeLabel, parameter: names("swayParam.bones") })}
            hint={names("swayParam.bones.hint")}
            value={resolveStudioVrmHairSwayScopeBones(authoring, resolvedScope, scopeGroup)}
            minimum={STUDIO_VRM_HAIR_SWAY_BONES.min}
            maximum={STUDIO_VRM_HAIR_SWAY_BONES.max}
            step={STUDIO_VRM_HAIR_SWAY_BONES.step}
            defaultValue={inheritedStudioVrmHairSwayBones(authoring, resolvedScope, scopeGroup)}
            unit={text("bonesUnit")}
            disabled={disabled}
            onChange={(value) => emit(setStudioVrmHairSwayBones(authoring, resolvedScope, value, scopeGroup))}
          />
        ) : (
          <p role="note" className="rounded-xl border border-dashed border-line bg-card/55 p-2.5 text-xs text-fg-3" data-studio-vrm-hair-sway-braid-bones="">
            {vrmGenerateStatusText(
              "studio.vrmGenerateStatus.hairSwayBraidBones",
              "땋은 머리는 구슬 하나에 본이 하나라 본 수를 바꿀 수 없어요. 구슬 수는 헤어 길이로 정해져요.",
            )}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-fg-3">
          {selectedChain
            ? text("swayStrandNote", { scope: scopeLabel })
            : activeGroup
              ? `${text("swayGroupNote", { scope: scopeLabel })}${showStrandChips ? ` ${text("swayGroupStrandNote")}` : ""}`
              : text("swayAllNote")}
          {" "}{text("swayReachNote")}
          {scopeHasStrands ? ` ${text("swayBonesNote")}${scopeHasBraids ? ` ${text("swayBraidNote")}` : ""}` : ""}
          {" "}{text("swayPhysicsNote")}
        </p>
        <button
          type="button"
          disabled={disabled || !scopeEdited}
          className={`${chipClass(false)} inline-flex items-center gap-1`}
          onClick={() => emit(resetStudioVrmHairSwayScope(authoring, resolvedScope))}
        >
          <RotateCcw size={12} aria-hidden />
          {text("swayAuto", { scope: scopeLabel })}
        </button>
      </div>
    </div>
  );
}
