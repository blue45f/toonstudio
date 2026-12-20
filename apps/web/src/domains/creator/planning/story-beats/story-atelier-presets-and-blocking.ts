/**
 * 빠른 제작 포맷 6종 순서, 목적별 빠른 시작 프리셋 4종 및 3D 구도 선행 배치 파생 연산 모듈.
 */
import { extractConsistencyAssetsFromScript } from "./story-beat-genre-templates";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import { compareStoryCameraAxis, storyCameraSide, type StoryCameraAxisComparison } from "./story-camera-axis";
import type {
  PlotrCameraFramingId,
  PlotrCameraSide,
  PlotrDocumentState,
  PlotrInputMode,
  PlotrOutputFormat,
  StoryThreeDBlockingState,
} from "./story-beat-types";

export const STORY_FORMAT_ORDER: readonly PlotrOutputFormat[] = Object.freeze([
  "webtoon",
  "cuttoon",
  "print-manga",
  "video-storyboard",
  "promo-shorts",
  "ai-drama",
]);

export type StoryAudiencePresetId =
  | "webnovel-adapt"
  | "film-conti"
  | "promo-shorts"
  | "ai-drama";

export interface StoryAudienceQuickPreset {
  readonly id: StoryAudiencePresetId;
  readonly labelKo: string;
  readonly badgeKo: string;
  readonly summaryKo: string;
  readonly format: PlotrOutputFormat;
  readonly inputMode: PlotrInputMode;
  readonly titleKo: string;
  readonly genreKo: string;
  readonly moodKo: string;
  readonly worldSettingNote: string;
  readonly sampleScript: string;
}

