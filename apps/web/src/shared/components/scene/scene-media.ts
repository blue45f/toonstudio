import type { SceneMedia } from "./scene-types";

const ROOT = "/brand/ink-tide/scenes";

/** page: 넓은 그림과 영상. hero: 폰에 세로로 세울 그림과 영상까지. tool: 타일과 도움말에 쓰는 작은 영상만. */
type SceneKind = "hero" | "page" | "tool";

/** 파일 이름은 장면 이름을 그대로 따른다: 이름.webp · 이름-small.webp · 이름.mp4 · 이름-small.mp4 · 이름-tall.* */
function scene(name: string, kind: SceneKind, focus: string, ko: string, en: string): SceneMedia {
  const file = `${ROOT}/${name}`;
  return {
    ko,
    en,
    wide: { src: `${file}.webp`, small: `${file}-small.webp`, width: 1280, height: 720, focus },
    ...(kind === "hero" ? { tall: { src: `${file}-tall.webp`, small: `${file}-tall-small.webp`, width: 864, height: 1536, focus: "50% 40%" } } : {}),
    clip: {
      small: `${file}-small.mp4`,
      ...(kind === "tool" ? {} : { wide: `${file}.mp4` }),
      ...(kind === "hero" ? { tall: `${file}-tall.mp4` } : {}),
    },
  };
}

/**
 * 화면마다 쓰는 장면 목록. 화면은 이름만 알고, 그림과 영상은 여기서만 바꾼다.
 * 만든 방법과 날짜는 public/brand/ink-tide/scenes/manifest.json에 있다.
 */
const authoredScenes = {
  // 이야기의 큰 장면
  courier: scene("courier", "hero", "62% 35%", "바람에 날리는 원고를 돌아보는 작가", "An artist looks back at pages caught in the wind"),
  draw: scene("draw", "hero", "58% 50%", "펜으로 갈매기의 날개를 그리는 손", "A hand inks the wing of a seagull"),
  story: scene("story", "hero", "55% 40%", "콘티 위에서 원고를 향해 손을 뻗는 장면", "A rough storyboard of a leap toward a flying page"),
  chase: scene("chase", "hero", "50% 45%", "계단, 놀란 눈, 날아가는 갈매기로 나뉜 세 컷", "Three panels: stairs, a startled eye, a gull in flight"),
  sunset: scene("sunset", "hero", "58% 55%", "노을 지는 방파제에서 다음 화를 그리는 작가", "Drawing the next episode on a breakwater at sunset"),
  desk: scene("desk", "hero", "55% 50%", "창가 작업대와 원고를 들여다보는 갈매기", "A desk by the window and a gull peering at the page"),
  shelf: scene("shelf", "page", "50% 50%", "책장에서 주황색 책을 꺼내는 손", "A hand pulls an orange book from the shelf"),
  harbor: scene("harbor", "hero", "50% 55%", "방파제에 앉아 원고를 돌려 읽는 사람들", "People pass comic pages along the breakwater"),
  drawer: scene("drawer", "hero", "50% 50%", "서랍에서 붓을 골라 드는 손", "Fingers pick a brush from a drawer of tools"),
  map: scene("map", "hero", "50% 45%", "계단 갈림길에서 지도를 펼친 작가", "The artist opens a map where the stairs fork"),
  lesson: scene("lesson", "hero", "50% 50%", "밑그림, 먹선, 채색으로 이어지는 세 컷", "Three panels from rough to ink to color"),
  wall: scene("wall", "hero", "45% 50%", "빨랫줄에 한 주 치 원고를 거는 작가", "Hanging a week of pages on a line"),
  crew: scene("crew", "hero", "50% 50%", "긴 원고 하나를 함께 그리는 네 손", "Four hands work on one long page"),
  gallery: scene("gallery", "hero", "50% 45%", "골목 전시에서 액자를 바로잡는 작가", "Straightening a frame at an alley exhibition"),
  lost: scene("lost", "hero", "55% 40%", "찢긴 컷을 물고 날아가는 갈매기", "A gull flies off with a torn panel"),
  dusk: scene("dusk", "hero", "55% 50%", "불 켜진 창에서 손을 흔드는 작가", "The artist waves from a lit window at night"),
  weigh: scene("weigh", "hero", "50% 50%", "시소처럼 기운 자 위의 연필과 붓", "A pencil and a brush balance on a ruler"),
  adjust: scene("adjust", "hero", "50% 50%", "조명 손잡이를 돌려 빛을 바꾸는 손", "A hand turns a knob and the light changes"),
  scroll: scene("scroll", "hero", "50% 50%", "휴대폰에서 흘러나온 세로 원고를 달리는 작가", "Running along a strip that flows out of a phone"),
  // 도구
  brush: scene("brush", "tool", "50% 50%", "얇게 시작해 굵어지는 붓 한 획", "A brush stroke swells from thin to thick"),
  eraser: scene("eraser", "tool", "50% 50%", "파란 밑그림을 지우는 지우개", "An eraser clears the blue rough"),
  fill: scene("fill", "tool", "50% 50%", "먹선 안을 채워 가는 주황", "Orange fills up to the ink line"),
  tone: scene("tone", "tool", "50% 50%", "망점지를 문질러 붙이는 손", "A hand rubs down a sheet of tone"),
  balloon: scene("balloon", "tool", "50% 50%", "말풍선 꼬리를 당기는 손가락", "Fingers pull the tail of a balloon"),
  panel: scene("panel", "tool", "50% 50%", "자와 칼로 나누는 컷", "A knife and ruler split the panels"),
  select: scene("select", "tool", "50% 45%", "점선째 들려 올라온 갈매기", "A gull lifts off inside its dashed frame"),
  layer: scene("layer", "tool", "50% 50%", "겹겹이 떠 있는 종이 세 장", "Three sheets float one above another"),
  move: scene("move", "tool", "50% 50%", "원고를 밀어 옮기는 손", "A hand slides the page across"),
  color: scene("color", "tool", "50% 50%", "붓끝에서 섞이는 주황과 군청", "Orange and blue mix under the brush"),
  speed: scene("speed", "tool", "50% 50%", "갈매기를 향해 모이는 집중선", "Focus lines rush toward the gull"),
  share: scene("share", "page", "50% 45%", "원고로 접어 날린 종이비행기", "A paper plane folded from a page"),
} as const satisfies Record<string, SceneMedia>;

