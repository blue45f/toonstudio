/**
 * 머리·얼굴 그리기용 모델 목록 — Clip Studio 5.2 3D 헤드 페인팅 격차 대응.
 *
 * 표면 그리기(GLB 텍스처 페인팅)는 기본 색상(base color) 텍스처와 UV가 있는
 * 모델에서만 시작할 수 있다(`analyzeStudioBg3dGlbPaintability`). 머리만 따로
 * 있는 그리기용 모델은 Tripo Studio에서 만든 전용 두상 버스트 1개가 있고,
 * 나머지 두상·버스트 모델은 텍스처가 없어 그릴 수 없어 아래에 따로 기록한다.
 * 그릴 수 있는 전신 캐릭터는 스킨 텍스처(얼굴 포함)로 그린다.
 *
 * 검증 근거(2026-12-04, 실제 GLB 바이트 직접 확인):
 * - 그리기 가능: baseColorTexture 1개 + TEXCOORD_0 있음. 스킨 여부는 glTF
 *   skins 배열 유무.
 * - 그리기 불가: textures/images 0개. shaper_cel_head_bust는 UV는 있으나
 *   텍스처가 없고, 두 quad 두상은 UV도 없다.
 * - sha256은 각 파일의 실제 바이트에서 계산했다.
 * - 전용 두상 버스트: Tripo Studio HD v3.5 텍스트 생성(2026-12-04, 작업
 *   01a23f10-4cd8-73df-9f3a-4403cb4a0e5c). 마스터 198,894삼각형·2048 텍스처를
 *   웹용 99,446삼각형으로 줄이고 노드 배율 0.5로 마스터 치수(0.667×1.0×
 *   0.959m)에 맞췄다. baseColorTexture 1개(JPEG 2048×2048) + TEXCOORD_0 있음.
 */

export interface StudioBg3dHeadPaintModel {
  /** 선택지·불러오기에서 쓰는 안정 식별자. */
  readonly id: string;
  readonly labelKo: string;
  /** 런타임 기준 상대 경로(`/assets/...` 또는 `/models/...`). */
  readonly assetUrl: string;
  readonly fileName: string;
  readonly sha256: `sha256:${string}`;
  /** 전신 캐릭터는 스킨 텍스처에, 머리 전용 모델은 두상 텍스처에 얼굴이 있다. */
  readonly kind: "character" | "head";
  readonly paintable: true;
  /** 스킨(스켈레톤) 메시 소속 — 심 보정 강도를 올리는 근거. */
  readonly skinned: boolean;
  readonly noteKo: string;
}

export interface StudioBg3dHeadPaintUnavailableModel {
  readonly id: string;
  readonly labelKo: string;
  readonly assetUrl: string;
  readonly fileName: string;
  readonly sha256: `sha256:${string}`;
  readonly paintable: false;
  readonly reasonKo: string;
}

