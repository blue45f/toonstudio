/**
 * 실제 웹툰 마감에 도움이 되는 2D 실무 협업 워크스페이스 모델 (Gather · ZEP · SoWork · Kumospace · CRECO 통합).
 *
 * - 방음 격리·책상 근접 판정은 항상 실제 좌표의 룸 기하(findPrivateRoomForPoint)를 정본으로 계산
 * - 이산 이동(nudge)은 stepAvatarPoseExpressionState를 거치고 잔여 속도를 0으로 정리해 드리프트·포즈 고착 방지
 * - 마감 공용 타이머는 종료 타임스탬프(targetEndAtMs) 기반으로 백그라운드 탭 스로틀링 드리프트 0 보장
 */
import {
  assignUniqueTeamAvatarLooks,
  stepAvatarPoseExpressionState,
  type Office2dAvatarExpressionId,
  type Office2dAvatarLook,
  type Office2dAvatarPoseId,
  type Office2dAvatarPoseState,
} from "./office2d-avatar-sprite-system";
import {
  advanceOffice2dFootstepTracker,
  DEFAULT_OFFICE2D_FLOOR_ZONES,
  INITIAL_OFFICE2D_FOOTSTEP_TRACKER,
  resolveOffice2dFloorMaterialAt,
  type Office2dFloorMaterial,
  type Office2dFootstepEvent,
  type Office2dFootstepTrackerState,
} from "./office2d-footstep-foley";
import {
  computeSpatialAudioAndProximity,
  createDefaultOffice2dPhysicsWorld,
  findPrivateRoomForPoint,
  stepOffice2dPhysicsWorld,
  type Office2dPhysicsWorldState,
  type Office2dSpatialAudioSnapshot,
  type Office2dSpatialPeerAudio,
} from "./office2d-physics-and-audio-engine";

export type Office2dPipelineStageId = "conti" | "lineart" | "coloring" | "lettering";

export const OFFICE2D_PIPELINE_STAGE_LABELS: Readonly<
  Record<Office2dPipelineStageId, { readonly ko: string; readonly en: string }>
> = Object.freeze({
  conti: { ko: "콘티", en: "Storyboard" },
  lineart: { ko: "선화", en: "Lineart" },
  coloring: { ko: "채색", en: "Coloring" },
  lettering: { ko: "식자", en: "Lettering" },
});

export type Office2dWorkActionKind =
  | "open-cut-pin-review"
  | "open-version-compare"
  | "start-spatial-huddle";

export interface Office2dTeammateDesk {
  readonly memberId: string;
  readonly displayNameKo: string;
  readonly roleKo: string;
  readonly deskId: string;
  readonly x: number;
  readonly y: number;
  readonly episodeLabel: string;
  readonly pipelineStage: Office2dPipelineStageId;
  readonly progressPercent: number;
  readonly cutLabel: string;
  readonly status: "working" | "review-needed" | "dnd" | "break";
  readonly privateRoomId: string | null;
  readonly look: Office2dAvatarLook;
  readonly pose: Office2dAvatarPoseId;
  readonly expression: Office2dAvatarExpressionId;
}

export interface Office2dNearbyDeskContext {
  readonly teammate: Office2dTeammateDesk;
  readonly distancePx: number;
  readonly audio: Office2dSpatialPeerAudio | null;
  readonly actions: readonly {
    readonly id: Office2dWorkActionKind;
    readonly labelKo: string;
    readonly disabled: boolean;
    readonly disabledReasonKo?: string;
  }[];
}

export type Office2dDeadlineTimerMode = "pomodoro-25" | "sprint-50" | "break-5";

export interface Office2dDeadlineTimerState {
  readonly mode: Office2dDeadlineTimerMode;
  readonly remainingSec: number;
  readonly running: boolean;
  /** 드리프트 방지를 위한 절대 종료 epoch(ms). 일시정지 시 null. */
  readonly targetEndAtMs: number | null;
  readonly episodeTargetLabel: string;
  readonly completedCuts: number;
  readonly totalCuts: number;
}

export type Office2dViewLayoutMode = "2d-map" | "compact-list";

