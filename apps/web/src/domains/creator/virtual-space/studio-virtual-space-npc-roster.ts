/**
 * 가상 스튜디오 기본·확장 상주 NPC 프로필과 활동 앵커 정의.
 */

import type {
  StudioVirtualSpaceFacing,
  StudioVirtualSpacePoint,
} from "./studio-virtual-space-model";
import type { StudioWorldNpcActivityAnchor } from "./studio-virtual-space-npc-activity";
import type { StudioWorldNpcDefinition } from "./studio-virtual-space-world-manifest";

export const DEFAULT_NPC_ACTIVITY_PROFILES = [
  { id: "studio-guide", roomId: "lobby", points: [[700, 910], [865, 910], [780, 865]], facing: "down" },
  { id: "studio-producer", roomId: "production", points: [[900, 195], [730, 195], [900, 80]], facing: "left" },
  { id: "studio-editor", roomId: "review", points: [[905, 485], [725, 485], [905, 330]], facing: "left" },
  { id: "studio-artist", roomId: "drawing", points: [[585, 480], [395, 480], [585, 330]], facing: "left" },
  { id: "studio-archivist", roomId: "assets", points: [[270, 205], [110, 205], [270, 75]], facing: "left" },
  { id: "studio-cafe", roomId: "lounge", points: [[570, 745], [390, 745], [570, 615]], facing: "left" },
  { id: "studio-security", roomId: "meeting", points: [[1200, 820], [1010, 820], [1200, 620]], facing: "left" },
  { id: "studio-host", roomId: "live", points: [[880, 790], [660, 790], [880, 615]], facing: "left" },
] as const;

export const DEFAULT_NPC_ACTIVITY_ANCHORS: readonly StudioWorldNpcActivityAnchor[] =
  DEFAULT_NPC_ACTIVITY_PROFILES.flatMap((profile) => profile.points.map(([x, y], index): StudioWorldNpcActivityAnchor => ({
    id: profile.id + "-" + index,
    roomId: profile.roomId,
    approachPoint: { x: x - 18, y },
    anchorPoint: { x, y },
    exitPoint: { x: x + 18, y },
    facing: (index === 2 ? "down" : profile.facing) as StudioVirtualSpaceFacing,
    activity: index === 0 ? "work" : index === 1 ? "inspect" : "rest",
    animation: profile.id === "studio-artist" && index === 0 ? "draw"
      : (["studio-producer", "studio-editor", "studio-archivist"].includes(profile.id) && index < 2) ? "review"
        : profile.id === "studio-host" && index === 0 ? "draw"
          : "idle",
    minDurationMs: index === 0 ? 18_000 : 7_000,
    maxDurationMs: index === 0 ? 36_000 : 16_000,
  })));

export const EXTRA_NPC_ACTIVITY_ANCHORS: readonly StudioWorldNpcActivityAnchor[] = [
  ["studio-guide", "teams", 300, 800, "right", "work", "review"], ["studio-guide", "meeting", 1200, 820, "left", "inspect", "talk"],
  ["studio-producer", "quality", 1210, 485, "left", "work", "review"], ["studio-producer", "review", 935, 485, "left", "inspect", "review"],
  ["studio-editor", "drawing", 610, 485, "left", "inspect", "review"], ["studio-editor", "release", 1210, 205, "left", "rest", "idle"],
  ["studio-artist", "assets", 290, 205, "left", "inspect", "review"], ["studio-artist", "live", 900, 790, "left", "work", "draw"],
  ["studio-archivist", "drawing", 610, 485, "left", "inspect", "review"], ["studio-archivist", "review", 935, 485, "left", "work", "review"],
  ["studio-cafe", "teams", 300, 800, "right", "work", "talk"], ["studio-cafe", "meeting", 1200, 820, "left", "inspect", "talk"],
  ["studio-security", "release", 1210, 205, "left", "inspect", "review"], ["studio-security", "production", 920, 205, "left", "work", "review"],
  ["studio-host", "lobby", 700, 910, "down", "inspect", "talk"], ["studio-host", "release", 1210, 205, "left", "work", "draw"],
].map(([id, roomId, x, y, facing, activity, animation], index) => {
  const localIndex = 3 + index % 2;
  const px = Number(x), py = Number(y);
  const vertical = [290, 610, 920, 935, 1210].includes(px);
  return { id: `${id}-${localIndex}`, roomId: String(roomId),
    approachPoint: vertical ? { x: px, y: py - 12 } : { x: px - 12, y: py },
    anchorPoint: { x: px, y: py },
    exitPoint: vertical ? { x: px, y: py + 12 } : { x: px + 12, y: py },
    facing: facing as StudioVirtualSpaceFacing, activity: activity as StudioWorldNpcActivityAnchor["activity"],
    animation: animation as StudioWorldNpcActivityAnchor["animation"], minDurationMs: activity === "work" ? 18_000 : 7_000,
    maxDurationMs: activity === "work" ? 36_000 : 16_000 };
});

