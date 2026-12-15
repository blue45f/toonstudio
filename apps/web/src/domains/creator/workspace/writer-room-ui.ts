import type { StudioWriterRoomStage } from "../studio-writer-room";

interface StudioWriterRoomStageMeta {
  label: string;
  shortLabel: string;
  description: string;
}

export const STUDIO_WRITER_ROOM_STAGE_META: Record<
  StudioWriterRoomStage,
  StudioWriterRoomStageMeta
> = {
  premise: {
    label: "한 줄 기획",
    shortLabel: "기획",
    description: "주인공과 목표, 갈등, 차별점을 한 문장으로 정해요.",
  },
  synopsis: {
    label: "전체 줄거리",
    shortLabel: "줄거리",
    description: "시작부터 결말까지 핵심 원인과 결과, 감정의 흐름을 정리해요.",
  },
  "episode-outline": {
    label: "이번 화 뼈대",
    shortLabel: "회차 뼈대",
    description: "이번 회차의 제목과 목표, 전환점, 마지막 훅을 짜요.",
  },
  beats: {
    label: "사건 흐름(비트)",
    shortLabel: "사건 흐름",
    description: "독자의 감정이 움직이는 핵심 사건 단위로 회차를 나눠요.",
  },
  scenes: {
    label: "장면",
    shortLabel: "장면",
    description: "사건 흐름을 장소와 시간, 등장인물 중심의 장면으로 구체화해요.",
  },
  "panel-plan": {
    label: "컷 나누기",
    shortLabel: "컷 나누기",
    description: "장면을 컷과 행동 단위로 나눠 세로 스크롤 리듬을 계획해요.",
  },
  "dialogue-sfx": {
    label: "대사·효과음",
    shortLabel: "대사·SFX",
    description: "컷별 대사와 화자, 효과음의 강도와 크기를 마무리해요.",
  },
};