export interface Office2dProWorkspaceState {
  readonly viewMode: Office2dViewLayoutMode;
  readonly physics: Office2dPhysicsWorldState;
  readonly teammates: readonly Office2dTeammateDesk[];
  readonly selfLook: Office2dAvatarLook;
  readonly selfPoseState: Office2dAvatarPoseState;
  readonly dndActive: boolean;
  readonly soundMuted: boolean;
  readonly activeFloorMaterial: Office2dFloorMaterial;
  readonly footstepTracker: Office2dFootstepTrackerState;
  readonly lastFootstep: Office2dFootstepEvent | null;
  readonly lastFootstepEvents: readonly Office2dFootstepEvent[];
  readonly deadlineTimer: Office2dDeadlineTimerState;
  readonly lastWorkActionNoticeKo: string | null;
}

export const OFFICE2D_TIMER_PRESET_SECONDS: Readonly<Record<Office2dDeadlineTimerMode, number>> =
  Object.freeze({
    "pomodoro-25": 25 * 60,
    "sprint-50": 50 * 60,
    "break-5": 5 * 60,
  });

const DESK_PROXIMITY_RADIUS_PX = 148;

export function createDefaultOffice2dProWorkspaceState(
  studioSeed = "toonstudio-deadline-team",
): Office2dProWorkspaceState {
  const physics = createDefaultOffice2dPhysicsWorld();
  const memberIds = ["self", "mate-conti", "mate-lineart", "mate-coloring", "mate-lettering", "mate-pd"];
  const looks = assignUniqueTeamAvatarLooks(memberIds, studioSeed);

  const teammates: readonly Office2dTeammateDesk[] = Object.freeze([
    {
      memberId: "mate-conti",
      displayNameKo: "서연 작가",
      roleKo: "콘티 · 연출",
      deskId: "desk-conti-01",
      x: 112,
      y: 162,
      episodeLabel: "42화",
      pipelineStage: "conti",
      progressPercent: 92,
      cutLabel: "컷 1~64 최종 확인",
      status: "review-needed",
      privateRoomId: null,
      look: looks["mate-conti"]!,
      pose: "draw-at-tablet",
      expression: "idea-lightbulb",
    },
    {
      memberId: "mate-lineart",
      displayNameKo: "도윤 작가",
      roleKo: "메인 선화",
      deskId: "desk-line-02",
      x: 204,
      y: 158,
      episodeLabel: "42화",
      pipelineStage: "lineart",
      progressPercent: 68,
      cutLabel: "컷 24~39 펜선",
      status: "working",
      privateRoomId: null,
      look: looks["mate-lineart"]!,
      pose: "draw-at-tablet",
      expression: "deep-focus",
    },
    {
      memberId: "mate-coloring",
      displayNameKo: "하린 어시스턴트",
      roleKo: "채색 · 조명",
      deskId: "desk-color-03",
      x: 348,
      y: 102,
      episodeLabel: "42화",
      pipelineStage: "coloring",
      progressPercent: 54,
      cutLabel: "컷 12~23 역광 보정",
      status: "working",
      privateRoomId: null,
      look: looks["mate-coloring"]!,
      pose: "sip-coffee",
      expression: "smile",
    },
    {
      memberId: "mate-lettering",
      displayNameKo: "지호 편집",
      roleKo: "식자 · 효과음",
      deskId: "desk-letter-04",
      x: 382,
      y: 256,
      episodeLabel: "42화",
      pipelineStage: "lettering",
      progressPercent: 81,
      cutLabel: "컷 40~58 말풍선 정렬",
      status: "review-needed",
      privateRoomId: null,
      look: looks["mate-lettering"]!,
      pose: "focus-dnd-headphones",
      expression: "question",
    },
    {
      memberId: "mate-pd",
      displayNameKo: "민지 PD",
      roleKo: "담당 프로듀서",
      deskId: "desk-review-05",
      x: 568,
      y: 106,
      episodeLabel: "42화",
      pipelineStage: "conti",
      progressPercent: 100,
      cutLabel: "방음 리뷰실 검수 대기",
      status: "working",
      privateRoomId: "room-private-review",
      look: looks["mate-pd"]!,
      pose: "cheer-finish",
      expression: "thanks",
    },
  ]);

  const initialFloor = resolveOffice2dFloorMaterialAt(
    physics.avatar.x,
    physics.avatar.y,
    DEFAULT_OFFICE2D_FLOOR_ZONES,
  );

  return {
    viewMode: "2d-map",
    physics,
    teammates,
    selfLook: looks.self!,
    selfPoseState: {
      pose: "idle-breathe",
      expression: "smile",
      facing: "down",
      frameIndex: 0,
      elapsedMs: 0,
    },
    dndActive: false,
    soundMuted: false,
    activeFloorMaterial: initialFloor,
    footstepTracker: INITIAL_OFFICE2D_FOOTSTEP_TRACKER,
    lastFootstep: null,
    lastFootstepEvents: [],
    deadlineTimer: {
      mode: "pomodoro-25",
      remainingSec: OFFICE2D_TIMER_PRESET_SECONDS["pomodoro-25"],
      running: false,
      targetEndAtMs: null,
      episodeTargetLabel: "42화 원고 마감",
      completedCuts: 46,
      totalCuts: 64,
    },
    lastWorkActionNoticeKo: null,
  };
}

