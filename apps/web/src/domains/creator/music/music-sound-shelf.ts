import { FLOW_MUSIC_16_CUES } from "@/shared/audio/flow-music-cue-catalog";
import { FLOW_STEM_PACKS_4, FLOW_STINGERS_12, FLOW_VOCAL_OST_12 } from "@/shared/audio/flow-music-suite-catalog";
import { findStudioAudiovisualArtwork, STUDIO_AUDIOVISUAL_PRESETS_6 } from "@/shared/audio/studio-audiovisual-packs";
import type { StudioAudiovisualPreset } from "@/shared/audio/studio-audiovisual-packs";
import type { SceneId } from "@/shared/components/scene/scene-media";

import type { FlowImportableItem } from "./flow-sound-brief";

export type SoundShelfId = "music" | "scene" | "trailer" | "song" | "effect" | "place" | "directing" | "stems";

interface Bilingual {
  readonly ko: string;
  readonly en: string;
}

export type SoundPicture = { readonly scene: SceneId } | { readonly image: string };

export interface SoundItem {
  /** 갈래까지 붙인 이름. 같은 곡이 두 갈래에 있어도 겹치지 않는다. */
  readonly key: string;
  readonly short: Bilingual;
  readonly title: Bilingual;
  /** 빠르기·길이·악기처럼 고른 뒤에 펼쳐 보는 정보. */
  readonly details: readonly Bilingual[];
  readonly src: string;
  readonly picture: SoundPicture;
  readonly source: FlowImportableItem | { readonly kind: "preset"; readonly data: StudioAudiovisualPreset };
}

type PictureEntry = readonly [ko: string, en: string, picture: SoundPicture];

const genre = (name: string): SoundPicture => ({ image: `/brand/ink-tide/genres/${name}.webp` });
const scene = (id: SceneId): SoundPicture => ({ scene: id });

/** 곡마다 그림 한 장과 6자 안팎의 이름. 원래 제목은 고르면 보인다. */
const PICTURES: Readonly<Record<string, PictureEntry>> = {
  "atelier-focus": ["집중", "Focus", scene("desk")],
  "rofan-waltz": ["왈츠", "Waltz", genre("ballroom")],
  "murim-duel": ["무협 대결", "Duel", genre("wuxia")],
  "cyber-chase": ["추격", "Chase", genre("scifi")],
  "school-breeze": ["학교", "School", genre("classroom")],
  "noir-alley": ["골목 수사", "Noir", genre("mystery")],
  "healing-cafe": ["카페", "Café", scene("cafe")],
  "boss-climax": ["보스전", "Boss fight", genre("action")],
  "sad-rain": ["빗속 이별", "Farewell", genre("drama")],
  "comedy-bounce": ["개그", "Comedy", genre("comedy")],
  "horror-corridor": ["공포", "Horror", genre("horror")],
  "world-opening": ["모험 시작", "Adventure", genre("fantasy")],
  "trailer-hook": ["예고편", "Teaser", scene("cinema")],
  "ending-afterglow": ["여운", "Afterglow", scene("sunset")],
  "fantasy-library": ["옛 도서관", "Old library", scene("pile")],
  "citypop-night": ["밤거리", "City night", scene("lantern")],
  "shonen-sky-op": ["하늘 너머", "Beyond sky", scene("leap")],
  "rofan-starlight-ed": ["별빛 정원", "Starlight", genre("romance")],
  "tokyo-twilight-op": ["노을 역", "Sunset rail", scene("train")],
  "cyber-overdrive-anthem": ["네온 배틀", "Neon battle", genre("scifi")],
  "murim-moonblade-theme": ["달빛 검무", "Moonblade", genre("wuxia")],
  "cafe-rainletter-song": ["북카페", "Book café", scene("umbrella")],
  "villain-throne-aria": ["악당 등장", "Villain", genre("ballroom")],
  "magical-ribbon-op": ["마법 리본", "Ribbon", genre("portal")],
  "seoul-midnight-citypop": ["한강 야경", "Han River", scene("archbridge")],
  "dungeon-raid-guild-song": ["던전 출격", "Dungeon", genre("treasure")],
  "summer-coast-encore": ["여름 바다", "Summer sea", scene("pier")],
  "atelier-curtain-call": ["마지막 장", "Finale", scene("attic")],
  "cliffhanger-impact": ["절단신공", "Cliffhanger", genre("thriller")],
  "flashback-harp-ripple": ["회상", "Flashback", scene("history")],
  "comic-pizzicato-pop": ["개그 톡", "Pop", genre("comedy")],
  "mystery-chill-stinger": ["반전", "Twist", genre("mystery")],
  "heart-flutter-chime": ["심쿵", "Flutter", genre("romance")],
  "quest-clear-fanfare": ["팡파르", "Fanfare", scene("champion")],
  "bukchon-hanok-windchimes": ["한옥 풍경", "Hanok", scene("snowpath")],
  "seongsu-wood-cafe-murmur": ["북카페", "Book café", scene("cafe")],
  "han-river-night-breeze": ["강바람", "River wind", scene("archbridge")],
  "coastal-glasshouse-waves": ["파도", "Waves", scene("breaker")],
  "rainy-alley-neon-drip": ["비 골목", "Rainy alley", scene("umbrella")],
  "ancient-library-clockwork": ["옛 시계", "Old clock", scene("bookstacks")],
};

