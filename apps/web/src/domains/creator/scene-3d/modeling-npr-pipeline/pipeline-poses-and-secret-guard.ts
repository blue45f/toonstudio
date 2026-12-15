/**
 * 웹툰 빈출 30종 포즈 카탈로그 · 재귀 키/값/프로토타입 시크릿 누출 차단 가드(P1-12).
 */

export type WebtoonPoseCategoryId = "action" | "romance" | "daily" | "school" | "rofan";

export interface WebtoonPoseCatalogEntry {
  readonly id: string;
  readonly category: WebtoonPoseCategoryId;
  readonly categoryLabelKo: string;
  readonly nameKo: string;
  readonly boneSummaryKo: string;
  readonly cameraFramingHintKo: string;
  readonly requiresAutoRig: boolean;
}

export const WEBTOON_ESSENTIAL_30_POSES: readonly WebtoonPoseCatalogEntry[] = Object.freeze([
  // 전투/액션 (6)
  { id: "pose-act-01", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "발도 자세", boneSummaryKo: "골반 35° 비틀림 · 오른손 손잡이 파지", cameraFramingHintKo: "로우앵글 35mm 대각선 구도", requiresAutoRig: true },
  { id: "pose-act-02", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "공중 내려찍기", boneSummaryKo: "척추 신전 · 양팔 오버헤드 스윙", cameraFramingHintKo: "광각 24mm 앙각 원근 강조", requiresAutoRig: true },
  { id: "pose-act-03", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "방어 가드", boneSummaryKo: "상체 후방 무게중심 · 전완 교차 방어", cameraFramingHintKo: "아이레벨 50mm 근접 샷", requiresAutoRig: true },
  { id: "pose-act-04", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "대시 착지", boneSummaryKo: "한쪽 무릎 굽힘 · 손바닥 지면 지지", cameraFramingHintKo: "지면 밀착 28mm 로우 샷", requiresAutoRig: true },
  { id: "pose-act-05", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "회피 백스텝", boneSummaryKo: "흉추 후굴 · 왼발 추진 이탈", cameraFramingHintKo: "측면 40mm 동선 여백 확보", requiresAutoRig: true },
  { id: "pose-act-06", category: "action", categoryLabelKo: "전투 · 액션", nameKo: "마력·기운 집중", boneSummaryKo: "양손 복부 앞 모음 · 어깨 긴장", cameraFramingHintKo: "정면 85mm 인물 클로즈업", requiresAutoRig: true },
  // 로맨스/감정 (6)
  { id: "pose-rom-01", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "뒤돌아보기", boneSummaryKo: "경추 65° 회전 · 시선 카메라 응시", cameraFramingHintKo: "어깨 너머 85mm 얕은 심도", requiresAutoRig: true },
  { id: "pose-rom-02", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "손목 잡기", boneSummaryKo: "팔 전방 신전 · 손가락 그립 포즈", cameraFramingHintKo: "손목 중심 70mm 투샷 컷", requiresAutoRig: true },
  { id: "pose-rom-03", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "턱 괴고 바라보기", boneSummaryKo: "팔꿈치 지지 · 손바닥 턱 밀착", cameraFramingHintKo: "테이블 높이 65mm 바스트 샷", requiresAutoRig: true },
  { id: "pose-rom-04", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "어깨 기대기", boneSummaryKo: "경추 22° 측굴 · 어깨 힘 빼기", cameraFramingHintKo: "측면 50mm 정서 여백 컷", requiresAutoRig: true },
  { id: "pose-rom-05", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "우산 함께 쓰기", boneSummaryKo: "오른팔 95° 우산 파지 · 상체 기울임", cameraFramingHintKo: "반신 50mm 빗줄기 레이어", requiresAutoRig: true },
  { id: "pose-rom-06", category: "romance", categoryLabelKo: "로맨스 · 감정", nameKo: "이마 맞대기", boneSummaryKo: "상체 전방 15° 숙임 · 양손 뺨 감싸기", cameraFramingHintKo: "초근접 90mm 실루엣 구도", requiresAutoRig: true },
  // 일상/대화 (6)
  { id: "pose-day-01", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "카페 의자 착석", boneSummaryKo: "고관절 95° 굴곡 · 다리 자연 교차", cameraFramingHintKo: "45° 미디엄 50mm 대화 컷", requiresAutoRig: true },
  { id: "pose-day-02", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "스마트폰 확인", boneSummaryKo: "고개 20° 숙임 · 양손 엄지 입력", cameraFramingHintKo: "반측면 50mm 일상 컷", requiresAutoRig: true },
  { id: "pose-day-03", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "걷기 중간 프레임", boneSummaryKo: "좌우 팔다리 교차 스윙 · 골반 수평 이동", cameraFramingHintKo: "전신 35mm 거리 배경 합성", requiresAutoRig: true },
  { id: "pose-day-04", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "팔짱 끼기", boneSummaryKo: "양 전완 흉부 교차 · 턱 약간 당김", cameraFramingHintKo: "정면 60mm 카리스마 바스트", requiresAutoRig: true },
  { id: "pose-day-05", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "커피잔 들기", boneSummaryKo: "오른팔 70° 굴곡 · 손잡이 3지 파지", cameraFramingHintKo: "아이레벨 55mm 반신 컷", requiresAutoRig: true },
  { id: "pose-day-06", category: "daily", categoryLabelKo: "일상 · 대화", nameKo: "가방 메고 서기", boneSummaryKo: "오른손 어깨끈 파지 · 짝다리 휴식", cameraFramingHintKo: "전신 40mm 출근길 구도", requiresAutoRig: true },
  // 학교/학원 (6)
  { id: "pose-sch-01", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "책상 엎드리기", boneSummaryKo: "팔베개 굴곡 · 측면 고개 회전", cameraFramingHintKo: "책상 높이 50mm 창가 역광", requiresAutoRig: true },
  { id: "pose-sch-02", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "창밖 바라보기", boneSummaryKo: "양팔 창틀 지지 · 상체 10° 기울임", cameraFramingHintKo: "후측면 35mm 복도 원근", requiresAutoRig: true },
  { id: "pose-sch-03", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "분필 판서", boneSummaryKo: "오른팔 130° 상향 신전 · 왼손 교과서 지지", cameraFramingHintKo: "교실 뒤 45mm 사선 샷", requiresAutoRig: true },
  { id: "pose-sch-04", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "복도 뛰어가기", boneSummaryKo: "상체 25° 전경 · 큰 보폭 추진", cameraFramingHintKo: "복도 소실점 24mm 광각", requiresAutoRig: true },
  { id: "pose-sch-05", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "사물함 열기", boneSummaryKo: "오른손 문고리 당김 · 상체 약간 회전", cameraFramingHintKo: "사물함 내부 28mm 시점", requiresAutoRig: true },
  { id: "pose-sch-06", category: "school", categoryLabelKo: "학교 · 학원", nameKo: "체육복 스트레칭", boneSummaryKo: "양팔 머리 위 깍지 · 흉추 개방", cameraFramingHintKo: "운동장 배경 40mm 미디엄", requiresAutoRig: true },
  // 로판/판타지 (6)
  { id: "pose-rof-01", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "왕좌 착석", boneSummaryKo: "척추 직립 · 오른팔 팔걸이 지지", cameraFramingHintKo: "정면 로우앵글 35mm 위엄 구도", requiresAutoRig: true },
  { id: "pose-rof-02", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "커트시(드레스 인사)", boneSummaryKo: "양손 치맛자락 잡기 · 무릎 완만 굴곡", cameraFramingHintKo: "전신 50mm 연회장 컷", requiresAutoRig: true },
  { id: "pose-rof-03", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "검 경례", boneSummaryKo: "양손 검 수직 거수 · 한쪽 무릎 꿇기", cameraFramingHintKo: "반측면 40mm 맹세 장면", requiresAutoRig: true },
  { id: "pose-rof-04", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "부채로 입 가리기", boneSummaryKo: "오른손 접선 펼침 · 시선 15° 측면", cameraFramingHintKo: "클로즈업 85mm 귀족 인물", requiresAutoRig: true },
  { id: "pose-rof-05", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "발코니 난간 기대기", boneSummaryKo: "양 전완 석재 난간 지지 · 야경 응시", cameraFramingHintKo: "달빛 역광 35mm 파노라마", requiresAutoRig: true },
  { id: "pose-rof-06", category: "rofan", categoryLabelKo: "로판 · 판타지", nameKo: "마법진 영창", boneSummaryKo: "오른손 전방 개방 · 왼손 마도서 지지", cameraFramingHintKo: "광각 28mm 마법진 투시", requiresAutoRig: true },
]);

