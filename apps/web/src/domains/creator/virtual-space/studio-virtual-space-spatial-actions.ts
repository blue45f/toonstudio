import type { StudioWorldInteractionDefinition, StudioWorldRoomDefinition } from "./studio-virtual-space-world-manifest";

export type StudioSpatialActionRisk = "inspect" | "collaborative" | "authority";
export type StudioSpatialActionId =
  | "primary"
  | "work-inbox"
  | "sessions"
  | "board"
  | "people"
  | "team-hub"
  | "today-board"
  | "schedule"
  | "huddle"
  | "booth-booking"
  | "project-overview"
  | "project-settings"
  | "production-control"
  | "quality-control"
  | "release-center"
  | "waterfall-splash"
  | "make-wish"
  | "take-photo"
  | "release-petals"
  | "toggle-lanterns"
  | "pet-animal"
  | "ring-gong"
  | "open-customization"
  | "bubble"
  | "spotlight"
  | "live-annotation"
  | "town-hub"
  | "mini-game"
  | "open-draw-studio"
  | "open-bg3d-studio";

export interface StudioSpatialAction {
  readonly id: StudioSpatialActionId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  readonly risk: StudioSpatialActionRisk;
  readonly recommended?: boolean;
}

const action = (value: StudioSpatialAction): StudioSpatialAction => Object.freeze(value);
const COMMON: Readonly<Record<Exclude<StudioSpatialActionId, "primary">, StudioSpatialAction>> = Object.freeze({
  "work-inbox": action({ id: "work-inbox", labelKo: "내 작업·검수함", labelEn: "My work & reviews", descriptionKo: "현재 프로젝트의 담당 작업과 검수 요청을 확인해요.", descriptionEn: "Check assignments and review requests for this project.", risk: "inspect" }),
  sessions: action({ id: "sessions", labelKo: "공동 작업 세션", labelEn: "Work sessions", descriptionKo: "대본 리딩, 콘티, 검수 세션을 준비하거나 이어가요.", descriptionEn: "Prepare or continue reading, storyboard and review sessions.", risk: "collaborative" }),
  board: action({ id: "board", labelKo: "공유 화이트보드", labelEn: "Shared whiteboard", descriptionKo: "근처 팀원과 P2P 보드를 열어요.", descriptionEn: "Open the P2P board with nearby teammates.", risk: "collaborative" }),
  people: action({ id: "people", labelKo: "근처 사람과 대화", labelEn: "Talk to nearby people", descriptionKo: "주변 팀원에게 인사, 대화, 동행을 요청해요.", descriptionEn: "Greet nearby teammates or request a conversation or follow.", risk: "collaborative" }),
  "team-hub": action({ id: "team-hub", labelKo: "팀, 그룹, 초대", labelEn: "Teams, groups & invites", descriptionKo: "제작 그룹을 만들고 팀원을 초대하거나 프로젝트를 배정해요.", descriptionEn: "Create production groups, invite teammates and assign projects.", risk: "authority" }),
  "today-board": action({ id: "today-board", labelKo: "오늘의 일정·다음 작업", labelEn: "Today & next work", descriptionKo: "마감, 검수, 회의와 다음 작업을 한 번에 확인해요.", descriptionEn: "See deadlines, reviews, meetings and the next useful action.", risk: "inspect" }),
  schedule: action({ id: "schedule", labelKo: "제작 일정 열기", labelEn: "Open production schedule", descriptionKo: "프로젝트 일정과 마감 계획을 열어요.", descriptionEn: "Open the project schedule and delivery plan.", risk: "inspect" }),
  huddle: action({ id: "huddle", labelKo: "회의·통화 준비", labelEn: "Prepare meeting", descriptionKo: "참여자 동의를 받은 뒤 음성·영상 장치를 직접 선택해요.", descriptionEn: "Request participant consent, then explicitly choose audio and video devices.", risk: "collaborative" }),
  "booth-booking": action({ id: "booth-booking", labelKo: "녹음부스 예약", labelEn: "Book the recording booth", descriptionKo: "회의실 안 녹음부스의 예약 현황을 확인하고 시간을 예약한 뒤 그 자리에서 녹음을 준비해요.", descriptionEn: "Check recording-booth availability, reserve a time slot and get ready to record right there.", risk: "inspect" }),
  "project-overview": action({ id: "project-overview", labelKo: "프로젝트 현황", labelEn: "Project overview", descriptionKo: "에피소드, 작업, 리스크와 진행률을 확인해요.", descriptionEn: "Inspect episodes, tasks, risks and project progress.", risk: "inspect" }),
  "project-settings": action({ id: "project-settings", labelKo: "프로젝트 설정", labelEn: "Project settings", descriptionKo: "권한과 프로젝트 연결 설정을 확인해요.", descriptionEn: "Review permissions and project integration settings.", risk: "authority" }),
  "production-control": action({ id: "production-control", labelKo: "프로덕션 관제실", labelEn: "Production control", descriptionKo: "병목, 일정, 작업 배정과 제작 상태를 확인해요.", descriptionEn: "Inspect bottlenecks, schedule, assignments and production state.", risk: "inspect" }),
  "quality-control": action({ id: "quality-control", labelKo: "최종 QC 체크", labelEn: "Final quality control", descriptionKo: "미해결 검수, 원고 상태와 출고 전 체크리스트를 확인해요.", descriptionEn: "Check unresolved reviews, manuscript state and pre-delivery quality gates.", risk: "inspect" }),
  "release-center": action({ id: "release-center", labelKo: "출고·내보내기", labelEn: "Release & export", descriptionKo: "최종 승인 후 플랫폼별 내보내기 절차로 이동해요.", descriptionEn: "Continue to platform export after final approval.", risk: "authority" }),
  "waterfall-splash": action({ id: "waterfall-splash", labelKo: "물장난하기", labelEn: "Splash water", descriptionKo: "폭포 안개와 물결 이펙트를 가까이에서 실행해요.", descriptionEn: "Trigger waterfall mist and ripples nearby.", risk: "inspect", recommended: true }),
  "make-wish": action({ id: "make-wish", labelKo: "소원 빌기", labelEn: "Make a wish", descriptionKo: "분수·폭포에 별빛 소원 이펙트를 남겨요.", descriptionEn: "Leave a starlight wish effect at the fountain or falls.", risk: "inspect" }),
  "take-photo": action({ id: "take-photo", labelKo: "기념 사진", labelEn: "Take a photo", descriptionKo: "현재 장소에서 카메라 플래시와 프레임 이펙트를 실행해요.", descriptionEn: "Trigger a camera flash and frame effect at this landmark.", risk: "inspect" }),
  "release-petals": action({ id: "release-petals", labelKo: "꽃잎 날리기", labelEn: "Release petals", descriptionKo: "정원 주변에 꽃잎 파티클을 흩뿌려요.", descriptionEn: "Release petal particles around the garden.", risk: "inspect" }),
  "toggle-lanterns": action({ id: "toggle-lanterns", labelKo: "조명 밝히기", labelEn: "Light the lanterns", descriptionKo: "주변 조명을 잠시 더 밝게 만들어요.", descriptionEn: "Brighten nearby lanterns for a short time.", risk: "inspect" }),
  "pet-animal": action({ id: "pet-animal", labelKo: "고양이 쓰다듬기", labelEn: "Pet the cat", descriptionKo: "주변 동물과 상호작용하고 하트 이펙트를 표시해요.", descriptionEn: "Interact with a nearby animal and show a heart effect.", risk: "inspect" }),
  "ring-gong": action({ id: "ring-gong", labelKo: "완료 축하 공 울리기", labelEn: "Ring the celebration gong", descriptionKo: "완료를 축하하는 파동 이펙트를 실행해요.", descriptionEn: "Trigger a celebration wave for completed work.", risk: "collaborative" }),
  "open-customization": action({ id: "open-customization", labelKo: "이 공간 꾸미기", labelEn: "Customize this space", descriptionKo: "안전한 내장 오브젝트와 캐릭터 액세서리를 선택해요.", descriptionEn: "Choose safe bundled objects and character accessories.", risk: "inspect" }),
  bubble: action({ id: "bubble", labelKo: "근처 소그룹 대화", labelEn: "Nearby group chat", descriptionKo: "근처 팀원 최대 세 명과, 참여자 전원이 명단을 확인하고 동의한 뒤 임시 대화를 시작해요.", descriptionEn: "Start a temporary conversation with up to three nearby teammates once everyone has reviewed and accepted the participant list.", risk: "collaborative" }),
  spotlight: action({ id: "spotlight", labelKo: "Spotlight 발표", labelEn: "Spotlight presentation", descriptionKo: "현재 동의한 대화 그룹을 대상으로 무대 발표 모드를 준비해요.", descriptionEn: "Prepare stage presentation mode for the currently consenting conversation.", risk: "collaborative" }),
  "live-annotation": action({ id: "live-annotation", labelKo: "라이브 화면 주석", labelEn: "Live annotation", descriptionKo: "펜·메모를 P2P로 공유해요.", descriptionEn: "Share pen and notes over P2P.", risk: "collaborative" }),
  "town-hub": action({ id: "town-hub", labelKo: "마을 활동·퀘스트", labelEn: "Town activities & quests", descriptionKo: "이벤트, 팀 자리, 미니게임과 블루프린트를 확인해요.", descriptionEn: "Explore events, desk pods, mini-games and blueprints.", risk: "inspect" }),
  "mini-game": action({ id: "mini-game", labelKo: "미니게임 한 판", labelEn: "Play a mini-game", descriptionKo: "제작 공간 패널에서 짧은 미니게임과 퀘스트를 열어요.", descriptionEn: "Open short mini-games and quests in the production-space panel.", risk: "inspect", recommended: true }),
  "open-draw-studio": action({ id: "open-draw-studio", labelKo: "작화 캔버스(/studio) 열기", labelEn: "Open Drawing Studio (/studio)", descriptionKo: "현재 작업 중인 원고·선화 캔버스로 바로 이동해 작업을 이어가요.", descriptionEn: "Jump directly to the 2D drawing canvas to continue your cut.", risk: "inspect", recommended: true }),
  "open-bg3d-studio": action({ id: "open-bg3d-studio", labelKo: "3D 배경·컷 리뷰(/studio/bg3d)", labelEn: "Open 3D Cut Studio (/studio/bg3d)", descriptionKo: "3D 배경 조형과 카메라 컷 리뷰 화면으로 바로 연결해요.", descriptionEn: "Connect directly to 3D background staging and cut review.", risk: "inspect" }),
});

