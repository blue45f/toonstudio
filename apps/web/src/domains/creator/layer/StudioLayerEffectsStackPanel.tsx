/**
 * Studio Non-Destructive Layer Effects Stack Panel
 *
 * CLIP STUDIO PAINT Ver.5.1.0 Parity:
 * - Non-destructive multi-effects manager:
 *   - Glow (외곽 / 내부 발광)
 *   - Drop Shadow (그림자 드리우기: 각도, 거리, 번짐, 불투명도, 색상)
 *   - Relief (부조 / 양각·음각 입체 조명: 고도, 방위, 깊이, 강도)
 *   - Border (경계 효과: 반투명 픽셀 고려 부드러운 테두리)
 * - Stack reordering, one-click toggle, and live parameter adjustments.
 */

import { ChevronDown, ChevronUp, Eye, EyeOff, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";

import {
  addLayerEffect,
  createDefaultLayerEffect,
  removeLayerEffect,
  reorderLayerEffect,
  toggleLayerEffect,
  updateLayerEffect,
  type StudioBorderEffectItem,
  type StudioDropShadowEffect,
  type StudioGlowEffect,
  type StudioLayerEffect,
  type StudioLayerEffectsStack,
  type StudioReliefEffect,
} from "./studio-layer-effects-stack";
import {
  STUDIO_LAYER_BLEND_MODE_OPTIONS,
  studioLayerBlendModeLabel,
  type RecentlyDeletedTrashEntry,
} from "./studio-layer-quick-maintenance";
import { subStatusText } from "../status-i18n/studio-sub-status-i18n";
import { studioBlendModeName } from "./studio-blend-mode-names";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function describeEffect(effect: StudioLayerEffect, bt: (ko: string, en: string) => string): string {
  switch (effect.kind) {
    case "glow":
      return effect.type === "outer" ? bt("발광 (외곽)", "Glow (outer)") : bt("발광 (내부)", "Glow (inner)");
    case "drop-shadow":
      return bt("드롭 섀도", "Drop shadow");
    case "relief":
      return bt("부조 (엠보스)", "Emboss");
    case "border":
      return formatI18nTemplate(bt("테두리 ({size}px)", "Outline ({size}px)"), { size: effect.thickness });
  }
}

export interface StudioLayerEffectsStackPanelProps {
  readonly stack: StudioLayerEffectsStack;
  readonly onChange: (nextStack: StudioLayerEffectsStack) => void;
  readonly blendMode?: string;
  readonly onPreviewBlendMode?: (mode: string | null) => void;
  readonly onCommitBlendMode?: (mode: string) => void;
  readonly deletedTrashEntries?: readonly RecentlyDeletedTrashEntry[];
  readonly onRestoreTrashEntry?: (entryId: string) => void;
}

export function StudioLayerEffectsStackPanel({
  stack,
  onChange,
  blendMode = "source-over",
  onPreviewBlendMode,
  onCommitBlendMode,
  deletedTrashEntries = [],
  onRestoreTrashEntry,
}: StudioLayerEffectsStackPanelProps) {
  const bt = useBilingual("studio.layerEffects");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const [expandedEffectId, setExpandedEffectId] = useState<string | null>(null);
  const [removedEffectsTrash, setRemovedEffectsTrash] = useState<readonly StudioLayerEffect[]>([]);

  const handleAddEffect = (kind: StudioLayerEffect["kind"]) => {
    const newEffect = createDefaultLayerEffect(kind);
    const nextStack = addLayerEffect(stack, newEffect);
    onChange(nextStack);
    setExpandedEffectId(newEffect.id);
  };

  const handleToggle = (id: string) => {
    onChange(toggleLayerEffect(stack, id));
  };

  const handleRemove = (id: string) => {
    const removed = stack.effects.find((item) => item.id === id);
    if (removed) setRemovedEffectsTrash((prev) => [removed, ...prev].slice(0, 12));
    onChange(removeLayerEffect(stack, id));
    if (expandedEffectId === id) setExpandedEffectId(null);
  };

  const handleRestoreEffect = (effectId: string) => {
    const found = removedEffectsTrash.find((item) => item.id === effectId);
    if (!found) return;
    setRemovedEffectsTrash((prev) => prev.filter((item) => item.id !== effectId));
    onChange(addLayerEffect(stack, found));
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    onChange(reorderLayerEffect(stack, fromIndex, toIndex));
  };

  const handleUpdate = <T extends StudioLayerEffect>(id: string, patch: Partial<T>) => {
    onChange(updateLayerEffect(stack, id, patch));
  };

  return (
    <div
      data-studio-layer-effects-stack-panel
      className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 text-xs text-fg"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-line/60 pb-2">
        <span className="font-semibold text-fg-2">{bt("레이어 효과 스택 (비파괴)", "Layer effects (original kept)")}</span>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => handleAddEffect("glow")}
            aria-label={bt("발광 효과 추가", "Add glow")}
            className="min-h-11 rounded-lg bg-raised px-2.5 text-xs font-medium text-fg-2 hover:bg-accent-soft hover:text-accent"
          >
            {bt("+ 발광", "+ Glow")}
          </button>
          <button
            type="button"
            onClick={() => handleAddEffect("drop-shadow")}
            aria-label={bt("그림자 효과 추가", "Add shadow")}
            className="min-h-11 rounded-lg bg-raised px-2.5 text-xs font-medium text-fg-2 hover:bg-accent-soft hover:text-accent"
          >
            {bt("+ 그림자", "+ Shadow")}
          </button>
          <button
            type="button"
            onClick={() => handleAddEffect("relief")}
            aria-label={bt("부조 효과 추가", "Add emboss")}
            className="min-h-11 rounded-lg bg-raised px-2.5 text-xs font-medium text-fg-2 hover:bg-accent-soft hover:text-accent"
          >
            {bt("+ 부조", "+ Emboss")}
          </button>
          <button
            type="button"
            onClick={() => handleAddEffect("border")}
            aria-label={bt("테두리 효과 추가", "Add outline")}
            className="min-h-11 rounded-lg bg-raised px-2.5 text-xs font-medium text-fg-2 hover:bg-accent-soft hover:text-accent"
          >
            {bt("+ 테두리", "+ Outline")}
          </button>
        </div>
      </div>

      {stack.effects.length === 0 ? (
        <div className="py-4 text-center text-xs text-fg-3">
          {subStatusText("studio.subStatus.effects.empty", "적용된 레이어 효과가 없어요. 위의 버튼으로 효과를 추가하세요.")}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {stack.effects.map((effect, index) => {
            const isExpanded = expandedEffectId === effect.id;

            return (
              <div
                key={effect.id}
                className="overflow-hidden rounded-lg border border-line/70 bg-panel/50"
              >
                <div className="flex items-center justify-between px-2 py-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggle(effect.id)}
                      aria-label={effect.enabled ? bt("효과 끄기", "Turn effect off") : bt("효과 켜기", "Turn effect on")}
                      className="grid min-h-11 min-w-11 place-items-center rounded text-fg-3 hover:text-fg"
                    >
                      {effect.enabled ? (
                        <Eye className="size-3.5 text-accent" />
                      ) : (
                        <EyeOff className="size-3.5 opacity-60" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedEffectId(isExpanded ? null : effect.id)}
                      className="min-h-11 px-1 text-left font-medium text-fg-2 hover:underline"
                    >
                      {describeEffect(effect, bt)}
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => handleMove(index, index - 1)}
                      aria-label={bt("위로 이동", "Move up")}
                      className="grid min-h-11 min-w-11 place-items-center rounded text-fg-3 hover:bg-raised disabled:opacity-30"
                    >
                      <ChevronUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === stack.effects.length - 1}
                      onClick={() => handleMove(index, index + 1)}
                      aria-label={bt("아래로 이동", "Move down")}
                      className="grid min-h-11 min-w-11 place-items-center rounded text-fg-3 hover:bg-raised disabled:opacity-30"
                    >
                      <ChevronDown className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(effect.id)}
                      aria-label={bt("효과 삭제", "Delete effect")}
                      className="grid min-h-11 min-w-11 place-items-center rounded text-fg-3 hover:bg-raised hover:text-danger"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-line/50 bg-raised/20 p-2 text-xs">
                    {effect.kind === "glow" && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span>{bt("형태", "Type")}</span>
                          <select
                            value={effect.type}
                            onChange={(e) =>
                              handleUpdate<StudioGlowEffect>(effect.id, {
                                type: e.target.value as "outer" | "inner",
                              })
                            }
                            className="rounded border border-line bg-card px-1 text-xs"
                          >
                            <option value="outer">{bt("외곽 발광", "Outer glow")}</option>
                            <option value="inner">{bt("내부 발광", "Inner glow")}</option>
                          </select>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>{bt("번짐 (Blur)", "Blur")}</span>
                          <input
                            type="range"
                            min={1}
                            max={64}
                            value={effect.blur}
                            onChange={(e) =>
                              handleUpdate<StudioGlowEffect>(effect.id, { blur: Number(e.target.value) })
                            }
                            className="w-24 accent-accent"
                          />
                          <span className="w-8 text-right font-mono">{effect.blur}px</span>
                        </div>
                      </div>
                    )}

                    {effect.kind === "drop-shadow" && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span>{bt("거리 / 각도", "Distance / angle")}</span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={64}
                              value={effect.distance}
                              onChange={(e) =>
                                handleUpdate<StudioDropShadowEffect>(effect.id, {
                                  distance: Number(e.target.value),
                                })
                              }
                              className="w-12 rounded border border-line bg-card px-1 font-mono text-xs"
                            />
                            <span>px</span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>{bt("흐림 (Blur)", "Blur")}</span>
                          <input
                            type="range"
                            min={0}
                            max={50}
                            value={effect.blur}
                            onChange={(e) =>
                              handleUpdate<StudioDropShadowEffect>(effect.id, {
                                blur: Number(e.target.value),
                              })
                            }
                            className="w-24 accent-accent"
                          />
                          <span className="w-8 text-right font-mono">{effect.blur}px</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>{bt("불투명도", "Opacity")}</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={Math.round(effect.opacity * 100)}
                            onChange={(e) =>
                              handleUpdate<StudioDropShadowEffect>(effect.id, {
                                opacity: Number(e.target.value) / 100,
                              })
                            }
                            className="w-24 accent-accent"
                          />
                          <span className="w-8 text-right font-mono">
                            {Math.round(effect.opacity * 100)}%
                          </span>
                        </div>
                      </div>
                    )}

                    {effect.kind === "relief" && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span>{bt("고도각 (Elevation)", "Elevation")}</span>
                          <input
                            type="range"
                            min={0}
                            max={90}
                            value={effect.elevationDeg}
                            onChange={(e) =>
                              handleUpdate<StudioReliefEffect>(effect.id, {
                                elevationDeg: Number(e.target.value),
                              })
                            }
                            className="w-24 accent-accent"
                          />
                          <span className="w-8 text-right font-mono">{effect.elevationDeg}°</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>{bt("깊이 (Depth)", "Depth")}</span>
                          <input
                            type="range"
                            min={1}
                            max={15}
                            value={effect.depth}
                            onChange={(e) =>
                              handleUpdate<StudioReliefEffect>(effect.id, { depth: Number(e.target.value) })
                            }
                            className="w-24 accent-accent"
                          />
                          <span className="w-8 text-right font-mono">{effect.depth}</span>
                        </div>
                      </div>
                    )}

                    {effect.kind === "border" && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span>{bt("테두리 굵기", "Outline thickness")}</span>
                          <input
                            type="range"
                            min={1}
                            max={32}
                            value={effect.thickness}
                            onChange={(e) =>
                              handleUpdate<StudioBorderEffectItem>(effect.id, {
                                thickness: Number(e.target.value),
                              })
                            }
                            className="w-24 accent-accent"
                          />
                          <span className="w-8 text-right font-mono">{effect.thickness}px</span>
                        </div>
                        <label className="flex cursor-pointer items-center justify-between gap-2 pt-1">
                          <span>{bt("반투명 가장자리까지 자연스럽게 반영", "Follow half-transparent edges")}</span>
                          <input
                            type="checkbox"
                            checked={effect.respectTransparency}
                            onChange={(e) =>
                              handleUpdate<StudioBorderEffectItem>(effect.id, {
                                respectTransparency: e.target.checked,
                              })
                            }
                            className="rounded accent-accent"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <details
        data-studio-effects-blend-and-trash="true"
        className="rounded-lg border border-line/70 bg-panel/60 px-2 py-1 [word-break:keep-all]"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 hover:text-fg">
          <span>{bt("블렌드 실시간 호버 · 복구 휴지통", "Blend mode preview · trash")}</span>
          <span className="tabular-nums text-fg-3">
            {say("{mode} · 복구 {count}", "{mode} · in trash: {count}", { mode: studioBlendModeName(bt, blendMode, studioLayerBlendModeLabel(blendMode)), count: removedEffectsTrash.length + deletedTrashEntries.length })}
          </span>
        </summary>
        <div className="mt-1.5 space-y-2 border-t border-line/50 pt-2">
          {(onPreviewBlendMode || onCommitBlendMode) ? (
            <div
              className="grid max-h-36 grid-cols-2 gap-1 overflow-y-auto"
              onMouseLeave={() => onPreviewBlendMode?.(null)}
            >
              {STUDIO_LAYER_BLEND_MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={blendMode === opt.id}
                  data-studio-effects-blend-option={opt.id}
                  onMouseEnter={() => onPreviewBlendMode?.(opt.id)}
                  onFocus={() => onPreviewBlendMode?.(opt.id)}
                  onBlur={() => onPreviewBlendMode?.(null)}
                  onClick={() => onCommitBlendMode?.(opt.id)}
                  className={`min-h-11 rounded border px-2 text-left text-xs ${blendMode === opt.id ? "border-accent bg-accent-soft font-semibold text-accent" : "border-line bg-card text-fg-2 hover:bg-raised"}`}
                >
                  {studioBlendModeName(bt, opt.id, opt.label)}
                </button>
              ))}
            </div>
          ) : null}
          {removedEffectsTrash.length > 0 || deletedTrashEntries.length > 0 ? (
            <div className="space-y-1">
              {removedEffectsTrash.map((fx) => (
                <div key={fx.id} className="flex items-center justify-between gap-2 rounded border border-line/60 bg-card px-2 py-1">
                  <span className="truncate text-xs text-fg-2">{say("삭제된 효과: {name}", "Deleted effect: {name}", { name: fx.kind === "drop-shadow" ? bt("드롭 섀도 (그림자)", "Drop shadow") : describeEffect(fx, bt) })}</span>
                  <button
                    type="button"
                    onClick={() => handleRestoreEffect(fx.id)}
                    className="inline-flex min-h-11 items-center gap-1 rounded border border-accent/45 bg-accent-soft px-2.5 text-xs font-semibold text-accent"
                  >
                    <RotateCcw className="size-3" aria-hidden="true" />
                    {bt("효과 복구", "Restore effect")}
                  </button>
                </div>
              ))}
              {deletedTrashEntries.map((entry) => (
                <div key={entry.entryId} className="flex items-center justify-between gap-2 rounded border border-line/60 bg-card px-2 py-1">
                  <span className="truncate text-xs text-fg-2">{entry.label}</span>
                  {onRestoreTrashEntry ? (
                    <button
                      type="button"
                      onClick={() => onRestoreTrashEntry(entry.entryId)}
                      className="inline-flex min-h-11 items-center gap-1 rounded border border-accent/45 bg-accent-soft px-2.5 text-xs font-semibold text-accent"
                    >
                      <RotateCcw className="size-3" aria-hidden="true" />
                      {bt("원고 복구", "Restore layer")}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-fg-3">{bt("최근 삭제한 효과나 원고 레이어가 여기에 보관돼요.", "Recently deleted effects and layers are kept here.")}</p>
          )}
        </div>
      </details>
    </div>
  );
}
