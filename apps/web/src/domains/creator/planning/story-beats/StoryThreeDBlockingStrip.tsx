/**
 * 제로 비용 인라인 3D 구도 선행 배치(3D 콘티) 탑다운 무대 + 핀홀 원근 카메라 뷰파인더 +
 * 시네마틱 촬영 문법 5종 프리셋 + 실내 벽·천장 숨기기(컷어웨이) + 180° 안전 반구 리버스 샷 대칭 전환.
 */
import { ArrowLeftRight, Box, Camera, Check, ExternalLink, EyeOff, Move, PersonStanding } from "lucide-react";
import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useInRouterContext } from "react-router-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import type {
  PlotrCutCard,
  StoryThreeDBlockingActor,
  StoryThreeDBlockingState,
  StoryThreeDCutawaySurface,
  StoryThreeDRoomPresetId,
} from "./story-beat-types";
import {
  STORY_3D_CUTAWAY_LABELS,
  STORY_3D_ROOM_PRESETS,
  deriveBlockingToCutSpec,
  type DerivedThreeDBlockingSpec,
} from "./story-atelier-presets-and-blocking";
import { reflectSafeReverseShotBlocking } from "./story-three-d-perspective-camera";
import {
  THREE_D_CANONICAL_SHOT_PRESETS,
  composeCanonicalThreeDShot,
} from "./story-three-d-shot-composer";
import { StoryThreeDViewfinderSvg } from "./StoryThreeDViewfinderSvg";

export interface StoryThreeDBlockingStripProps {
  readonly disabled?: boolean;
  readonly activeCut: PlotrCutCard | null;
  readonly previousBlocking?: StoryThreeDBlockingState | null;
  readonly actorALabel: string;
  readonly actorBLabel: string;
  readonly onApplyBlocking: (cutId: string, derived: DerivedThreeDBlockingSpec) => void;
}

const STAGE_W = 360;
const STAGE_H = 180;
const BTN =
  "plotr-btn-tactile inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const AXIS_STATUS = {
  unavailable: { ko: "180° 축 비교 불가", en: "180° axis comparison unavailable", className: "bg-panel text-fg-2" },
  safe: { ko: "180° 안전 반구", en: "180° axis: same side", className: "bg-accent-soft text-accent" },
  crossed: { ko: "180° 축 교차 주의", en: "180° axis crossing warning", className: "bg-warn/15 text-warn" },
};
const CUTAWAY_KEYS: readonly StoryThreeDCutawaySurface[] = Object.freeze(["ceiling", "south", "west", "east"]);

const clampCoord = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(Number.isFinite(value) ? value : min)));

type SafeStageHandoffPath = "/studio/bg3d" | "/studio/poser";

function normalizeRoomPresetId(value: string | undefined): StoryThreeDRoomPresetId {
  switch (value) {
    case "room-studio":
      return "room-studio";
    case "corridor":
      return "corridor";
    case "rooftop":
      return "rooftop";
    default:
      return "none";
  }
}

function buildInitialBlocking(
  activeCut: PlotrCutCard | null,
  actorALabel: string,
  actorBLabel: string,
): StoryThreeDBlockingState {
  if (activeCut?.blocking3d) {
    return {
      ...activeCut.blocking3d,
      cameraAzimuthDeg: clampCoord(activeCut.blocking3d.cameraAzimuthDeg, -160, 160),
      cameraElevationDeg: clampCoord(activeCut.blocking3d.cameraElevationDeg, -30, 60),
      focalLengthMm: clampCoord(activeCut.blocking3d.focalLengthMm, 24, 85),
      roomPreset: normalizeRoomPresetId(activeCut.blocking3d.roomPreset),
    };
  }
  return {
    actors: [
      { id: "actor-a", labelKo: actorALabel, x: 118, z: 74 },
      { id: "actor-b", labelKo: actorBLabel, x: 242, z: 74 },
    ],
    cameraAzimuthDeg: activeCut?.cameraSide === "right" ? 32 : -28,
    cameraElevationDeg: activeCut?.framingPreset === "high-angle" ? 34 : 6,
    focalLengthMm:
      activeCut?.framingPreset === "closeup"
        ? 85
        : activeCut?.framingPreset === "full"
          ? 24
          : 50,
    roomPreset: "none",
    hiddenSurfaces: [],
  };
}

