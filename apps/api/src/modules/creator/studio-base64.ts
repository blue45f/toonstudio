/** Node 전용 표준 Base64 엄격 변환기. `isCanonicalBase64`는 문자·패딩 구문만 검사하고, `decodeBase64`는 재인코딩 대조로 비정규 후행 비트까지 거부한다. */
export function isCanonicalBase64(value: string): boolean {
  if (typeof value !== "string" || value.length % 4 !== 0) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return !/[^A-Za-z0-9+/]/u.test(value.slice(0, value.length - padding));
}

export function encodeBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

export function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  if (!isCanonicalBase64(value)) {
    throw new TypeError("Invalid canonical base64 string");
  }
  const buffer = Buffer.from(value, "base64");
  if (buffer.toString("base64") !== value) {
    throw new TypeError("Non-canonical base64 string");
  }
  return new Uint8Array(buffer);
}