/**
 * 상주 NPC 확장 배치 (VS 120 웨이브 3 — 2026-10-06 기본 매니페스트 채택 완료).
 *
 * 기본 상주 8명이 커버하지 못하던 6개 방(글쓰기·스토리보드·품질·출고·협업·비서)의
 * 상주 NPC다. 6명 모두 프로시저럴 스킨을 쓰며, 채택 전제는 세 가지였다:
 * 캐스트 게이트의 프로시저럴 인정, 비주얼 해석(studioNpcCastSkinByKey)의 프로시저럴 해석,
 * 클립 가용성의 구조 판정.
 *
 * 좌표 원칙: 방 스폰·기존 NPC 앵커로 이미 검증된 지점을 우선 쓰고, 벽에 붙은 지점은
 * 기존 EXTRA 앵커와 같은 세로 오프셋(approach 위·exit 아래) 방식을 쓴다.
 */
interface ResidentNpcPoint {
  readonly x: number;
  readonly y: number;
  /** 벽에 붙은 지점 — 접근/이탈 오프셋을 세로(±12)로 잡는다. */
  readonly vertical?: boolean;
}

interface ResidentNpcProfile {
  readonly id: string;
  readonly roomId: StudioWorldNpcDefinition["roomId"];
  readonly skinKey: string;
  readonly facing: StudioVirtualSpaceFacing;
  readonly speed: number;
  /** [홈, 순찰1, 순찰2] — 기본 프로필과 같은 3점 구성. */
  readonly points: readonly [ResidentNpcPoint, ResidentNpcPoint, ResidentNpcPoint];
  /** 앵커 3개의 애니메이션 [작업, 점검, 휴식]. */
  readonly animations: readonly [StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"]];
}

export const RESIDENT_NPC_PROFILES: readonly ResidentNpcProfile[] = Object.freeze([
  Object.freeze({
    id: "studio-writer", roomId: "writers", skinKey: "npc-mentor", facing: "left", speed: 56,
    points: Object.freeze<readonly [ResidentNpcPoint, ResidentNpcPoint, ResidentNpcPoint]>([
      Object.freeze({ x: 290, y: 485, vertical: true }),
      Object.freeze({ x: 120, y: 485 }),
      Object.freeze({ x: 270, y: 345 }),
    ]),
    animations: Object.freeze<readonly [StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"]]>(["review", "talk", "idle"] as const),
  }),
  Object.freeze({
    id: "studio-docent", roomId: "storyboard", skinKey: "npc-guide", facing: "left", speed: 60,
    points: Object.freeze<readonly [ResidentNpcPoint, ResidentNpcPoint, ResidentNpcPoint]>([
      Object.freeze({ x: 590, y: 205, vertical: true }),
      Object.freeze({ x: 390, y: 205 }),
      Object.freeze({ x: 560, y: 130 }),
    ]),
    animations: Object.freeze<readonly [StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"]]>(["talk", "idle", "idle"] as const),
  }),
  Object.freeze({
    id: "studio-inspector", roomId: "quality", skinKey: "npc-guard", facing: "left", speed: 58,
    points: Object.freeze<readonly [ResidentNpcPoint, ResidentNpcPoint, ResidentNpcPoint]>([
      Object.freeze({ x: 1210, y: 485, vertical: true }),
      Object.freeze({ x: 1040, y: 485 }),
      Object.freeze({ x: 1210, y: 335, vertical: true }),
    ]),
    animations: Object.freeze<readonly [StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"]]>(["review", "review", "idle"] as const),
  }),
  Object.freeze({
    id: "studio-courier", roomId: "release", skinKey: "npc-shopkeeper", facing: "left", speed: 62,
    points: Object.freeze<readonly [ResidentNpcPoint, ResidentNpcPoint, ResidentNpcPoint]>([
      Object.freeze({ x: 1210, y: 205, vertical: true }),
      Object.freeze({ x: 1040, y: 205 }),
      Object.freeze({ x: 1210, y: 80, vertical: true }),
    ]),
    animations: Object.freeze<readonly [StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"]]>(["idle", "talk", "idle"] as const),
  }),
  Object.freeze({
    id: "studio-barista", roomId: "teams", skinKey: "npc-barista", facing: "right", speed: 55,
    points: Object.freeze<readonly [ResidentNpcPoint, ResidentNpcPoint, ResidentNpcPoint]>([
      Object.freeze({ x: 300, y: 800 }),
      Object.freeze({ x: 120, y: 800 }),
      Object.freeze({ x: 300, y: 650 }),
    ]),
    animations: Object.freeze<readonly [StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"]]>(["talk", "idle", "idle"] as const),
  }),
  Object.freeze({
    id: "studio-helper", roomId: "assistant", skinKey: "npc-cleaner", facing: "left", speed: 57,
    points: Object.freeze<readonly [ResidentNpcPoint, ResidentNpcPoint, ResidentNpcPoint]>([
      // 스폰(590,890)에서 서쪽·위쪽으로 살짝 비킨 지점 — 남벽(y908)에 세로 이탈(±12)이 걸리지 않는 자리.
      Object.freeze({ x: 580, y: 885, vertical: true }),
      Object.freeze({ x: 430, y: 890 }),
      Object.freeze({ x: 560, y: 820 }),
    ]),
    animations: Object.freeze<readonly [StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"], StudioWorldNpcActivityAnchor["animation"]]>(["review", "talk", "idle"] as const),
  }),
]);

const RESIDENT_NPC_ACTIVITIES: readonly StudioWorldNpcActivityAnchor["activity"][] = Object.freeze(["work", "inspect", "rest"]);

function residentNpcAnchorFor(profile: ResidentNpcProfile, point: ResidentNpcPoint, index: number): StudioWorldNpcActivityAnchor {
  const approachPoint: StudioVirtualSpacePoint = point.vertical
    ? { x: point.x, y: point.y - 12 }
    : { x: point.x - 18, y: point.y };
  const exitPoint: StudioVirtualSpacePoint = point.vertical
    ? { x: point.x, y: point.y + 12 }
    : { x: point.x + 18, y: point.y };
  return Object.freeze({
    id: `${profile.id}-${index}`,
    roomId: profile.roomId,
    approachPoint,
    anchorPoint: { x: point.x, y: point.y },
    exitPoint,
    facing: index === 2 ? "down" : profile.facing,
    activity: RESIDENT_NPC_ACTIVITIES[index]!,
    animation: profile.animations[index]!,
    minDurationMs: index === 0 ? 18_000 : 7_000,
    maxDurationMs: index === 0 ? 36_000 : 16_000,
  });
}

/** 확장 상주 NPC 6명의 활동 앵커 18개 (NPC당 3개, 기본 프로필과 같은 구성). */
export const STUDIO_RESIDENT_NPC_EXPANSION_ANCHORS: readonly StudioWorldNpcActivityAnchor[] = Object.freeze(
  RESIDENT_NPC_PROFILES.flatMap((profile) => profile.points.map((point, index) => residentNpcAnchorFor(profile, point, index))),
);

/** 확장 상주 NPC 6명의 정의. 홈=1번 지점, 순찰=2·3번 지점, 앵커 id는 -0~-2. */
export const STUDIO_RESIDENT_NPC_EXPANSION: readonly StudioWorldNpcDefinition[] = Object.freeze(
  RESIDENT_NPC_PROFILES.map((profile) => Object.freeze({
    id: profile.id,
    skinKey: profile.skinKey,
    point: { x: profile.points[0].x, y: profile.points[0].y },
    roomId: profile.roomId,
    facing: profile.facing,
    scale: 0.94,
    speed: profile.speed,
    behavior: "patrol" as const,
    patrol: Object.freeze([
      Object.freeze({ x: profile.points[1].x, y: profile.points[1].y }),
      Object.freeze({ x: profile.points[2].x, y: profile.points[2].y }),
    ]),
    activityAnchorIds: Object.freeze([`${profile.id}-0`, `${profile.id}-1`, `${profile.id}-2`]),
  })),
);