/** 얼굴 그리기가 가능한 모델 — 머리 전용 두상 버스트가 맨 앞에 있다. */
export const STUDIO_BG3D_HEAD_PAINT_MODELS: readonly StudioBg3dHeadPaintModel[] = Object.freeze([
  {
    id: "studio-head-bust-paintable",
    labelKo: "전용 두상 버스트",
    assetUrl: "/assets/3d/shaper/studio_head_bust_paintable.glb",
    fileName: "studio_head_bust_paintable.glb",
    sha256: "sha256:8dc612d79066a283f8f506fb8da13e1212d662e24e345d9518a26516dad38c47",
    kind: "head",
    paintable: true,
    skinned: false,
    noteKo: "머리만 따로 있는 모델이에요. 기본 색상 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
  {
    id: "tripo-h31-rigged-character",
    labelKo: "Tripo H3.1 리깅 캐릭터",
    assetUrl: "/assets/3d/shaper/tripo_studio_h31_rigged_character.glb",
    fileName: "tripo_studio_h31_rigged_character.glb",
    sha256: "sha256:6ef1ec0169056817029d38d37d814a03f09eef25a014fa51cdea5a6ed3024a9d",
    kind: "character",
    paintable: true,
    skinned: true,
    noteKo: "전신 캐릭터예요. 스킨 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
  {
    id: "tripo-h31-webtoon-character",
    labelKo: "Tripo H3.1 웹툰 캐릭터",
    assetUrl: "/assets/3d/shaper/tripo_studio_h31_webtoon_character.glb",
    fileName: "tripo_studio_h31_webtoon_character.glb",
    sha256: "sha256:0b6665ddd1facdcf19fc508c71e47f63fe7bf37484de5c9d628a8e609346865a",
    kind: "character",
    paintable: true,
    skinned: false,
    noteKo: "전신 캐릭터예요. 스킨 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
  {
    id: "varco-featured-character-pbr-a",
    labelKo: "VARCO 대표 캐릭터 A",
    assetUrl: "/models/varco3d/varco_featured_character_pbr_a.glb",
    fileName: "varco_featured_character_pbr_a.glb",
    sha256: "sha256:d430aa92f66ccb93645038cf42c5b07901f4d673417e809909085d07f32a349e",
    kind: "character",
    paintable: true,
    skinned: false,
    noteKo: "전신 캐릭터예요. 스킨 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
  {
    id: "varco-featured-character-pbr-b",
    labelKo: "VARCO 대표 캐릭터 B",
    assetUrl: "/models/varco3d/varco_featured_character_pbr_b.glb",
    fileName: "varco_featured_character_pbr_b.glb",
    sha256: "sha256:de8672c98f128bfd643826d4273bb3c1b9f8563faa6ce98820fde004dee8bc40",
    kind: "character",
    paintable: true,
    skinned: false,
    noteKo: "전신 캐릭터예요. 스킨 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
  {
    id: "varco-student-council-rigged",
    labelKo: "VARCO 학생회 리깅 캐릭터",
    assetUrl: "/models/varco3d/varco_char_student_council_rigged.glb",
    fileName: "varco_char_student_council_rigged.glb",
    sha256: "sha256:b322323b31857f798082eec1145a79cc9d885a8a14a20fe1c0e90510d09ff82c",
    kind: "character",
    paintable: true,
    skinned: true,
    noteKo: "전신 캐릭터예요. 스킨 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
  {
    id: "tripo-h31-rigged-protagonist-humanoid",
    labelKo: "Tripo H3.1 주인공 휴머노이드",
    assetUrl: "/models/tripo3d-mcp/tripo_h31_rigged_protagonist_humanoid.glb",
    fileName: "tripo_h31_rigged_protagonist_humanoid.glb",
    sha256: "sha256:f1ce2988647a0c764bf307b38ab6ed30227a583ba75e00a62216e8add6d4b3b2",
    kind: "character",
    paintable: true,
    skinned: true,
    noteKo: "전신 캐릭터예요. 스킨 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
  {
    id: "tripo-h31-webtoon-protagonist-character",
    labelKo: "Tripo H3.1 웹툰 주인공 캐릭터",
    assetUrl: "/models/tripo3d-mcp/tripo_h31_webtoon_protagonist_character.glb",
    fileName: "tripo_h31_webtoon_protagonist_character.glb",
    sha256: "sha256:01dc6309a68e6329e30d7fc1dcae7dd27f6682f39f7744b86d41ed8d7d40d06a",
    kind: "character",
    paintable: true,
    skinned: false,
    noteKo: "전신 캐릭터예요. 스킨 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
  {
    id: "tripo-h31-articulated-artist-mannequin",
    labelKo: "Tripo H3.1 아티스트 마네킹",
    assetUrl: "/models/tripo3d-mcp/tripo_h31_articulated_artist_mannequin.glb",
    fileName: "tripo_h31_articulated_artist_mannequin.glb",
    sha256: "sha256:5ccb8e98dfffda8ef2e268d8772217545290e7204a7157f6ade33f44544bb484",
    kind: "character",
    paintable: true,
    skinned: false,
    noteKo: "전신 캐릭터예요. 스킨 텍스처에 얼굴이 들어 있어 얼굴을 직접 그릴 수 있어요.",
  },
]);

/**
 * 머리만 있는 모델 — 그릴 수 없어 선택지에 올리지 않는다. 이유는 정직하게
 * 함께 기록한다. 기본 색상 텍스처와 UV를 갖춘 두상 GLB가 마련되면 이 목록에서
 * 그리기 가능 목록으로 옮기면 된다.
 */
export const STUDIO_BG3D_HEAD_PAINT_UNAVAILABLE_MODELS: readonly StudioBg3dHeadPaintUnavailableModel[] =
  Object.freeze([
    {
      id: "shaper-cel-head-bust",
      labelKo: "SHAPER 셀 두상·보브 헤어 마네킹",
      assetUrl: "/assets/3d/shaper/shaper_cel_head_bust.glb",
      fileName: "shaper_cel_head_bust.glb",
      sha256: "sha256:bc638d2e6ce360a4f0b017e675d56990ad88a715f0027efded76141a57c88c91",
      paintable: false,
      reasonKo: "기본 색상 텍스처가 없어 표면에 그릴 수 없어요. 단색 재질만 있는 모델이에요.",
    },
    {
      id: "tripo-p2-quad-head-bust",
      labelKo: "Tripo P2.0 쿼드 두상·트윈테일 버스트",
      assetUrl: "/assets/3d/shaper/tripo_studio_p2_quad_head_bust.glb",
      fileName: "tripo_studio_p2_quad_head_bust.glb",
      sha256: "sha256:ee57c193747b733d767f3daa06654ed588d4254eb1928d973e47c53a00a9724c",
      paintable: false,
      reasonKo: "기본 색상 텍스처와 UV가 없어 표면에 그릴 수 없어요.",
    },
    {
      id: "tripo-p2-quad-anime-head-bust",
      labelKo: "Tripo P2.0 애니메 두상 버스트",
      assetUrl: "/models/tripo3d-mcp/tripo_p2_quad_anime_head_bust.glb",
      fileName: "tripo_p2_quad_anime_head_bust.glb",
      sha256: "sha256:b5da0c3b5a3613170538e7f82d3e5051d9a338c474b6d1f851210fde6c2da6ff",
      paintable: false,
      reasonKo: "기본 색상 텍스처와 UV가 없어 표면에 그릴 수 없어요.",
    },
  ]);

/** 머리 전용 그리기 모델 상황 — 선택지 아래 안내 문구로 쓴다. */
export const STUDIO_BG3D_HEAD_MODEL_GAP_NOTE =
  "머리만 따로 있는 그리기용 모델이 마련됐어요. 전용 두상 버스트는 기본 색상 텍스처와 UV가 있어 얼굴을 직접 그릴 수 있어요. 나머지 두상 모델은 텍스처가 없어 그릴 수 없어요.";

export function listStudioBg3dHeadPaintModels(): readonly StudioBg3dHeadPaintModel[] {
  return STUDIO_BG3D_HEAD_PAINT_MODELS;
}

export function resolveStudioBg3dHeadPaintModel(
  id: string,
): StudioBg3dHeadPaintModel | null {
  return STUDIO_BG3D_HEAD_PAINT_MODELS.find((model) => model.id === id) ?? null;
}

export function isStudioBg3dHeadPaintModelId(value: unknown): value is string {
  return typeof value === "string"
    && STUDIO_BG3D_HEAD_PAINT_MODELS.some((model) => model.id === value);
}