function StageHandoffLink({
  inRouter,
  pathname,
  queryParams,
  testId,
  children,
}: {
  readonly inRouter: boolean;
  readonly pathname: SafeStageHandoffPath;
  readonly queryParams: readonly (readonly [string, string])[];
  readonly testId: string;
  readonly children: ReactNode;
}) {
  const cls = `${BTN} border-line bg-card text-fg hover:bg-raised`;
  const basePath = pathname === "/studio/poser" ? "/studio/poser" : "/studio/bg3d";
  const encodedQuery = queryParams
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
  const safeHref = encodedQuery ? `${basePath}?${encodedQuery}` : basePath;
  return inRouter ? (
    <Link href={safeHref} data-testid={testId} className={cls}>{children}</Link>
  ) : (
    <a href={safeHref} data-testid={testId} className={cls}>{children}</a>
  );
}

export function StoryThreeDBlockingStrip({
  activeCut,
  disabled = false,
  previousBlocking = null,
  actorALabel,
  actorBLabel,
  onApplyBlocking,
}: StoryThreeDBlockingStripProps) {
  const inRouter = useInRouterContext();
  const bt = useBilingual("studio.story.blockingAxis");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingActor, setDraggingActor] = useState<"actor-a" | "actor-b" | null>(null);
  const [selectedActor, setSelectedActor] = useState<"actor-a" | "actor-b">("actor-a");
  const [state, setState] = useState<StoryThreeDBlockingState>(() =>
    buildInitialBlocking(activeCut, actorALabel, actorBLabel),
  );

  const effectiveState: StoryThreeDBlockingState = useMemo(
    () => ({
      ...state,
      actors: [
        { ...state.actors[0], labelKo: actorALabel || state.actors[0].labelKo },
        { ...state.actors[1], labelKo: actorBLabel || state.actors[1].labelKo },
      ],
    }),
    [state, actorALabel, actorBLabel],
  );
  const derived = useMemo(
    () => deriveBlockingToCutSpec(effectiveState, previousBlocking),
    [effectiveState, previousBlocking],
  );
  const axisStatus = AXIS_STATUS[derived.axisComparison];
  const activeRoom = normalizeRoomPresetId(state.roomPreset);
  const hiddenSet = useMemo(() => new Set(state.hiddenSurfaces ?? []), [state.hiddenSurfaces]);

  const toggleCutaway = (surface: StoryThreeDCutawaySurface) => {
    setState((prev) => {
      const curr = prev.hiddenSurfaces ?? [];
      const next = curr.includes(surface) ? curr.filter((s) => s !== surface) : [...curr, surface];
      const nextRoom = (prev.roomPreset ?? "none") === "none" && next.length > 0 ? "room-studio" : prev.roomPreset;
      return { ...prev, roomPreset: nextRoom, hiddenSurfaces: next };
    });
  };

  const [actorA, actorB] = effectiveState.actors;
  const midX = (actorA.x + actorB.x) / 2;
  const midZ = (actorA.z + actorB.z) / 2;
  const rad = (state.cameraAzimuthDeg * Math.PI) / 180;
  const camX = clampCoord(midX + Math.sin(rad) * 62, 22, STAGE_W - 22);
  const camZ = clampCoord(midZ + Math.cos(rad) * 62, 22, STAGE_H - 22);
  const halfFovRad = ((96 - state.focalLengthMm) * 0.45 * Math.PI) / 180;
  const lookAngle = Math.atan2(midZ - camZ, midX - camX);
  const frustumLeftX = camX + Math.cos(lookAngle - halfFovRad) * 78;
  const frustumLeftY = camZ + Math.sin(lookAngle - halfFovRad) * 78;
  const frustumRightX = camX + Math.cos(lookAngle + halfFovRad) * 78;
  const frustumRightY = camZ + Math.sin(lookAngle + halfFovRad) * 78;
  const dx = actorB.x - actorA.x;
  const dz = actorB.z - actorA.z;
  const len = Math.hypot(dx, dz) || 1;
  const ux = dx / len;
  const uz = dz / len;

  const updateActorPos = (id: "actor-a" | "actor-b", nextX: number, nextZ: number) => {
    setState((prev) => {
      const clampedX = clampCoord(nextX, 24, STAGE_W - 24);
      const clampedZ = clampCoord(nextZ, 24, STAGE_H - 24);
      const nextActors: [StoryThreeDBlockingActor, StoryThreeDBlockingActor] = [
        prev.actors[0].id === id ? { ...prev.actors[0], x: clampedX, z: clampedZ } : prev.actors[0],
        prev.actors[1].id === id ? { ...prev.actors[1], x: clampedX, z: clampedZ } : prev.actors[1],
      ];
      return { ...prev, actors: nextActors };
    });
  };

  const handleStagePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (disabled || !draggingActor || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    updateActorPos(
      draggingActor,
      ((event.clientX - rect.left) / rect.width) * STAGE_W,
      ((event.clientY - rect.top) / rect.height) * STAGE_H,
    );
  };

  const nudgeSelectedActor = (deltaX: number, deltaZ: number) => {
    const target = selectedActor === "actor-a" ? actorA : actorB;
    updateActorPos(selectedActor, target.x + deltaX, target.z + deltaZ);
  };

  const bg3dQueryParams: readonly (readonly [string, string])[] = [
    ["focalMm", String(clampCoord(state.focalLengthMm, 24, 85))],
    ["azimuth", String(clampCoord(state.cameraAzimuthDeg, -160, 160))],
    ["elevation", String(clampCoord(state.cameraElevationDeg, -30, 60))],
    ["room", activeRoom],
  ];
  const poserQueryParams: readonly (readonly [string, string])[] = [
    ["framing", derived.framingPreset],
    ["cut", activeCut?.sceneTitle ?? "1컷"],
  ];

  const roomBox = activeRoom === "corridor"
    ? { x: 46, y: 44, w: 268, h: 92 }
    : { x: 34, y: 20, w: 292, h: 140 };

  return (
    <section
      aria-label="3D 구도 선행 배치 무대"
      data-testid="story-3d-blocking-strip"
      className="space-y-3 rounded-xl border border-line bg-panel p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
            <Box className="size-3.5 text-accent" aria-hidden="true" />
            <span>3D 구도 선행 배치 · 원근 뷰파인더 · 시네마틱 샷 문법</span>
          </h3>
          <p className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">
            탑다운 배치와 얇은 렌즈 원근 뷰파인더를 함께 보며 OTS·망원 압축·벽 숨기기를 즉시 반영해요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StageHandoffLink inRouter={inRouter} pathname="/studio/bg3d" queryParams={bg3dQueryParams} testId="story-handoff-bg3d-link">
            <ExternalLink className="size-3.5 text-accent" aria-hidden="true" />
            <span>3D 배경</span>
          </StageHandoffLink>
          <StageHandoffLink inRouter={inRouter} pathname="/studio/poser" queryParams={poserQueryParams} testId="story-handoff-poser-link">
            <PersonStanding className="size-3.5 text-accent" aria-hidden="true" />
            <span>3D 포저로 넘기기</span>
          </StageHandoffLink>
        </div>
      </div>

      <fieldset aria-label="3D 구도 조정" disabled={disabled} className="m-0 space-y-2.5 border-0 p-0">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <select aria-label="3D 공간 구조 프리셋" data-testid="story-3d-room-preset" value={activeRoom} onChange={(e) => setState((prev) => ({ ...prev, roomPreset: normalizeRoomPresetId(e.target.value) }))} className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg">
            {STORY_3D_ROOM_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.labelKo}</option>)}
          </select>
          {CUTAWAY_KEYS.map((surface) => {
            const hidden = hiddenSet.has(surface);
            return (
              <button key={surface} type="button" data-testid={`story-3d-cutaway-${surface}`} aria-pressed={hidden} onClick={() => toggleCutaway(surface)} className={`${BTN} ${hidden ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:text-fg"}`}>
                <EyeOff className="size-3.5" aria-hidden="true" />
                <span>{STORY_3D_CUTAWAY_LABELS[surface]}</span>
              </button>
            );
          })}
          <button
            type="button"
            data-testid="story-3d-reverse-shot-btn"
            onClick={() => setState((prev) => reflectSafeReverseShotBlocking(prev))}
            className={`${BTN} ml-auto border-accent/45 bg-accent-soft text-accent`}
          >
            <ArrowLeftRight className="size-3.5" aria-hidden="true" />
            <span>리버스 샷 대칭 전환</span>
          </button>
        </div>

        <div role="group" aria-label="3D 시네마틱 촬영 문법 프리셋" className="flex flex-wrap items-center gap-1.5 text-xs">
          {THREE_D_CANONICAL_SHOT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`story-3d-shot-preset-${preset.id}`}
              title={preset.lensHintKo}
              onClick={() => setState((prev) => composeCanonicalThreeDShot(prev, preset.id, previousBlocking))}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              {preset.labelKo}
            </button>
          ))}
        </div>

        <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)_minmax(0,1fr)]">
          <div className="space-y-2">
            <svg
              ref={svgRef}
              role="img"
              aria-label={`3D 구도 탑다운 무대: ${actorA.labelKo}, ${actorB.labelKo}, 초점거리 ${state.focalLengthMm}mm, 방위각 ${state.cameraAzimuthDeg}도`}
              data-testid="story-3d-blocking-svg"
              viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}
              onPointerMove={handleStagePointerMove}
              onPointerUp={() => setDraggingActor(null)}
              onPointerLeave={() => setDraggingActor(null)}
              className="block aspect-[2/1] w-full touch-none rounded-xl border border-line bg-card"
            >
              <g stroke="var(--color-line)" strokeWidth={0.8} opacity={0.55}>
                {[60, 120, 180, 240, 300].map((gx) => <line key={gx} x1={gx} y1={0} x2={gx} y2={STAGE_H} />)}
                {[45, 90, 135].map((gy) => <line key={gy} x1={0} y1={gy} x2={STAGE_W} y2={gy} />)}
              </g>

              {activeRoom !== "none" ? (
                <g>
                  <line x1={roomBox.x} y1={roomBox.y} x2={roomBox.x + roomBox.w} y2={roomBox.y} stroke="var(--color-fg-2)" strokeWidth={hiddenSet.has("north") ? 1.2 : 3} strokeDasharray={hiddenSet.has("north") ? "4 4" : undefined} />
                  <line x1={roomBox.x} y1={roomBox.y + roomBox.h} x2={roomBox.x + roomBox.w} y2={roomBox.y + roomBox.h} stroke="var(--color-fg-2)" strokeWidth={hiddenSet.has("south") ? 1.2 : 3} strokeDasharray={hiddenSet.has("south") ? "4 4" : undefined} />
                  <line x1={roomBox.x} y1={roomBox.y} x2={roomBox.x} y2={roomBox.y + roomBox.h} stroke="var(--color-fg-2)" strokeWidth={hiddenSet.has("west") ? 1.2 : 3} strokeDasharray={hiddenSet.has("west") ? "4 4" : undefined} />
                  <line x1={roomBox.x + roomBox.w} y1={roomBox.y} x2={roomBox.x + roomBox.w} y2={roomBox.y + roomBox.h} stroke="var(--color-fg-2)" strokeWidth={hiddenSet.has("east") ? 1.2 : 3} strokeDasharray={hiddenSet.has("east") ? "4 4" : undefined} />
                </g>
              ) : null}

              <line x1={actorA.x - ux * 160} y1={actorA.z - uz * 160} x2={actorB.x + ux * 160} y2={actorB.z + uz * 160} stroke={derived.axisCrossedWarning ? "var(--color-warn)" : "var(--color-accent)"} strokeWidth={1.6} strokeDasharray="6 4" />
              <polygon points={`${camX},${camZ} ${frustumLeftX},${frustumLeftY} ${frustumRightX},${frustumRightY}`} fill="var(--color-accent)" fillOpacity={0.22} stroke="var(--color-accent)" strokeWidth={1.2} />
              <g transform={`translate(${camX} ${camZ})`}>
                <rect x={-11} y={-8} width={22} height={16} rx={4} fill="var(--color-accent)" />
                <circle cx={0} cy={0} r={3.5} fill="var(--color-card)" />
              </g>
              {(
                [
                  { actor: actorA, tag: "A", fill: "oklch(0.50 0.17 340)", testId: "story-3d-actor-a" },
                  { actor: actorB, tag: "B", fill: "oklch(0.48 0.16 250)", testId: "story-3d-actor-b" },
                ] as const
              ).map(({ actor, tag, fill, testId }) => {
                const label = actor.labelKo.slice(0, 8);
                const labelWidth = Math.max(44, label.length * 10 + 12);
                const labelX = clampCoord(actor.x, labelWidth / 2 + 3, STAGE_W - labelWidth / 2 - 3) - actor.x;
                const labelY = actor.z > STAGE_H - 32 ? -22 : 28;
                return (
                  <g
                    key={actor.id}
                    data-testid={testId}
                    transform={`translate(${actor.x} ${actor.z})`}
                    onPointerDown={(e) => {
                      if (disabled) return;
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                      setSelectedActor(actor.id);
                      setDraggingActor(actor.id);
                    }}
                    className="cursor-grab"
                  >
                    <circle r={15} fill={fill} stroke={selectedActor === actor.id ? "var(--color-fg)" : "var(--color-card)"} strokeWidth={selectedActor === actor.id ? 2.5 : 1.5} />
                    <text y={4} textAnchor="middle" fill="var(--plotr-svg-overlay-fg)" fontSize={10} fontWeight={700}>{tag}</text>
                    <rect x={labelX - labelWidth / 2} y={labelY - 12} width={labelWidth} height={18} rx={4} fill="var(--color-card)" />
                    <text data-role="actor-name" x={labelX} y={labelY} textAnchor="middle" fill="var(--color-fg)" fontSize={9.5} fontWeight={700}>{label}</text>
                  </g>
                );
              })}
            </svg>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1 font-semibold text-fg-3">
                <Move className="size-3.5" aria-hidden="true" />
                <span>이동 대상</span>
              </span>
              {(["actor-a", "actor-b"] as const).map((id) => (
                <button key={id} type="button" aria-pressed={selectedActor === id} onClick={() => setSelectedActor(id)} className={`${BTN} ${selectedActor === id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2"}`}>
                  {id === "actor-a" ? `A · ${actorA.labelKo}` : `B · ${actorB.labelKo}`}
                </button>
              ))}
              {(
                [
                  ["story-3d-nudge-left", "선택 인물 왼쪽 이동", -18, 0, "←"],
                  ["story-3d-nudge-right", "선택 인물 오른쪽 이동", 18, 0, "→"],
                  ["story-3d-nudge-up", "선택 인물 안쪽 이동", 0, -14, "↑"],
                  ["story-3d-nudge-down", "선택 인물 앞쪽 이동", 0, 14, "↓"],
                ] as const
              ).map(([tid, aria, dxStep, dzStep, sym]) => (
                <button key={tid} type="button" data-testid={tid} aria-label={aria} onClick={() => nudgeSelectedActor(dxStep, dzStep)} className={`${BTN} border-line bg-card text-fg`}>{sym}</button>
              ))}
            </div>
          </div>

          <StoryThreeDViewfinderSvg state={effectiveState} lightingMood={activeCut?.lightingMood ?? "sunset"} onChangeState={setState} />

          <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-line bg-card p-3 text-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-fg">
                  <Camera className="size-3.5 text-accent" aria-hidden="true" />
                  <span>카메라 · 180° 축 점검</span>
                </span>
                <span data-testid="story-3d-axis-status" className={`rounded-md px-2 py-0.5 text-xs font-bold [word-break:keep-all] ${axisStatus.className}`}>
                  {bt(axisStatus.ko, axisStatus.en)}
                </span>
              </div>
              {(
                [
                  ["카메라 방위각", "story-3d-azimuth-slider", -160, 160, 4, state.cameraAzimuthDeg, `${state.cameraAzimuthDeg}°`, (v: number) => setState((p) => ({ ...p, cameraAzimuthDeg: clampCoord(v, -160, 160) }))],
                  ["카메라 고도 (로우↔하이)", "story-3d-elevation-slider", -30, 60, 2, state.cameraElevationDeg, `${state.cameraElevationDeg}°`, (v: number) => setState((p) => ({ ...p, cameraElevationDeg: clampCoord(v, -30, 60) }))],
                  ["렌즈 초점거리 (광각 24mm ~ 망원 85mm)", "story-3d-focal-slider", 24, 85, 1, state.focalLengthMm, `${state.focalLengthMm}mm`, (v: number) => setState((p) => ({ ...p, focalLengthMm: clampCoord(v, 24, 85) }))],
                ] as const
              ).map(([label, tid, min, max, step, val, formatted, onVal]) => (
                <label key={tid} className="block space-y-1">
                  <span className="flex justify-between text-fg-2 tabular-nums">
                    <span>{label}</span>
                    <strong>{formatted}</strong>
                  </span>
                  <input type="range" min={min} max={max} step={step} data-testid={tid} aria-label={label} value={val} onChange={(e) => onVal(clampCoord(Number(e.target.value), min, max))} className="min-h-11 w-full accent-accent" />
                </label>
              ))}
            </div>

            <div className="space-y-2 border-t border-line pt-2">
              <p className="text-xs text-fg-2 tabular-nums">
                예상 샷: <strong className="text-fg">{derived.cameraShot}</strong>
              </p>
              <button
                type="button"
                data-testid="story-3d-apply-cut-btn"
                disabled={disabled || !activeCut}
                title={!activeCut ? "먼저 컷을 생성해 주세요" : undefined}
                onClick={() => !disabled && activeCut && onApplyBlocking(activeCut.id, derived)}
                className={`${BTN} w-full border-accent bg-accent text-on-accent disabled:opacity-40`}
              >
                <Check className="size-3.5" aria-hidden="true" />
                <span>{activeCut ? `${activeCut.sceneTitle}에 3D 구도 반영` : "선택된 컷 없음"}</span>
              </button>
            </div>
          </div>
        </div>
      </fieldset>
    </section>
  );
}

export default StoryThreeDBlockingStrip;
