/**
 * Studio Panel Shot Tags — 컷(페이지)에 실을 수 있는 샷 타입(화면 크기)·카메라 앵글(시점) 태그의
 * 순수 로직. 콘티/스토리보드 검토 시 "이 컷이 어떤 샷/앵글인지" 한눈에 훑을 수 있게 하는
 * 메타데이터로, studio-page-meta.ts 의 {name, note} 페이지 메타와 동일한 방식으로 페이지 객체에
 * 옵셔널 필드 {shotType?, cameraAngle?} 로 실려 pagesList JSON 직렬화에 그대로 편승한다.
 *
 * - 과거 문서(태그 없음)는 태그 미표시로 자연 호환.
 * - 태그를 지우면(빈 값/미카탈로그 값) 키 자체를 제거해 직렬화 형태가 레거시와 동일하게 유지된다.
 * - `withShotTag` 는 studio-page-meta.withPageMeta 와 동일 계약: 불변, 대상 없음/실질 변화 없음이면
 *   원본 배열 참조를 그대로 반환(호출측이 `next !== pages` 로 undo 히스토리 커밋 여부 판단 가능).
 *
 * 전부 불변 · 부수효과 없음. DOM/Konva/React 의존 없음.
 */

/** 샷 타입(화면에 담기는 크기) 카탈로그 항목. */
export interface ShotTypeDef {
  id: string;
  /** 약어 — 그리드 카드 등 좁은 공간의 배지/셀렉트 표시용. */
  abbr: string;
  /** 전체 한글 명칭 — title/aria-label 등 상세 표시용. */
  label: string;
  /** 초보자도 바로 이해하는 쉬운 한글 구도 이름(선택 괄호 약어 포함). */
  plainKo: string;
  /** 언제 쓰면 좋은지 한 줄 설명. */
  hintKo: string;
}

/** 카메라 앵글(시점) 카탈로그 항목. */
export interface CameraAngleDef {
  id: string;
  abbr: string;
  label: string;
  /** 초보자도 바로 이해하는 쉬운 한글 각도 이름. */
  plainKo: string;
  /** 어떤 분위기·효과를 주는지 한 줄 설명. */
  hintKo: string;
}

/**
 * 샷 타입 카탈로그 — 클로즈업 계열부터 와이드 계열, 구도형 샷까지 콘티에서 흔히 쓰는 11종.
 * 순서는 좁은 화각→넓은 화각 뒤에 구도형 샷을 덧붙인 관례적 배열(선택 UI 스캔 순서로도 사용).
 */
export const SHOT_TYPES: readonly ShotTypeDef[] = [
  {
    id: "ecu",
    abbr: "ECU",
    label: "익스트림 클로즈업",
    plainKo: "눈·표정 극확대 (ECU)",
    hintKo: "눈동자·입술·떨리는 손끝처럼 표정이나 디테일을 화면 가득 담아요.",
  },
  {
    id: "cu",
    abbr: "CU",
    label: "클로즈업",
    plainKo: "얼굴 클로즈업 (CU)",
    hintKo: "얼굴 표정과 감정이 가장 잘 보이도록 머리·어깨선까지 잡아요.",
  },
  {
    id: "mcu",
    abbr: "MCU",
    label: "미디엄 클로즈업",
    plainKo: "가슴 위·상반신 (MCU)",
    hintKo: "가슴 위까지 담아 대화·반응 컷에 가장 많이 쓰는 기본 크기예요.",
  },
  {
    id: "ms",
    abbr: "MS",
    label: "미디엄 샷",
    plainKo: "허리 위 (MS)",
    hintKo: "허리 위 손짓·몸짓과 주변 분위기를 함께 보여줘요.",
  },
  {
    id: "mws",
    abbr: "MWS",
    label: "미디엄 와이드샷",
    plainKo: "무릎 위 (MWS)",
    hintKo: "무릎 위까지 담아 걸음걸이·서 있는 자세와 공간감을 살려요.",
  },
  {
    id: "ws",
    abbr: "WS",
    label: "와이드샷",
    plainKo: "전신·배경 함께 (WS)",
    hintKo: "인물 머리부터 발끝까지와 장소 분위기를 함께 소개해요.",
  },
  {
    id: "ews",
    abbr: "EWS",
    label: "익스트림 와이드샷",
    plainKo: "먼 전경·풍경 (EWS)",
    hintKo: "도시·학교·거리 같은 넓은 장소와 작은 인물을 보여주며 장면을 열어요.",
  },
  {
    id: "two-shot",
    abbr: "투샷",
    label: "투샷",
    plainKo: "두 사람 함께 (투샷)",
    hintKo: "마주 보거나 나란히 선 두 인물의 관계·거리감을 한 컷에 담아요.",
  },
  {
    id: "ots",
    abbr: "OTS",
    label: "오버 더 숄더",
    plainKo: "어깨 너머 보기 (OTS)",
    hintKo: "앞사람 어깨를 걸쳐 맞은편 인물과 대화하는 구도예요.",
  },
  {
    id: "insert",
    abbr: "인서트",
    label: "인서트",
    plainKo: "소품·손 클로즈업 (인서트)",
    hintKo: "휴대폰 화면·열쇠·손잡기 같은 중요한 소품이나 행동을 콕 짚어줘요.",
  },
  {
    id: "birds-eye",
    abbr: "버즈아이",
    label: "버즈아이 뷰",
    plainKo: "위에서 수직 내려보기 (버즈아이)",
    hintKo: "새처럼 높은 하늘·천장에서 바닥·동선 전체를 내려다봐요.",
  },
] as const;