// Named UI slots whose commissioned artwork is not in this release use an
// existing still. Keep the real picture description and never fetch guessed URLs.
function stillOf({ ko, en, wide }: SceneMedia): SceneMedia {
  return { ko, en, wide };
}

export const SCENES = {
  ...authoredScenes,
  undo: stillOf(authoredScenes.layer),
  zoom: stillOf(authoredScenes.layer),
  steady: stillOf(authoredScenes.draw),
  mirror: stillOf(authoredScenes.draw),
  vanish: stillOf(authoredScenes.draw),
  blend: stillOf(authoredScenes.color),
  smudge: stillOf(authoredScenes.color),
  warp: stillOf(authoredScenes.select),
  wand: stillOf(authoredScenes.select),
  crop: stillOf(authoredScenes.select),
  guide: stillOf(authoredScenes.select),
  stamp: stillOf(authoredScenes.drawer),
  pose: stillOf(authoredScenes.draw),
  model: stillOf(authoredScenes.draw),
  trace: stillOf(authoredScenes.draw),
  lapse: stillOf(authoredScenes.layer),
  history: stillOf(authoredScenes.layer),
  note: stillOf(authoredScenes.brush),
  keep: stillOf(authoredScenes.shelf),
  flip: stillOf(authoredScenes.panel),
  burst: stillOf(authoredScenes.panel),
  slice: stillOf(authoredScenes.panel),
  press: stillOf(authoredScenes.story),
  fortune: stillOf(authoredScenes.shelf),
  zodiac: stillOf(authoredScenes.shelf),
  pair: stillOf(authoredScenes.shelf),
  calendar: stillOf(authoredScenes.wall),
  podium: stillOf(authoredScenes.wall),
  seek: stillOf(authoredScenes.map),
  letters: stillOf(authoredScenes.share),
  bell: stillOf(authoredScenes.wall),
  fest: stillOf(authoredScenes.wall),
  relay: stillOf(authoredScenes.crew),
  key: stillOf(authoredScenes.shelf),
  screens: stillOf(authoredScenes.shelf),
  storm: stillOf(authoredScenes.shelf),
  together: stillOf(authoredScenes.crew),
  lock: stillOf(authoredScenes.shelf),
  post: stillOf(authoredScenes.share),
  record: stillOf(authoredScenes.shelf),
  alive: stillOf(authoredScenes.story),
  leap: stillOf(authoredScenes.story),
  figure: stillOf(authoredScenes.draw),
  brushes: stillOf(authoredScenes.drawer),
  arcade: stillOf(authoredScenes.shelf),
  film: stillOf(authoredScenes.gallery),
  shells: stillOf(authoredScenes.shelf),
  stall: stillOf(authoredScenes.shelf),
  basket: stillOf(authoredScenes.shelf),
  check: stillOf(authoredScenes.crew),
  baton: stillOf(authoredScenes.crew),
  pinboard: stillOf(authoredScenes.crew),
  cards: stillOf(authoredScenes.shelf),
  dice: stillOf(authoredScenes.shelf),
  kiosk: stillOf(authoredScenes.gallery),
  engine: stillOf(authoredScenes.shelf),
  museum: stillOf(authoredScenes.gallery),
  types: stillOf(authoredScenes.shelf),
  sky: stillOf(authoredScenes.shelf),
  beast: stillOf(authoredScenes.shelf),
  moon: stillOf(authoredScenes.shelf),
  pile: stillOf(authoredScenes.shelf),
  summit: stillOf(authoredScenes.shelf),
  ring: stillOf(authoredScenes.shelf),
  door: stillOf(authoredScenes.shelf),
  signpost: stillOf(authoredScenes.map),
  popup: stillOf(authoredScenes.gallery),
  "feature-atelier": {
    ko: "작업대 위 만화 원고 사이를 가로지르는 주홍색 잉크",
    en: "A ribbon of vermilion ink sweeps across comic pages on a drawing desk",
    wide: {
      src: `${ROOT}/feature-atelier.webp`,
      small: `${ROOT}/feature-atelier-small.webp`,
      width: 1120,
      height: 630,
      focus: "63% 50%",
    },
  },
  cafe: stillOf(authoredScenes.shelf),
  cinema: stillOf(authoredScenes.gallery),
  bars: stillOf(authoredScenes.shelf),
  dial: stillOf(authoredScenes.shelf),
  umbrella: stillOf(authoredScenes.shelf),
  store: stillOf(authoredScenes.shelf),
} as const satisfies Record<string, SceneMedia>;

export type SceneId = keyof typeof SCENES;

export function sceneMedia(id: SceneId): SceneMedia {
  return SCENES[id];
}
