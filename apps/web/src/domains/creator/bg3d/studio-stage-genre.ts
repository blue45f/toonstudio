import type { WebtoonStageActor } from "./studio-stage-webtoon-scenes";

interface StageGenre {
  readonly id: string;
  readonly label: readonly [string, string];
  readonly background: readonly string[];
  readonly character: readonly (WebtoonStageActor | "pottery-mentor" | "gallery-runner" | "heroine-scribe")[];
  readonly props: readonly string[];
  readonly bundles: readonly string[];
  readonly extras: readonly string[];
}

// 검수를 통과한 목록에서 순서만 고른다. 같은 소재를 여러 장르에 추천해도 원본과 배치 계획은 같다.
export const STAGE_GENRES = [
  {
    id: "modern", label: ["현대 한국", "Modern Korea"],
    background: [
      "cherry-river", "train-door", "after-class", "coffee-break", "last-bus", "river-friends", "flower-shop", "deadline",
      "bakery", "after-hours", "skyline", "before-sunrise", "song-request", "platform-farewell", "rooftop-talk",
      "window-call", "night-duty", "school-gate", "alley-return", "used-books",
    ],
    character: [
      "seoyun", "dojin", "eunha", "taeoh", "haeri", "dohun", "hyeonju", "harim", "seoha", "yugyeom", "sian",
      "hyeon", "hwayun", "minjun", "yeonhwa", "wonjae", "pottery-mentor", "gallery-runner",
    ],
    props: [
      "stage-prop-school-desk", "stage-prop-vending-machine", "riverside-promenade", "spring-metro", "webtoon-ribbon-cat",
      "webtoon-scarf-corgi", "original-3d-blackboard", "station", "coffeehouse", "nightmart", "comic-loft", "rooftop",
      "record-arcade", "evening-school", "city-photo-kiosk", "cafe-handled-cup", "album-camera", "ceramic-market",
    ],
    bundles: [
      "modern-cafe-creator", "urban-night-commute", "korean-pocha-night", "seoul-oktap-starlight", "rainy-school-commute",
      "creator-studio-desk", "rooftop-afterschool-breeze", "late-night-convenience", "boutique-dessert-cafe",
      "rooftop-band-rehearsal", "kpop-idol-comeback-stage", "esports-pc-bang-duel", "chaebol-penthouse-contract",
      "graduation-photo", "academy-hallway-locker-lunch",
    ],
    extras: ["tripo-stage-classroom-kit", "meshy-prop-han-river-picnic-basket"],
  },
  {
    id: "fantasy", label: ["중세 판타지", "Medieval fantasy"],
    background: ["palace-letter", "midnight-library", "winter-inn", "terrace-secret", "fountain", "rose-hall"],
    character: ["chaeon-ink", "kyohan-ink", "miryeo", "hajun", "heroine-scribe"],
    props: [
      "stage-prop-rune-chest", "starlit-pass", "gilded-balcony", "moon-bookcase", "eclipse-key", "tavern-wall",
      "archive", "orangerie", "original-3d-royal-throne", "original-3d-wishing-well", "original-3d-fireplace",
    ],
    bundles: ["rofan-knight-oath", "rofan-arcane-archive", "rofan-glasshouse-tea-party", "palace-pets"],
    extras: ["meshy-prop-star-wand"],
  },
  {
    id: "joseon", label: ["조선", "Joseon"],
    background: ["autumn-meeting", "hanok"],
    character: ["dahye", "taekyung"],
    props: ["teahouse-porch", "camellia", "persimmon-yard", "clay-flower-vase", "original-3d-tea-set", "original-3d-bonsai-tree"],
    bundles: ["joseon-royal-audience"],
    extras: ["meshy-prop-joseon-royal-seal", "tripo-stage-hanok-daecheong-pavilion"],
  },
  {
    id: "murim", label: ["무협", "Martial arts"],
    background: ["autumn-meeting", "hanok"],
    character: ["taekyung", "dahye"],
    props: ["original-3d-campfire", "teahouse-porch", "original-3d-tea-set", "original-3d-bonsai-tree", "camellia", "persimmon-yard"],
    bundles: ["murim-bamboo-sword-training", "hanok-murim-pavilion"],
    extras: [],
  },
  {
    id: "sci-fi", label: ["우주 SF", "Space sci-fi"],
    background: ["night-duty", "skyline"],
    character: ["sian", "dohun", "hyeonju"],
    props: [
      "original-3d-scifi-drone-bot", "original-3d-cyberpunk-hoverbike", "original-3d-robot-pet",
      "original-3d-cyberpunk-motorcycle", "original-3d-mech-turret", "stage-prop-neon-bench", "medical-corridor",
    ],
    bundles: [],
    extras: ["meshy-prop-adventurer-goggles", "meshy-prop-gaming-headset", "meshy-prop-open-laptop"],
  },
] as const satisfies readonly StageGenre[];

export type StageGenreChoice = (typeof STAGE_GENRES)[number];

export function stageGenreItems<T extends { readonly id: string }>(items: readonly T[], ids: readonly string[]) {
  const byId = new Map(items.map(item => [item.id, item]));
  return ids.flatMap(id => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
}
