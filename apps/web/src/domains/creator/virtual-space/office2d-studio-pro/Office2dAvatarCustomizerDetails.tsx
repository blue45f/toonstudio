import { Palette, Shuffle, Users } from "lucide-react";

import {
  OFFICE2D_STUDIO_CHARACTER_PRESETS,
  type Office2dStudioCharacterPreset,
} from "./office2d-avatar-presets";
import {
  AVATAR_COMBINATION_COUNT,
  AVATAR_CUSTOMIZATION_CATALOG,
  OFFICE2D_AVATAR_EXPRESSIONS,
  OFFICE2D_AVATAR_POSES,
  type Office2dAvatarExpressionId,
  type Office2dAvatarLook,
  type Office2dAvatarPoseId,
  type Office2dAvatarPoseState,
} from "./office2d-avatar-sprite-system";
import { Office2dAvatarSvg } from "./Office2dAvatarSvg";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent";
const TACTILE_BTN =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface Office2dAvatarCustomizerDetailsProps {
  readonly look: Office2dAvatarLook;
  readonly poseState: Office2dAvatarPoseState;
  readonly reducedMotion: boolean;
  readonly selectedPresetId?: string | null;
  readonly onSelectPreset?: (preset: Office2dStudioCharacterPreset) => void;
  readonly onChangeLook: (next: Office2dAvatarLook) => void;
  readonly onChangePose: (pose: Office2dAvatarPoseId) => void;
  readonly onChangeExpression: (expression: Office2dAvatarExpressionId) => void;
  readonly onRandomLook: () => void;
}

/**
 * 14종 스튜디오 직군 프리셋 · 10,080+ 조합 · 14포즈(요가·체조·댄스·하이파이브) · 12표정 접이식 아바타 꾸미기 패널.
 */
