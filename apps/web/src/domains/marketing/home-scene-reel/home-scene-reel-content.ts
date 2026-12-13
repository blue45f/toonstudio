/** 홈 첫 화면 장면 릴의 장면 목록. 순서는 화면의 진행 막대 순서와 같다. */
export interface HomeSceneReelScene {
  readonly id: "draw" | "panel" | "story" | "finish";
  readonly label: { readonly ko: string; readonly en: string };
  readonly lineArt: { readonly ko: string; readonly en: string };
  readonly description: { readonly ko: string; readonly en: string };
  /** 장면이 보이는 동안 헤드라인 아래에 놓이는 한 줄 약속. */
  readonly promise: { readonly ko: string; readonly en: string };
  /** 큰 원화 대신 선화를 볼 때는 그 그림에 맞는 문장을 쓴다. */
  readonly lineArtPromise?: { readonly ko: string; readonly en: string };
}

export const HOME_SCENE_REEL_SCENES: readonly HomeSceneReelScene[] = [
  {
    id: "draw",
    lineArt: {
      ko: "세 칸에 먹과 집중선을 채우고 첫 말풍선에 ‘좋아, 간다!’를 씁니다.",
      en: "Ink and speed lines fill three panels. The first balloon reads ‘Here we go!’",
    },
    description: {
      ko: "바닷바람에 원고가 날리자 주황색 바람막이를 입은 작가가 뒤를 돌아봅니다.",
      en: "The artist in an orange jacket looks back as the sea breeze scatters the manuscript.",
    },
    label: { ko: "그리기", en: "Draw" },
    promise: { ko: "웹툰을 그리고, 함께 고치고, 마감을 챙겨요.", en: "Draw your webtoon, review it together and plan the next deadline." },
  },
  {
    id: "panel",
    lineArt: {
      ko: "큰 가로 컷 아래 두 칸을 나누고 검은 배경에 흰 말풍선을 띄웁니다.",
      en: "Two panels sit below a wide opening shot. A white balloon stands out against black ink.",
    },
    description: {
      ko: "골목을 뛰어 내려가는 작가, 놀란 눈, 원고를 물고 나는 갈매기를 세 컷에 담았습니다. 작가가 ‘내 원고!’ 하고 외칩니다.",
      en: "Three panels show the artist running downhill, a startled eye and a gull flying off with a page. The artist shouts ‘My pages!’",
    },
    label: { ko: "컷·말풍선", en: "Panels" },
    promise: { ko: "“내 원고!” 세 컷에 대사 한마디를 얹어요.", en: "“My pages!” Three panels, one well-timed line." },
    lineArtPromise: { ko: "컷 사이의 호흡을 맞추고 대사를 얹어요.", en: "Set the pace with panel spacing and dialogue." },
  },
  {
    id: "story",
    lineArt: {
      ko: "비 오는 저녁에 누군가 ‘여기야!’ 하고 부르는 장면을 세 컷으로 나눕니다.",
      en: "Three storyboard panels show a rainy evening and a voice calling ‘Over here!’",
    },
    description: {
      ko: "작가가 갈매기를 향해 손을 뻗습니다. 연필로 그린 작은 두 컷에서 큰 장면으로 화살표가 이어집니다. 원고에 동그라미를 치고 ‘조금 더 크게!’라고 적었습니다.",
      en: "Arrows connect two pencil thumbnails to a wide shot of the artist reaching for the gull. A circled page carries a note, ‘A bit bigger!’",
    },
    label: { ko: "팀 검수", en: "Review" },
    promise: { ko: "“조금 더 크게!” 고칠 곳에 메모를 남겨요.", en: "“A bit bigger!” Leave a note right on the page." },
    lineArtPromise: { ko: "고칠 곳을 짚고 원고 위에 의견을 남겨요.", en: "Point to a detail and leave a note on the page." },
  },
  {
    id: "finish",
    lineArt: {
      ko: "휴대폰 화면에 완성한 네 컷을 세로로 이어서 보여 줍니다.",
      en: "A phone shows the four finished panels in a vertical strip.",
    },
    description: {
      ko: "해 질 녘 방파제에서 작가가 원고를 마저 그립니다. 옆에서 갈매기가 들여다봅니다. 예시 일정에는 1화 검수 완료와 금요일 2화 마감이 표시됩니다.",
      en: "At sunset the artist finishes the page on the pier as the gull leans in to watch. A sample schedule shows episode 1 reviewed and episode 2 due Friday.",
    },
    label: { ko: "연재 관리", en: "Schedule" },
    promise: { ko: "1화 검수를 마치고 2화 마감을 금요일로 잡아요.", en: "Episode 1 reviewed. Set Friday’s deadline for episode 2." },
    lineArtPromise: { ko: "공개 전에 휴대폰에서 어떻게 읽힐지 살펴봐요.", en: "Check how the episode reads on a phone before release." },
  },
];

/** 한 장면이 머무는 시간. 무대 장면마다 그리기가 끝나면 다음 장으로 넘어간다. */
export const HOME_SCENE_REEL_SCENE_MS = 5600;

/**
 * 첫 방문의 "첫 획" 한 번 길이. 1장면 그리기는 약 3.8초에 끝나고, 그 뒤 끝 그림에서 멈춘다(반복 없음, 5초 안).
 * 진행선도 이 길이로 한 번 차오른다.
 */
export const HOME_SCENE_REEL_ONCE_MS = 4200;

/** 첫 획을 이 세션에서 이미 보여 줬는지 적어 두는 sessionStorage 키. */
export const HOME_SCENE_REEL_FIRST_STROKE_KEY = "toonstudio-home-first-stroke";
