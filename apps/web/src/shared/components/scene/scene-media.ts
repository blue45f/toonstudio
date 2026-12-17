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
export const SCENES = {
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
  undo: scene("undo", "tool", "45% 50%", "종이에서 떨어져 붓으로 되감기는 획", "A stroke peels off and winds back into the brush"),
  zoom: scene("zoom", "tool", "55% 50%", "두 손가락 사이에서 커지는 갈매기 눈", "A gull's eye grows between two fingers"),
  steady: scene("steady", "tool", "45% 50%", "줄에 끌려 매끈해지는 선", "A shaky line pulled smooth by a string"),
  mirror: scene("mirror", "tool", "55% 45%", "한쪽만 그려도 함께 생기는 반대쪽 날개", "Draw one wing and the other appears"),
  vanish: scene("vanish", "tool", "45% 45%", "한 점으로 모이는 항구 거리의 투시선", "Perspective lines meet at one point"),
  blend: scene("blend", "tool", "40% 50%", "손끝에서 이어지는 두 색", "Two colors melt under a thumb"),
  smudge: scene("smudge", "tool", "55% 45%", "손끝으로 번지는 파도", "A wave smears under a fingertip"),
  warp: scene("warp", "tool", "45% 45%", "고무처럼 늘어나는 갈매기", "A drawn gull stretches like rubber"),
  wand: scene("wand", "tool", "55% 50%", "한 번 눌러 고른 주황 파카", "One tap selects the orange parka"),
  crop: scene("crop", "tool", "55% 50%", "두 손으로 좁히는 화면 틀", "Two hands tighten the frame"),
  guide: scene("guide", "tool", "50% 45%", "안내선에 맞춰 붙는 컷", "A panel snaps onto the guides"),
  stamp: scene("stamp", "tool", "55% 45%", "굴린 자리에 생기는 기와 무늬", "A roller lays down roof tiles"),
  pose: scene("pose", "tool", "45% 45%", "목각 인형과 같은 자세로 뛰는 그림", "The drawing copies the wooden doll"),
  model: scene("model", "tool", "45% 50%", "모형을 돌리면 같이 도는 배경 그림", "The drawn house turns with the model"),
  trace: scene("trace", "tool", "50% 45%", "종이를 덮자 선화가 된 풍경", "A view turns into line art under the sheet"),
  lapse: scene("lapse", "tool", "50% 50%", "한 원고를 빠르게 그려 가는 여러 손", "Many quick hands finish one page"),
  history: scene("history", "tool", "45% 50%", "넘길수록 처음 밑그림으로 돌아가는 종이", "Flipping pages back to the first rough"),
  note: scene("note", "tool", "55% 45%", "고칠 자리에 동그라미와 쪽지를 붙이는 손", "A circle and a note mark the fix"),
  keep: scene("keep", "page", "60% 45%", "그린 원고를 가방에 챙겨 주는 갈매기", "The gull tucks finished pages into a bag"),
  flip: scene("flip", "tool", "45% 45%", "빛에 비춰 좌우를 뒤집은 원고", "A page flipped against the light"),
  burst: scene("burst", "tool", "45% 50%", "컷 밖으로 터지는 효과", "An effect bursts out of the panel"),
  slice: scene("slice", "tool", "45% 50%", "긴 원고를 같은 길이로 자르는 칼", "A cutter slices the long strip evenly"),
  press: scene("press", "page", "45% 50%", "인쇄기에서 밀려 나오는 새 회차", "A new episode rolls off the press"),
  // 화면
  fortune: scene("fortune", "page", "45% 45%", "그림 카드를 펼친 작가와 한 장을 뽑는 갈매기", "The gull draws one picture card"),
  zodiac: scene("zodiac", "page", "50% 35%", "밤하늘에 걸린 열두 동물의 바퀴", "A wheel of twelve animals in the night sky"),
  pair: scene("pair", "page", "50% 40%", "주황 실로 이어진 두 손", "Two hands joined by an orange thread"),
  calendar: scene("calendar", "page", "50% 45%", "빈칸에 새 그림을 붙이는 작가", "Pinning a new drawing into an empty square"),
  podium: scene("podium", "page", "45% 45%", "가장 높은 책더미에 올라선 갈매기", "The gull stands on the tallest stack"),
  seek: scene("seek", "page", "50% 45%", "돋보기로 원고 더미를 들여다보는 작가", "Searching a heap of pages with a lens"),
  letters: scene("letters", "page", "35% 45%", "창과 창 사이로 오가는 종이비행기", "Paper planes fly between two windows"),
  bell: scene("bell", "page", "55% 40%", "항구 종을 울리는 작가", "Ringing the harbor bell"),
  fest: scene("fest", "page", "55% 45%", "등불을 켜는 항구 축제의 밤", "Lanterns light up the harbor festival"),
  relay: scene("relay", "page", "60% 40%", "원고를 이어달리기하듯 넘겨받는 순간", "A page is passed on like a relay baton"),
  key: scene("key", "page", "45% 45%", "작업실 문을 여는 주황 열쇠", "An orange key opens the studio"),
  screens: scene("screens", "page", "68% 50%", "폰, 태블릿, 모니터를 이어 달리는 그림", "One drawing runs across phone, tablet and monitor"),
  storm: scene("storm", "page", "60% 45%", "비바람 속 선실에서 이어 그리는 작가", "Drawing on in a cabin through the storm"),
  together: scene("together", "page", "50% 45%", "저마다의 방식으로 한 원고를 그리는 사람들", "Everyone draws one page in their own way"),
  lock: scene("lock", "page", "42% 45%", "원고 서랍을 잠그고 지키는 갈매기", "The gull guards a locked drawer of pages"),
  post: scene("post", "page", "45% 45%", "우체통에 쪽지를 넣는 갈매기", "The gull posts a letter"),
  record: scene("record", "page", "42% 40%", "전축에서 파도처럼 일어나는 소리", "Sound rises from the record like waves"),
  alive: scene("alive", "page", "45% 45%", "컷 밖으로 몸을 내밀어 말을 거는 인물", "A character leans out of the panel to talk"),
  leap: scene("leap", "page", "55% 45%", "컷 사이를 뛰어넘는 작가", "Leaping from one panel into the next"),
  figure: scene("figure", "page", "45% 45%", "선에서 형태로 채워지는 회전 인형", "A figure fills in from wireframe to color"),
  brushes: scene("brushes", "page", "50% 45%", "직접 만든 붓과 저마다의 획", "Home-made brushes and the marks they leave"),
  arcade: scene("arcade", "page", "40% 45%", "게임기에서 튀어나온 용", "A dragon leaps out of the console"),
  film: scene("film", "page", "38% 50%", "하늘을 달리는 컷 필름", "A strip of panels races through the sky"),
  shells: scene("shells", "page", "55% 45%", "유리병에 쌓이는 주황 조개", "Orange shells fill a glass jar"),
  stall: scene("stall", "page", "50% 50%", "항구 좌판에서 그림을 건네는 작가", "Handing a print over at a harbor stall"),
  basket: scene("basket", "page", "45% 45%", "그림을 가득 실은 자전거", "A bicycle loaded with rolled prints"),
  check: scene("check", "page", "50% 45%", "고칠 컷에 동그라미를 치는 손", "Circling the panel that needs a fix"),
  baton: scene("baton", "page", "50% 45%", "묶은 원고를 두고 손을 맞잡은 두 사람", "Two people shake hands over a bundle of pages"),
  pinboard: scene("pinboard", "page", "50% 50%", "그림이 가득 붙은 게시판 앞의 세 사람", "Three people at a board full of drawings"),
  cards: scene("cards", "page", "45% 50%", "서로 다른 이야기의 카드를 펼친 손", "A fan of very different story cards"),
  dice: scene("dice", "page", "45% 55%", "계단을 굴러 내려가는 그림 주사위", "A picture die tumbles down the stairs"),
  kiosk: scene("kiosk", "page", "45% 45%", "아침 가판대에서 첫 만화를 꺼내는 작가", "The first comic of the morning at the kiosk"),
  engine: scene("engine", "page", "55% 50%", "갈매기를 그리는 커다란 기계", "A great machine draws a gull"),
  museum: scene("museum", "page", "45% 50%", "박물관 바닥에 앉아 그리는 작가", "Sketching on the museum floor"),
  types: scene("types", "page", "50% 50%", "활자 서랍 위로 춤추는 붓글씨", "Brush strokes dance above a type drawer"),
  sky: scene("sky", "page", "45% 45%", "네 가지 날씨로 나뉜 항구", "One harbor in four kinds of weather"),
  beast: scene("beast", "page", "55% 45%", "스케치북에서 나온 바다 용", "A sea dragon rises from the sketchbook"),
  moon: scene("moon", "page", "45% 45%", "달에 붓을 꽂는 작가", "Planting a brush on the moon"),
  pile: scene("pile", "page", "45% 35%", "책 탑 꼭대기에서 읽는 작가", "Reading on top of a tower of books"),
  summit: scene("summit", "page", "55% 35%", "원고로 쌓은 언덕에 깃발을 꽂는 작가", "Planting a flag on a hill of pages"),
  ring: scene("ring", "page", "50% 40%", "파도 속 종이배에 던지는 구명환", "A lifebuoy for a paper boat in the waves"),
  door: scene("door", "page", "50% 40%", "작업실 문을 열고 손을 내미는 작가", "The studio door opens with a welcoming hand"),
  signpost: scene("signpost", "page", "50% 45%", "갈림길 이정표 아래의 작가", "Under a signpost with many arrows"),
  popup: scene("popup", "page", "55% 45%", "책에서 솟아오르는 항구 마을", "A harbor town pops up from a book"),
  cafe: scene("cafe", "page", "50% 45%", "만화를 펼쳐 놓고 웃는 친구들", "Friends laugh over an open comic"),
  cinema: scene("cinema", "page", "40% 45%", "밤 방파제에서 열린 만화 상영회", "An open-air screening on the harbor wall"),
  bars: scene("bars", "page", "40% 45%", "말아 둔 원고로 세운 막대 그래프", "Rolled pages lined up like a bar chart"),
  dial: scene("dial", "page", "58% 40%", "커다란 펜이 바늘인 해시계", "A sundial with a giant pen as its hand"),
  umbrella: scene("umbrella", "page", "55% 45%", "빗속에서 원고에 우산을 씌운 작가", "Holding an umbrella over the pages"),
  store: scene("store", "page", "65% 50%", "소품 창고에서 사다리를 타는 작가", "Riding the ladder through a prop store"),
} as const satisfies Record<string, SceneMedia>;

export type SceneId = keyof typeof SCENES;

export function sceneMedia(id: SceneId): SceneMedia {
  return SCENES[id];
}
