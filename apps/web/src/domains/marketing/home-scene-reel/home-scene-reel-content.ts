/** 홈 첫 화면 장면 릴의 장면 목록. 순서는 화면의 진행 막대 순서와 같다. */
export interface HomeSceneReelScene {
  readonly id: "draw" | "panel" | "story" | "finish";
  readonly label: { readonly ko: string; readonly en: string };
  readonly lineArt: { readonly ko: string; readonly en: string };
  readonly description: { readonly ko: string; readonly en: string };
  /** 장면이 보이는 동안 헤드라인 아래에 놓이는 한 줄 약속. */
  readonly promise: { readonly ko: string; readonly en: string };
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
    promise: { ko: "펜과 레이어로 웹툰의 첫 컷을 그려요.", en: "Sketch your first webtoon panel with pens and layers." },
  },
  {
    id: "panel",
    lineArt: {
      ko: "큰 가로 컷 아래 두 칸을 나누고 검은 배경에 흰 말풍선을 띄웁니다.",
      en: "Two panels sit below a wide opening shot. A white balloon stands out against black ink.",
    },
    description: {
      ko: "골목을 뛰어 내려가는 작가, 놀란 눈, 원고를 물고 나는 갈매기를 세 컷에 담았습니다.",
      en: "Three panels show the artist running downhill, a startled eye and a gull flying off with a page.",
    },
    label: { ko: "컷·말풍선", en: "Panels" },
    promise: { ko: "컷을 나누고 말풍선을 배치해요.", en: "Lay out panels and balloons on one canvas." },
  },
  {
    id: "story",
    lineArt: {
      ko: "비 오는 저녁에 누군가 ‘여기야!’ 하고 부르는 장면을 세 컷으로 나눕니다.",
      en: "Three storyboard panels show a rainy evening and a voice calling ‘Over here!’",
    },
    description: {
      ko: "작가가 갈매기를 향해 손을 뻗습니다. 연필로 그린 작은 두 컷에서 큰 장면으로 화살표가 이어집니다.",
      en: "Arrows connect two pencil thumbnails to a wide shot of the artist reaching for the gull.",
    },
    label: { ko: "이야기", en: "Story" },
    promise: { ko: "글 한 줄로 콘티 초안을 잡아요.", en: "Turn one line into a storyboard draft." },
  },
  {
    id: "finish",
    lineArt: {
      ko: "휴대폰 화면에 완성한 네 컷을 세로로 이어서 보여 줍니다.",
      en: "A phone shows the four finished panels in a vertical strip.",
    },
    description: {
      ko: "해 질 녘 방파제에서 작가가 원고를 마저 그립니다. 옆에서 갈매기가 들여다봅니다.",
      en: "At sunset the artist finishes the page on the pier as the gull leans in to watch.",
    },
    label: { ko: "완성", en: "Finish" },
    promise: { ko: "연재 규격에 맞춰 내보내요.", en: "Export to the size your platform asks for." },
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
