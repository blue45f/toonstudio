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
  undo: scene("undo", "tool", "59% 45%", "지나간 먹선을 리본처럼 거둬들이는 붓", "A brush peels an ink stroke back off the page like a ribbon"),
  zoom: scene("zoom", "tool", "48% 50%", "두 손가락을 벌려 갈매기 눈을 크게 보는 손", "Two fingers spread to bring a gull's eye up close"),
  steady: scene("steady", "tool", "59% 45%", "흔들리던 선이 매끈한 먹선으로 바뀌는 장면", "A shaky line settles into one smooth ink stroke"),
  mirror: scene("mirror", "tool", "50% 45%", "가운데 선 양쪽에 날개를 한 번에 그리는 작가", "Drawing both wings at once across a center line"),
  vanish: scene("vanish", "tool", "41% 45%", "골목의 선이 바다 위 한 점으로 모이는 장면", "Every line of the alley runs to one point on the sea"),
  blend: scene("blend", "tool", "41% 50%", "엄지로 주황과 파랑을 섞는 작가", "A thumb blends orange into blue"),
  smudge: scene("smudge", "tool", "41% 50%", "손끝으로 파도 선을 번지게 하는 작가", "A fingertip smears the edge of an ink wave"),
  warp: scene("warp", "tool", "44% 50%", "그림 속 갈매기의 부리와 날개를 잡아 늘리는 작가", "Pulling a drawn gull by its beak and wing"),
  wand: scene("wand", "tool", "59% 45%", "손끝이 닿자 외투 둘레에 점선이 생기는 장면", "One touch rings the jacket with a dashed outline"),
  crop: scene("crop", "tool", "50% 50%", "두 손의 기역 자 틀로 그림을 잘라 내는 장면", "Two corner guides frame the picture for a crop"),
  guide: scene("guide", "page", "65% 50%", "컷을 칸에 맞춰 딱 붙이는 작가", "A panel snaps into its slot on the page"),
  stamp: scene("stamp", "tool", "41% 45%", "무늬 롤러로 지붕 기와를 찍는 작가", "A pattern roller prints tiles onto a roof"),
  pose: scene("pose", "page", "50% 50%", "나무 인형을 움직여 달리는 자세를 잡는 손", "A hand poses a wooden figure in mid-run"),
  model: scene("model", "page", "59% 50%", "그림 속 집을 작은 모형으로 돌려 보는 작가", "Turning a small model of the house in the drawing"),
  trace: scene("trace", "page", "80% 45%", "풍경에 얇은 종이를 대고 따라 그린 항구", "Thin paper held over the harbor with the view traced on it"),
  lapse: scene("lapse", "tool", "59% 50%", "한 장을 그리는 손이 여러 겹으로 겹친 장면", "Many ghosted hands draw the same page over time"),
  history: scene("history", "page", "41% 45%", "책장을 넘기면 지난 그림이 차례로 나오는 장면", "Flipping back through earlier versions of a drawing"),
  note: scene("note", "page", "59% 50%", "원고에 쪽지를 붙이고 고칠 곳에 동그라미를 친 손", "A sticky note and a circle mark what to fix"),
  keep: scene("keep", "tool", "56% 45%", "그리는 사이 갈매기가 원고를 가방에 챙기는 장면", "A gull files finished pages while the artist draws"),
  flip: scene("flip", "tool", "50% 45%", "원고를 뒤집어 창빛에 비춰 보는 손", "Holding a page up to the window to check it reversed"),
  burst: scene("burst", "tool", "72% 45%", "컷을 깨고 터져 나오는 폭발 효과", "A burst of color breaks out of the panels"),
  slice: scene("slice", "page", "41% 45%", "긴 원고를 한 컷씩 잘라 쌓는 작가", "Cutting a long strip into single panels"),
  // 화면과 표지
  share: scene("share", "page", "50% 45%", "원고로 접어 날린 종이비행기", "A paper plane folded from a page"),
  press: scene("press", "page", "31% 45%", "손잡이를 돌려 원고를 찍어 내는 작가", "Cranking a press as finished pages roll out"),
  fortune: scene("fortune", "page", "50% 45%", "해와 달이 그려진 카드를 갈매기와 고르는 작가", "Picking a card of sun and moon with a gull"),
  zodiac: scene("zodiac", "page", "46% 45%", "밤하늘에 뜬 열두 띠 동물을 올려다보는 작가", "Looking up at the twelve zodiac animals in the night sky"),
  pair: scene("pair", "page", "35% 45%", "빨간 실로 이어진 두 사람의 손", "A red thread ties two hands together"),
  calendar: scene("calendar", "page", "59% 50%", "벽 달력에 오늘의 그림을 붙이는 작가", "Pinning today's drawing to a wall calendar"),
  podium: scene("podium", "page", "69% 45%", "가장 높이 쌓은 만화책 위에 선 갈매기", "A gull stands on the tallest stack of comics"),
  seek: scene("seek", "page", "65% 45%", "돋보기로 원고 더미를 살피는 작가", "Searching a pile of pages with a magnifying glass"),
  letters: scene("letters", "page", "22% 45%", "골목 건너 창으로 종이비행기를 주고받는 이웃", "Neighbors trade paper planes across an alley"),
  bell: scene("bell", "page", "65% 45%", "밧줄을 당겨 종을 울리는 작가", "Pulling the rope to ring a harbor bell"),
  fest: scene("fest", "page", "80% 45%", "등불을 켜고 계단 잔치를 맞는 작가", "Lighting a lantern for a festival on the stairs"),
  relay: scene("relay", "page", "59% 45%", "계단을 달리며 원고를 넘겨주는 두 사람", "Passing a rolled page like a baton on the stairs"),
  key: scene("key", "page", "41% 45%", "작업실 문 앞에서 빨간 열쇠를 든 작가", "Holding up the red key to a studio door"),
  screens: scene("screens", "page", "69% 50%", "휴대폰에서 태블릿으로 이어 달리는 주인공", "The hero runs on from phone to tablet to monitor"),
  storm: scene("storm", "page", "69% 45%", "폭풍 치는 밤 등불 아래에서 그리는 작가", "Drawing by lantern light on a stormy night"),
  together: scene("together", "page", "55% 50%", "둥근 탁자에 모여 함께 그리는 다섯 사람", "Five people draw together around one table"),
  lock: scene("lock", "page", "50% 45%", "원고를 담은 상자를 열고 열쇠를 목에 건 작가", "The box of pages is open and the key hangs at her neck"),
  post: scene("post", "page", "59% 45%", "갈매기가 물어 온 원고를 우체통에 넣는 장면", "A gull drops a page into a red mailbox"),
  record: scene("record", "page", "31% 45%", "턴테이블에서 파도처럼 솟는 음악을 듣는 작가", "Music rises from a turntable like a great wave"),
  alive: scene("alive", "page", "56% 45%", "컷 밖으로 몸을 내민 주인공과 이야기하는 작가", "A character leans out of the panel to talk"),
  leap: scene("leap", "page", "59% 45%", "컷 경계를 찢고 다음 컷으로 뛰어드는 작가", "Leaping through the gutter into the next panel"),
  figure: scene("figure", "page", "56% 40%", "반은 선, 반은 색으로 된 인물 모형을 돌리는 손", "A hand turns a figure that is half wireframe, half painted"),
  brushes: scene("brushes", "page", "69% 50%", "솔과 빗과 깃털로 저마다 다른 획을 낸 종이", "Combs, feathers and twigs each leave their own stroke"),
  arcade: scene("arcade", "page", "46% 45%", "작은 게임기에서 용과 별이 튀어나오는 장면", "A dragon and a star leap out of a tiny game console"),
  film: scene("film", "page", "35% 40%", "긴 원고 필름을 미끄럼틀처럼 타는 작가", "Sliding down a long film strip of pages"),
  shells: scene("shells", "page", "50% 45%", "유리병에 주황 조개를 모으는 작가", "Dropping orange shells into a glass jar"),
  stall: scene("stall", "page", "50% 45%", "바닷가 좌판에서 그림을 건네는 작가", "Handing over a rolled print at a seaside stall"),
  basket: scene("basket", "page", "54% 40%", "자전거 바구니에 원고를 가득 실은 작가", "A bicycle basket full of rolled pages"),
  check: scene("check", "page", "43% 45%", "원고에서 고칠 곳에 동그라미를 치는 작가", "Circling spots on a page with a red brush"),
  baton: scene("baton", "page", "50% 45%", "원고 묶음을 앞에 두고 악수하는 두 사람", "Two people shake hands over a finished stack"),
  pinboard: scene("pinboard", "page", "46% 45%", "그림이 가득 붙은 게시판을 함께 보는 세 사람", "Three people look over a board full of drawings"),
  cards: scene("cards", "page", "35% 45%", "여러 장르의 그림 카드를 펼쳐 고르는 작가", "Fanning out picture cards from different genres"),
  dice: scene("dice", "page", "50% 45%", "계단을 굴러가는 그림 주사위를 쫓는 작가", "Chasing a picture die down the stairs"),
  kiosk: scene("kiosk", "page", "41% 45%", "갈매기가 날라 온 만화를 받는 가판대", "A gull delivers fresh comics to a kiosk"),
  engine: scene("engine", "page", "69% 45%", "톱니 기계가 펜을 움직여 그리는 장면", "A geared machine moves a pen across the page"),
  museum: scene("museum", "page", "35% 50%", "박물관 바닥에 앉아 유물을 그리는 작가", "Sketching relics on a museum floor"),
  types: scene("types", "page", "59% 45%", "활자를 골라 글자를 붓질로 날리는 작가", "Choosing metal type as letters turn into brushstrokes"),
  sky: scene("sky", "page", "41% 45%", "맑음, 비, 눈, 노을로 나뉜 같은 바다", "The same sea in sun, rain, snow and sunset"),
  beast: scene("beast", "page", "46% 45%", "스케치북에서 흰 용이 날아오르는 장면", "A white dragon rises out of a sketchbook"),
  moon: scene("moon", "page", "31% 45%", "달 위에 큰 붓을 꽂는 우주복 차림의 작가", "Planting a giant brush on the moon in a spacesuit"),
  pile: scene("pile", "page", "44% 35%", "높이 쌓인 책 꼭대기에서 책을 읽는 작가", "Reading on top of a tall pile of books"),
  summit: scene("summit", "page", "50% 40%", "만화책 산꼭대기에 깃발을 꽂는 작가", "Planting a flag on a mountain of comics"),
  ring: scene("ring", "page", "31% 45%", "파도 속 종이배에 구명환을 던지는 작가", "Throwing a lifebuoy to a paper boat in the waves"),
  door: scene("door", "page", "50% 45%", "둥근 문을 활짝 열고 손을 내미는 작가", "Opening a round door and reaching out a hand"),
  signpost: scene("signpost", "page", "59% 45%", "갈림길 표지판을 지나 달려가는 작가", "Striding past a signpost where the alleys meet"),
  popup: scene("popup", "page", "56% 45%", "펼친 책에서 항구 마을이 솟아오르는 장면", "A harbor town pops up from an open book"),
  cafe: scene("cafe", "page", "50% 50%", "바닷가 탁자에서 만화책을 보며 웃는 세 사람", "Three friends laugh over a comic at a seaside table"),
  cinema: scene("cinema", "page", "31% 45%", "밤 방파제에 천을 걸고 함께 보는 영화", "An outdoor screening on the breakwater at night"),
  bars: scene("bars", "page", "54% 45%", "원고 두루마리를 키 순서대로 세우는 작가", "Standing rolled pages in order of height"),
  dial: scene("dial", "page", "50% 45%", "펜이 그림자로 시간을 가리키는 해시계", "A pen stands as the hand of a sundial"),
  umbrella: scene("umbrella", "page", "50% 45%", "쏟아지는 비에 우산으로 원고를 지키는 작가", "Shielding pages from the rain with an umbrella"),
  store: scene("store", "page", "72% 40%", "배경 소품이 가득한 창고에서 사다리에 오른 작가", "Climbing a ladder in a warehouse full of props"),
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
} as const satisfies Record<string, SceneMedia>;

export type SceneId = keyof typeof SCENES;

export function sceneMedia(id: SceneId): SceneMedia {
  return SCENES[id];
}