export interface StudioSpatialActionContext {
  /** 개인 공간이면 팀·초대·대화처럼 동료가 필요한 동작과 프로젝트 전용 도구를 뺀다. */
  readonly personal: boolean;
  /** 근처(대화 거리 안) 팀원 수. 0이면 근처 소그룹 대화를 제안하지 않는다. */
  readonly nearbyPeerCount: number;
}

/** 개인 공간에서도 의미가 있는 동작. 나머지는 팀 프로젝트 공간이나 동료가 필요하다. */
const PERSONAL_ACTIONS: ReadonlySet<StudioSpatialActionId> = new Set<StudioSpatialActionId>([
  "primary", "booth-booking", "waterfall-splash", "make-wish", "take-photo", "release-petals", "toggle-lanterns",
  "pet-animal", "ring-gong", "open-customization", "town-hub", "mini-game", "open-draw-studio", "open-bg3d-studio",
]);

function primary(interaction: StudioWorldInteractionDefinition): StudioSpatialAction {
  return action({
    id: "primary",
    labelKo: interaction.labelKo,
    labelEn: interaction.labelEn,
    descriptionKo: "이 오브젝트에 연결된 기본 제작 기능을 열어요.",
    descriptionEn: "Open the primary production tool connected to this object.",
    risk: interaction.action === "live" ? "collaborative" : "inspect",
    recommended: true,
  });
}