const SAFE_CREDENTIAL_BOOLEAN_KEYS = new Set(["hasapicredential"]);
const SAFE_MANIFEST_LITERAL_VALUES = new Set(["paid-api-commercial"]);

const DENIED_SECRET_KEY_PATTERN =
  /(?:apikey|secret|accesstoken|authtoken|refreshtoken|privatekey|signingkey|password|passwd|authorization|bearer|credential|token)/iu;

const SECRET_VALUE_PATTERNS: readonly RegExp[] = Object.freeze([
  /\b(?:sk|msy|tsk|api)[-_][A-Za-z0-9_-]{8,}\b/u,
  /\bAKIA[0-9A-Z]{16}\b/u,
  /\beyJ[A-Za-z0-9_-]{6,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/u,
  /\bBearer\s+[A-Za-z0-9._-]{10,}\b/u,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
  /(?:API_KEY|SECRET_KEY|ACCESS_TOKEN)\s*["']?\s*[:=]\s*["']?[A-Za-z0-9._-]{8,}/iu,
]);

function normalizeKeyForSecretCheck(rawKey: string): string {
  return rawKey.replace(/[\s_-]+/gu, "").toLowerCase();
}

function scanValueRecursive(
  value: unknown,
  path: string,
  seen: WeakSet<object>,
  depth: number,
): void {
  if (depth > 32) {
    throw new Error(`시크릿 검사 최대 중첩 깊이(32)를 초과했습니다(${path}).`);
  }
  if (typeof value === "string") {
    if (SAFE_MANIFEST_LITERAL_VALUES.has(value)) return;
    for (const pattern of SECRET_VALUE_PATTERNS) {
      if (pattern.test(value)) {
        throw new Error(`시크릿 패턴 누출이 감지되어 매니페스트 출력을 차단했습니다(${path}).`);
      }
    }
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      scanValueRecursive(value[i], `${path}[${i}]`, seen, depth + 1);
    }
    return;
  }

  if (value instanceof Map) {
    for (const [k, v] of value.entries()) {
      const kStr = String(k);
      const normK = normalizeKeyForSecretCheck(kStr);
      if (!SAFE_CREDENTIAL_BOOLEAN_KEYS.has(normK) && DENIED_SECRET_KEY_PATTERN.test(normK)) {
        throw new Error(`금지된 시크릿 키 이름('${kStr}')이 매니페스트에서 감지되었습니다(${path}).`);
      }
      scanValueRecursive(k, `${path}.mapKey(${kStr})`, seen, depth + 1);
      scanValueRecursive(v, `${path}.mapVal(${kStr})`, seen, depth + 1);
    }
    return;
  }

  if (value instanceof Set) {
    let idx = 0;
    for (const item of value.values()) {
      scanValueRecursive(item, `${path}.set[${idx}]`, seen, depth + 1);
      idx += 1;
    }
    return;
  }

  // Own properties + 프로토타입 체인 열거 가능 속성까지 순회해 프로토타입 은닉 우회 차단
  const keys = new Set<string>(Object.getOwnPropertyNames(value));
  let proto: object | null = Object.getPrototypeOf(value);
  while (proto && proto !== Object.prototype && proto !== Array.prototype) {
    for (const k of Object.getOwnPropertyNames(proto)) {
      if (k !== "constructor") keys.add(k);
    }
    proto = Object.getPrototypeOf(proto);
  }

  for (const key of keys) {
    const normKey = normalizeKeyForSecretCheck(key);
    const propVal = (value as Record<string, unknown>)[key];
    if (typeof propVal === "function") continue;
    if (!SAFE_CREDENTIAL_BOOLEAN_KEYS.has(normKey) && DENIED_SECRET_KEY_PATTERN.test(normKey)) {
      throw new Error(`금지된 시크릿 키 이름('${key}')이 매니페스트에서 감지되었습니다(${path}.${key}).`);
    }
    scanValueRecursive(propVal, `${path}.${key}`, seen, depth + 1);
  }
}

/**
 * 매니페스트 객체 트리 전체를 재귀 검사해 API 키·토큰·자격증명 누출 시 즉시 예외를 던진다(P1-12).
 */
export function assertManifestFreeOfSecrets(manifest: unknown): void {
  if (manifest === undefined) {
    throw new TypeError("시크릿 검사 대상 매니페스트가 undefined입니다.");
  }
  scanValueRecursive(manifest, "$", new WeakSet<object>(), 0);
}

/**
 * 예외 대신 boolean 결과가 필요한 호출자를 위한 시크릿 검사 술어.
 */
export function isManifestFreeOfSecrets(manifest: unknown): boolean {
  try {
    assertManifestFreeOfSecrets(manifest);
    return true;
  } catch {
    return false;
  }
}