/** 현재 아바타와 모든 동료 간의 공간 음향·벽 차폐·방음 격리 상태를 기하 좌표 정본으로 계산한다. */
export function computeWorkspaceSpatialAudio(
  state: Office2dProWorkspaceState,
): Office2dSpatialAudioSnapshot {
  return computeSpatialAudioAndProximity({
    listener: {
      id: state.physics.avatar.id,
      x: state.physics.avatar.x,
      y: state.physics.avatar.y,
    },
    peers: state.teammates.map((mate) => ({
      id: mate.memberId,
      x: mate.x,
      y: mate.y,
    })),
    walls: state.physics.walls,
    privateRooms: state.physics.privateRooms,
    talkRadiusPx: 165,
    maxHearRadiusPx: 420,
  });
}

/**
 * 아바타와 가장 가까운 동료 책상을 실제 기하 방음 경계 기준으로 판정하고 원클릭 실무 협업 액션 카드를 구성한다.
 */
export function resolveNearbyTeammateDesk(
  state: Office2dProWorkspaceState,
  spatialAudio?: Office2dSpatialAudioSnapshot,
): Office2dNearbyDeskContext | null {
  const audio = spatialAudio ?? computeWorkspaceSpatialAudio(state);
  const audioByPeer = new Map(audio.peers.map((item) => [item.peerId, item] as const));
  const avatarRoomId =
    findPrivateRoomForPoint(
      state.physics.avatar.x,
      state.physics.avatar.y,
      state.physics.privateRooms,
    )?.id ?? null;

  let nearest: { teammate: Office2dTeammateDesk; distancePx: number } | null = null;
  for (const mate of state.teammates) {
    const mateRoomId =
      findPrivateRoomForPoint(mate.x, mate.y, state.physics.privateRooms)?.id ?? null;
    if (mateRoomId !== avatarRoomId) continue;
    const dist = Math.hypot(mate.x - state.physics.avatar.x, mate.y - state.physics.avatar.y);
    if (dist <= DESK_PROXIMITY_RADIUS_PX && (!nearest || dist < nearest.distancePx)) {
      nearest = { teammate: mate, distancePx: dist };
    }
  }
  if (!nearest) return null;

  const peerAudio = audioByPeer.get(nearest.teammate.memberId) ?? null;
  const huddleDisabled = state.dndActive || nearest.teammate.status === "dnd";

  return {
    teammate: nearest.teammate,
    distancePx: Math.round(nearest.distancePx),
    audio: peerAudio,
    actions: [
      { id: "open-cut-pin-review", labelKo: "컷 핀 리뷰 열기", disabled: false },
      { id: "open-version-compare", labelKo: "버전 비교", disabled: false },
      {
        id: "start-spatial-huddle",
        labelKo: "공간 음성 허들",
        disabled: huddleDisabled,
        disabledReasonKo: state.dndActive
          ? "집중 모드 중에는 음성 허들을 잠시 꺼 두었어요."
          : nearest.teammate.status === "dnd"
            ? "동료가 집중 모드 중이에요."
            : undefined,
      },
    ],
  };
}

/**
 * 원클릭으로 동료 책상 옆으로 순간이동(Teleport)한다.
 * 최종 클램프된 좌표에서 실제 방음실 기하(findPrivateRoomForPoint)를 파생해 룸 ID 불일치를 방지한다.
 */
