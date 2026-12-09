/** 인증 헤더가 붙는 큐 주소와 공개 산출물 주소의 신뢰 경계를 분리한다. */
export function isStudioLoraPublicUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 8_192) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      && !url.hash && !url.port && url.hostname.includes(".")
      && !/^(?:localhost|127\.|0\.|10\.|192\.168\.|169\.254\.)/u.test(url.hostname)
      && !/^172\.(?:1[6-9]|2\d|3[01])\./u.test(url.hostname);
  } catch { return false; }
}

export function isStudioLoraRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
}

export function studioFalQueueUrl(
  modelId: string,
  requestId: string,
  kind: "status" | "result" | "cancel",
  supplied?: string | null,
): string | null {
  if (!isStudioLoraRequestId(requestId) || !/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/u.test(modelId)) return null;
  const app = modelId.split("/").slice(0, 2).join("/");
  const expected = `https://queue.fal.run/${app}/requests/${requestId}${kind === "result" ? "" : `/${kind}`}`;
  if (!supplied) return expected;
  try {
    const url = new URL(supplied);
    return url.href === expected ? expected : null;
  } catch { return null; }
}

export function isStudioLoraWeightsFile(value: unknown): value is { readonly url: string } {
  if (!value || typeof value !== "object" || !("url" in value) || !isStudioLoraPublicUrl(value.url)) return false;
  const name = "file_name" in value ? value.file_name : null;
  const size = "file_size" in value ? value.file_size : null;
  if (name !== null && (typeof name !== "string" || !/\.safetensors$/iu.test(name))) return false;
  if (size !== null && (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > 4 * 1024 ** 3)) return false;
  return /\.safetensors$/iu.test(new URL(value.url).pathname) || typeof name === "string";
}
