// "3D 배경" 템플릿 탭의 방 만들기(파라메트릭 블로킹) 패널 — SketchUp처럼 치수·오프닝·가구를
// 수치로 조정해 방 한 칸을 절차 생성한다. 프레젠테이션 전용(무상태): 스펙 상태와 "추가" 액션은
// 모두 부모(StudioBackground3D.tsx)가 소유한다 — StudioBg3dSceneTemplatePanel과 같은 계약.
// 스펙 변경은 raw 값 그대로 올리고, clamp는 부모가 clampStudioBg3dRoomSpec으로 한 곳에서 한다.
import { DoorOpen, Home, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { useT } from "@/shared/lib/i18n";
import "../studio-bg3d-panel-status-i18n";

import { StudioBg3dBuildNotice } from "./StudioBg3dBuildNotice";
import {
  describeStudioBg3dBuildNotice,
  STUDIO_BG3D_AUTO_CUTAWAY_LABEL,
  STUDIO_BG3D_BUILD_FAILED_NOTICE,
  STUDIO_BG3D_ROOM_PANEL_CUTAWAY_HELP,
  summarizeStudioBg3dHiddenWalls,
  type StudioBg3dHiddenWallSummary,
} from "./studio-bg3d-build-notice";
import {
  STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG,
  STUDIO_BG3D_SURFACE_MATERIAL_ROOM_KITS,
  findStudioBg3dCc0SurfaceMaterial,
  resolveStudioBg3dSurfaceMaterialRoomKit,
} from "./studio-bg3d-cc0-surface-material-catalog";
import { StudioBg3dRoomFinishControls, StudioBg3dRoomOpeningStyleControls } from "./StudioBg3dRoomBuilderDetailControls";
import { TemplateRangeControl, TemplateToggleRow } from "./StudioBg3dTemplateControls";
import {
  STUDIO_BG3D_ROOM_FURNITURE_KINDS,
  STUDIO_BG3D_ROOM_FURNITURE_LABELS,
  STUDIO_BG3D_ROOM_LIMITS,
  STUDIO_BG3D_ROOM_PRESETS,
  STUDIO_BG3D_ROOM_WALL_IDS,
  STUDIO_BG3D_ROOM_WALL_LABELS,
  applyStudioBg3dRoomSurfaceKitToSpec,
  buildStudioBg3dRoomParts,
  type StudioBg3dRoomFurnitureKind,
  type StudioBg3dRoomOpening,
  type StudioBg3dRoomSpec,
  type StudioBg3dRoomWallId,
} from "./studio-bg3d-room-builder";

import { cx } from "@/shared/lib/cx";

import type { BgPrimitive } from "../workspace/background-3d-metadata";

export interface StudioBg3dRoomBuilderPanelProps {
  readonly spec: StudioBg3dRoomSpec;
  readonly disabled?: boolean;
  /** raw 스펙을 그대로 전달 — 부모가 clampStudioBg3dRoomSpec으로 정규화해 저장한다. */
  readonly onSpecChange: (next: StudioBg3dRoomSpec) => void;
  readonly onApplyPreset: (presetId: string) => void;
  /**
   * 클릭 이벤트를 넘기지 않고 인자 없이 부른다(부모의 선택 인자가 이벤트로 오염되지 않게). 돌려받은 값으로
   * 추가 직후 안내를 만든다: 더한 도형 목록이면 성공, false 면 실패, 그 밖에는 안내를 만들지 않는다.
   */
  readonly onInsert: () => boolean | readonly BgPrimitive[] | undefined;
  /**
   * 켜면 방을 추가하는 순간 카메라 쪽 벽을 숨김 상태로 만든다(자동 단면). 값을 바꾸는 핸들러
   * (onAutoCutawayChange)를 주지 않으면 토글 자체를 그리지 않는다 — 이 패널을 단면 없이 쓰는 화면용.
   * 부모가 정하는 기본값은 꺼짐이다(예전 "방 추가"와 같은 동작).
   */
  readonly autoCutaway?: boolean;
  readonly onAutoCutawayChange?: (next: boolean) => void;
  /** "숨긴 벽 되돌리기": 이 id 의 도형을 다시 보이게 한다. 주지 않으면 버튼을 그리지 않는다. */
  readonly onShowParts?: ((ids: readonly string[]) => void) | undefined;
}

type RoomPanelNotice =
  | { readonly kind: "failed" }
  | {
      readonly kind: "built";
      readonly objectCount: number;
      readonly hiddenWalls: StudioBg3dHiddenWallSummary;
      readonly wallsRestored: boolean;
    };

const NUMBER_INPUT =
  "min-h-11 w-full min-w-0 rounded-md border border-line bg-card px-2 py-2 text-right text-xs tabular-nums text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";
const SELECT_INPUT =
  "min-h-11 w-full min-w-0 rounded-md border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

function updateOpening(
  spec: StudioBg3dRoomSpec,
  index: number,
  patch: Partial<StudioBg3dRoomOpening>,
): StudioBg3dRoomSpec {
  return {
    ...spec,
    openings: spec.openings.map((opening, i) => (i === index ? { ...opening, ...patch } : opening)),
  };
}

export function StudioBg3dRoomBuilderPanel({
  spec,
  disabled = false,
  onSpecChange,
  onApplyPreset,
  onInsert,
  autoCutaway = false,
  onAutoCutawayChange,
  onShowParts,
}: StudioBg3dRoomBuilderPanelProps) {
  const t = useT();
  const limits = STUDIO_BG3D_ROOM_LIMITS;
  const partCount = buildStudioBg3dRoomParts(spec).length;
  const [notice, setNotice] = useState<RoomPanelNotice | null>(null);

  const insert = () => {
    const added = onInsert();
    if (added === false) {
      setNotice({ kind: "failed" });
    } else if (typeof added === "object") {
      setNotice({
        kind: "built",
        objectCount: added.length,
        hiddenWalls: summarizeStudioBg3dHiddenWalls(added),
        wallsRestored: false,
      });
    } else {
      setNotice(null);
    }
  };

  const restoreWalls = () => {
    if (notice?.kind !== "built") return;
    onShowParts?.(notice.hiddenWalls.ids);
    setNotice({ ...notice, wallsRestored: true });
  };

  const built = notice?.kind === "built" ? notice : null;
  const message = built
    ? describeStudioBg3dBuildNotice({ ...built, label: "방", anchorX: 0 })
    : notice?.kind === "failed"
      ? STUDIO_BG3D_BUILD_FAILED_NOTICE
      : null;

  const commitNumber = (value: string, apply: (parsed: number) => void) => {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) apply(parsed);
  };

  const customMaterialCount = (spec.floorMaterialId ? 1 : 0) + (spec.wallMaterialId ? 1 : 0);

  return (
    <div className="[word-break:keep-all]">
      <p className="mb-2.5 text-xs leading-relaxed text-fg-3">
        바닥과 벽 4면, 문·창(모양·열림), 천장·몰딩, 가구를 수치로 조정해 방 한 칸을 만들어요. 기본 배경 세트와 달리
        추가하기 전에 크기와 배치를 자유롭게 바꿀 수 있어요.
      </p>

      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="방 프리셋">
        {STUDIO_BG3D_ROOM_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            title={preset.description}
            disabled={disabled}
            className="min-h-11 rounded-full border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            onClick={() => onApplyPreset(preset.id)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-line bg-card/70 px-3 py-2">
        <TemplateRangeControl
          id="bg3d-room-width"
          label="가로 폭"
          min={limits.minWidth}
          max={limits.maxWidth}
          step={0.5}
          value={spec.width}
          valueText={`${spec.width}m`}
          disabled={disabled}
          onChange={(width) => onSpecChange({ ...spec, width })}
        />
        <TemplateRangeControl
          id="bg3d-room-depth"
          label="세로 깊이"
          min={limits.minDepth}
          max={limits.maxDepth}
          step={0.5}
          value={spec.depth}
          valueText={`${spec.depth}m`}
          disabled={disabled}
          onChange={(depth) => onSpecChange({ ...spec, depth })}
        />
        <TemplateRangeControl
          id="bg3d-room-wall-height"
          label="벽 높이"
          min={limits.minWallHeight}
          max={limits.maxWallHeight}
          step={0.1}
          value={spec.wallHeight}
          valueText={`${spec.wallHeight}m`}
          disabled={disabled}
          onChange={(wallHeight) => onSpecChange({ ...spec, wallHeight })}
        />
        <TemplateRangeControl
          id="bg3d-room-wall-thickness"
          label="벽 두께"
          min={limits.minWallThickness}
          max={limits.maxWallThickness}
          step={0.01}
          value={spec.wallThickness}
          valueText={`${Math.round(spec.wallThickness * 100)}cm`}
          disabled={disabled}
          onChange={(wallThickness) => onSpecChange({ ...spec, wallThickness })}
        />
        <div className="grid grid-cols-2 gap-2 pt-2">
          <label className="flex min-h-11 items-center justify-between gap-2 text-xs font-semibold text-fg-2">
            바닥색
            <input
              type="color"
              aria-label="방 바닥색"
              value={spec.floorColor}
              disabled={disabled}
              onChange={(event) => onSpecChange({ ...spec, floorColor: event.target.value })}
              className="size-11 cursor-pointer rounded-md border border-line bg-transparent p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            />
          </label>
          <label className="flex min-h-11 items-center justify-between gap-2 text-xs font-semibold text-fg-2">
            벽색
            <input
              type="color"
              aria-label="방 벽색"
              value={spec.wallColor}
              disabled={disabled}
              onChange={(event) => onSpecChange({ ...spec, wallColor: event.target.value })}
              className="size-11 cursor-pointer rounded-md border border-line bg-transparent p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            />
          </label>
        </div>

        {/* 6종 건축 표면 재질 키트 & 82종 CC0 바닥·벽 재질 선택 */}
        <div
          data-testid="bg3d-room-surface-kit-bar"
          className="mt-2.5 space-y-2 border-t border-line/70 pt-2.5"
        >
          <p className="text-xs font-semibold text-fg-3">
            공간 표면 재질 추천
          </p>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="방 표면 재질 키트">
            {STUDIO_BG3D_SURFACE_MATERIAL_ROOM_KITS.map((kit) => {
              const resolved = resolveStudioBg3dSurfaceMaterialRoomKit(kit.id);
              if (!resolved) return null;
              const isActive =
                spec.floorMaterialId === resolved.floor.id &&
                spec.wallMaterialId === resolved.wall.id;
              return (
                <button
                  key={kit.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={isActive}
                  data-testid={`bg3d-room-surface-kit-${kit.id}`}
                  title={kit.descriptionKo}
                  onClick={() => onSpecChange(applyStudioBg3dRoomSurfaceKitToSpec(spec, kit.id))}
                  className={cx(
                    "flex min-h-11 items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-45",
                    isActive
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span className="truncate">{kit.labelKo}</span>
                  <span className="flex shrink-0 items-center gap-0.5" aria-hidden>
                    <span
                      className="size-2.5 rounded-full border border-line/60"
                      style={{ backgroundColor: resolved.floor.tintHex }}
                    />
                    <span
                      className="size-2.5 rounded-full border border-line/60"
                      style={{ backgroundColor: resolved.wall.tintHex }}
                    />
                  </span>
                </button>
              );
            })}
          </div>
          <details className="border-t border-line/70 pt-1">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-md text-xs font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent">
              <span>바닥 · 벽 세부 재질 (82종)</span>
              <span
                className={cx(
                  "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                  customMaterialCount > 0 ? "bg-accent-soft text-accent" : "bg-raised text-fg-3",
                )}
              >
                {customMaterialCount > 0 ? `${customMaterialCount}개 선택됨` : "단색 기본"}
              </span>
            </summary>
            <div className="mt-2 grid grid-cols-2 gap-2 pb-1">
              <label className="min-w-0 text-xs font-semibold text-fg-3">
                바닥 재질
                <select
                  aria-label="방 바닥 재질"
                  data-testid="bg3d-room-floor-material-select"
                  className={cx(SELECT_INPUT, "mt-1")}
                  disabled={disabled}
                  value={spec.floorMaterialId ?? ""}
                  onChange={(event) => {
                    const id = event.target.value;
                    if (!id) {
                      const { floorMaterialId: _removed, ...rest } = spec;
                      onSpecChange(rest);
                      return;
                    }
                    const mat = findStudioBg3dCc0SurfaceMaterial(id);
                    onSpecChange({
                      ...spec,
                      floorMaterialId: id,
                      ...(mat ? { floorColor: mat.tintHex } : {}),
                    });
                  }}
                >
                  <option value="">(단색 기본)</option>
                  {STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG.map((mat) => (
                    <option key={mat.id} value={mat.id}>
                      {mat.labelKo}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 text-xs font-semibold text-fg-3">
                벽면 재질
                <select
                  aria-label="방 벽면 재질"
                  data-testid="bg3d-room-wall-material-select"
                  className={cx(SELECT_INPUT, "mt-1")}
                  disabled={disabled}
                  value={spec.wallMaterialId ?? ""}
                  onChange={(event) => {
                    const id = event.target.value;
                    if (!id) {
                      const { wallMaterialId: _removed, ...rest } = spec;
                      onSpecChange(rest);
                      return;
                    }
                    const mat = findStudioBg3dCc0SurfaceMaterial(id);
                    onSpecChange({
                      ...spec,
                      wallMaterialId: id,
                      ...(mat ? { wallColor: mat.tintHex } : {}),
                    });
                  }}
                >
                  <option value="">(단색 기본)</option>
                  {STUDIO_BG3D_CC0_SURFACE_MATERIAL_CATALOG.map((mat) => (
                    <option key={mat.id} value={mat.id}>
                      {mat.labelKo}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </details>
        </div>
      </div>

      <StudioBg3dRoomFinishControls spec={spec} disabled={disabled} onSpecChange={onSpecChange} />

      <div className="mt-3 rounded-xl border border-line bg-card/70 px-3 py-2.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h4 className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <DoorOpen size={13} className="text-accent" aria-hidden />
            문 · 창 오프닝
          </h4>
          <span className="flex gap-1.5">
            <button
              type="button"
              disabled={disabled || spec.openings.length >= limits.maxOpenings}
              className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
              onClick={() => onSpecChange({
                ...spec,
                openings: [
                  ...spec.openings,
                  // 새 문·창은 빈 구멍 대신 틀과 짝이 있는 모양으로 시작한다(모양 목록에서 바꿀 수 있다).
                  { wall: "south", type: "door", centerOffset: 0, width: 0.95, height: 2.05, sillHeight: 0, style: "hinged-door" },
                ],
              })}
            >
              <Plus size={12} aria-hidden />문
            </button>
            <button
              type="button"
              disabled={disabled || spec.openings.length >= limits.maxOpenings}
              className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
              onClick={() => onSpecChange({
                ...spec,
                openings: [
                  ...spec.openings,
                  { wall: "east", type: "window", centerOffset: 0, width: 1.5, height: 1.1, sillHeight: 0.9, style: "window-sliding" },
                ],
              })}
            >
              <Plus size={12} aria-hidden />창
            </button>
          </span>
        </div>
        {spec.openings.length === 0 ? (
          <p className="py-1 text-xs leading-relaxed text-fg-3">
            {t("studio.bg3dPanelStatus.roomBuilder.openingsEmpty", "아직 오프닝이 없어요. 문·창을 추가하면 벽이 자동으로 갈라져요.")}
          </p>
        ) : (
          <ul className="divide-y divide-line/70">
            {spec.openings.map((opening, index) => (
              <li
                key={index}
                className="py-2.5 first:pt-1 last:pb-0"
              >
                <div className="mb-1.5 flex items-center gap-1.5">
                  <span
                    className={cx(
                      "shrink-0 rounded-full px-1.5 py-0.5 text-xs font-bold",
                      opening.type === "door" ? "bg-accent-soft text-accent" : "bg-raised text-fg-2",
                    )}
                  >
                    {opening.type === "door" ? "문" : "창"}
                  </span>
                  <select
                    aria-label={`오프닝 ${index + 1} 벽 선택`}
                    className={SELECT_INPUT}
                    value={opening.wall}
                    disabled={disabled}
                    onChange={(event) => onSpecChange(
                      updateOpening(spec, index, { wall: event.target.value as StudioBg3dRoomWallId }),
                    )}
                  >
                    {STUDIO_BG3D_ROOM_WALL_IDS.map((wall) => (
                      <option key={wall} value={wall}>{STUDIO_BG3D_ROOM_WALL_LABELS[wall]}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`오프닝 ${index + 1} 삭제`}
                    disabled={disabled}
                    className="grid size-11 shrink-0 place-items-center rounded-md border border-line text-fg-3 hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                    onClick={() => onSpecChange({
                      ...spec,
                      openings: spec.openings.filter((_, i) => i !== index),
                    })}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
                <div className={cx("grid gap-1.5", opening.type === "window" ? "grid-cols-4" : "grid-cols-3")}>
                  <label className="min-w-0 text-xs font-semibold text-fg-3">
                    위치
                    <input
                      type="number"
                      aria-label={`오프닝 ${index + 1} 위치 오프셋(m)`}
                      step={0.1}
                      value={opening.centerOffset}
                      disabled={disabled}
                      className={NUMBER_INPUT}
                      onChange={(event) => commitNumber(event.target.value, (centerOffset) =>
                        onSpecChange(updateOpening(spec, index, { centerOffset })))}
                    />
                  </label>
                  <label className="min-w-0 text-xs font-semibold text-fg-3">
                    폭
                    <input
                      type="number"
                      aria-label={`오프닝 ${index + 1} 폭(m)`}
                      step={0.1}
                      min={0.3}
                      value={opening.width}
                      disabled={disabled}
                      className={NUMBER_INPUT}
                      onChange={(event) => commitNumber(event.target.value, (width) =>
                        onSpecChange(updateOpening(spec, index, { width })))}
                    />
                  </label>
                  <label className="min-w-0 text-xs font-semibold text-fg-3">
                    높이
                    <input
                      type="number"
                      aria-label={`오프닝 ${index + 1} 높이(m)`}
                      step={0.1}
                      min={0.2}
                      value={opening.height}
                      disabled={disabled}
                      className={NUMBER_INPUT}
                      onChange={(event) => commitNumber(event.target.value, (height) =>
                        onSpecChange(updateOpening(spec, index, { height })))}
                    />
                  </label>
                  {opening.type === "window" ? (
                    <label className="min-w-0 text-xs font-semibold text-fg-3">
                      창턱
                      <input
                        type="number"
                        aria-label={`오프닝 ${index + 1} 창턱 높이(m)`}
                        step={0.1}
                        min={0.1}
                        value={opening.sillHeight}
                        disabled={disabled}
                        className={NUMBER_INPUT}
                        onChange={(event) => commitNumber(event.target.value, (sillHeight) =>
                          onSpecChange(updateOpening(spec, index, { sillHeight })))}
                      />
                    </label>
                  ) : null}
                </div>
                <StudioBg3dRoomOpeningStyleControls
                  index={index + 1}
                  opening={opening}
                  disabled={disabled}
                  onChange={(patch) => onSpecChange(updateOpening(spec, index, patch))}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      <details className="mt-3 rounded-xl border border-line bg-card/70 px-3 py-1.5">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-md text-xs font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent">
          <span className="flex items-center gap-1.5">
            <Home size={13} className="text-accent" aria-hidden />
            가구 · 구조물
          </span>
          <span
            className={cx(
              "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
              spec.furniture.length > 0 ? "bg-accent-soft text-accent" : "bg-raised text-fg-3",
            )}
          >
            {spec.furniture.length}개
          </span>
        </summary>
        <div className="border-t border-line/70 pb-1.5 pt-2">
          <div className="mb-2 flex justify-end">
            <select
              aria-label="가구 추가"
              className={cx(SELECT_INPUT, "w-auto")}
              value=""
              disabled={disabled || spec.furniture.length >= limits.maxFurniture}
              onChange={(event) => {
                const kind = event.target.value as StudioBg3dRoomFurnitureKind | "";
                if (!kind) return;
                onSpecChange({
                  ...spec,
                  furniture: [...spec.furniture, { kind, x: 0, z: 0, yawDeg: 0 }],
                });
              }}
            >
              <option value="">+ 추가…</option>
              {STUDIO_BG3D_ROOM_FURNITURE_KINDS.map((kind) => (
                <option key={kind} value={kind}>{STUDIO_BG3D_ROOM_FURNITURE_LABELS[kind]}</option>
              ))}
            </select>
          </div>
          {spec.furniture.length === 0 ? (
            <p className="py-1 text-xs leading-relaxed text-fg-3">
              테이블, 의자, 침대, 책장, 기둥, 계단을 방 좌표(m)로 배치할 수 있어요.
            </p>
          ) : (
            <ul className="divide-y divide-line/70">
              {spec.furniture.map((item, index) => (
                <li key={index} className="grid grid-cols-[minmax(0,1.2fr)_repeat(3,minmax(0,1fr))_auto] items-end gap-1.5 py-2.5 first:pt-1 last:pb-0">
                  <span className="truncate text-xs font-bold text-fg">
                    {STUDIO_BG3D_ROOM_FURNITURE_LABELS[item.kind]}
                  </span>
                  <label className="min-w-0 text-xs font-semibold text-fg-3">
                    X
                    <input
                      type="number"
                      aria-label={`${STUDIO_BG3D_ROOM_FURNITURE_LABELS[item.kind]} ${index + 1} X 좌표(m)`}
                      step={0.1}
                      value={item.x}
                      disabled={disabled}
                      className={NUMBER_INPUT}
                      onChange={(event) => commitNumber(event.target.value, (x) => onSpecChange({
                        ...spec,
                        furniture: spec.furniture.map((entry, i) => (i === index ? { ...entry, x } : entry)),
                      }))}
                    />
                  </label>
                  <label className="min-w-0 text-xs font-semibold text-fg-3">
                    Z
                    <input
                      type="number"
                      aria-label={`${STUDIO_BG3D_ROOM_FURNITURE_LABELS[item.kind]} ${index + 1} Z 좌표(m)`}
                      step={0.1}
                      value={item.z}
                      disabled={disabled}
                      className={NUMBER_INPUT}
                      onChange={(event) => commitNumber(event.target.value, (z) => onSpecChange({
                        ...spec,
                        furniture: spec.furniture.map((entry, i) => (i === index ? { ...entry, z } : entry)),
                      }))}
                    />
                  </label>
                  <label className="min-w-0 text-xs font-semibold text-fg-3">
                    방향
                    <select
                      aria-label={`${STUDIO_BG3D_ROOM_FURNITURE_LABELS[item.kind]} ${index + 1} 방향`}
                      className={SELECT_INPUT}
                      value={String(item.yawDeg)}
                      disabled={disabled}
                      onChange={(event) => {
                        const yawDeg = Number(event.target.value);
                        onSpecChange({
                          ...spec,
                          furniture: spec.furniture.map((entry, i) => (i === index ? { ...entry, yawDeg } : entry)),
                        });
                      }}
                    >
                      {[0, 90, 180, 270].map((deg) => (
                        <option key={deg} value={String(deg)}>{deg}°</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    aria-label={`${STUDIO_BG3D_ROOM_FURNITURE_LABELS[item.kind]} ${index + 1} 삭제`}
                    disabled={disabled}
                    className="grid size-11 shrink-0 place-items-center rounded-md border border-line text-fg-3 hover:bg-accent-soft hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
                    onClick={() => onSpecChange({
                      ...spec,
                      furniture: spec.furniture.filter((_, i) => i !== index),
                    })}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {onAutoCutawayChange ? (
        <div className="mt-3 rounded-xl border border-line bg-card/70 px-3">
          <TemplateToggleRow
            checked={autoCutaway}
            label={STUDIO_BG3D_AUTO_CUTAWAY_LABEL}
            disabled={disabled}
            onChange={onAutoCutawayChange}
          />
          <p className="pb-2 text-xs leading-relaxed text-fg-3">{STUDIO_BG3D_ROOM_PANEL_CUTAWAY_HELP}</p>
        </div>
      ) : null}

      <button
        type="button"
        disabled={disabled}
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent px-3 text-xs font-bold tabular-nums text-on-accent transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
        onClick={insert}
      >
        <Plus size={14} aria-hidden />
        방 추가 · 오브젝트 {partCount}개
      </button>
      <StudioBg3dBuildNotice
        message={message}
        disabled={disabled}
        onRestoreWalls={built && built.hiddenWalls.ids.length > 0 && !built.wallsRestored && onShowParts ? restoreWalls : undefined}
      />
      <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
        추가된 방은 일반 도형으로 저장되어 각 벽·가구를 따로 선택해 다듬을 수 있고, Ctrl+Z 한 번에
        방 전체가 되돌아가요.
      </p>
    </div>
  );
}
