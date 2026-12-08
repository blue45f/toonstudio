/**
 * 다중 캐릭터 스튜디오 점진적 공개(`<details>`) 서랍:
 * 1) 캐릭터 편성(1~4인) · 어깨/팔다리 비율 · 3D 소품 스냅 슬롯
 * 2) 바람 각도/감쇠 · 스프링 체인 선택 · 크로키 연습 타이머 · SpringBone 내보내기 미리보기
 */

import { Box, Pause, Play, Plus, RotateCcw, ShieldCheck, Timer, Trash2 } from "lucide-react";
import type { ReactElement } from "react";

import {
  CROQUIS_TIMER_PRESETS,
  MAX_STAGE_ACTORS,
  MIN_STAGE_ACTORS,
  STAGE_PROP_CATALOG,
  type MultiActorStageState,
  type PropSnapSlot,
  type SpringChainKind,
  type SpringSimulationResult,
  type StageActor,
} from "./multi-actor-physics-compositor";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const SNAP_SLOT_OPTIONS: readonly { readonly id: PropSnapSlot; readonly ko: string; readonly en: string }[] = [
  { id: "floorSnap", ko: "바닥 밀착 (floorSnap)", en: "Floor snap (floorSnap)" },
  { id: "deskSurface", ko: "테이블 상판 (deskSurface)", en: "Desk surface (deskSurface)" },
  { id: "leftHand", ko: "왼손 파지 (leftHand)", en: "Left hand (leftHand)" },
  { id: "rightHand", ko: "오른손 파지 (rightHand)", en: "Right hand (rightHand)" },
];

const SPRING_CHAIN_OPTIONS: readonly { readonly kind: SpringChainKind; readonly ko: string; readonly en: string }[] = [
  { kind: "hair", ko: "머리카락", en: "Hair" },
  { kind: "cape", ko: "망토·코트", en: "Cape" },
  { kind: "skirt", ko: "스커트", en: "Skirt" },
];

function formatCroquisClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export interface MultiActorPhysicsDisclosureDrawersProps {
  readonly isKo: boolean;
  readonly stage: MultiActorStageState;
  readonly selectedActor: StageActor | undefined;
  readonly springPhysics: SpringSimulationResult;
  readonly selectedPropCatalogId: string;
  readonly selectedSnapSlot: PropSnapSlot;
  readonly windAngleDeg: number;
  readonly damping: number;
  readonly enabledChains: readonly SpringChainKind[];
  readonly croquisPresetId: "30s" | "60s" | "120s";
  readonly croquisRemainingSec: number;
  readonly croquisRunning: boolean;
  readonly onAddActor: () => void;
  readonly onRemoveSelectedActor: () => void;
  readonly onResolveCollisions: () => void;
  readonly onChangeShoulderRatio: (ratio: number) => void;
  readonly onChangeLimbRatio: (ratio: number) => void;
  readonly onSelectPropCatalogId: (catalogId: string) => void;
  readonly onSelectSnapSlot: (slot: PropSnapSlot) => void;
  readonly onAttachProp: () => void;
  readonly onRemoveProp: (propId: string) => void;
  readonly onChangeWindAngle: (deg: number) => void;
  readonly onChangeDamping: (damping: number) => void;
  readonly onToggleChain: (kind: SpringChainKind) => void;
  readonly onSelectCroquisPreset: (id: "30s" | "60s" | "120s") => void;
  readonly onToggleCroquisRunning: () => void;
  readonly onResetCroquis: () => void;
}

