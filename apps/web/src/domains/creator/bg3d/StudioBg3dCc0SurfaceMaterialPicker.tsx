import { useState } from "react";

import {
  STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG,
  STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATEGORIES,
  STUDIO_BG3D_SURFACE_MATERIAL_ROOM_KITS,
  buildStudioBg3dCc0SurfaceMaterialOverride,
  listStudioBg3dCc0SurfaceMaterialsByCategory,
  resolveStudioBg3dSurfaceMaterialRoomKit,
  type StudioBg3dCc0SurfaceMaterialCategory,
  type StudioBg3dCc0SurfaceMaterialEntry,
} from "./studio-bg3d-cc0-surface-material-catalog";
import { studioBg3dClassNames as cx } from "./studio-bg3d-editor-ui";
import { StudioBg3dPurchasedSurfaceMaterialPicker } from "./StudioBg3dPurchasedSurfaceMaterialPicker";

import type { StudioBg3dMaterialOverride } from "./studio-bg3d-scene-document";
import type { StudioBg3dSurfaceMaterialEntry } from "./studio-bg3d-surface-material-catalog";

export interface StudioBg3dCc0SurfaceMaterialPickerProps {
  readonly disabled?: boolean;
  /** 카탈로그 탐색·필터링은 열어 두고 실제 적용 버튼만 비활성화한다(예: 선택된 3D 물체가 없을 때). */
  readonly applyDisabled?: boolean;
  readonly defaultExpanded?: boolean;
  readonly selectedMaterialId?: string | null;
  readonly onSelectMaterial: (
    entry: StudioBg3dSurfaceMaterialEntry,
    override: StudioBg3dMaterialOverride,
  ) => void;
}

