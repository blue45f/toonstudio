import { MAX_COMFY_UPLOAD_IMAGE_BYTES } from "@toonstudio/contracts/scenario-node-pipeline";

const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_COMFY_UPLOAD_IMAGE_BYTES + 16_384;

/** 이미지 상한과 작은 폼 필드만 인코딩해 대용량 Blob의 무제한 직렬화를 막는다. */
function validateMultipart(form: FormData): void {
  let size = 0; let count = 0;
  for (const [name, value] of form.entries()) {
    count += 1;
    if (count > 8 || Buffer.byteLength(name) > 128) throw new Error("scenario-runtime-body-invalid");
    if (typeof value === "string") {
      const bytes = Buffer.byteLength(value);
      if (bytes > 4_096) throw new Error("scenario-runtime-request-too-large");
      size += bytes;
    } else {
      if (value.size > MAX_COMFY_UPLOAD_IMAGE_BYTES || Buffer.byteLength(value.name) > 240) throw new Error("scenario-runtime-request-too-large");
      size += value.size;
    }
    if (size > MAX_COMFY_UPLOAD_IMAGE_BYTES + 4_096) throw new Error("scenario-runtime-request-too-large");
  }
}

export async function encodeScenarioRuntimeRequestBody(init: RequestInit, signal: AbortSignal): Promise<{ body: string | Buffer; contentType?: string }> {
  signal.throwIfAborted();
  if (init.body === undefined || typeof init.body === "string") {
    const body = init.body ?? "";
    if (Buffer.byteLength(body) > MAX_JSON_BYTES) throw new Error("scenario-runtime-request-too-large");
    return { body };
  }
  if (!(init.body instanceof FormData) || (init.method ?? "GET").toUpperCase() !== "POST") throw new Error("scenario-runtime-body-invalid");
  validateMultipart(init.body);
  const response = new Response(init.body);
  const contentType = response.headers.get("content-type");
  if (!response.body || !contentType) throw new Error("scenario-runtime-body-invalid");
  const reader = response.body.getReader();
  let removeAbort = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    removeAbort = () => signal.removeEventListener("abort", abort);
  });
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const part = await Promise.race([reader.read(), aborted]);
      signal.throwIfAborted();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_MULTIPART_BYTES) throw new Error("scenario-runtime-request-too-large");
      chunks.push(part.value);
    }
    return { body: Buffer.concat(chunks, size), contentType };
  } finally {
    removeAbort();
    try { await reader.cancel(); } finally { reader.releaseLock(); }
  }
}
