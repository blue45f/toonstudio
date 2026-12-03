import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BellOff, Clock,
  GitCompareArrows, Headphones, LayoutGrid, List, Lock, MessageSquareText,
  Pause, Play, Volume2, VolumeX,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import {
  AVATAR_COMBINATION_COUNT,
  buildOffice2dRenderQueue,
  lookFromCombinationIndex,
  OFFICE2D_AVATAR_POSES,
  snapToDevicePixel,
} from "./office2d-avatar-sprite-system";
import {
  DEFAULT_OFFICE2D_FLOOR_ZONES,
  OFFICE2D_FLOOR_MATERIAL_SPECS,
  playOffice2dFootstepFoley,
  resolveOffice2dFloorMaterialSpec,
  type Office2dAudioContextLike,
} from "./office2d-footstep-foley";
import {
  OFFICE2D_WASM64_BODY_STRIDE,
  packOffice2dBodiesToSoa,
} from "./office2d-physics-and-audio-engine";
import {
  computeWorkspaceSpatialAudio,
  createDefaultOffice2dProWorkspaceState,
  formatOffice2dTimerClock,
  nudgeOffice2dAvatar,
  OFFICE2D_PIPELINE_STAGE_LABELS,
  resolveNearbyTeammateDesk,
  setOffice2dDeadlineTimerMode,
  setOffice2dViewMode,
  settleOffice2dAvatarIdle,
  syncOffice2dDeadlineTimer,
  teleportToTeammateDesk,
  toggleOffice2dDeadlineTimer,
  toggleOffice2dDndMode,
  toggleOffice2dPrivateRoom,
  type Office2dProWorkspaceState,
  type Office2dTeammateDesk,
  type Office2dViewLayoutMode,
  type Office2dWorkActionKind,
} from "./office2d-work-zones-and-hud";
import { Office2dAvatarCustomizerDetails } from "./Office2dAvatarCustomizerDetails";
import { Office2dAvatarSvg } from "./Office2dAvatarSvg";
import { Office2dCompactTeamList } from "./Office2dCompactTeamList";
import { Office2dProLoungePropsCard } from "./Office2dProLoungePropsCard";
import {
  appendAsyncCutFeedbackNote,
  createInitialCutFeedbackNotes,
  toggleAsyncCutFeedbackResolved,
  type StudioInteractivePropId,
  type StudioInteractivePropSpec,
} from "./office2d-pro-props-and-notes";

export interface Office2dProWorkspaceHudProps {
  readonly onWorkAction?: (payload: {
    readonly action: Office2dWorkActionKind;
    readonly teammate: Office2dTeammateDesk;
  }) => void;
  readonly onOpenStudioRoute?: (route: "/studio" | "/studio/bg3d", cutLabel?: string) => void;
  readonly onClose?: () => void;
  readonly initialState?: Office2dProWorkspaceState;
  /** 테스트·커스텀 호스트용 Web Audio 컨텍스트 팩토리(미지정 시 브라우저 AudioContext 지연 생성). */
  readonly createAudioContext?: () => Office2dAudioContextLike | null;
}

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent";
const TACTILE_BTN =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const FLOOR_ZONE_FILLS: Readonly<Record<string, string>> = Object.freeze({
  "wood-atelier": "oklch(0.95 0.02 78)",
  "quiet-carpet": "oklch(0.91 0.03 162)",
  "studio-tile": "oklch(0.94 0.015 230)",
  "terrace-grass": "oklch(0.90 0.06 144)",
});

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function createDefaultBrowserAudioContext(): Office2dAudioContextLike | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    (window as unknown as { AudioContext?: new () => Office2dAudioContextLike; webkitAudioContext?: new () => Office2dAudioContextLike }).AudioContext
    ?? (window as unknown as { webkitAudioContext?: new () => Office2dAudioContextLike }).webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

/**
 * 순수 2D 실무 협업 워크스페이스 HUD (Gather · ZEP · SoWork · Kumospace · CRECO 핵심 UX 통합).
 * Calm Atelier 5–9 컨트롤 예산, WAI-ARIA 로빙 포커스·탭패널, 강제 색상 모드 포커스,
 * 실시간 prefers-reduced-motion 구독(Safari 폴백 포함), 재질별 발소리 Web Audio 브리지를 준수한다.
 */