function unique(values: readonly StudioSpatialAction[]): readonly StudioSpatialAction[] {
  return Object.freeze(values.filter((candidate, index, all) => all.findIndex((other) => other.id === candidate.id) === index));
}

/** A world object offers explicit choices; proximity never performs the action by itself. */
export function studioSpatialActions(
  interaction: StudioWorldInteractionDefinition,
  room: StudioWorldRoomDefinition | undefined,
  context?: StudioSpatialActionContext,
): readonly StudioSpatialAction[] {
  const actions = baseSpatialActions(interaction, room);
  if (!context) return actions;
  const scoped = actions.filter((candidate) => (context.personal ? PERSONAL_ACTIONS.has(candidate.id) : true)
    && !(candidate.id === "bubble" && context.nearbyPeerCount <= 0));
  return Object.freeze(scoped.length ? scoped : actions.filter((candidate) => candidate.id === "primary"));
}

/**
 * 탭한 대상의 기본 동작. 첫 동작이 살펴보기(inspect)일 때만 바로 열고,
 * 권한·협업 동작이면 null을 돌려줘 액션 시트(2단계 확인)로 간다.
 * 근접 E키 경로는 이 함수를 거치지 않고 시트를 그대로 쓴다.
 */
export function studioTappedInteractionDefaultAction(
  interaction: StudioWorldInteractionDefinition,
  room: StudioWorldRoomDefinition | undefined,
  context?: StudioSpatialActionContext,
): StudioSpatialAction | null {
  const first = studioSpatialActions(interaction, room, context)[0];
  return first && first.risk === "inspect" ? first : null;
}

