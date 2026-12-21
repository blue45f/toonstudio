/**
 * Google Whisk & Flow `/image` (Nano Banana 3) 3슬롯 재료(Ingredients) 일관성 팩 생성기.
 * 순수 결정론적 로컬 계획 생성 전용 — 네트워크 호출·계정 인증·결제·브라우저 저장소 쓰기 0건.
 */

export const GOOGLE_WHISK_URL = "https://labs.google/fx/tools/whisk" as const;
export const GOOGLE_FLOW_URL = "https://labs.google/fx/tools/flow" as const;
export const WHISK_INGREDIENTS_PREVIEW_SRC =
  "/brand/atelier-editorial/ai-whisk-ingredients-triptych.webp" as const;
export const WHISK_PACK_SCHEMA = "toonstudio.whisk-ingredients-pack/1" as const;
export const WHISK_NEGATIVE_GUARDRAILS_EN =
  "no text, no speech bubbles, no logos, no watermarks, no neon purple glow, clean five-fingered hands" as const;

export type WhiskSubjectSheetMode = "4-view-turnaround" | "6-expression-sheet" | "action-key-poses";
export type WhiskSceneLightingId = "morning-sunlit" | "golden-sunset" | "twilight-lantern" | "rainy-night";
export type WhiskStyleFinishId =
  | "korea-ink-gouache"
  | "modern-cel-webtoon"
  | "painterly-rofan"
  | "noir-monochrome-ink";
export type WhiskIngredientSlotKind = "subject" | "scene" | "style";

export interface WhiskOptionSpec<TId extends string> {
  readonly id: TId;
  readonly labelKo: string;
  readonly shortKo: string;
  readonly promptDirectiveEn: string;
  readonly guidanceKo: string;
}

export interface WhiskIngredientsPolicy {
  readonly executionMode: "plan-only";
  readonly accountVerified: false;
  readonly billingGuardEnforced: false;
  readonly videoCreditsUsed: 0;
  readonly imageModelLabel: "Nano Banana 3";
  readonly whiskUrl: typeof GOOGLE_WHISK_URL;
  readonly flowUrl: typeof GOOGLE_FLOW_URL;
  readonly noticeKo: string;
}

export interface WhiskIngredientSlot {
  readonly kind: WhiskIngredientSlotKind;
  readonly slotIndex: 1 | 2 | 3;
  readonly badgeLabel: string;
  readonly titleKo: string;
  readonly presetLabelKo: string;
  readonly guidanceKo: string;
  readonly locksKo: readonly string[];
  readonly promptEn: string;
}

export interface WhiskIngredientsPackInput {
  readonly characterName?: string;
  readonly characterNotes?: string;
  readonly sheetMode?: WhiskSubjectSheetMode;
  readonly sceneDescription?: string;
  readonly lighting?: WhiskSceneLightingId;
  readonly style?: WhiskStyleFinishId;
  readonly perspectiveKo?: string;
  readonly lensFramingKo?: string;
}

export interface WhiskIngredientsPack {
  readonly schema: typeof WHISK_PACK_SCHEMA;
  readonly policy: WhiskIngredientsPolicy;
  readonly inputSummary: {
    readonly characterName: string;
    readonly characterNotes: string;
    readonly sheetMode: WhiskSubjectSheetMode;
    readonly sceneDescription: string;
    readonly lighting: WhiskSceneLightingId;
    readonly style: WhiskStyleFinishId;
    readonly perspectiveKo: string;
    readonly lensFramingKo: string;
  };
  readonly slots: readonly [WhiskIngredientSlot, WhiskIngredientSlot, WhiskIngredientSlot];
  readonly combinedContinuityPromptEn: string;
  readonly workflowStepsKo: readonly string[];
  readonly markdownExport: string;
  readonly jsonExport: string;
}

export const WHISK_INGREDIENTS_POLICY: WhiskIngredientsPolicy = Object.freeze({
  executionMode: "plan-only",
  accountVerified: false,
  billingGuardEnforced: false,
  videoCreditsUsed: 0,
  imageModelLabel: "Nano Banana 3",
  whiskUrl: GOOGLE_WHISK_URL,
  flowUrl: GOOGLE_FLOW_URL,
  noticeKo:
    "로컬 계획 전용 · 계정 인증·결제·네트워크 호출 없음 · Flow /image(Nano Banana 3)는 영상 크레딧 0으로 별도 일일 이미지 한도를 직접 확인해 사용하세요.",
});