/** 카메라 앵글 카탈로그 — 수평(아이레벨) 기준 상/하/특수 시점 7종. */
export const CAMERA_ANGLES: readonly CameraAngleDef[] = [
  {
    id: "eye-level",
    abbr: "아이레벨",
    label: "아이레벨",
    plainKo: "눈높이 정면 (아이레벨)",
    hintKo: "독자와 같은 눈높이로 바라보는 가장 자연스러운 기본 각도예요.",
  },
  {
    id: "low",
    abbr: "로우",
    label: "로우 앵글",
    plainKo: "아래서 올려보기 (로우 앵글)",
    hintKo: "밑에서 올려다보며 인물을 크고 당당하거나 위압적으로 보이게 해요.",
  },
  {
    id: "high",
    abbr: "하이",
    label: "하이 앵글",
    plainKo: "위에서 내려보기 (하이 앵글)",
    hintKo: "위에서 내려다보며 상황이 한눈에 보이거나 인물이 작고 외로워 보이게 해요.",
  },
  {
    id: "worms-eye",
    abbr: "웜즈아이",
    label: "웜즈아이 뷰",
    plainKo: "바닥서 올려보기 (웜즈아이)",
    hintKo: "바닥에 바짝 붙어 천장·건물이 솟아오르듯 극적인 박력을 줘요.",
  },
  {
    id: "dutch",
    abbr: "더치",
    label: "더치 앵글",
    plainKo: "화면 기울이기 (더치 앵글)",
    hintKo: "수평선을 비스듬히 기울여 불안·긴장·충격·어지러움을 표현해요.",
  },
  {
    id: "over-shoulder",
    abbr: "오버숄더",
    label: "오버숄더",
    plainKo: "어깨 너머 시점 (오버숄더)",
    hintKo: "화자 등·어깨 뒤에서 상대 표정을 바라보며 대화 몰입감을 높여요.",
  },
  {
    id: "pov",
    abbr: "POV",
    label: "POV",
    plainKo: "인물 1인칭 시선 (POV)",
    hintKo: "등장인물의 눈으로 직접 보는 듯한 1인칭 화면이에요.",
  },
] as const;

const SHOT_TYPE_MAP: ReadonlyMap<string, ShotTypeDef> = new Map(SHOT_TYPES.map((s) => [s.id, s]));
const CAMERA_ANGLE_MAP: ReadonlyMap<string, CameraAngleDef> = new Map(CAMERA_ANGLES.map((a) => [a.id, a]));

/** 유효한 샷 타입 id 여부. */
export function isShotTypeId(id: unknown): id is string {
  return typeof id === "string" && SHOT_TYPE_MAP.has(id);
}

/** 유효한 카메라 앵글 id 여부. */
export function isCameraAngleId(id: unknown): id is string {
  return typeof id === "string" && CAMERA_ANGLE_MAP.has(id);
}

/** 샷 타입 전체 명칭 — 미카탈로그 값/비문자열은 undefined. */
export function shotTypeLabel(id: unknown): string | undefined {
  return typeof id === "string" ? SHOT_TYPE_MAP.get(id)?.label : undefined;
}

/** 샷 타입 약어. */
export function shotTypeAbbr(id: unknown): string | undefined {
  return typeof id === "string" ? SHOT_TYPE_MAP.get(id)?.abbr : undefined;
}

/** 카메라 앵글 전체 명칭. */
export function cameraAngleLabel(id: unknown): string | undefined {
  return typeof id === "string" ? CAMERA_ANGLE_MAP.get(id)?.label : undefined;
}

/** 카메라 앵글 약어. */
export function cameraAngleAbbr(id: unknown): string | undefined {
  return typeof id === "string" ? CAMERA_ANGLE_MAP.get(id)?.abbr : undefined;
}

/** 샷 타입 쉬운 한글 표기("눈·표정 극확대 (ECU)" 등). */
export function shotTypePlainLabel(id: unknown): string | undefined {
  return typeof id === "string" ? SHOT_TYPE_MAP.get(id)?.plainKo : undefined;
}

/** 카메라 앵글 쉬운 한글 표기("아래서 올려보기 (로우 앵글)" 등). */
export function cameraAnglePlainLabel(id: unknown): string | undefined {
  return typeof id === "string" ? CAMERA_ANGLE_MAP.get(id)?.plainKo : undefined;
}