function baseSpatialActions(
  interaction: StudioWorldInteractionDefinition,
  room: StudioWorldRoomDefinition | undefined,
): readonly StudioSpatialAction[] {
  const id = `${interaction.id}:${room?.id ?? interaction.zoneId}`.toLowerCase();
  if (/arcade-cabinet/u.test(id)) return unique([
    COMMON["mini-game"], COMMON["take-photo"], COMMON["town-hub"],
  ]);
  if (/whiteboard/u.test(id)) return unique([
    primary(interaction), COMMON.board, COMMON.sessions, COMMON["live-annotation"],
  ]);
  if (/-cat\b/u.test(id)) return unique([
    COMMON["pet-animal"], COMMON["take-photo"],
  ]);
  if (/environment-.*falls/u.test(id)) return unique([
    COMMON["waterfall-splash"], COMMON["make-wish"], COMMON["take-photo"], COMMON["open-customization"],
  ]);
  if (/creator-fountain/u.test(id)) return unique([
    COMMON["make-wish"], COMMON["waterfall-splash"], COMMON["take-photo"], COMMON["open-customization"],
  ]);
  if (/garden/u.test(id)) return unique([
    COMMON["release-petals"], COMMON["take-photo"], COMMON["open-customization"],
  ]);
  if (/market|treehouse/u.test(id)) return unique([
    COMMON["open-customization"], COMMON.people, COMMON["take-photo"],
  ]);
  if (/observatory/u.test(id)) return unique([
    COMMON["toggle-lanterns"], COMMON["take-photo"], COMMON["make-wish"],
  ]);
  if (/gong/u.test(id)) return unique([
    COMMON["ring-gong"], COMMON["take-photo"], COMMON.people,
  ]);
  if (/event-stage/u.test(id)) return unique([
    COMMON.spotlight, COMMON["live-annotation"], COMMON["release-petals"], COMMON.huddle, COMMON.people,
  ]);
  const values: StudioSpatialAction[] = [primary(interaction)];
  switch (interaction.action) {
    case "story": values.push(COMMON.sessions, COMMON["today-board"], COMMON["project-overview"]); break;
    case "comic": values.push(COMMON.sessions, COMMON.board, COMMON["work-inbox"]); break;
    case "canvas": values.push(COMMON.board, COMMON.sessions, COMMON["work-inbox"]); break;
    case "review": values.push(COMMON["work-inbox"], COMMON.sessions, COMMON["quality-control"]); break;
    case "assets": values.push(COMMON["work-inbox"], COMMON["project-overview"]); break;
    case "live": values.push(COMMON.huddle, COMMON.sessions, COMMON.people, COMMON.board, COMMON.spotlight); break;
    case "community": values.push(COMMON.bubble, COMMON.people, COMMON["team-hub"], COMMON["town-hub"]); break;
    case "assistant": values.push(COMMON["today-board"], COMMON["production-control"], COMMON.schedule); break;
  }
  if (/meeting|conference|huddle/u.test(id)) {
    values.push(COMMON.huddle, COMMON.sessions, COMMON.people);
    // 녹음부스는 회의실 안에 있고(기본 월드 기준) 예약 패널이 곧 녹음 게이트다.
    // 콘솔에서 예약까지 바로 이어져야 하므로, 회의 콘솔에서는 무대 발표(spotlight)보다
    // 부스 예약을 앞세운다(동작 상한 6개 안에서 자리를 맞바꾼다).
    const spotlightIndex = values.findIndex((item) => item.id === "spotlight");
    if (spotlightIndex >= 0) values.splice(spotlightIndex, 0, COMMON["booth-booking"]);
    else values.push(COMMON["booth-booking"]);
  }
  if (/team|reception|lobby|concierge/u.test(id)) values.push(COMMON["team-hub"], COMMON["today-board"]);
  if (/schedule|calendar|producer|control/u.test(id)) values.push(COMMON.schedule, COMMON["production-control"]);
  if (/qc|quality/u.test(id)) values.push(COMMON["quality-control"], COMMON["work-inbox"]);
  if (/release|export|delivery/u.test(id)) values.push(COMMON["release-center"], COMMON["quality-control"]);
  if (/desk|settings/u.test(id)) values.push(COMMON["work-inbox"], COMMON["project-settings"]);
  if (/^hq-(?:bg3d|review)/u.test(id)) values.unshift(COMMON["open-bg3d-studio"], COMMON["open-draw-studio"]);
  if (/^hq-story-tablet/u.test(id)) values.unshift(COMMON["open-draw-studio"], COMMON["open-bg3d-studio"]);
  return unique(values).slice(0, 6);
}
