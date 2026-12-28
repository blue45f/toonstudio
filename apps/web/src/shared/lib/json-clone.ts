/**
 * `JSON.parse(JSON.stringify(value))`와 동일한 결과 의미를 유지하면서
 * UTF-16 직렬화·파싱 비용과 중간 문자열 할당을 없앤 재귀 JSON 호환 복제기.
 */
function cloneJsonNode(value: unknown, key: string, seen: WeakSet<object>): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === "bigint") {
    throw new TypeError("Do not know how to serialize a BigInt");
  }
  if (typeof value !== "object") {
    return undefined;
  }

  const candidate = value as { toJSON?: (key: string) => unknown };
  if (typeof candidate.toJSON === "function") {
    return cloneJsonNode(candidate.toJSON(key), key, seen);
  }
  if (seen.has(value)) {
    throw new TypeError("Converting circular structure to JSON");
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const len = value.length;
      const out = new Array<unknown>(len);
      for (let i = 0; i < len; i += 1) {
        const cloned = cloneJsonNode(value[i], String(i), seen);
        out[i] = cloned === undefined ? null : cloned;
      }
      return out;
    }

    const out: Record<string, unknown> = {};
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    for (let i = 0; i < keys.length; i += 1) {
      const propKey = keys[i]!;
      const cloned = cloneJsonNode(record[propKey], propKey, seen);
      if (cloned !== undefined) {
        if (propKey === "__proto__") {
          Object.defineProperty(out, propKey, {
            value: cloned,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        } else {
          out[propKey] = cloned;
        }
      }
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function cloneJsonCompatibleValue<T>(value: T): T {
  const cloned = cloneJsonNode(value, "", new WeakSet());
  return cloned as T;
}