export function Office2dAvatarCustomizerDetails({
  look,
  poseState,
  reducedMotion,
  selectedPresetId,
  onSelectPreset,
  onChangeLook,
  onChangePose,
  onChangeExpression,
  onRandomLook,
}: Office2dAvatarCustomizerDetailsProps) {
  const activePoseSpec =
    OFFICE2D_AVATAR_POSES.find((p) => p.id === poseState.pose) ?? OFFICE2D_AVATAR_POSES[0]!;
  const activeExprSpec =
    OFFICE2D_AVATAR_EXPRESSIONS.find((e) => e.id === poseState.expression)
    ?? OFFICE2D_AVATAR_EXPRESSIONS[0]!;

  return (
    <details
      data-testid="office2d-pro-avatar-customizer"
      className="overflow-hidden rounded-xl border border-line bg-panel"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1.5">
          <Palette className="h-4 w-4 text-accent" aria-hidden="true" />
          아바타 꾸미기 ({AVATAR_COMBINATION_COUNT.toLocaleString("ko-KR")}가지 조합)
        </span>
        <span className="text-[11px] text-fg-2">
          포즈: {activePoseSpec.labelKo} · 표정: {activeExprSpec.labelKo}
        </span>
      </summary>
      <div className="space-y-3 border-t border-line bg-card p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center justify-center rounded-xl border border-line bg-panel p-2">
            <Office2dAvatarSvg
              look={look}
              pose={poseState.pose}
              expression={poseState.expression}
              frameIndex={poseState.frameIndex}
              reducedMotion={reducedMotion}
              sizePx={72}
              label="내 2D 아바타 미리보기"
            />
          </div>
          <div className="grid flex-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-fg-2">피부톤 (6종)</span>
              <select
                aria-label="피부톤 선택"
                data-testid="office2d-pro-select-skin"
                value={look.skinToneId}
                onChange={(e) => onChangeLook({ ...look, skinToneId: e.target.value })}
                className={`min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg ${FOCUS_RING}`}
              >
                {AVATAR_CUSTOMIZATION_CATALOG.skinTones.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.labelKo}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-fg-2">헤어스타일 (14종)</span>
              <select
                aria-label="헤어스타일 선택"
                data-testid="office2d-pro-select-hair"
                value={look.hairstyleId}
                onChange={(e) => onChangeLook({ ...look, hairstyleId: e.target.value })}
                className={`min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg ${FOCUS_RING}`}
              >
                {AVATAR_CUSTOMIZATION_CATALOG.hairstyles.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.labelKo}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-fg-2">의상 (12종)</span>
              <select
                aria-label="의상 선택"
                data-testid="office2d-pro-select-outfit"
                value={look.outfitId}
                onChange={(e) => onChangeLook({ ...look, outfitId: e.target.value })}
                className={`min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg ${FOCUS_RING}`}
              >
                {AVATAR_CUSTOMIZATION_CATALOG.outfits.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.labelKo}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-medium text-fg-2">액세서리 (10종)</span>
              <select
                aria-label="액세서리 선택"
                data-testid="office2d-pro-select-accessory"
                value={look.accessoryId}
                onChange={(e) => onChangeLook({ ...look, accessoryId: e.target.value })}
                className={`min-h-11 w-full rounded-lg border border-line bg-panel px-2 text-xs text-fg ${FOCUS_RING}`}
              >
                {AVATAR_CUSTOMIZATION_CATALOG.accessories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.labelKo}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="button"
            data-testid="office2d-pro-random-look-btn"
            onClick={onRandomLook}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg hover:border-accent ${TACTILE_BTN} ${FOCUS_RING}`}
          >
            <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>랜덤 조합</span>
          </button>
        </div>

        <fieldset className="space-y-1.5" data-testid="office2d-pro-character-presets">
          <legend className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
            <Users className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            스튜디오 직군 캐릭터 프리셋 ({OFFICE2D_STUDIO_CHARACTER_PRESETS.length}종)
          </legend>
          <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto overscroll-contain pr-1">
            {OFFICE2D_STUDIO_CHARACTER_PRESETS.map((preset) => {
              const active =
                selectedPresetId === preset.id
                || (look.hairstyleId === preset.look.hairstyleId
                  && look.outfitId === preset.look.outfitId
                  && look.accessoryId === preset.look.accessoryId);
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`office2d-pro-preset-${preset.id}`}
                  onClick={() => {
                    onSelectPreset?.(preset);
                    onChangeLook(preset.look);
                    onChangePose(preset.defaultPose);
                    onChangeExpression(preset.defaultExpression);
                  }}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-left text-xs font-medium [word-break:keep-all] ${TACTILE_BTN} ${FOCUS_RING} ${
                    active ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  <span className="font-semibold text-fg">{preset.nameKo}</span>
                  <span className="text-[11px] opacity-85">{preset.roleKo}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-2 md:grid-cols-2">
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-fg-2">포즈 ({OFFICE2D_AVATAR_POSES.length}종)</legend>
            <div className="flex flex-wrap gap-1.5">
              {OFFICE2D_AVATAR_POSES.map((poseSpec) => {
                const active = poseState.pose === poseSpec.id;
                return (
                  <button
                    key={poseSpec.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`office2d-pro-pose-${poseSpec.id}`}
                    onClick={() => onChangePose(poseSpec.id)}
                    className={`min-h-11 rounded-lg border px-2.5 text-xs font-medium [word-break:keep-all] ${TACTILE_BTN} ${FOCUS_RING} ${
                      active
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:text-fg"
                    }`}
                  >
                    {poseSpec.labelKo}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="space-y-1.5">
            <legend className="text-xs font-semibold text-fg-2">표정 ({OFFICE2D_AVATAR_EXPRESSIONS.length}종)</legend>
            <div className="flex flex-wrap gap-1.5">
              {OFFICE2D_AVATAR_EXPRESSIONS.map((expr) => {
                const active = poseState.expression === expr.id;
                return (
                  <button
                    key={expr.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`office2d-pro-expression-${expr.id}`}
                    onClick={() => onChangeExpression(expr.id)}
                    className={`min-h-11 rounded-lg border px-2.5 text-xs font-medium [word-break:keep-all] ${TACTILE_BTN} ${FOCUS_RING} ${
                      active
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:text-fg"
                    }`}
                  >
                    {expr.labelKo}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>
      </div>
    </details>
  );
}
