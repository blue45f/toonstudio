export type StudioCrdtJsonValue =
  | null
  | boolean
  | number
  | string
  | StudioCrdtJsonValue[]
  | { [key: string]: StudioCrdtJsonValue };

export type StudioCrdtJsonObject = { [key: string]: StudioCrdtJsonValue };

const MAX_JSON_DEPTH = 10;

const MAX_JSON_ENTRIES = 4_096;

export const MAX_JSON_STRING_LENGTH = 64 * 1024;

function cloneJson(
  value: StudioCrdtJsonValue,
  state: { entries: number },
  depth = 0
): StudioCrdtJsonValue {
  if (depth > MAX_JSON_DEPTH || ++state.entries > MAX_JSON_ENTRIES) {
    throw new Error("장면 확장 데이터가 허용 범위를 벗어났어요.");
  }
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("장면 확장 데이터에 유한하지 않은 수가 있어요.");
    return value;
  }
  if (typeof value === "string") {
    if (value.length > MAX_JSON_STRING_LENGTH) throw new Error("장면 확장 문자열이 너무 길어요.");
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => cloneJson(item, state, depth + 1));
  if (typeof value !== "object") throw new Error("장면 확장 데이터는 JSON 형식이어야 해요.");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error("장면 확장 데이터는 일반 JSON 객체여야 해요.");
  }
  const result: StudioCrdtJsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    if (!key || key.length > 512 || key.includes("\0")) {
      throw new Error("장면 확장 데이터 키가 올바르지 않아요.");
    }
    result[key] = cloneJson(item, state, depth + 1);
  }
  return result;
}

function validateJson(
  value: StudioCrdtJsonValue,
  state: { entries: number },
  depth = 0,
): void {
  if (depth > MAX_JSON_DEPTH || ++state.entries > MAX_JSON_ENTRIES) {
    throw new Error("장면 확장 데이터가 허용 범위를 벗어났어요.");
  }
  if (value === null || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("장면 확장 데이터에 유한하지 않은 수가 있어요.");
    return;
  }
  if (typeof value === "string") {
    if (value.length > MAX_JSON_STRING_LENGTH) throw new Error("장면 확장 문자열이 너무 길어요.");
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      validateJson(value[i]!, state, depth + 1);
    }
    return;
  }
  if (typeof value !== "object") throw new Error("장면 확장 데이터는 JSON 형식이어야 해요.");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error("장면 확장 데이터는 일반 JSON 객체여야 해요.");
  }
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue;
    if (!key || key.length > 512 || key.includes("\0")) {
      throw new Error("장면 확장 데이터 키가 올바르지 않아요.");
    }
    validateJson(value[key]!, state, depth + 1);
  }
}

export function validateJsonObject(value: StudioCrdtJsonObject): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("장면 확장 데이터는 JSON 객체여야 해요.");
  }
  validateJson(value, { entries: 0 });
}

export function cloneJsonObject(value: StudioCrdtJsonObject): StudioCrdtJsonObject {
  const cloned = cloneJson(value, { entries: 0 });
  if (!cloned || typeof cloned !== "object" || Array.isArray(cloned)) {
    throw new Error("장면 확장 데이터는 JSON 객체여야 해요.");
  }
  return cloned;
}

export function boundedString(value: unknown, maximum = MAX_JSON_STRING_LENGTH): value is string {
  return typeof value === "string" && value.length <= maximum && !value.includes("\0");
}

export function finiteRange(value: unknown, minimum: number, maximum: number, label: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum) {
    throw new Error(`${label} 값이 허용 범위를 벗어났어요.`);
  }
}

export function jsonValue(value: unknown): StudioCrdtJsonValue | undefined {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) {
    const result: StudioCrdtJsonValue[] = [];
    for (const item of value) {
      const normalized = jsonValue(item);
      if (normalized === undefined) return undefined;
      result.push(normalized);
    }
    return result;
  }
  if (!value || typeof value !== "object") return undefined;
  const result: StudioCrdtJsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    const normalized = jsonValue(item);
    if (normalized !== undefined) result[key] = normalized;
  }
  return result;
}

export function jsonObject(value: unknown): StudioCrdtJsonObject | undefined {
  const normalized = jsonValue(value);
  return normalized && typeof normalized === "object" && !Array.isArray(normalized)
    ? normalized
    : undefined;
}

/** 두 JSON 값이 같은지. 객체는 열쇠의 순서를 보지 않는다. */
export function isSameStudioCrdtJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
      left.every((value, index) => isSameStudioCrdtJson(value, right[index]));
  }
  if (
    left === null || right === null || typeof left !== "object" || typeof right !== "object"
  ) {
    return false;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);
  if (leftKeys.length !== rightKeys.length) return false;
  for (let i = 0; i < leftKeys.length; i += 1) {
    const key = leftKeys[i]!;
    if (!Object.hasOwn(rightRecord, key)) return false;
    if (!isSameStudioCrdtJson(leftRecord[key], rightRecord[key])) return false;
  }
  return true;
}