export function MultiActorPhysicsDisclosureDrawers(
  props: MultiActorPhysicsDisclosureDrawersProps,
): ReactElement {
  const { isKo, stage, selectedActor, springPhysics } = props;
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const activeCroquis =
    CROQUIS_TIMER_PRESETS.find((preset) => preset.id === props.croquisPresetId) ?? CROQUIS_TIMER_PRESETS[1];

  return (
    <div className="flex flex-col gap-2.5">
      <details data-testid="multi-actor-cast-props-details" className="rounded-xl border border-line bg-panel">
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-2">
            <Box size={14} aria-hidden />
            <span>{pickLang("캐릭터 편성(1~4인) · 3D 소품 스냅 슬롯", "Cast (1–4 Actors) & 3D Prop Snap Slots")}</span>
          </span>
          <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2">
            {pickLang(
              `${stage.actors.length}/${MAX_STAGE_ACTORS}인 · 소품 ${stage.props.length}개`,
              `${stage.actors.length}/${MAX_STAGE_ACTORS} actors · ${stage.props.length} props`,
            )}
          </span>
        </summary>

        <div className="grid grid-cols-1 gap-3 border-t border-line p-3 md:grid-cols-2">
          <div className="atelier-surface-card flex flex-col gap-2 rounded-lg border border-line bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="add-stage-actor-btn"
                disabled={stage.actors.length >= MAX_STAGE_ACTORS}
                onClick={props.onAddActor}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-semibold text-accent disabled:cursor-not-allowed disabled:opacity-50 ${MOTION_PRESS}`}
              >
                <Plus size={14} aria-hidden />
                <span>{pickLang("캐릭터 추가", "Add Actor")}</span>
              </button>
              <button
                type="button"
                data-testid="remove-stage-actor-btn"
                disabled={stage.actors.length <= MIN_STAGE_ACTORS || !selectedActor}
                onClick={props.onRemoveSelectedActor}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-50 ${MOTION_PRESS}`}
              >
                <Trash2 size={14} aria-hidden />
                <span>{pickLang("선택 캐릭터 제거", "Remove Selected")}</span>
              </button>
              <button
                type="button"
                data-testid="resolve-stage-collisions-btn"
                onClick={props.onResolveCollisions}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 hover:text-fg ${MOTION_PRESS}`}
              >
                <ShieldCheck size={14} aria-hidden />
                <span>{pickLang("충돌 재정렬", "Resolve Collisions")}</span>
              </button>
            </div>

            {selectedActor ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex flex-col gap-1 text-xs text-fg-2">
                  <div className="flex justify-between">
                    <label htmlFor="multi-actor-shoulder-ratio">{pickLang("어깨 비율", "Shoulder Ratio")}</label>
                    <strong className="font-mono tabular-nums text-fg">{`${selectedActor.proportion.shoulderRatio.toFixed(2)}×`}</strong>
                  </div>
                  <input
                    id="multi-actor-shoulder-ratio"
                    type="range"
                    data-testid="actor-shoulder-slider"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={selectedActor.proportion.shoulderRatio}
                    onChange={(event) => props.onChangeShoulderRatio(Number(event.target.value))}
                    className="min-h-11 w-full accent-[var(--ui-palette-accent)]"
                  />
                </div>

                <div className="flex flex-col gap-1 text-xs text-fg-2">
                  <div className="flex justify-between">
                    <label htmlFor="multi-actor-limb-ratio">{pickLang("팔다리 비율", "Limb Ratio")}</label>
                    <strong className="font-mono tabular-nums text-fg">{`${selectedActor.proportion.limbRatio.toFixed(2)}×`}</strong>
                  </div>
                  <input
                    id="multi-actor-limb-ratio"
                    type="range"
                    data-testid="actor-limb-slider"
                    min={0.8}
                    max={1.25}
                    step={0.05}
                    value={selectedActor.proportion.limbRatio}
                    onChange={(event) => props.onChangeLimbRatio(Number(event.target.value))}
                    className="min-h-11 w-full accent-[var(--ui-palette-accent)]"
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="atelier-surface-card flex flex-col gap-2 rounded-lg border border-line bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={pickLang("배치할 3D 소품 선택", "Select 3D prop")}
                data-testid="prop-catalog-select"
                value={props.selectedPropCatalogId}
                onChange={(event) => props.onSelectPropCatalogId(event.target.value)}
                className="min-h-11 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
              >
                {STAGE_PROP_CATALOG.map((item) => (
                  <option key={item.catalogId} value={item.catalogId}>
                    {isKo ? item.labelKo : item.labelEn}
                  </option>
                ))}
              </select>

              <select
                aria-label={pickLang("소품 스냅 슬롯 선택", "Select prop snap slot")}
                data-testid="prop-snap-slot-select"
                value={props.selectedSnapSlot}
                onChange={(event) => props.onSelectSnapSlot(event.target.value as PropSnapSlot)}
                className="min-h-11 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
              >
                {SNAP_SLOT_OPTIONS.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {isKo ? slot.ko : slot.en}
                  </option>
                ))}
              </select>

              <button
                type="button"
                data-testid="attach-stage-prop-btn"
                onClick={props.onAttachProp}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-accent px-3 text-xs font-semibold text-on-accent ${MOTION_PRESS}`}
              >
                <Plus size={14} aria-hidden />
                <span>{pickLang("소품 배치", "Attach Prop")}</span>
              </button>
            </div>

            {stage.props.length > 0 ? (
              <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto overscroll-contain">
                {stage.props.map((prop) => (
                  <li
                    key={prop.id}
                    data-testid={`attached-prop-item-${prop.id}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs"
                  >
                    <span className="text-fg">{`${isKo ? prop.labelKo : prop.labelEn} · ${prop.snapSlot}`}</span>
                    <button
                      type="button"
                      aria-label={pickLang(`${prop.labelKo} 제거`, `Remove ${prop.labelEn}`)}
                      onClick={() => props.onRemoveProp(prop.id)}
                      className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-fg-2 hover:text-bad ${MOTION_PRESS}`}
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-fg-3">
                {pickLang("배치된 3D 소품이 없어요. 슬롯을 골라 추가해 보세요.", "No 3D props attached yet.")}
              </p>
            )}
          </div>
        </div>
      </details>

      <details data-testid="multi-actor-physics-croquis-details" className="rounded-xl border border-line bg-panel">
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span className="inline-flex items-center gap-2">
            <Timer size={14} aria-hidden />
            <span>
              {pickLang(
                "물리 세부 · 크로키 연습 타이머 · SpringBone 내보내기",
                "Physics Fine-Tuning, Croquis Timer & SpringBone Export",
              )}
            </span>
          </span>
          <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2">
            {`${props.windAngleDeg}° · ${formatCroquisClock(props.croquisRemainingSec)}`}
          </span>
        </summary>

        <div className="grid grid-cols-1 gap-3 border-t border-line p-3 md:grid-cols-2">
          <div className="atelier-surface-card flex flex-col gap-2 rounded-lg border border-line bg-card p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1 text-xs text-fg-2">
                <div className="flex justify-between">
                  <label htmlFor="multi-actor-wind-angle">{pickLang("바람 각도", "Wind Angle")}</label>
                  <strong className="font-mono tabular-nums text-fg">{`${props.windAngleDeg}°`}</strong>
                </div>
                <input
                  id="multi-actor-wind-angle"
                  type="range"
                  data-testid="spring-wind-angle-slider"
                  min={-180}
                  max={180}
                  step={5}
                  value={props.windAngleDeg}
                  onChange={(event) => props.onChangeWindAngle(Number(event.target.value))}
                  className="min-h-11 w-full accent-[var(--ui-palette-accent)]"
                />
              </div>

              <div className="flex flex-col gap-1 text-xs text-fg-2">
                <div className="flex justify-between">
                  <label
                    htmlFor="multi-actor-damping"
                    title={pickLang("값이 클수록 머리카락·치마 흔들림이 빠르게 가라앉아요", "Higher damping settles hair and skirt motion faster")}
                  >
                    {pickLang("흔들림 진정 (감쇠)", "Damping")}
                  </label>
                  <strong className="font-mono tabular-nums text-fg">{props.damping.toFixed(2)}</strong>
                </div>
                <input
                  id="multi-actor-damping"
                  type="range"
                  data-testid="spring-damping-slider"
                  min={0.05}
                  max={0.95}
                  step={0.05}
                  value={props.damping}
                  onChange={(event) => props.onChangeDamping(Number(event.target.value))}
                  className="min-h-11 w-full accent-[var(--ui-palette-accent)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={pickLang("스프링 체인 선택", "Spring chains")}>
              {SPRING_CHAIN_OPTIONS.map((chainOpt) => {
                const active = props.enabledChains.includes(chainOpt.kind);
                return (
                  <button
                    key={chainOpt.kind}
                    type="button"
                    data-testid={`spring-chain-toggle-${chainOpt.kind}`}
                    aria-pressed={active}
                    onClick={() => props.onToggleChain(chainOpt.kind)}
                    className={`min-h-11 rounded-lg border px-3 text-xs ${
                      active
                        ? "border-accent bg-accent-soft font-semibold text-accent"
                        : "border-line bg-panel text-fg-2 hover:text-fg"
                    } ${MOTION_PRESS}`}
                  >
                    {isKo ? chainOpt.ko : chainOpt.en}
                  </button>
                );
              })}
            </div>

            <pre
              data-testid="springbone-export-preview"
              className="max-h-28 overflow-auto overscroll-contain rounded-lg border border-line bg-panel p-2 font-mono text-xs tabular-nums text-fg-2"
            >
              {JSON.stringify(springPhysics.springBoneExport, null, 2)}
            </pre>
          </div>

          <div className="atelier-surface-card flex flex-col gap-2 rounded-lg border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="group" aria-label={pickLang("크로키 시간 선택", "Croquis interval")} className="fx-swipe-snap-rail min-w-0 max-w-full items-center gap-1.5 pb-0.5 pr-6">
                {CROQUIS_TIMER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`croquis-preset-${preset.id}`}
                    aria-pressed={props.croquisPresetId === preset.id}
                    onClick={() => props.onSelectCroquisPreset(preset.id)}
                    className={`min-h-11 shrink-0 rounded-lg border px-2.5 text-xs tabular-nums ${
                      props.croquisPresetId === preset.id
                        ? "!border-accent bg-accent-soft font-semibold text-accent"
                        : "border-line bg-panel text-fg-2 hover:text-fg"
                    } ${MOTION_PRESS}`}
                  >
                    {isKo ? preset.labelKo : preset.labelEn}
                  </button>
                ))}
              </div>
              <span
                data-testid="croquis-timer-clock"
                className="rounded-lg border border-line bg-panel px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums text-fg"
              >
                {formatCroquisClock(props.croquisRemainingSec)}
              </span>
            </div>

            <p className="text-xs text-fg-2">
              {activeCroquis ? (isKo ? activeCroquis.cueKo : activeCroquis.cueEn) : ""}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="croquis-timer-toggle-btn"
                onClick={props.onToggleCroquisRunning}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-accent px-3 text-xs font-semibold text-on-accent ${MOTION_PRESS}`}
              >
                {props.croquisRunning ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
                <span>
                  {props.croquisRunning
                    ? pickLang("일시정지", "Pause")
                    : pickLang("크로키 시작", "Start Croquis")}
                </span>
              </button>
              <button
                type="button"
                data-testid="croquis-timer-reset-btn"
                onClick={props.onResetCroquis}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 hover:text-fg ${MOTION_PRESS}`}
              >
                <RotateCcw size={14} aria-hidden />
                <span>{pickLang("초기화", "Reset")}</span>
              </button>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