export const STORY_AUDIENCE_QUICK_PRESETS: readonly StoryAudienceQuickPreset[] =
  Object.freeze([
    Object.freeze({
      id: "webnovel-adapt",
      labelKo: "웹소설 각색",
      badgeKo: "9:24 스크롤",
      summaryKo: "산문 소설 문장을 세로 웹툰 호흡과 대사 컷으로 자동 분해해요.",
      format: "webtoon",
      inputMode: "webnovel-story",
      titleKo: "별빛 도서관의 계약서",
      genreKo: "웹소설 각색",
      moodKo: "서정적이고 몰입감 있게",
      worldSettingNote: "자정의 별빛 도서관, 금빛 잉크가 떠오르는 열람실",
      sampleScript: [
        "자정의 별빛 도서관에 빗소리가 번졌다. 연우는 오래된 양피지 계약서를 펼쳤다.",
        '"이 서명을 지울 수 있는 건 오늘 밤 자정 전뿐이야."',
        "책장 너머에서 검은 망토를 걸친 서기관 이안이 조용히 걸어 나왔다.",
        "연우의 손끝에 쥔 은빛 만년필이 푸른 빛을 뿜으며 공중으로 떠올랐다.",
      ].join("\n\n"),
    }),
    Object.freeze({
      id: "film-conti",
      labelKo: "영화·영상 콘티",
      badgeKo: "16:9 샷·초",
      summaryKo: "샷 크기·180° 시선 축·재생 시간(초)을 영상 문법으로 정리해요.",
      format: "video-storyboard",
      inputMode: "script",
      titleKo: "빗속 승강장의 마지막 열차",
      genreKo: "영화 콘티",
      moodKo: "긴장감 있고 시네마틱하게",
      worldSettingNote: "네온이 번지는 심야 야외 승강장, 젖은 철로",
      sampleScript: [
        "[컷 1] 와이드 풀샷. 빗속 승강장 전경, 마지막 열차 전조등이 멀리서 다가온다.",
        "지훈: (나레이션) 4분 뒤 막차가 떠나면 모든 증거가 사라진다.",
        "[컷 2] 바스트샷. 우산을 접은 수사관 하린이 지훈 앞을 가로막는다.",
        '하린: "그 녹음기, 열차 타기 전에 넘겨."',
        "[컷 3] 익스트림 클로즈업. 지훈의 손가락이 녹음기 빨간 LED 버튼 위에 멈춘다.",
        '지훈: "지금 재생하면 당신 상사가 먼저 무너질 텐데."',
        "[컷 4] 로우앵글. 열차 문이 쾅! 열리며 두 사람 사이로 수증기가 뿜어져 나온다.",
        '하린: "좋아, 같이 타고 끝까지 확인하자."',
      ].join("\n"),
    }),
    Object.freeze({
      id: "promo-shorts",
      labelKo: "홍보 애니 쇼츠",
      badgeKo: "9:16 훅→CTA",
      summaryKo: "2.0~3.5초 빠른 호흡으로 훅→클라이맥스→CTA 세로 쇼츠를 구성해요.",
      format: "promo-shorts",
      inputMode: "script",
      titleKo: "3초 만에 시선 잡는 신작 론칭 쇼츠",
      genreKo: "홍보 쇼츠",
      moodKo: "속도감 있고 임팩트 있게",
      worldSettingNote: "고채도 스튜디오 조명, 빠른 타이포와 역광 실루엣",
      sampleScript: [
        "[컷 1] 익스트림 클로즈업. 어둠 속에서 주인공의 눈동자가 번쩍! 뜨이며 첫 2초 시선을 고정한다.",
        '주인공: "아직도 첫 컷에서 망설이고 있어?"',
        "[컷 2] 속도선 돌진. 스케치 한 줄이 완성된 컬러 컷으로 순식간에 전환된다.",
        "주인공: (나레이션) 아이디어 한 문장이 10초 만에 스토리보드로 바뀐다.",
        "[컷 3] 로우앵글 클라이맥스. 빛나는 4컷 패널이 화면을 가득 채우며 터진다.",
        '주인공: "구도·조명·말풍선까지 한 번에 끝!"',
        "[컷 4] CTA 엔딩. 깔끔한 세로 포스터 구도와 함께 하단 바로가기 버튼을 강조한다.",
        "주인공: (나레이션) 지금 바로 무료로 첫 화 콘티를 만들어 보세요.",
      ].join("\n"),
    }),
    Object.freeze({
      id: "ai-drama",
      labelKo: "AI 드라마",
      badgeKo: "2.39:1 시네마",
      summaryKo: "대사·성우 호흡·자막 타이밍과 카메라 무브를 시네마 드라마로 연출해요.",
      format: "ai-drama",
      inputMode: "script",
      titleKo: "겨울 온실의 두 번째 고백",
      genreKo: "AI 드라마",
      moodKo: "섬세하고 여운 있게",
      worldSettingNote: "노을빛이 스며드는 유리 온실, 김이 서린 창가",
      sampleScript: [
        "[컷 1] 시네마 와이드샷. 겨울 온실 창가에 서윤이 찻잔을 쥔 채 노을을 바라본다.",
        "서윤: (나레이션) 3년 만에 다시 연 온실 문에는 여전히 같은 향기가 남았다.",
        "[컷 2] 오버더숄더 바스트샷. 문이 열리며 도현이 오래된 편지 봉투를 내민다.",
        '도현: "그때 못 전한 답장, 오늘 직접 읽어 주려고 왔어."',
        "[컷 3] 익스트림 클로즈업. 서윤의 눈가가 떨리며 천천히 고개를 든다.",
        '서윤: "늦은 줄 알았는데… 아직 여기 있었구나."',
        "[컷 4] 하이앵글 풀아웃. 노을빛 온실 안에서 두 사람의 그림자가 나란히 겹친다.",
        '도현: "이번엔 내가 먼저 기다릴게."',
      ].join("\n"),
    }),
  ]);