/** 태그를 실을 수 있는 페이지 최소 형태(외부 문서는 타입 보장이 없어 unknown). */
export interface ShotTagCarrier {
  id: string;
  shotType?: unknown;
  cameraAngle?: unknown;
}

/** 태그 패치 — null/빈 문자열/미카탈로그 값/명시적 undefined 는 전부 "키 제거"를 뜻한다. */
export interface ShotTagPatch {
  shotType?: string | null;
  cameraAngle?: string | null;
}

/** 페이지에 실리는 샷 태그(정규화된 형태). */
export interface ShotTag {
  shotType?: string;
  cameraAngle?: string;
}

function cleanShotTypeId(raw: unknown): string | undefined {
  return isShotTypeId(raw) ? raw : undefined;
}

function cleanCameraAngleId(raw: unknown): string | undefined {
  return isCameraAngleId(raw) ? raw : undefined;
}

/** 외부/과거 문서에서 읽은 페이지의 태그를 안전 정규화(미카탈로그 값·잘못된 타입은 제거). */
export function normalizeShotTag(raw: unknown): ShotTag {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as { shotType?: unknown; cameraAngle?: unknown };
  const tag: ShotTag = {};
  const shotType = cleanShotTypeId(o.shotType);
  const cameraAngle = cleanCameraAngleId(o.cameraAngle);
  if (shotType !== undefined) tag.shotType = shotType;
  if (cameraAngle !== undefined) tag.cameraAngle = cameraAngle;
  return tag;
}

/**
 * 샷 태그 설정/제거 — 불변. studio-page-meta.withPageMeta 와 동일 계약:
 * 카탈로그에 없는 값(null·""·오탈자 id)은 키를 통째로 제거해 직렬화 결과가 레거시 문서와
 * 동일한 형태로 남는다. 대상 페이지가 없거나 실질 변화가 없으면 **원본 배열 참조를 그대로
 * 반환**한다 — 호출측은 `next !== pages` 일 때만 커밋해 undo 히스토리 오염을 막을 수 있다.
 */
export function withShotTag<P extends ShotTagCarrier>(
  pages: readonly P[],
  pageId: string,
  patch: ShotTagPatch
): P[] {
  const idx = pages.findIndex((p) => p.id === pageId);
  if (idx < 0) return pages as P[];
  const page = pages[idx];

  const curShotType = cleanShotTypeId(page.shotType);
  const curCameraAngle = cleanCameraAngleId(page.cameraAngle);
  const nextShotType = "shotType" in patch ? cleanShotTypeId(patch.shotType) : curShotType;
  const nextCameraAngle = "cameraAngle" in patch ? cleanCameraAngleId(patch.cameraAngle) : curCameraAngle;
  if (nextShotType === curShotType && nextCameraAngle === curCameraAngle) return pages as P[];

  const nextPage = { ...page } as P & ShotTag;
  if (nextShotType === undefined) delete (nextPage as { shotType?: unknown }).shotType;
  else nextPage.shotType = nextShotType;
  if (nextCameraAngle === undefined) delete (nextPage as { cameraAngle?: unknown }).cameraAngle;
  else nextPage.cameraAngle = nextCameraAngle;
  return pages.map((p, i) => (i === idx ? (nextPage as P) : p));
}

/**
 * 배지 표시용 짧은 텍스트("ECU · 로우" 등) — 그리드/스트립 카드처럼 좁은 공간에 사용.
 * 둘 다 없으면 null(호출측이 배지 자체를 렌더링하지 않도록).
 */
export function shotTagBadgeText(page: { shotType?: unknown; cameraAngle?: unknown } | null | undefined): string | null {
  const shot = shotTypeAbbr(page?.shotType);
  const angle = cameraAngleAbbr(page?.cameraAngle);
  if (!shot && !angle) return null;
  return [shot, angle].filter((v): v is string => Boolean(v)).join(" · ");
}

/** 배지 title/aria-label 용 전체 명칭 텍스트("클로즈업 · 로우 앵글" 등). 둘 다 없으면 null. */
export function shotTagBadgeTitle(page: { shotType?: unknown; cameraAngle?: unknown } | null | undefined): string | null {
  const shot = shotTypeLabel(page?.shotType);
  const angle = cameraAngleLabel(page?.cameraAngle);
  if (!shot && !angle) return null;
  return [shot, angle].filter((v): v is string => Boolean(v)).join(" · ");
}

/** 화면 표시용 쉬운 한글 요약("눈·표정 극확대 (ECU) · 아래서 올려보기 (로우 앵글)" 등). 둘 다 없으면 null. */
export function shotTagPlainSummary(page: { shotType?: unknown; cameraAngle?: unknown } | null | undefined): string | null {
  const shot = shotTypePlainLabel(page?.shotType);
  const angle = cameraAnglePlainLabel(page?.cameraAngle);
  if (!shot && !angle) return null;
  return [shot, angle].filter((v): v is string => Boolean(v)).join(" · ");
}
