import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { Droplets, Eraser, LockKeyhole, Paintbrush, Power, Waves } from "lucide-react";

import { STUDIO_WASH_INK_PRODUCT_LABEL_KO } from "./brush/studio-brush-behavior-ui";
import {
  livingInkMaterialPatchForPaper,
  matchPaperKindFromLivingInkMaterial,
  STUDIO_PAPER_SURFACE_CATALOG,
} from "./brush/studio-paper-surface-catalog";
import { DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS } from "./brush/living-ink-gpu-protocol";
import { STUDIO_FOCUS_RING } from "./studio-panel-ui";
import { studioToolHintFromLabel } from "./studio-tool-hints";
import { StudioToolHintTarget } from "./inspector/StudioToolHint";

import type { StudioLivingInkMaterialControls } from "./brush/living-ink-gpu-protocol";
import type {
  StudioLivingInkStrokeMode,
  StudioLivingInkStudioState,
} from "./brush/living-ink-studio-coordinator";

import { cn } from "@/shared/lib/utils";

const WASH = STUDIO_WASH_INK_PRODUCT_LABEL_KO;

export interface StudioLivingInkControlsProps {
  readonly supported: boolean;
  readonly physicalModeEnabled: boolean;
  readonly onPhysicalModeEnabledChange: (enabled: boolean) => void;
  readonly state: StudioLivingInkStudioState;
  readonly mode: StudioLivingInkStrokeMode;
  readonly onModeChange: (mode: StudioLivingInkStrokeMode) => void;
  readonly scope: "all" | "selection";
  readonly onScopeChange: (scope: "all" | "selection") => void;
  readonly selectionAvailable: boolean;
  readonly busy: boolean;
  readonly fixAvailable: boolean;
  readonly fixUnavailableReason?: string;
  readonly onFix: () => void;
  readonly onClear: () => void;
  readonly material: StudioLivingInkMaterialControls;
  readonly materialLocked: boolean;
  readonly materialLockedReason?: string;
  readonly onMaterialChange: (patch: Partial<StudioLivingInkMaterialControls>) => void;
}