export function teleportToTeammateDesk(
  state: Office2dProWorkspaceState,
  memberId: string,
): Office2dProWorkspaceState {
  const target = state.teammates.find((mate) => mate.memberId === memberId);
  if (!target) return state;

  const targetGeomRoom = findPrivateRoomForPoint(target.x, target.y, state.physics.privateRooms);
  const offsetX = targetGeomRoom ? -32 : 28;
  let nextX = Math.max(24, Math.min(state.physics.width - 24, target.x + offsetX));
  let nextY = Math.max(24, Math.min(state.physics.height - 24, target.y + 18));

  // 대상이 방음 회의실 내부(경계 근처 포함)에 있으면 방 내부 안전 여백 안으로 클램프한다.
  if (targetGeomRoom) {
    const pad = Math.max(12, state.physics.avatar.radius);
    const minX = Math.min(targetGeomRoom.minX, targetGeomRoom.maxX) + pad;
    const maxX = Math.max(targetGeomRoom.minX, targetGeomRoom.maxX) - pad;
    const minY = Math.min(targetGeomRoom.minY, targetGeomRoom.maxY) + pad;
    const maxY = Math.max(targetGeomRoom.minY, targetGeomRoom.maxY) - pad;
    if (minX <= maxX) nextX = Math.max(minX, Math.min(maxX, nextX));
    if (minY <= maxY) nextY = Math.max(minY, Math.min(maxY, nextY));
  }

  const resolvedRoomId =
    findPrivateRoomForPoint(nextX, nextY, state.physics.privateRooms)?.id ?? null;
  const floorMaterial = resolveOffice2dFloorMaterialAt(nextX, nextY, DEFAULT_OFFICE2D_FLOOR_ZONES);

  return {
    ...state,
    physics: {
      ...state.physics,
      avatar: {
        ...state.physics.avatar,
        x: nextX,
        y: nextY,
        vx: 0,
        vy: 0,
        privateRoomId: resolvedRoomId,
      },
    },
    activeFloorMaterial: floorMaterial,
    lastFootstepEvents: [],
    lastWorkActionNoticeKo: `${target.displayNameKo} 책상(${target.episodeLabel} · ${OFFICE2D_PIPELINE_STAGE_LABELS[target.pipelineStage].ko}) 옆으로 이동했어요.`,
  };
}

/** 방음 회의실 원클릭 입장 / 복귀 토글. */
export function toggleOffice2dPrivateRoom(
  state: Office2dProWorkspaceState,
  roomId = "room-private-review",
): Office2dProWorkspaceState {
  const room = state.physics.privateRooms.find((r) => r.id === roomId);
  if (!room) return state;
  const currentGeomRoom = findPrivateRoomForPoint(
    state.physics.avatar.x,
    state.physics.avatar.y,
    state.physics.privateRooms,
  );
  const currentlyInside = currentGeomRoom?.id === room.id;
  const nextX = currentlyInside ? 184 : Math.round((room.minX + room.maxX) * 0.45);
  const nextY = currentlyInside ? 196 : Math.round((room.minY + room.maxY) * 0.56);
  const resolvedRoomId =
    findPrivateRoomForPoint(nextX, nextY, state.physics.privateRooms)?.id ?? null;
  const nextFloor = resolveOffice2dFloorMaterialAt(nextX, nextY, DEFAULT_OFFICE2D_FLOOR_ZONES);

  return {
    ...state,
    physics: {
      ...state.physics,
      avatar: {
        ...state.physics.avatar,
        x: nextX,
        y: nextY,
        vx: 0,
        vy: 0,
        privateRoomId: resolvedRoomId,
      },
    },
    activeFloorMaterial: nextFloor,
    lastFootstepEvents: [],
    lastWorkActionNoticeKo: currentlyInside
      ? "오픈 작업실로 돌아왔어요."
      : `${room.labelKo}에 입장했어요. 외부와 소리가 완전히 차단돼요.`,
  };
}