export function StudioBg3dCc0SurfaceMaterialPicker({
  disabled = false,
  applyDisabled = false,
  defaultExpanded = false,
  selectedMaterialId,
  onSelectMaterial,
}: StudioBg3dCc0SurfaceMaterialPickerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [category, setCategory] = useState<StudioBg3dCc0SurfaceMaterialCategory | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const activeMaterialId = selectedMaterialId === undefined ? selectedId : selectedMaterialId;
  const applyBlocked = disabled || applyDisabled;

  const visibleMaterials = listStudioBg3dCc0SurfaceMaterialsByCategory(category);

  const handleApplyMaterial = (entry: StudioBg3dCc0SurfaceMaterialEntry) => {
    if (applyBlocked) return;
    const override = buildStudioBg3dCc0SurfaceMaterialOverride(entry.id);
    if (!override) return;
    if (selectedMaterialId === undefined) setSelectedId(entry.id);
    onSelectMaterial(entry, override);
  };

  return (
    <div className="space-y-2.5">
      <div
        data-testid="bg3d-cc0-surface-material-picker"
        className="rounded-xl border border-line bg-card/60 p-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-fg">
              CC0 2K PBR 표면 재질 카탈로그 ({STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG.length}종)
            </p>
            <p className="text-xs text-fg-3 [word-break:keep-all]">
              돌·나무·바닥 등 실감 나는 표면 질감({STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG.length}종)을 한 번에 입혀 보세요.
            </p>
          </div>
          <button
            type="button"
            disabled={disabled}
            aria-expanded={expanded}
            data-testid="bg3d-cc0-surface-material-toggle"
            onClick={() => setExpanded((prev) => !prev)}
            className="rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-45"
          >
            {expanded ? "재질 카탈로그 접기" : `2K 표면 재질 ${STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG.length}종 열기`}
          </button>
        </div>

        {expanded ? (
          <div className="mt-2.5 space-y-2.5 border-t border-line/70 pt-2.5">
            {/* 6 Architectural Room Surface Kits */}
            <div>
              <p className="mb-1 text-xs font-semibold text-fg-3">
                공간별 추천 바닥, 벽, 포인트 재질 세트 (6종)
              </p>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="공간별 표면 재질 세트">
                {STUDIO_BG3D_SURFACE_MATERIAL_ROOM_KITS.map((kit) => {
                  const resolved = resolveStudioBg3dSurfaceMaterialRoomKit(kit.id);
                  if (!resolved) return null;
                  return (
                    <button
                      key={kit.id}
                      type="button"
                      disabled={applyBlocked}
                      data-testid={`bg3d-cc0-room-kit-${kit.id}`}
                      title={kit.descriptionKo}
                      onClick={() => handleApplyMaterial(resolved.floor)}
                      className="flex flex-col items-start gap-1 rounded-lg border border-line bg-panel p-1.5 text-left text-xs transition-colors hover:border-accent/50 hover:bg-raised disabled:opacity-45"
                    >
                      <span className="flex w-full items-center justify-between gap-1 font-bold text-fg">
                        <span className="truncate">{kit.labelKo}</span>
                        <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
                          {[resolved.floor, resolved.wall, resolved.accent].map((part) => (
                            <span
                              key={part.id}
                              className="size-2.5 rounded-full border border-line/60"
                              style={{ backgroundColor: part.tintHex }}
                            />
                          ))}
                        </span>
                      </span>
                      <span className="truncate text-xs text-fg-3">
                        {resolved.floor.labelKo} · {resolved.wall.labelKo}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Category Filter Chips */}
            <div className="flex flex-wrap gap-1" role="group" aria-label="CC0 표면 재질 분류">
              <button
                type="button"
                disabled={disabled}
                aria-pressed={category === null}
                data-testid="bg3d-cc0-surface-cat-all"
                onClick={() => setCategory(null)}
                className={cx(
                  "rounded-full border px-2 py-0.5 text-xs font-semibold transition-colors",
                  category === null
                    ? "border-accent/60 bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-3 hover:bg-raised hover:text-fg",
                )}
              >
                전체 ({STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG.length})
              </button>
              {STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATEGORIES.map((cat) => {
                const count = listStudioBg3dCc0SurfaceMaterialsByCategory(cat.id).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={category === cat.id}
                    data-testid={`bg3d-cc0-surface-cat-${cat.id}`}
                    onClick={() => setCategory(cat.id)}
                    className={cx(
                      "rounded-full border px-2 py-0.5 text-xs font-semibold transition-colors",
                      category === cat.id
                        ? "border-accent/60 bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-3 hover:bg-raised hover:text-fg",
                    )}
                  >
                    {cat.labelKo} ({count})
                  </button>
                );
              })}
            </div>

            {/* 82 Material Grid */}
            <div
              className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-1"
              role="group"
              aria-label="표면 질감 재질 목록"
            >
              {visibleMaterials.map((entry) => {
                const isSelected = activeMaterialId === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    disabled={applyBlocked}
                    aria-pressed={isSelected}
                    data-testid={`bg3d-cc0-surface-item-${entry.id}`}
                    onClick={() => handleApplyMaterial(entry)}
                    className={cx(
                      "flex items-center gap-2 rounded-lg border p-1.5 text-left transition-colors disabled:opacity-45",
                      isSelected
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                    )}
                  >
                    <img
                      src={entry.previewUrl}
                      alt={entry.labelKo}
                      loading="lazy"
                      className="size-9 shrink-0 rounded border border-line/60 object-cover"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold">
                        {entry.labelKo}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-fg-3">
                        <span>{entry.pbrMaps ? "입체 질감 4종" : "기본 질감"}</span>
                        <span>·</span>
                        <span title={`거칠기 수치 ${entry.roughness}`}>
                          {entry.roughness >= 0.7 ? "무광" : entry.roughness <= 0.3 ? "유광" : "보통"}
                        </span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
      <StudioBg3dPurchasedSurfaceMaterialPicker
        disabled={disabled}
        applyDisabled={applyDisabled}
        selectedMaterialId={activeMaterialId}
        onSelectMaterial={(entry, override) => {
          if (selectedMaterialId === undefined) setSelectedId(entry.id);
          onSelectMaterial(entry, override);
        }}
      />
    </div>
  );
}