export function Office2dProWorkspaceHud({
  onWorkAction,
  onOpenStudioRoute,
  onClose,
  initialState,
  createAudioContext,
}: Office2dProWorkspaceHudProps) {
  const [state, setState] = useState<Office2dProWorkspaceState>(() =>
    initialState ?? createDefaultOffice2dProWorkspaceState(),
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(readReducedMotion);
  const [seedCounter, setSeedCounter] = useState(1);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>("lead-artist");
  const [activePropId, setActivePropId] = useState<StudioInteractivePropId | null>(null);
  const [cutNotes, setCutNotes] = useState(createInitialCutFeedbackNotes);
  const tabRefs = useRef<Record<Office2dViewLayoutMode, HTMLButtonElement | null>>({
    "2d-map": null,
    "compact-list": null,
  });
  const audioCtxRef = useRef<Office2dAudioContextLike | null>(null);
  const lastFoleyAtMsRef = useRef<number>(0);
  const idleTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  const ensureAudioContextOnGesture = (): Office2dAudioContextLike | null => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = createAudioContext
        ? createAudioContext()
        : createDefaultBrowserAudioContext();
    }
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state === "suspended" && typeof ctx.resume === "function") {
      try {
        void ctx.resume();
      } catch {
        /* autoplay policy fallback */
      }
    }
    return ctx;
  };

  // 언마운트 시 공유 AudioContext 및 이산 이동 idle 타이머 정리
  useEffect(() => () => {
    if (idleTimerRef.current !== null) globalThis.clearTimeout(idleTimerRef.current);
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx && typeof ctx.close === "function") {
      try { void ctx.close(); } catch { /* ignore */ }
    }
  }, []);

  // prefers-reduced-motion 실시간 구독 (addEventListener + 구형 Safari addListener 폴백)
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handleChange = () => setReducedMotion(mq.matches);
    handleChange();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", handleChange);
      return () => mq.removeEventListener("change", handleChange);
    }
    const legacyMq = mq as MediaQueryList & { addListener?: (cb: () => void) => void; removeListener?: (cb: () => void) => void };
    if (typeof legacyMq.addListener === "function") {
      legacyMq.addListener(handleChange);
      return () => legacyMq.removeListener?.(handleChange);
    }
    return undefined;
  }, []);

  // 종료 시각(targetEndAtMs) 기반 마감 공용 타이머 동기화 (백그라운드 탭 스로틀링 드리프트 0)
  useEffect(() => {
    if (!state.deadlineTimer.running) return undefined;
    const timer = window.setInterval(() => {
      setState((prev) => syncOffice2dDeadlineTimer(prev, Date.now()));
    }, 250);
    return () => window.clearInterval(timer);
  }, [state.deadlineTimer.running]);

  // 바닥 재질별 발걸음 폴리 이벤트 → 재질별 쿨다운 적용 Web Audio 합성 재생
  useEffect(() => {
    if (state.soundMuted || state.lastFootstepEvents.length === 0) return;
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    for (const event of state.lastFootstepEvents) {
      const spec = resolveOffice2dFloorMaterialSpec(event.material);
      const nowMs = Date.now();
      if (nowMs - lastFoleyAtMsRef.current < spec.cooldownMs) continue;
      const result = playOffice2dFootstepFoley(event, {
        audioContext: ctx,
        muted: state.soundMuted,
        prefersReducedMotion: reducedMotion,
      });
      if (result.played) {
        lastFoleyAtMsRef.current = nowMs;
      }
    }
  }, [reducedMotion, state.lastFootstepEvents, state.soundMuted]);

  const spatialAudio = useMemo(() => computeWorkspaceSpatialAudio(state), [state]);
  const nearbyDesk = useMemo(
    () => resolveNearbyTeammateDesk(state, spatialAudio),
    [state, spatialAudio],
  );
  const soaBuffer = useMemo(
    () => packOffice2dBodiesToSoa(state.physics.avatar, state.physics.props),
    [state.physics.avatar, state.physics.props],
  );

  const dpr = typeof window !== "undefined" && Number.isFinite(window.devicePixelRatio)
    ? Math.max(1, Math.min(2, window.devicePixelRatio))
    : 1;

  const renderQueue = useMemo(() => {
    const items = [
      ...state.physics.props.map((prop) => ({
        id: prop.id,
        kind: "prop" as const,
        x: prop.x,
        y: prop.y,
        radius: prop.radius,
        footY: prop.y + prop.radius,
        labelKo: prop.labelKo,
      })),
      ...state.teammates.map((mate) => ({
        id: mate.memberId,
        kind: "avatar" as const,
        x: mate.x,
        y: mate.y,
        footY: mate.y + 14,
        labelKo: mate.displayNameKo,
        teammate: mate,
      })),
      {
        id: "self",
        kind: "avatar" as const,
        x: state.physics.avatar.x,
        y: state.physics.avatar.y,
        footY: state.physics.avatar.y + 14,
        labelKo: "나",
        isSelf: true as const,
      },
    ];
    return buildOffice2dRenderQueue(items, dpr);
  }, [dpr, state.physics.avatar.x, state.physics.avatar.y, state.physics.props, state.teammates]);

  const floorSpec = resolveOffice2dFloorMaterialSpec(state.activeFloorMaterial);
  const inPrivateRoom = spatialAudio.listenerPrivateRoomId !== null;
  const activePoseSpec =
    OFFICE2D_AVATAR_POSES.find((p) => p.id === state.selfPoseState.pose) ?? OFFICE2D_AVATAR_POSES[0]!;

  const handleViewTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const order: readonly Office2dViewLayoutMode[] = ["2d-map", "compact-list"];
    const currentIdx = order.indexOf(state.viewMode);
    let nextMode: Office2dViewLayoutMode | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      nextMode = order[(currentIdx + 1) % order.length] ?? "2d-map";
    } else if (event.key === "Home") {
      nextMode = order[0]!;
    } else if (event.key === "End") {
      nextMode = order[order.length - 1]!;
    }
    if (!nextMode) return;
    event.preventDefault();
    setState((prev) => setOffice2dViewMode(prev, nextMode));
    tabRefs.current[nextMode]?.focus();
  };

  const triggerWorkAction = (action: Office2dWorkActionKind, teammate: Office2dTeammateDesk) => {
    const labelMap: Readonly<Record<Office2dWorkActionKind, string>> = {
      "open-cut-pin-review": "컷 핀 리뷰",
      "open-version-compare": "버전 비교",
      "start-spatial-huddle": "공간 음성 허들",
    };
    setState((prev) => ({
      ...prev,
      lastWorkActionNoticeKo: `${teammate.displayNameKo}(${teammate.episodeLabel} ${OFFICE2D_PIPELINE_STAGE_LABELS[teammate.pipelineStage].ko})의 ${labelMap[action]}를 열었어요.`,
    }));
    onWorkAction?.({ action, teammate });
  };

  const handleNudge = (dx: number, dy: number) => {
    if (!state.soundMuted) {
      ensureAudioContextOnGesture();
    }
    setState((prev) =>
      nudgeOffice2dAvatar(prev, {
        inputX: dx,
        inputY: dy,
        dtSec: 0.045,
        prefersReducedMotion: reducedMotion,
      }),
    );
    if (idleTimerRef.current !== null) globalThis.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = globalThis.setTimeout(() => {
      setState((prev) => settleOffice2dAvatarIdle(prev, reducedMotion));
    }, 320);
  };

  const handleActivateProp = (prop: StudioInteractivePropSpec) => {
    setActivePropId(prop.id);
    setState((prev) => {
      const nextPose = prop.altPose && prev.selfPoseState.pose === prop.pose ? prop.altPose : prop.pose;
      return {
        ...prev,
        selfPoseState: { ...prev.selfPoseState, pose: nextPose, expression: prop.expression, frameIndex: 0 },
        lastWorkActionNoticeKo: prop.buffNoticeKo,
      };
    });
  };

  const handleRandomLook = () => {
    const nextIdx = (seedCounter * 1373 + 291) % AVATAR_COMBINATION_COUNT;
    setSeedCounter((c) => c + 1);
    setSelectedPresetId(null);
    setState((prev) => ({
      ...prev,
      selfLook: lookFromCombinationIndex(nextIdx),
      lastWorkActionNoticeKo: "새 아바타 조합을 적용했어요.",
    }));
  };

  return (
    <section
      aria-label="2D 실무 협업 스튜디오 워크스페이스"
      data-testid="office2d-pro-workspace-hud"
      data-view-mode={state.viewMode}
      data-reduced-motion={String(reducedMotion)}
      data-private-room-active={String(inPrivateRoom)}
      className="space-y-3 rounded-2xl border border-line bg-card p-3.5 text-fg shadow-sm [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-bold text-fg [text-wrap:balance]">2D 실무 협업 스튜디오</h3>
          <p className="text-xs text-fg-2">
            {state.deadlineTimer.episodeTargetLabel} ·{" "}
            <span className="tabular-nums font-medium text-fg">
              {state.deadlineTimer.completedCuts}/{state.deadlineTimer.totalCuts}컷 완료
            </span>{" "}
            · 바닥 <strong className="font-semibold text-fg">{floorSpec.labelKo}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div role="tablist" aria-label="작업실 보기 방식" className="inline-flex rounded-xl border border-line bg-panel p-1">
            {(
              [
                ["2d-map", "2D 작업실", LayoutGrid],
                ["compact-list", "간편 리스트", List],
              ] as const
            ).map(([mode, labelKo, Icon]) => {
              const selected = state.viewMode === mode;
              return (
                <button
                  key={mode}
                  id={`office2d-pro-tab-${mode}`}
                  ref={(node) => { tabRefs.current[mode] = node; }}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`office2d-pro-panel-${mode}`}
                  tabIndex={selected ? 0 : -1}
                  data-testid={`office2d-pro-view-tab-${mode}`}
                  onKeyDown={handleViewTabKeyDown}
                  onClick={() => setState((prev) => setOffice2dViewMode(prev, mode))}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${
                    selected ? "bg-card text-accent shadow-xs" : "text-fg-2 hover:text-fg"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{labelKo}</span>
                </button>
              );
            })}
          </div>

          <button type="button" data-testid="office2d-pro-private-room-btn" aria-pressed={inPrivateRoom} onClick={() => setState((prev) => toggleOffice2dPrivateRoom(prev))} className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${inPrivateRoom ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg hover:border-accent"}`}>
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{inPrivateRoom ? "방음 회의실 나감" : "방음 회의실"}</span>
          </button>

          <button type="button" data-testid="office2d-pro-dnd-btn" aria-pressed={state.dndActive} onClick={() => setState((prev) => toggleOffice2dDndMode(prev))} className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${state.dndActive ? "border-warn bg-raised text-warn" : "border-line bg-panel text-fg hover:border-accent"}`}>
            <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{state.dndActive ? "집중 모드 켜짐" : "집중(DND)"}</span>
          </button>

          <button type="button" data-testid="office2d-pro-timer-toggle-btn" aria-label="마감 공용 타이머" aria-pressed={state.deadlineTimer.running} onClick={() => setState((prev) => toggleOffice2dDeadlineTimer(prev, Date.now()))} className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold tabular-nums ${TACTILE_BTN} ${FOCUS_RING} ${state.deadlineTimer.running ? "border-good bg-good-soft text-good" : "border-line bg-panel text-fg hover:border-accent"}`}>
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span aria-hidden="true">{formatOffice2dTimerClock(state.deadlineTimer.remainingSec)}</span>
            {state.deadlineTimer.running ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
          </button>

          <button type="button" data-testid="office2d-pro-sound-toggle-btn" aria-label="발소리 및 공간 음향" aria-pressed={!state.soundMuted} onClick={() => { if (state.soundMuted) ensureAudioContextOnGesture(); setState((prev) => ({ ...prev, soundMuted: !prev.soundMuted })); }} className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${state.soundMuted ? "text-fg-2" : "text-fg hover:border-accent"}`}>
            {state.soundMuted ? <VolumeX className="h-3.5 w-3.5" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
            <span aria-hidden="true">{state.soundMuted ? "음소거" : "발소리 켜짐"}</span>
          </button>

          {onClose ? (
            <button
              type="button"
              data-testid="office2d-pro-close-btn"
              onClick={onClose}
              className={`inline-flex min-h-11 items-center rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg hover:border-accent ${TACTILE_BTN} ${FOCUS_RING}`}
            >
              닫기
            </button>
          ) : null}
        </div>
      </div>

      {/* 상시 마운트된 라이브 리전: 첫 상태 알림도 스크린리더가 놓치지 않는다 */}
      <p
        aria-live="polite"
        aria-atomic="true"
        data-testid="office2d-pro-status-notice"
        className={
          state.lastWorkActionNoticeKo
            ? "rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg"
            : "sr-only"
        }
      >
        {state.lastWorkActionNoticeKo ?? ""}
      </p>

      {state.viewMode === "2d-map" ? (
        <div
          id="office2d-pro-panel-2d-map"
          role="tabpanel"
          aria-labelledby="office2d-pro-tab-2d-map"
          className="space-y-3"
        >
          <div className="relative overflow-hidden rounded-xl border border-line bg-panel p-2">
            <svg viewBox="0 0 720 360" role="img" aria-label="2D 실무 협업 스튜디오 플로어 맵" data-testid="office2d-pro-floor-svg" className="h-64 w-full select-none rounded-lg bg-canvas">
              {DEFAULT_OFFICE2D_FLOOR_ZONES.slice().reverse().map((zone) => (
                <g key={zone.id}>
                  <rect x={zone.minX} y={zone.minY} width={zone.maxX - zone.minX} height={zone.maxY - zone.minY} rx={8} fill={FLOOR_ZONE_FILLS[zone.material] ?? "oklch(0.95 0.02 78)"} stroke="var(--color-line)" strokeWidth="1" />
                  <text x={zone.minX + 10} y={zone.minY + 18} fontSize="10" fontWeight="600" fill="var(--color-fg-2)">
                    {OFFICE2D_FLOOR_MATERIAL_SPECS[zone.material].labelKo}
                  </text>
                </g>
              ))}

              {state.physics.privateRooms.map((room) => (
                <g key={room.id}>
                  <rect x={room.minX} y={room.minY} width={room.maxX - room.minX} height={room.maxY - room.minY} rx={10} fill="none" stroke="var(--color-accent)" strokeWidth="2" />
                  <text x={room.minX + 10} y={room.maxY - 10} fontSize="10" fontWeight="700" fill="var(--color-accent)">
                    {room.labelKo} (외부 방음 0%)
                  </text>
                </g>
              ))}

              {state.physics.walls.map((wall) => (
                <rect key={wall.id} x={snapToDevicePixel(wall.minX, dpr)} y={snapToDevicePixel(wall.minY, dpr)} width={Math.max(4, wall.maxX - wall.minX)} height={Math.max(4, wall.maxY - wall.minY)} rx={4} fill="var(--color-fg-3)" />
              ))}

              {renderQueue.map((item) => {
                if (item.kind === "prop") {
                  return (
                    <g key={item.id} transform={`translate(${item.snappedX} ${item.snappedY})`} data-testid={`office2d-pro-prop-${item.id}`}>
                      <circle r={item.radius} fill="var(--color-raised)" stroke="var(--color-fg-2)" strokeWidth="1.4" />
                      <text y={item.radius + 10} textAnchor="middle" fontSize="9" fill="var(--color-fg-2)">{item.labelKo}</text>
                    </g>
                  );
                }
                if ("isSelf" in item) {
                  return (
                    <g key="self" transform={`translate(${item.snappedX} ${item.snappedY})`} data-testid="office2d-pro-self-avatar">
                      <circle r="20" fill="none" stroke="var(--color-accent)" strokeWidth="1.6" strokeDasharray="4 3" />
                      <g transform="translate(-20 -28)">
                        <Office2dAvatarSvg look={state.selfLook} pose={state.selfPoseState.pose} expression={state.selfPoseState.expression} frameIndex={state.selfPoseState.frameIndex} reducedMotion={reducedMotion} sizePx={40} />
                      </g>
                      <text y="24" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-accent)">나 ({activePoseSpec.labelKo})</text>
                    </g>
                  );
                }
                const mate = item.teammate;
                return (
                  <g key={mate.memberId} transform={`translate(${item.snappedX} ${item.snappedY})`} data-testid={`office2d-pro-mate-${mate.memberId}`} onClick={() => setState((prev) => teleportToTeammateDesk(prev, mate.memberId))} className="cursor-pointer">
                    <g transform="translate(-19 -26)">
                      <Office2dAvatarSvg look={mate.look} pose={mate.pose} expression={mate.expression} reducedMotion={reducedMotion} sizePx={38} />
                    </g>
                    <text y="22" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--color-fg)">{mate.displayNameKo} · {mate.progressPercent}%</text>
                  </g>
                );
              })}
            </svg>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1" role="group" aria-label="아바타 2D 이동 컨트롤">
                {(
                  [
                    ["left", "왼쪽 이동", -1, 0, ArrowLeft],
                    ["up", "위쪽 이동", 0, -1, ArrowUp],
                    ["down", "아래쪽 이동", 0, 1, ArrowDown],
                    ["right", "오른쪽 이동", 1, 0, ArrowRight],
                  ] as const
                ).map(([dir, aria, dx, dy, Icon]) => (
                  <button key={dir} type="button" data-testid={`office2d-pro-move-${dir}`} aria-label={aria} onClick={() => handleNudge(dx, dy)} className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-card text-fg hover:border-accent ${TACTILE_BTN} ${FOCUS_RING}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {state.teammates.map((mate) => (
                  <button key={mate.memberId} type="button" data-testid={`office2d-pro-teleport-${mate.memberId}`} onClick={() => setState((prev) => teleportToTeammateDesk(prev, mate.memberId))} className={`min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg hover:border-accent ${TACTILE_BTN} ${FOCUS_RING}`}>
                    {mate.displayNameKo} 옆으로
                  </button>
                ))}
              </div>
            </div>
          </div>

          {nearbyDesk ? (
            <div data-testid="office2d-pro-nearby-desk-card" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent bg-accent-soft/40 p-3">
              <div className="flex items-center gap-3">
                <Office2dAvatarSvg look={nearbyDesk.teammate.look} pose={nearbyDesk.teammate.pose} expression={nearbyDesk.teammate.expression} reducedMotion={reducedMotion} sizePx={48} label={`${nearbyDesk.teammate.displayNameKo} 아바타`} />
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-fg">{nearbyDesk.teammate.displayNameKo} · {nearbyDesk.teammate.roleKo}</p>
                  <p className="text-xs text-fg-2 tabular-nums">
                    {nearbyDesk.teammate.episodeLabel} · {OFFICE2D_PIPELINE_STAGE_LABELS[nearbyDesk.teammate.pipelineStage].ko} · 진행률 {nearbyDesk.teammate.progressPercent}% ({nearbyDesk.teammate.cutLabel})
                  </p>
                  {nearbyDesk.audio ? (
                    <p className="text-[11px] text-fg-2 tabular-nums">
                      거리 {nearbyDesk.distancePx}px · 벽 차폐 {nearbyDesk.audio.wallOcclusionCount}회 · 음향 대역 {nearbyDesk.audio.lowpassCutoffHz.toLocaleString("ko-KR")}Hz
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {nearbyDesk.actions.map((action) => {
                  const reasonId = action.disabled && action.disabledReasonKo
                    ? `office2d-pro-action-reason-${action.id}`
                    : undefined;
                  return (
                    <span key={action.id} className="inline-flex">
                      <button
                        type="button"
                        disabled={action.disabled}
                        title={action.disabledReasonKo}
                        aria-describedby={reasonId}
                        data-testid={`office2d-pro-desk-action-${action.id}`}
                        onClick={() => triggerWorkAction(action.id, nearbyDesk.teammate)}
                        className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${TACTILE_BTN} ${FOCUS_RING} ${
                          action.disabled ? "cursor-not-allowed border-line bg-panel text-fg-2 opacity-60" : "border-accent bg-card text-accent hover:bg-accent-soft"
                        }`}
                      >
                        {action.id === "open-cut-pin-review" ? <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" /> : action.id === "open-version-compare" ? <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" /> : <Headphones className="h-3.5 w-3.5" aria-hidden="true" />}
                        <span>{action.labelKo}</span>
                      </button>
                      {reasonId ? <span id={reasonId} className="sr-only">{action.disabledReasonKo}</span> : null}
                    </span>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-2">
              동료 책상 버튼을 누르거나 가까이 걸어가면 진행 중인 원고·컷 핀 리뷰 카드가 바로 열려요.
            </p>
          )}
        </div>
      ) : (
        <Office2dCompactTeamList
          teammates={state.teammates}
          peerAudios={spatialAudio.peers}
          reducedMotion={reducedMotion}
          onTeleportToDesk={(memberId) =>
            setState((prev) => setOffice2dViewMode(teleportToTeammateDesk(prev, memberId), "2d-map"))
          }
          onWorkAction={triggerWorkAction}
        />
      )}

      <Office2dProLoungePropsCard
        activePose={state.selfPoseState.pose}
        activePropId={activePropId}
        cutNotes={cutNotes}
        activeCutLabel={nearbyDesk?.teammate.cutLabel ?? state.deadlineTimer.episodeTargetLabel}
        onActivateProp={handleActivateProp}
        onAddCutNote={({ messageKo, targetRoute }) => setCutNotes((prev) => appendAsyncCutFeedbackNote(prev, { cutLabel: nearbyDesk?.teammate.cutLabel ?? state.deadlineTimer.episodeTargetLabel, messageKo, targetRoute }))}
        onToggleCutNote={(id) => setCutNotes((prev) => toggleAsyncCutFeedbackResolved(prev, id))}
        onOpenRoute={(route, cutLabel) => {
          setState((prev) => ({ ...prev, lastWorkActionNoticeKo: `${cutLabel}을(를) ${route} 작업실로 연결했어요.` }));
          onOpenStudioRoute?.(route, cutLabel);
        }}
      />

      <Office2dAvatarCustomizerDetails
        look={state.selfLook}
        poseState={state.selfPoseState}
        reducedMotion={reducedMotion}
        selectedPresetId={selectedPresetId}
        onSelectPreset={(preset) => {
          setSelectedPresetId(preset.id);
          setState((prev) => ({ ...prev, lastWorkActionNoticeKo: `${preset.nameKo}(${preset.roleKo}) 캐릭터로 전환했어요.` }));
        }}
        onChangeLook={(nextLook) => { setSelectedPresetId(null); setState((prev) => ({ ...prev, selfLook: nextLook })); }}
        onChangePose={(pose) => setState((prev) => ({ ...prev, selfPoseState: { ...prev.selfPoseState, pose, frameIndex: 0 } }))}
        onChangeExpression={(expression) => setState((prev) => ({ ...prev, selfPoseState: { ...prev.selfPoseState, expression } }))}
        onRandomLook={handleRandomLook}
      />

      <details data-testid="office2d-pro-physics-audio-details" className="overflow-hidden rounded-xl border border-line bg-panel">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 py-2 text-xs font-semibold text-fg [&::-webkit-details-marker]:hidden">
          <span>타이머 설정 · 2D 물리·벽체 음향·발소리 상태</span>
          <span className="tabular-nums text-[11px] text-fg-2">근접 대화 {spatialAudio.nearbyTalkPeerIds.length}명 · SoA {soaBuffer.length / OFFICE2D_WASM64_BODY_STRIDE}강체</span>
        </summary>
        <div className="space-y-2 border-t border-line bg-card p-3 text-xs text-fg-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-fg">마감 타이머 프리셋:</span>
            {([["pomodoro-25", "25분 집중"], ["sprint-50", "50분 마감"], ["break-5", "5분 스트레칭"]] as const).map(([mode, labelKo]) => (
              <button key={mode} type="button" aria-pressed={state.deadlineTimer.mode === mode} data-testid={`office2d-pro-timer-preset-${mode}`} onClick={() => setState((prev) => setOffice2dDeadlineTimerMode(prev, mode))} className={`min-h-11 rounded-lg border px-2.5 text-xs font-medium ${TACTILE_BTN} ${FOCUS_RING} ${state.deadlineTimer.mode === mode ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg"}`}>{labelKo}</button>
            ))}
          </div>
          <p className="tabular-nums">내 좌표 ({Math.round(state.physics.avatar.x)}, {Math.round(state.physics.avatar.y)}) · 바닥 {floorSpec.labelKo} · {state.lastFootstep ? `최근 발걸음 #${state.lastFootstep.stepIndex} (${state.lastFootstep.foot === "left" ? "왼발" : "오른발"})` : "이동 시 바닥 재질별 발소리가 재생돼요"} · {reducedMotion ? "모션 줄이기 적용 중" : "부드러운 2D 모션 활성"}</p>
        </div>
      </details>
    </section>
  );
}