export const WHISK_SUBJECT_SHEET_MODES: readonly WhiskOptionSpec<WhiskSubjectSheetMode>[] = [
  {
    id: "4-view-turnaround", labelKo: "4면 턴어라운드 시트", shortKo: "4면 턴어라운드",
    promptDirectiveEn: "4-view orthographic character turnaround sheet (front, three-quarter, side profile, and back view) in a balanced neutral standing pose with aligned height guidelines on a clean warm-ivory studio backdrop",
    guidanceKo: "정면·3/4·측면·후면의 키와 어깨선, 비대칭 소품 좌우 위치를 한 장에 고정해 기준 시트로 씁니다.",
  },
  {
    id: "6-expression-sheet", labelKo: "6종 표정 시트", shortKo: "6종 표정",
    promptDirectiveEn: "6-expression bust portrait grid (calm focus, warm smile, quiet surprise, determined resolve, subtle concern, relieved exhale) preserving identical facial bone structure, eye spacing, eyebrow arc, and hair parting",
    guidanceKo: "동일한 안면 골격과 가르마를 유지한 6가지 표정을 모아 감정 컷 변주 기준 이미지로 올립니다.",
  },
  {
    id: "action-key-poses", labelKo: "핵심 액션 포즈 3종", shortKo: "액션 포즈",
    promptDirectiveEn: "3-pose dynamic action keyframe sheet (poised ready stance, forward stride, decisive over-shoulder turn) keeping consistent limb length, torso proportion, coat hem weight, and hand-to-prop scale",
    guidanceKo: "동작이 커져도 팔다리 비율과 소품 크기, 외투 실루엣이 흔들리지 않게 기준 포즈를 맞춥니다.",
  },
];

export const WHISK_SCENE_LIGHTING_OPTIONS: readonly WhiskOptionSpec<WhiskSceneLightingId>[] = [
  {
    id: "morning-sunlit", labelKo: "아침 채광", shortKo: "아침 채광",
    promptDirectiveEn: "crisp morning sunlight streaming through tall windows, cool sky fill in shadows, warm pale floor bounce, clear architectural depth",
    guidanceKo: "밝은 오전 사선광과 맑은 그림자로 캐릭터 고유색이 탁해지지 않게 맞춥니다.",
  },
  {
    id: "golden-sunset", labelKo: "노을 골든아워", shortKo: "노을",
    promptDirectiveEn: "low-angle amber golden-hour sunlight casting long warm architectural shadows with cool slate-blue shadow fill and crisp rim separation",
    guidanceKo: "낮은 노을빛으로 윤곽을 분리하면서 그림자 속 배경 구조를 선명하게 남깁니다.",
  },
  {
    id: "twilight-lantern", labelKo: "황혼 등불", shortKo: "황혼 등불",
    promptDirectiveEn: "deep slate-blue twilight ambient balanced by warm tungsten lantern and window light, readable midtones and restrained contrast",
    guidanceKo: "어스름한 푸른 하늘빛과 따뜻한 실내·가로등 점광원을 대비해 야외 컷 분위기를 잡습니다.",
  },
  {
    id: "rainy-night", labelKo: "비 오는 밤", shortKo: "비 오는 밤",
    promptDirectiveEn: "overcast midnight-blue rainy night ambient, wet pavement specular reflections, warm storefront key light without harsh neon spill",
    guidanceKo: "젖은 바닥 반사와 상점 간접광으로 야간 가독성을 확보하고 과한 보라빛 번짐을 막습니다.",
  },
];

export const WHISK_STYLE_FINISH_OPTIONS: readonly WhiskOptionSpec<WhiskStyleFinishId>[] = [
  {
    id: "korea-ink-gouache", labelKo: "한국 잉크 · 과슈", shortKo: "잉크·과슈",
    promptDirectiveEn: "hand-inked tapered G-pen linework, opaque matte gouache color blocks, gentle cold-press paper grain, warm sunlit Korean atelier palette",
    guidanceKo: "강약 있는 먹선과 매트한 과슈 채색, 은은한 종이 질감으로 출판·연재 톤을 통일합니다.",
  },
  {
    id: "modern-cel-webtoon", labelKo: "현대 셀 웹툰", shortKo: "현대 셀",
    promptDirectiveEn: "crisp digital ink contours with controlled lineweight hierarchy, clean two-step cel shading, soft ambient occlusion under collar and hair, clear figure-ground separation",
    guidanceKo: "세로 스크롤 환경에서 인물과 배경이 또렷이 분리되는 깔끔한 2단 셀 채색 기준입니다.",
  },
  {
    id: "painterly-rofan", labelKo: "회화적 로판", shortKo: "회화적 로판",
    promptDirectiveEn: "fine delicate ink contours blended into luminous watercolor-and-oil glazing, sculpted fabric folds, warm natural skin bounce light",
    guidanceKo: "섬세한 선화 위에 투명 수채·유화 결을 얹어 의상 주름과 빛 결을 부드럽게 살립니다.",
  },
  {
    id: "noir-monochrome-ink", labelKo: "느와르 모노크롬 잉크", shortKo: "느와르 잉크",
    promptDirectiveEn: "high-contrast black dip-pen ink work, deliberate solid shadow blacks, fine cross-hatching and subtle screen tone, restrained warm-gray midtones",
    guidanceKo: "먹 베타와 크로스해칭 중심으로 선명한 흑백 대비와 긴장감 있는 명암을 유지합니다.",
  },
];

