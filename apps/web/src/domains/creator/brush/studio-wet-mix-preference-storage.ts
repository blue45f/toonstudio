/**
 * 혼색 브러시의 "섞는 방식"(`studio-wet-mix-model`)과 물감 질감(`studio-wet-mix-texture`) 선택을 브라우저에 기억하는 저장 계층.
 *
 * - 두 선택을 버전이 붙은 localStorage 키 하나에 JSON(`{ version, mixModel, texture }`)으로 함께 둔다. 한쪽을 쓸 때는 저장된
 *   기록을 다시 읽어 다른 쪽을 그대로 옮긴다(다른 탭이 방금 쓴 값을 덮지 않는다). 옮기는 것은 이 계층이 쓰는 모양(섞는 방식은
 *   문자열, 질감은 객체)일 때뿐이고, 옮긴 값 때문에 기록을 직렬화할 수 없으면(손으로 고친 기록의 너무 깊게 중첩된 값 등) 그 값을
 *   빼고 쓴다.
 * - 여기서는 읽고 쓰기만 한다. 읽은 값은 검증하지 않은 채 돌려주고, 각 선택 모듈이 자기 검증(`isStudioWetMixModel`, 질감의
 *   0..1 자르기)을 통과한 값만 받아들인다. 깨진 JSON·객체가 아닌 값·다른 버전은 "저장된 것 없음"과 같다.
 * - 모듈을 평가할 때는 저장소에 닿지 않는다. 선택 모듈이 값을 처음 읽을 때 한 번 읽고, 값이 바뀔 때 쓴다.
 * - 메인 스레드 전용이다. 두 선택 모듈은 리터치 Worker 번들에도 들어가는데, Worker 에는 `window` 가 없어 "저장소 없음"으로
 *   처리된다(Worker 는 요청에 담겨 온 값만 쓴다).
 * - 저장소가 없거나 막혔거나 예외를 던지면 조용히 넘어간다(`shared/lib/browser-preferences` 의 읽기·쓰기를 그대로 쓴다). 읽기도
 *   쓰기도 예외를 던지지 않는다 — 쓰기는 저장했는지만 돌려준다.
 */
import { readBrowserPreference, writeBrowserPreference, type StorageResolver } from "@/shared/lib/browser-preferences";

export const STUDIO_WET_MIX_PREFERENCE_VERSION = 1 as const;
export const STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY = "toonstudio:wet-mix-preferences:v1";

type StoredRecord = Readonly<Record<string, unknown>>;

const browserStorage: StorageResolver = () => (typeof window === "undefined" ? undefined : window.localStorage);

function isRecord(value: unknown): value is StoredRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 저장된 기록. 없거나 읽을 수 없거나 버전이 다르면 undefined. */
function readRecord(resolveStorage: StorageResolver): StoredRecord | undefined {
  const raw = readBrowserPreference(resolveStorage, STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY);
  if (raw === null) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) && parsed.version === STUDIO_WET_MIX_PREFERENCE_VERSION ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** JSON 문자열. 직렬화할 수 없는 값(런타임이 감당하지 못할 만큼 깊게 중첩된 값·순환 참조)이 들어 있으면 undefined. */
function serialise(record: StoredRecord): string | undefined {
  try {
    return JSON.stringify(record);
  } catch {
    return undefined;
  }
}

/**
 * 한 항목만 바꿔 다시 쓴다. 읽을 수 없는 기록 위에는 새 기록을 쓴다. 예외를 던지지 않으며, 저장하지 못하면 false.
 *
 * 다른 쪽 항목은 저장된 기록에서 옮기되 검증 전 값이므로, 이 계층이 쓰는 모양(섞는 방식은 문자열, 질감은 객체)일 때만 옮긴다.
 * 옮긴 값 때문에 직렬화할 수 없으면 그 값을 빼고 쓴다 — 고장 난 한쪽이 다른 쪽을 기억하는 것까지 계속 막지 않는다.
 */
function writeField(resolveStorage: StorageResolver, field: "mixModel" | "texture", value: unknown): boolean {
  const stored = readRecord(resolveStorage);
  const mixModel = stored?.mixModel;
  const texture = stored?.texture;
  const serialised =
    serialise({
      version: STUDIO_WET_MIX_PREFERENCE_VERSION,
      mixModel: typeof mixModel === "string" ? mixModel : undefined,
      texture: isRecord(texture) ? texture : undefined,
      [field]: value,
    }) ?? serialise({ version: STUDIO_WET_MIX_PREFERENCE_VERSION, [field]: value });
  return serialised !== undefined && writeBrowserPreference(resolveStorage, STUDIO_WET_MIX_PREFERENCE_STORAGE_KEY, serialised);
}

/** 저장된 섞는 방식(검증 전). 저장된 것이 없으면 undefined. */
export function readStudioWetMixStoredModel(resolveStorage: StorageResolver = browserStorage): unknown {
  return readRecord(resolveStorage)?.mixModel;
}

/** 섞는 방식을 저장한다. 저장하지 못하면 false — 부른 쪽은 메모리 상태로 계속 쓴다. */
export function writeStudioWetMixStoredModel(mixModel: string, resolveStorage: StorageResolver = browserStorage): boolean {
  return writeField(resolveStorage, "mixModel", mixModel);
}

/** 저장된 물감 질감(검증 전 — 항목 값은 무엇이든 될 수 있다). 저장된 것이 없거나 객체가 아니면 undefined. */
export function readStudioWetMixStoredTexture(resolveStorage: StorageResolver = browserStorage): StoredRecord | undefined {
  const texture = readRecord(resolveStorage)?.texture;
  return isRecord(texture) ? texture : undefined;
}

/** 물감 질감을 저장한다. 저장하지 못하면 false — 부른 쪽은 메모리 상태로 계속 쓴다. */
export function writeStudioWetMixStoredTexture(texture: object, resolveStorage: StorageResolver = browserStorage): boolean {
  return writeField(resolveStorage, "texture", texture);
}