const buttonClass = cn(
  "grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

function stateLabel(state: StudioLivingInkStudioState): string {
  if (state === "ready") return "번짐 준비됨";
  if (state === "loading") return r3c07StatusText("studio.panelStatus.r3c07.livingInk.restoring", "번짐 상태 복원 중");
  if (state === "failed") return r3c07StatusText("studio.panelStatus.r3c07.livingInk.restoreFailed", "번짐 복원 실패 · 일반 수채로 안전 전환");
  return r3c07StatusText("studio.panelStatus.r3c07.livingInk.safeFallback", "이 기기에서는 일반 수채로 안전 전환");
}

export function StudioLivingInkControls({
  supported,
  physicalModeEnabled,
  onPhysicalModeEnabledChange,
  state,
  mode,
  onModeChange,
  scope,
  onScopeChange,
  selectionAvailable,
  busy,
  fixAvailable,
  fixUnavailableReason = "정착층을 저장했다가 다시 열어도 똑같이 나오는지 검증이 끝날 때까지 꺼 둬요.",
  onFix,
  onClear,
  material,
  materialLocked,
  materialLockedReason = "이미 그려 둔 번짐 레이어의 재질을 바꾸면 예전 획 결과도 달라져요. 레이어를 지운 뒤 새 재질로 시작해 주세요.",
  onMaterialChange,
}: StudioLivingInkControlsProps) {
  if (!supported) return null;
  const ready = state === "ready" && !busy;
  const physicalBrushReady = ready && physicalModeEnabled;
  const selectionScopeDisabled = !selectionAvailable;
  return (
    <div
      data-studio-living-ink-controls="true"
      data-studio-living-ink-state={state}
      data-studio-living-ink-physical-mode={physicalModeEnabled ? "enabled" : "disabled"}
      data-studio-brush-behavior="wash"
      className="flex shrink-0 items-center gap-1 rounded-xl border border-line/70 bg-card/70 px-1 py-0.5"
    >
      <span className="hidden select-none px-1 text-xs font-bold tracking-tight text-fg-3 sm:inline">
        {WASH}
      </span>
      <StudioToolHintTarget
        hint={studioToolHintFromLabel(
          `${WASH} 물리 모드`,
          physicalModeEnabled
            ? "물과 안료 시뮬레이션을 전부 써요. 끄면 획마다 다른 브러시처럼 따로 떨어진 빠른 레이어로 저장돼요."
            : "기본값은 빠른 독립 획이에요. 물과 안료가 이전 획과 계속 섞이는 전용 표면이 필요할 때만 물리 모드를 켜세요.",
          undefined,
          "ink",
        )}
      >
        <button
          type="button"
          data-studio-living-ink-physical-toggle="true"
          disabled={busy}
          aria-pressed={physicalModeEnabled}
          aria-label={`${WASH} 물리 모드`}
          onClick={() => onPhysicalModeEnabledChange(!physicalModeEnabled)}
          className={cn(
            buttonClass,
            physicalModeEnabled
              ? "border-accent/60 bg-accent-soft text-accent"
              : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
            busy && "cursor-not-allowed opacity-45",
          )}
        >
          <Power size={14} aria-hidden />
        </button>
      </StudioToolHintTarget>
      <div
        role="group"
        aria-label={`${WASH} 도구`}
        className="flex items-center rounded-lg bg-canvas/70 p-0.5"
      >
        {([
          ["ink", "안료", Paintbrush],
          ["water", "물", Waves],
        ] as const).map(([id, label, Icon]) => (
          <StudioToolHintTarget
            key={id}
            hint={studioToolHintFromLabel(
              `${WASH} · ${label}`,
              id === "ink"
                ? "수채, 수묵 브러시로 안료와 물을 함께 올려요. 펜(애플 펜슬)이 곧 안료이고, 배럴 버튼을 누르는 동안만 물로 바뀌어요. 필압과 속도가 번짐에 반영돼요."
                : "이미 올린 안료에 물과 흐름만 더해 다시 번지게 해요. 펜을 한 번 쓴 뒤 손가락으로 그리면 이 물 브러시로 자동 전환돼요. 마른 픽셀을 흐리게 지우는 지우개와는 달라요.",
              undefined,
              "ink",
            )}
          >
            <button
              type="button"
              disabled={!physicalBrushReady}
              aria-pressed={mode === id}
              aria-label={`${WASH} ${label}`}
              onClick={() => onModeChange(id)}
              className={cn(
                buttonClass,
                mode === id
                  ? "border-accent/60 bg-accent-soft text-accent"
                  : "border-transparent text-fg-3 hover:bg-raised hover:text-fg",
                !physicalBrushReady && "cursor-not-allowed opacity-45",
              )}
            >
              <Icon size={15} aria-hidden />
            </button>
          </StudioToolHintTarget>
        ))}
      </div>

      <StudioToolHintTarget
        hint={studioToolHintFromLabel(
          `${WASH} 처리 범위`,
          selectionAvailable
            ? "번짐 레이어 전체나 지금 고른 픽셀만 정착하거나 지울 대상으로 고정해요. 실행하는 순간 선택 마스크가 복사돼요."
            : "지금 번짐 레이어에 고른 픽셀이 없어서 전체 범위만 쓸 수 있어요.",
        )}
      >
        <label className="sr-only" htmlFor="studio-living-ink-scope">{WASH} 처리 범위</label>
        <select
          id="studio-living-ink-scope"
          aria-label={`${WASH} 처리 범위`}
          value={selectionScopeDisabled ? "all" : scope}
          disabled={!ready}
          onChange={(event) => onScopeChange(event.target.value === "selection" ? "selection" : "all")}
          className={cn(
            "min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-bold text-fg transition-colors duration-150 motion-reduce:transition-none",
            STUDIO_FOCUS_RING,
          )}
        >
          <option value="all">전체</option>
          <option value="selection" disabled={selectionScopeDisabled}>선택</option>
        </select>
      </StudioToolHintTarget>

      <StudioToolHintTarget
        disabled={!ready || !fixAvailable}
        unavailableReason={!fixAvailable ? fixUnavailableReason : undefined}
        hint={studioToolHintFromLabel(
          `${WASH} 정착`,
          "아직 움직이는 안료를 종이에 고정해서, 나중에 물 도구로 다시 움직이지 않게 해요.",
          undefined,
          "layer-lock",
          "lock",
        )}
      >
        <button
          type="button"
          data-studio-living-ink-fix="true"
          disabled={!ready || !fixAvailable}
          aria-label={`${WASH} 정착`}
          onClick={onFix}
          className={cn(
            buttonClass,
            "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40",
          )}
        >
          <LockKeyhole size={14} aria-hidden />
        </button>
      </StudioToolHintTarget>

      <StudioToolHintTarget
        disabled={!ready}
        hint={studioToolHintFromLabel(
          `${WASH} 지우기`,
          scope === "selection"
            ? "선택 마스크 영역의 물, 움직이는 안료, 정착한 안료를 지워요. 실행 취소는 한 단계예요."
            : "지금 번짐 레이어 전체를 지워요. 확인한 뒤에 실행되고, 실행 취소는 한 단계예요.",
          undefined,
          "erase",
        )}
      >
        <button
          type="button"
          data-studio-living-ink-clear="true"
          disabled={!ready}
          aria-label={`${WASH} 지우기`}
          onClick={onClear}
          className={cn(
            buttonClass,
            "border-line bg-card text-fg-3 hover:border-danger/55 hover:bg-danger/10 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40",
          )}
        >
          <Eraser size={14} aria-hidden />
        </button>
      </StudioToolHintTarget>

      <details className="group relative">
        <summary
          aria-label={`${WASH} 재질 설정`}
          className={cn(
            "grid min-h-11 min-w-11 cursor-pointer list-none place-items-center rounded-lg border border-line bg-card text-fg-3 hover:bg-raised hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
            STUDIO_FOCUS_RING,
          )}
        >
          <Droplets size={14} aria-hidden />
        </summary>
        <div className="absolute bottom-[calc(100%+0.55rem)] right-0 z-[80] max-h-[65dvh] w-[min(21rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-line bg-panel/98 p-3 shadow-2xl backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between gap-2">
            <strong className="text-xs text-fg">물·종이 재질</strong>
            <span role="status" className="text-xs text-fg-3">{stateLabel(state)}</span>
          </div>
          {materialLocked ? (
            <p className="mb-2 rounded-lg border border-warn/30 bg-warn/10 px-2 py-1.5 text-xs leading-relaxed text-fg">
              {materialLockedReason}
            </p>
          ) : null}

          <div className="mb-2.5">
            <span className="mb-1 block text-xs font-bold text-fg-2">종이 질감</span>
            <p className="mb-1 text-xs leading-snug text-fg-3">
              문서 종이와 같은 카탈로그예요. 수채 중목, 한지, 목탄지 같은 종이가 실제 결 높이에 맞춰져요.
            </p>
            <div className="grid grid-cols-3 gap-1.5">
              {STUDIO_PAPER_SURFACE_CATALOG.map((entry) => {
                const isActive = matchPaperKindFromLivingInkMaterial(material) === entry.id
                  && Math.abs(material.paperFiber - entry.livingInk.paperFiber) < 0.08
                  && Math.abs(material.paperTooth - entry.livingInk.paperTooth) < 0.08;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    disabled={busy || materialLocked}
                    title={entry.description}
                    aria-label={entry.label}
                    aria-pressed={isActive}
                    onClick={() =>
                      onMaterialChange(livingInkMaterialPatchForPaper(entry.id))
                    }
                    className={cn(
                      "min-h-11 rounded-lg border px-1.5 text-xs font-medium [word-break:keep-all] active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
                      STUDIO_FOCUS_RING,
                      isActive
                        ? "border-accent bg-accent/15 text-accent font-bold"
                        : "border-line bg-card text-fg-3 hover:bg-raised hover:text-fg",
                    )}
                  >
                    {entry.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {([
            ["flow", "안료 흐름", "물이 안료를 실어 나르는 힘이에요"],
            ["bleed", "번짐", "물감이 바깥으로 부드럽게 퍼지는 범위예요"],
            ["dryRate", "건조 속도", "물기가 마르고 움직임이 멈추는 빠르기예요"],
            ["chromaticSeparation", "색상 분리", "혼합 색에서 안료 입자가 색별로 갈라지는 효과예요"],
            ["brushPigmentLoad", "브러시 안료", "한 번에 붓에 묻어 나오는 물감 양이에요"],
            ["capillaryCreep", "종이 결 스며듦", "종이 결을 따라 물이 천천히 스며드는 정도예요"],
            ["vorticity", "물결 퍼짐", "물 안에서 물감이 자연스럽게 일렁이는 효과예요"],
            ["dryingEdgeDeposition", "테두리 응집", "마른 가장자리에 물감 띠가 진하게 남아요"],
            ["edgeDarkening", "가장자리 암화", "번진 경계선이 조금 더 진하게 강조돼요"],
            ["wetSheen", "젖은 광택", "마르기 전 촉촉한 물기 윤기를 표시해요"],
            ["beerLambertDensity", "물감 겹침 진하기", "덧칠할수록 색이 깊고 짙게 쌓이는 정도예요"],
            ["paperFiber", "종이 섬유", "종이 실오라기 결이 드러나는 정도예요"],
            ["paperTooth", "종이 결 거칠기", "종이 표면의 오돌토돌한 거칠기예요"],
            ["granulation", "과립", "물감 알갱이가 골짜기에 가라앉아 보이는 질감이에요"],
          ] as const).map(([key, label, hint]) => (
            <label key={key} title={hint} className="mb-1 flex min-h-11 items-center gap-2 text-xs text-fg-2 [word-break:keep-all]">
              <span className="w-[5.2rem] shrink-0">{label}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={material[key]}
                disabled={busy || materialLocked}
                onChange={(event) => onMaterialChange({ [key]: Number(event.target.value) })}
                className="studio-range min-h-11 min-w-0 flex-1"
                aria-label={`${WASH} ${label}`}
              />
              <span className="w-8 shrink-0 tabular-nums text-right text-fg-3">{Math.round(material[key] * 100)}</span>
            </label>
          ))}
          <button
            type="button"
            className={cn(
              "mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg-2 hover:bg-raised hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
              STUDIO_FOCUS_RING,
            )}
            onClick={() => onMaterialChange(DEFAULT_STUDIO_LIVING_INK_MATERIAL_CONTROLS)}
            disabled={busy || materialLocked}
          >
            재질 기본값 복원
          </button>
        </div>
      </details>
    </div>
  );
}