function cleanLine(value: string | undefined, fallback: string, maxChars: number): string {
  const collapsed = (value ?? "").replace(/\s+/gu, " ").trim();
  if (!collapsed) return fallback;
  return collapsed.length <= maxChars ? collapsed : `${collapsed.slice(0, maxChars - 1).trimEnd()}…`;
}

function findSpec<TId extends string>(
  list: readonly WhiskOptionSpec<TId>[],
  id: TId | undefined,
): WhiskOptionSpec<TId> {
  return list.find((item) => item.id === id) ?? list[0];
}

export function buildWhiskIngredientsPack(input: WhiskIngredientsPackInput = {}): WhiskIngredientsPack {
  const characterName = cleanLine(input.characterName, "주인공 서진", 60);
  const characterNotes = cleanLine(
    input.characterNotes,
    "단정한 흑발 6:4 가르마, 짙은 눈매, 올리브 롱코트와 가죽 메신저백, 왼손목 아날로그 시계",
    240,
  );
  const sceneDescription = cleanLine(
    input.sceneDescription,
    "오래된 목재 서가와 높은 아치형 창문이 놓인 조용한 북카페 골목",
    200,
  );
  const perspectiveKo = cleanLine(input.perspectiveKo, "2점 투시(수직선 수직 유지)", 60);
  const lensFramingKo = cleanLine(input.lensFramingKo, "35mm 눈높이 미디엄 와이드 구도", 80);

  const sheetSpec = findSpec(WHISK_SUBJECT_SHEET_MODES, input.sheetMode);
  const lightingSpec = findSpec(WHISK_SCENE_LIGHTING_OPTIONS, input.lighting);
  const styleSpec = findSpec(WHISK_STYLE_FINISH_OPTIONS, input.style);

  const subjectSlot: WhiskIngredientSlot = {
    kind: "subject", slotIndex: 1, badgeLabel: "1. Subject · 피사체",
    titleKo: "피사체 · 캐릭터 고정", presetLabelKo: sheetSpec.labelKo,
    guidanceKo: `${sheetSpec.guidanceKo} Whisk의 Subject 슬롯 또는 Flow 인물 참고 이미지에 올린 뒤 새 장면에 합성하세요.`,
    locksKo: [
      `성인 오리지널 캐릭터 기준: ${characterName}`,
      "실루엣·헤어 가르마·눈매·의상·소품 비례 고정",
      `시트 모드: ${sheetSpec.labelKo}`,
    ],
    promptEn: [
      `Original adult Korean webtoon character "${characterName}"`,
      `anchored silhouette, hair parting, eye geometry, outfit details, and signature props (${characterNotes})`,
      sheetSpec.promptDirectiveEn,
      `consistent anatomical left/right asymmetry, ${WHISK_NEGATIVE_GUARDRAILS_EN}.`,
    ].join("; "),
  };

  const sceneSlot: WhiskIngredientSlot = {
    kind: "scene", slotIndex: 2, badgeLabel: "2. Scene · 배경",
    titleKo: "배경 · 3D 무대/공간", presetLabelKo: lightingSpec.labelKo,
    guidanceKo: `${perspectiveKo}와 ${lensFramingKo} 기준의 빈 무대를 먼저 고정합니다. ${lightingSpec.guidanceKo}`,
    locksKo: [
      `투시: ${perspectiveKo}`,
      `렌즈·구도: ${lensFramingKo}`,
      `시간대 조명: ${lightingSpec.labelKo}`,
      "인물 배치용 빈 바닥면 유지",
    ],
    promptEn: [
      `Empty architectural webtoon stage ready for character placement: ${sceneDescription}`,
      "strict 2-point perspective with straight vertical lines, 35mm eye-level medium-wide framing with clear foreground-midground-background depth",
      lightingSpec.promptDirectiveEn,
      `unoccupied clean ground contact plane and zero background people, ${WHISK_NEGATIVE_GUARDRAILS_EN}.`,
    ].join("; "),
  };

  const styleSlot: WhiskIngredientSlot = {
    kind: "style", slotIndex: 3, badgeLabel: "3. Style · 화풍",
    titleKo: "화풍 · 잉크 선화 & 채색 물성", presetLabelKo: styleSpec.labelKo,
    guidanceKo: `${styleSpec.guidanceKo} 대표 채색 컷 1장을 Style 슬롯에 고정하면 회차 전체 선 두께와 채도가 안정됩니다.`,
    locksKo: [
      `마감 화풍: ${styleSpec.labelKo}`,
      "선화 굵기 위계 · 음영 물성 고정",
      "텍스트·말풍선·워터마크·보라 네온 차단",
    ],
    promptEn: [
      `Korean webtoon finish recipe (${styleSpec.id})`,
      styleSpec.promptDirectiveEn,
      `consistent outer contour weight and clean shadow edges, ${WHISK_NEGATIVE_GUARDRAILS_EN}.`,
    ].join("; "),
  };

  const slots: readonly [WhiskIngredientSlot, WhiskIngredientSlot, WhiskIngredientSlot] = [
    subjectSlot, sceneSlot, styleSlot,
  ];
  const combinedContinuityPromptEn = [
    "/image Continuity webtoon frame combining 3 Whisk ingredients —",
    `[Subject] Original adult character "${characterName}" (${characterNotes}), matching ${sheetSpec.id} proportions and left/right prop chirality;`,
    `[Scene] ${sceneDescription}, strict 2-point perspective, 35mm eye-level medium-wide framing, ${lightingSpec.promptDirectiveEn};`,
    `[Style] ${styleSpec.promptDirectiveEn};`,
    `${WHISK_NEGATIVE_GUARDRAILS_EN}.`,
  ].join(" ");
  const workflowStepsKo: readonly string[] = [
    "Google Whisk(labs.google/fx/tools/whisk)를 열고 Subject(피사체) · Scene(배경) · Style(화풍) 3슬롯에 각각 기준 이미지나 아래 슬롯 프롬프트로 만든 시트를 배치합니다.",
    "생성된 기준 시트에서 눈매·가르마·좌우 비대칭 소품·2점 투시 수직선·다섯 손가락 형태가 자연스러운지 직접 확인합니다.",
    "Google Flow(labs.google/fx/tools/flow)의 /image 명령(Nano Banana 3 · 영상 크레딧 0, 일일 이미지 한도 별도 확인)에 3슬롯 레퍼런스와 통합 연속성 프롬프트를 붙여 컷을 뽑습니다.",
    "확정한 결과만 내려받아 ToonStudio 캔버스에 수동 배치하고 기준 캐릭터 이미지로 이어서 작업합니다.",
  ];
  const inputSummary = {
    characterName, characterNotes, sheetMode: sheetSpec.id, sceneDescription,
    lighting: lightingSpec.id, style: styleSpec.id, perspectiveKo, lensFramingKo,
  };
  const markdownExport = [
    `# ToonStudio · Google Whisk / Flow 3슬롯 일관성 팩 (${characterName})`, "",
    `- 실행 정책: \`executionMode: ${WHISK_INGREDIENTS_POLICY.executionMode}\` · \`accountVerified: ${String(WHISK_INGREDIENTS_POLICY.accountVerified)}\` · \`billingGuardEnforced: ${String(WHISK_INGREDIENTS_POLICY.billingGuardEnforced)}\` · 영상 크레딧 \`${WHISK_INGREDIENTS_POLICY.videoCreditsUsed}\``,
    `- 공식 도구: Whisk (${GOOGLE_WHISK_URL}) · Flow (${GOOGLE_FLOW_URL}) · 이미지 모델: ${WHISK_INGREDIENTS_POLICY.imageModelLabel}`, "",
    ...slots.flatMap((slot) => [
      `## ${slot.badgeLabel} — ${slot.presetLabelKo}`, slot.guidanceKo,
      ...slot.locksKo.map((lock) => `- ${lock}`), "```text", slot.promptEn, "```", "",
    ]),
    "## Flow `/image` 통합 연속성 프롬프트", "```text", combinedContinuityPromptEn, "```", "",
    "## 수동 작업 순서", ...workflowStepsKo.map((step, index) => `${index + 1}. ${step}`),
  ].join("\n");
  const jsonExport = JSON.stringify(
    { schema: WHISK_PACK_SCHEMA, policy: WHISK_INGREDIENTS_POLICY, inputSummary, slots, combinedContinuityPromptEn, workflowStepsKo },
    null,
    2,
  );

  return {
    schema: WHISK_PACK_SCHEMA, policy: WHISK_INGREDIENTS_POLICY, inputSummary, slots,
    combinedContinuityPromptEn, workflowStepsKo, markdownExport, jsonExport,
  };
}
