const BASE64_ENCODE_CHUNK_BYTES = 0x4000;

interface NativeBase64Uint8ArrayConstructor {
  fromBase64?: (
    input: string,
    options?: {
      alphabet?: "base64" | "base64url";
      lastChunkHandling?: "loose" | "strict" | "stop-before-partial";
    },
  ) => Uint8Array<ArrayBuffer>;
}

interface NativeBase64Uint8Array {
  toBase64?: (options?: { alphabet?: "base64" | "base64url"; omitPadding?: boolean }) => string;
}

/** 표준 Base64의 문자와 끝 패딩을 검증한다. 빈 값과 크기 한도는 호출자가 결정한다. */
export function isStandardBase64(value: string): boolean {
  if (value.length % 4 !== 0) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  // 큰 PNG에서도 네 글자 묶음을 정규식 스택에 쌓지 않고 한 번 훑는다.
  return !/[^A-Za-z0-9+/]/u.test(value.slice(0, value.length - padding));
}

/** 바이트 배열을 표준 Base64 문자열로 바꾼다. 큰 버퍼에서도 인자 스택을 넘지 않는다. */
export function encodeStandardBase64(bytes: Uint8Array): string {
  const nativeToBase64 = (bytes as NativeBase64Uint8Array).toBase64;
  if (typeof nativeToBase64 === "function") {
    return nativeToBase64.call(bytes);
  }
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += BASE64_ENCODE_CHUNK_BYTES) {
    const chunk = bytes.subarray(offset, offset + BASE64_ENCODE_CHUNK_BYTES);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(""));
}

/** 표준 Base64만 허용해 디코딩하고 공백·잘못된 패딩·비정규 후행 비트를 거절한다. */
export function decodeStandardBase64(value: string): Uint8Array<ArrayBuffer> {
  if (typeof value !== "string" || !isStandardBase64(value)) {
    throw new TypeError("Invalid canonical base64 string");
  }
  const nativeFromBase64 = (Uint8Array as unknown as NativeBase64Uint8ArrayConstructor).fromBase64;
  if (typeof nativeFromBase64 === "function") {
    try {
      return nativeFromBase64.call(Uint8Array, value, {
        alphabet: "base64",
        lastChunkHandling: "strict",
      });
    } catch {
      throw new TypeError("Non-canonical base64 string");
    }
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  if (encodeStandardBase64(bytes) !== value) {
    throw new TypeError("Non-canonical base64 string");
  }
  return bytes;
}
