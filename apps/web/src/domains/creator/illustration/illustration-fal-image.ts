import { isStudioLoraPublicUrl } from "../ai/studio-lora-protocol";
import { assertIllustrationDimensions, ILLUSTRATION_MAX_ENCODED_BYTES } from "./illustration-raster";
import { verifyIllustrationOutputImage } from "./illustration-output-validation";
import { IllustrationFalQueueError, readIllustrationBoundedResponse, type IllustrationFalFetch, type IllustrationFalScopeGuard } from "./illustration-fal-queue";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bytesToPngDataUrl(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return "data:image/png;base64," + btoa(binary);
}

export async function readIllustrationFalGeneratedImage(payload: unknown, fetchImpl: IllustrationFalFetch, scope: IllustrationFalScopeGuard) {
  const signal = scope.signal;
  if (!record(payload) || !Array.isArray(payload["images"]) || payload["images"].length !== 1) {
    throw new IllustrationFalQueueError("invalid-result", "fal 결과에서 이미지 한 장을 확인하지 못했어요.");
  }
  const output: unknown = payload["images"][0];
  if (!record(output) || !isStudioLoraPublicUrl(output["url"])) {
    throw new IllustrationFalQueueError("invalid-result", "fal 이미지 주소가 안전한 HTTPS 주소가 아니에요.");
  }
  if (output["content_type"] !== undefined && output["content_type"] !== "image/png") {
    throw new IllustrationFalQueueError("invalid-result", "요청한 PNG와 다른 형식의 결과를 받았어요.");
  }
  scope.assertCurrent();
  let response: Response;
  try {
    // CDN에는 fal 키와 쿠키를 전송하지 않는다. 리다이렉트도 자동으로 따라가지 않는다.
    response = await fetchImpl(output["url"], { method: "GET", headers: { Accept: "image/png" },
      credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer", signal });
  } catch {
    scope.assertCurrent();
    throw new IllustrationFalQueueError("download-failed", "결과 이미지를 읽지 못했어요. 같은 요청을 다시 확인해 주세요.");
  }
  scope.assertCurrent();
  if (!response.ok) throw new IllustrationFalQueueError("download-failed", `결과 이미지 다운로드에 실패했어요(HTTP ${response.status}).`);
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim();
  if (contentType && contentType !== "image/png" && contentType !== "application/octet-stream") {
    throw new IllustrationFalQueueError("invalid-result", "이미지 다운로드의 형식이 PNG와 달라요.");
  }
  const bytes = await readIllustrationBoundedResponse(response, ILLUSTRATION_MAX_ENCODED_BYTES, signal);
  scope.assertCurrent();
  if (bytes.length < 24) throw new IllustrationFalQueueError("invalid-result", "결과 PNG 이미지가 잘렸어요.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  // 생성 결과는 다른 작화 도구의 원본으로 계속 사용할 수 있는 4MP 범위로 제한한다.
  assertIllustrationDimensions(width, height);
  if (output["width"] !== undefined && output["width"] !== width || output["height"] !== undefined && output["height"] !== height) {
    throw new IllustrationFalQueueError("invalid-result", "제공자가 알린 크기와 실제 이미지 크기가 달라요.");
  }
  const dataUrl = bytesToPngDataUrl(bytes);
  await verifyIllustrationOutputImage(dataUrl, width, height, signal);
  scope.assertCurrent();
  return { dataUrl, width, height };
}