/** 집중(DND) 원클릭 토글. */
export function toggleOffice2dDndMode(
  state: Office2dProWorkspaceState,
): Office2dProWorkspaceState {
  const nextDnd = !state.dndActive;
  return {
    ...state,
    dndActive: nextDnd,
    selfPoseState: {
      ...state.selfPoseState,
      pose: nextDnd ? "focus-dnd-headphones" : "idle-breathe",
      expression: nextDnd ? "deep-focus" : "smile",
    },
    lastWorkActionNoticeKo: nextDnd
      ? "집중(방해금지) 모드를 켰어요. 헤드폰 포즈로 전환됐어요."
      : "집중 모드를 끄고 대화 가능 상태로 돌아왔어요.",
  };
}

/** 간편 팀 리스트 모드 ↔ 2D 스튜디오 맵 모드 전환. */
export function setOffice2dViewMode(
  state: Office2dProWorkspaceState,
  viewMode: Office2dViewLayoutMode,
): Office2dProWorkspaceState {
  return { ...state, viewMode };
}

/** 이산 이동 후 정지 상태로 전환(walk-4dir → idle-breathe 또는 DND 헤드폰 유지). */
export function settleOffice2dAvatarIdle(
  state: Office2dProWorkspaceState,
  prefersReducedMotion = false,
): Office2dProWorkspaceState {
  return {
    ...state,
    physics: {
      ...state.physics,
      avatar: { ...state.physics.avatar, vx: 0, vy: 0 },
    },
    selfPoseState: stepAvatarPoseExpressionState(state.selfPoseState, {
      dtMs: 0,
      moving: false,
      dndActive: state.dndActive,
      prefersReducedMotion,
    }),
    lastFootstepEvents: [],
  };
}

/**
 * 아바타 한 걸음 이산 이동 + 물리 충돌·소품 밀기 + 바닥 재질별 발소리 폴리 스텝.
 * - 포즈/프레임은 stepAvatarPoseExpressionState를 통해 DND·reducedMotion을 존중한다.
 * - 이산 클릭 후 아바타 잔여 속도를 0으로 정리해 다음 방향 클릭 시 과거 모멘텀 드리프트를 막는다.
 */
export function nudgeOffice2dAvatar(
  state: Office2dProWorkspaceState,
  input: {
    readonly inputX: number;
    readonly inputY: number;
    readonly dtSec?: number;
    readonly sprint?: boolean;
    readonly prefersReducedMotion?: boolean;
  },
): Office2dProWorkspaceState {
  const dtSec = Number.isFinite(input.dtSec ?? 0.045) && (input.dtSec ?? 0.045) > 0 ? (input.dtSec ?? 0.045) : 0.045;
  const rawX = Number.isFinite(input.inputX) ? input.inputX : 0;
  const rawY = Number.isFinite(input.inputY) ? input.inputY : 0;
  const mag = Math.hypot(rawX, rawY);
  const dirX = mag > 1e-6 ? rawX / mag : 0;
  const dirY = mag > 1e-6 ? rawY / mag : 0;
  const stepSpeed =
    (Number.isFinite(state.physics.avatar.maxSpeed) ? state.physics.avatar.maxSpeed : 220) *
    (input.sprint ? 1.45 : 1);
  // 이산 넛지는 이전 방향 모멘텀을 버리고 요청 방향으로만 즉각 한 걸음 속도 시드 후 정지한다.
  const seededWorld: Office2dPhysicsWorldState = {
    ...state.physics,
    avatar: {
      ...state.physics.avatar,
      vx: dirX * stepSpeed,
      vy: dirY * stepSpeed,
    },
  };
  const step = stepOffice2dPhysicsWorld(seededWorld, {
    inputX: rawX,
    inputY: rawY,
    dtSec,
    sprint: input.sprint,
  });
  const floorMaterial = resolveOffice2dFloorMaterialAt(
    step.state.avatar.x,
    step.state.avatar.y,
    DEFAULT_OFFICE2D_FLOOR_ZONES,
  );
  const footstepRes = advanceOffice2dFootstepTracker(state.footstepTracker, {
    movedDistancePx: step.avatarMovedDistancePx,
    x: step.state.avatar.x,
    y: step.state.avatar.y,
    speedRatio: input.sprint ? 1.45 : 1.0,
    material: floorMaterial,
    muted: state.soundMuted,
    prefersReducedMotion: input.prefersReducedMotion,
  });
  const facing =
    Math.abs(input.inputX) >= Math.abs(input.inputY)
      ? input.inputX < 0 ? "left" : "right"
      : input.inputY < 0 ? "up" : "down";
  const moved = step.avatarMovedDistancePx > 0.5;
  const nextPoseState = stepAvatarPoseExpressionState(state.selfPoseState, {
    dtMs: Math.max(120, dtSec * 1000),
    moving: moved,
    dndActive: state.dndActive,
    facing,
    prefersReducedMotion: input.prefersReducedMotion,
  });

  return {
    ...state,
    physics: {
      ...step.state,
      avatar: { ...step.state.avatar, vx: 0, vy: 0 },
    },
    activeFloorMaterial: floorMaterial,
    footstepTracker: footstepRes.tracker,
    lastFootstep: footstepRes.events.at(-1) ?? state.lastFootstep,
    lastFootstepEvents: footstepRes.events,
    selfPoseState: nextPoseState,
  };
}

