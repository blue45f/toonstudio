import type { SceneId } from "@/shared/components/scene/scene-media";
import type { BilingualText } from "@/shared/lib/i18n-bilingual-copy";

export interface BrandFilmSceneTile {
  readonly id: "imagine" | "draw" | "create" | "finish";
  readonly scene: SceneId;
  readonly label: BilingualText;
  /** 그림이 말하지 못한 내용. 화면 낭독기에만 읽힌다. */
  readonly body: BilingualText;
}

/** 24초 필름의 네 장면. 순서는 CREATOR_FILM.chapters와 같다. */
export const BRAND_FILM_SCENE_TILES: readonly BrandFilmSceneTile[] = [
  {
    id: "imagine",
    scene: "story",
    label: { ko: "이야기", en: "Story" },
    body: {
      ko: "기획과 대본을 처음부터 다 준비하지 않아도 지금 가진 아이디어에서 장면과 컷으로 이어가요.",
      en: "Start from the idea you have and move directly into scenes and panels.",
    },
  },
  {
    id: "draw",
    scene: "draw",
    label: { ko: "그리기", en: "Draw" },
    body: {
      ko: "브러시, 레이어, 보정은 가까이 두고 복잡한 설정은 필요할 때만 열어 캔버스에 집중해요.",
      en: "Brushes, layers and corrections stay close while advanced controls appear only when needed.",
    },
  },
  {
    id: "create",
    scene: "pose",
    label: { ko: "3D", en: "3D" },
    body: {
      ko: "2D 원고와 말풍선, 3D 배경, 소재를 지금 그리는 컷 안에서 연결해요.",
      en: "2D art, dialogue, 3D scenes and reusable assets stay connected to the same panel.",
    },
  },
  {
    id: "finish",
    scene: "press",
    label: { ko: "공개", en: "Publish" },
    body: {
      ko: "수정 요청과 승인, 규격 확인을 거쳐 독자에게 공개할 원고를 준비해요.",
      en: "Go through revisions, approval and delivery checks, then prepare the work for readers.",
    },
  },
];