const PRESET_NAMES: Readonly<Record<string, readonly [ko: string, en: string]>> = {
  "preset-foley-turn": ["컷 넘김", "Panel turn"],
  "preset-ducking-guide": ["대사 또렷이", "Clear lines"],
  "preset-camera-dolly": ["다가가기", "Push in"],
  "preset-lighting-dusk": ["노을빛", "Dusk light"],
  "preset-shortform-hook": ["짧은 영상", "Short clip"],
  "preset-spatial-radio": ["심야 작업", "Late night"],
};

function flowItem(source: FlowImportableItem, details: readonly Bilingual[]): SoundItem {
  const { id, src, labelKo, labelEn } = source.data;
  const [ko, en, picture] = PICTURES[id] ?? [labelKo, labelEn, scene("record")];
  return { key: `${source.kind}:${id}`, short: { ko, en }, title: { ko: labelKo, en: labelEn }, details, src, picture, source };
}

const same = (text: string): Bilingual => ({ ko: text, en: text });

const CUES = FLOW_MUSIC_16_CUES.map((cue) => ({
  promo: cue.promoFriendly,
  item: flowItem({ kind: "cue", data: cue }, [
    { ko: cue.genreKo, en: cue.genreEn },
    { ko: cue.instrumentsKo, en: cue.instrumentsEn },
    same(`${cue.bpm} BPM · ${cue.durationSec}s · ${cue.lufsTarget} LUFS · Lyria 4`),
  ]),
}));

const SONGS = FLOW_VOCAL_OST_12.map((song) => flowItem({ kind: "vocal", data: song }, [
  { ko: song.roleKo, en: song.roleEn },
  same(`${song.langTag} · ${song.bpm} BPM · ${song.durationSec}s · ${song.lufsTarget} LUFS · Lyria 4`),
]));

const STINGERS = FLOW_STINGERS_12.map((sound) => ({
  kind: sound.kind,
  item: flowItem({ kind: "stinger", data: sound }, [
    sound.kind === "stinger" ? { ko: "컷 전환 징글", en: "Cut stinger" } : { ko: "공간 환경음", en: "Spatial ambience" },
    same(`${sound.durationSec}s · ${sound.lufsTarget} LUFS · Lyria 4`),
  ]),
}));

const PRESETS = STUDIO_AUDIOVISUAL_PRESETS_6.map((preset): SoundItem => {
  const artwork = findStudioAudiovisualArtwork(preset.artworkId);
  const [ko, en] = PRESET_NAMES[preset.id] ?? [preset.titleKo, preset.titleEn];
  return {
    key: `preset:${preset.id}`,
    short: { ko, en },
    title: { ko: preset.titleKo, en: preset.titleEn },
    details: [
      { ko: preset.badgeKo, en: preset.badgeEn },
      { ko: artwork.titleKo, en: artwork.titleEn },
      { ko: artwork.captionKo, en: artwork.captionEn },
    ],
    src: preset.audioSrc,
    picture: { image: artwork.src },
    source: { kind: "preset", data: preset },
  };
});

export interface SoundShelf extends Bilingual {
  readonly id: SoundShelfId;
  readonly count: number;
  readonly items: readonly SoundItem[];
}

function shelf(id: SoundShelfId, ko: string, en: string, items: readonly SoundItem[], count = items.length): SoundShelf {
  return { id, ko, en, items, count };
}

export const SOUND_SHELVES: readonly SoundShelf[] = [
  shelf("music", "모든 음악", "All music", CUES.map((entry) => entry.item)),
  shelf("scene", "장면 음악", "Scene music", CUES.filter((entry) => !entry.promo).map((entry) => entry.item)),
  shelf("trailer", "예고편 음악", "Trailer music", CUES.filter((entry) => entry.promo).map((entry) => entry.item)),
  shelf("song", "노래", "Songs", SONGS),
  shelf("effect", "효과음", "Effects", STINGERS.filter((entry) => entry.kind === "stinger").map((entry) => entry.item)),
  shelf("place", "주변 소리", "Ambience", STINGERS.filter((entry) => entry.kind === "ambience").map((entry) => entry.item)),
  shelf("directing", "연출 소리", "Directing", PRESETS),
  shelf("stems", "악기별 듣기", "By instrument", [], FLOW_STEM_PACKS_4.length),
];

export function findSoundShelf(id: SoundShelfId): SoundShelf {
  return SOUND_SHELVES.find((entry) => entry.id === id) ?? SOUND_SHELVES[0]!;
}

/** 이름·장르·악기 가운데 하나라도 맞으면 남긴다. 찾을 때는 갈래를 가리지 않는다. */
export function searchSounds(query: string): readonly SoundItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  return [...CUES.map((entry) => entry.item), ...SONGS, ...STINGERS.map((entry) => entry.item), ...PRESETS].filter((item) =>
    [item.key, item.short.ko, item.short.en, item.title.ko, item.title.en, ...item.details.flatMap((line) => [line.ko, line.en])]
      .join(" ")
      .toLowerCase()
      .includes(needle));
}