/** 마감 공용 타이머 프리셋 변경. */
export function setOffice2dDeadlineTimerMode(
  state: Office2dProWorkspaceState,
  mode: Office2dDeadlineTimerMode,
): Office2dProWorkspaceState {
  return {
    ...state,
    deadlineTimer: {
      ...state.deadlineTimer,
      mode,
      remainingSec: OFFICE2D_TIMER_PRESET_SECONDS[mode],
      running: false,
      targetEndAtMs: null,
    },
  };
}

/** 종료 시각(targetEndAtMs)을 고정해 타이머 시작/일시정지(백그라운드 드리프트 0). */
export function toggleOffice2dDeadlineTimer(
  state: Office2dProWorkspaceState,
  nowMs = Date.now(),
): Office2dProWorkspaceState {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (state.deadlineTimer.running) {
    const synced = syncOffice2dDeadlineTimer(state, safeNow);
    return {
      ...synced,
      deadlineTimer: {
        ...synced.deadlineTimer,
        running: false,
        targetEndAtMs: null,
      },
    };
  }
  const baseRemaining =
    state.deadlineTimer.remainingSec > 0
      ? state.deadlineTimer.remainingSec
      : OFFICE2D_TIMER_PRESET_SECONDS[state.deadlineTimer.mode];
  return {
    ...state,
    deadlineTimer: {
      ...state.deadlineTimer,
      remainingSec: baseRemaining,
      running: true,
      targetEndAtMs: safeNow + baseRemaining * 1000,
    },
  };
}

/** 절대 종료 타임스탬프(targetEndAtMs)와 현재 시각 차이로 남은 초를 드리프트 없이 동기화한다. */
export function syncOffice2dDeadlineTimer(
  state: Office2dProWorkspaceState,
  nowMs = Date.now(),
): Office2dProWorkspaceState {
  if (!state.deadlineTimer.running || state.deadlineTimer.targetEndAtMs === null) {
    return state;
  }
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const diffMs = Math.max(0, state.deadlineTimer.targetEndAtMs - safeNow);
  const nextRemaining = Math.ceil(diffMs / 1000);
  if (nextRemaining === state.deadlineTimer.remainingSec && nextRemaining > 0) {
    return state;
  }
  return {
    ...state,
    deadlineTimer: {
      ...state.deadlineTimer,
      remainingSec: nextRemaining,
      running: nextRemaining > 0,
      targetEndAtMs: nextRemaining > 0 ? state.deadlineTimer.targetEndAtMs : null,
    },
  };
}

/** 델타 초 기반 결정론적 타이머 진행(서브초 deltaSec도 유실하지 않고 반영). */
export function stepOffice2dDeadlineTimer(
  state: Office2dProWorkspaceState,
  deltaSec: number,
): Office2dProWorkspaceState {
  if (!state.deadlineTimer.running || !Number.isFinite(deltaSec) || deltaSec <= 0) {
    return state;
  }
  const nextRemaining = Math.max(0, Number((state.deadlineTimer.remainingSec - deltaSec).toFixed(3)));
  return {
    ...state,
    deadlineTimer: {
      ...state.deadlineTimer,
      remainingSec: nextRemaining,
      running: nextRemaining > 0,
      targetEndAtMs: nextRemaining > 0 ? state.deadlineTimer.targetEndAtMs : null,
    },
  };
}

export function formatOffice2dTimerClock(remainingSec: number): string {
  const safe = Math.max(0, Math.ceil(Number.isFinite(remainingSec) ? remainingSec : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
