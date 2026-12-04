import {
  createStudioLayerSeatState,
  type StudioLayerAssignment,
  type StudioLayerAssignmentMode,
  type StudioLayerSeatIntent,
  type StudioLayerSeatState,
} from "./studio-layer-seat-model";

export interface LayerPresetMeta {
  readonly layerId: string;
  readonly resource: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly stageDescKo: string;
  readonly stageDescEn: string;
  readonly initialAssignment: StudioLayerAssignment;
}

export interface ActorProfile {
  readonly userId: string;
  readonly sessionId: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly moderate: boolean;
}

export const ACTORS: readonly ActorProfile[] = Object.freeze([
  {
    userId: "user-story",
    sessionId: "sess-story-01",
    labelKo: "스토리·콘티 작가 (user-story)",
    labelEn: "Story & Continuity Artist (user-story)",
    moderate: false,
  },
  {
    userId: "user-ink",
    sessionId: "sess-ink-01",
    labelKo: "메인 선화 작가 (user-ink)",
    labelEn: "Lead Inking Artist (user-ink)",
    moderate: false,
  },
  {
    userId: "user-color",
    sessionId: "sess-color-01",
    labelKo: "채색·명암 어시 (user-color)",
    labelEn: "Color & Shading Assistant (user-color)",
    moderate: false,
  },
  {
    userId: "user-letter",
    sessionId: "sess-letter-01",
    labelKo: "식자·편집 담당 (user-letter)",
    labelEn: "Lettering Specialist (user-letter)",
    moderate: false,
  },
  {
    userId: "user-pd",
    sessionId: "sess-pd-mod",
    labelKo: "총괄 PD · 모더레이터 (user-pd)",
    labelEn: "Lead PD · Moderator (user-pd)",
    moderate: true,
  },
]);

export const INTENTS: readonly {
  readonly id: StudioLayerSeatIntent;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = Object.freeze([
  { id: "paint", labelKo: "브러시 작화 (paint)", labelEn: "Brush Paint (paint)" },
  { id: "erase", labelKo: "지우개 보정 (erase)", labelEn: "Erase Stroke (erase)" },
  { id: "transform", labelKo: "오브젝트 변형 (transform)", labelEn: "Transform Element (transform)" },
  { id: "text", labelKo: "대사·식자 편집 (text)", labelEn: "Edit Dialogue Text (text)" },
  { id: "filter", labelKo: "레이어 필터·보정 (filter)", labelEn: "Layer Filter FX (filter)" },
  { id: "merge", labelKo: "레이어 병합 (merge)", labelEn: "Merge Layer (merge)" },
]);

export const MODES: readonly {
  readonly id: StudioLayerAssignmentMode;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = Object.freeze([
  { id: "exclusive", labelKo: "단독 점유 (exclusive)", labelEn: "Exclusive Seat" },
  { id: "shared-strokes", labelKo: "공동 스트로크 (shared-strokes)", labelEn: "Shared Strokes" },
  { id: "shared-elements", labelKo: "공동 요소 편집 (shared-elements)", labelEn: "Shared Elements" },
  { id: "review-only", labelKo: "검수 전용 잠금 (review-only)", labelEn: "Review-Only Lock" },
]);

export const INITIAL_LAYER_PRESETS: readonly LayerPresetMeta[] = Object.freeze([
  {
    layerId: "storyboard",
    resource: "layer:p1:storyboard",
    labelKo: "콘티·컷 분할 레이어",
    labelEn: "Storyboard & Cut Layout Layer",
    stageDescKo: "연출 동선 및 말풍선 앵커 기준선 (단독 점유)",
    stageDescEn: "Camera pacing & speech balloon anchor baseline (Exclusive)",
    initialAssignment: {
      layerId: "storyboard",
      assignedUserIds: ["user-story"],
      reviewerUserIds: ["user-pd"],
      status: "in-progress",
      mode: "exclusive",
    },
  },
  {
    layerId: "lineart",
    resource: "layer:p1:lineart",
    labelKo: "펜선·주인공 선화 레이어",
    labelEn: "Main Character Inking Layer",
    stageDescKo: "선화 메인 작가 + 선화 어시 공동 스트로크 허용",
    stageDescEn: "Lead inker + assistant concurrent brush/erase strokes",
    initialAssignment: {
      layerId: "lineart",
      assignedUserIds: ["user-ink", "user-story"],
      reviewerUserIds: ["user-pd"],
      status: "assigned",
      mode: "shared-strokes",
    },
  },
  {
    layerId: "flats",
    resource: "layer:p1:flats",
    labelKo: "밑색·배경 톤 분리 레이어",
    labelEn: "Flats & Base Tone Separation Layer",
    stageDescKo: "펜선 폐합 영역 기준 파트별 밑색 채우기",
    stageDescEn: "Closed-line region flat fill by part",
    initialAssignment: {
      layerId: "flats",
      assignedUserIds: ["user-color"],
      reviewerUserIds: ["user-ink"],
      status: "assigned",
      mode: "shared-strokes",
    },
  },
  {
    layerId: "shading",
    resource: "layer:p1:shading",
    labelKo: "명암·조명 이펙트 레이어",
    labelEn: "Shading & Lighting FX Layer",
    stageDescKo: "역광·블러·색수차 후보정 (검수 단계 리뷰어 전용)",
    stageDescEn: "Rim light, blur & chromatic FX (Reviewers only in review status)",
    initialAssignment: {
      layerId: "shading",
      assignedUserIds: ["user-color"],
      reviewerUserIds: ["user-pd"],
      status: "review",
      mode: "exclusive",
    },
  },
  {
    layerId: "lettering",
    resource: "layer:p1:lettering",
    labelKo: "식자·말풍선 타이포 레이어",
    labelEn: "Lettering & Balloon Typography Layer",
    stageDescKo: "대사 텍스트 및 말풍선 변형 공동 작업 허용",
    stageDescEn: "Shared dialogue text & balloon transform editing",
    initialAssignment: {
      layerId: "lettering",
      assignedUserIds: ["user-letter"],
      reviewerUserIds: ["user-story"],
      status: "assigned",
      mode: "shared-elements",
    },
  },
]);

export function createInitialSeatMap(): Record<string, StudioLayerSeatState> {
  const out: Record<string, StudioLayerSeatState> = {};
  for (const preset of INITIAL_LAYER_PRESETS) {
    const state = createStudioLayerSeatState(preset.initialAssignment);
    if (state) {
      out[preset.layerId] = state;
    }
  }
  return out;
}