export function applyAudiencePresetToDocument(
  prev: PlotrDocumentState,
  preset: StoryAudienceQuickPreset,
): PlotrDocumentState {
  const extracted = extractConsistencyAssetsFromScript(preset.sampleScript, prev.assets);
  const nextCuts = parseScriptToPlotrCuts({
    script: preset.sampleScript,
    format: preset.format,
    inputMode: preset.inputMode,
    worldSettingNote: preset.worldSettingNote,
    assets: extracted,
    panelBorderEnabled: prev.panelBorderEnabled,
    panelBorderWidthPx: prev.panelBorderWidthPx,
  });
  return {
    ...prev,
    title: preset.titleKo,
    format: preset.format,
    inputMode: preset.inputMode,
    rawScript: preset.sampleScript,
    helper: {
      ...prev.helper,
      genre: preset.genreKo,
      mood: preset.moodKo,
      worldSettingNote: preset.worldSettingNote,
    },
    assets: extracted,
    cuts: nextCuts,
  };
}

export const STORY_3D_ROOM_PRESETS = Object.freeze([
  Object.freeze({ id: "none" as const, labelKo: "야외 · 자유 무대" }),
  Object.freeze({ id: "room-studio" as const, labelKo: "실내 원룸 · 작업실" }),
  Object.freeze({ id: "corridor" as const, labelKo: "좁은 복도" }),
  Object.freeze({ id: "rooftop" as const, labelKo: "옥상 난간" }),
]);

export const STORY_3D_CUTAWAY_LABELS = Object.freeze({
  ceiling: "천장 숨김",
  south: "앞쪽 벽 숨김",
  west: "왼쪽 벽 숨김",
  east: "오른쪽 벽 숨김",
  north: "뒤쪽 벽 숨김",
});

export interface DerivedThreeDBlockingSpec {
  readonly blocking3d: StoryThreeDBlockingState;
  readonly cameraSide: PlotrCameraSide;
  readonly framingPreset: PlotrCameraFramingId;
  readonly cameraShot: string;
  readonly axisComparison: StoryCameraAxisComparison;
  readonly axisCrossedWarning: boolean;
  readonly cutawaySummaryKo?: string;
}

export function deriveBlockingToCutSpec(
  state: StoryThreeDBlockingState,
  previousBlocking?: StoryThreeDBlockingState | null,
): DerivedThreeDBlockingSpec {
  const cameraSide = storyCameraSide(state);
  const axisComparison = compareStoryCameraAxis(previousBlocking, state);
  const framingPreset: PlotrCameraFramingId =
    state.cameraElevationDeg >= 22
      ? "high-angle"
      : state.focalLengthMm >= 70
        ? "closeup"
        : state.focalLengthMm <= 30
          ? "full"
          : "bust";
  const angleKo =
    state.cameraElevationDeg >= 22
      ? "하이앵글"
      : state.cameraElevationDeg <= -10
        ? "로우앵글"
        : "아이레벨";
  const lensKo =
    state.focalLengthMm >= 70
      ? "망원 클로즈업"
      : state.focalLengthMm <= 30
        ? "광각 풀샷"
        : "표준 바스트";
  const roomMeta = STORY_3D_ROOM_PRESETS.find((r) => r.id === (state.roomPreset ?? "none"));
  const hidden = state.hiddenSurfaces ?? [];
  const hiddenLabels = hidden.map((s) => STORY_3D_CUTAWAY_LABELS[s]).filter(Boolean);
  const cutawayParts: string[] = [];
  if (roomMeta && roomMeta.id !== "none") cutawayParts.push(roomMeta.labelKo);
  if (hiddenLabels.length > 0) cutawayParts.push(hiddenLabels.join("·"));
  const cutawaySummaryKo = cutawayParts.length > 0 ? cutawayParts.join(" / ") : undefined;
  const baseShot = `${lensKo} ${state.focalLengthMm}mm · ${angleKo} (${state.cameraAzimuthDeg}°)`;
  return {
    blocking3d: state,
    cameraSide,
    framingPreset,
    cameraShot: cutawaySummaryKo ? `${baseShot} · [${cutawaySummaryKo}]` : baseShot,
    axisComparison,
    axisCrossedWarning: axisComparison === "crossed",
    ...(cutawaySummaryKo ? { cutawaySummaryKo } : {}),
  };
}
