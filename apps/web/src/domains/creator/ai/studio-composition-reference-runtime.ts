import { captureStudioAiGeneratedAssetProvenance, type StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";
import { studioFreeImageAiProviderContext, studioImageAiProviderContext } from "./studio-ai-provenance-recorder";
import type { StudioAiSettings } from "./studio-ai-settings";
import { isStudioAiConfigured } from "./studio-ai-settings";
import type { StudioServerFreeImageStatus } from "../studio-server-ai-client";
import type { StudioAiResult } from "./studio-ai-client";
import type { StudioAiResolvedImageReference } from "./studio-ai-reference-images";

export interface StudioCompositionGeneratedImage {
  readonly dataUrl: string;
  readonly aiProvenance: StudioAiGeneratedAssetProvenance;
}

export interface StudioCompositionReferenceProvider {
  readonly settings: StudioAiSettings;
  readonly freeImage: StudioServerFreeImageStatus | null;
}

export function studioCompositionReferenceProviderReady(provider: StudioCompositionReferenceProvider): boolean {
  return isStudioAiConfigured(provider.settings) ||
    Boolean(provider.freeImage?.configured && provider.freeImage.references?.configured && provider.freeImage.references.maxReferences >= 1);
}

/** 사용자 요청마다 선택된 경로를 한 번만 호출한다. 실패 시 유료·무료 전환은 하지 않는다. */
export async function generateStudioCompositionReferenceImage(
  provider: StudioCompositionReferenceProvider,
  reference: StudioAiResolvedImageReference,
  prompt: string,
  signal: AbortSignal,
): Promise<StudioAiResult<StudioCompositionGeneratedImage>> {
  if (signal.aborted) return { ok: false, code: "network_error", error: "Request cancelled" };
  if (isStudioAiConfigured(provider.settings)) {
    const aiProvenance = captureStudioAiGeneratedAssetProvenance(studioImageAiProviderContext(provider.settings), "generated");
    const { generateImageWithRoleReferences } = await import("./studio-ai-client");
    if (signal.aborted) return { ok: false, code: "network_error", error: "Request cancelled" };
    const result = await generateImageWithRoleReferences(provider.settings, [reference], prompt, { signal });
    return result.ok ? { ok: true, data: { dataUrl: result.data.dataUrl, aiProvenance } } : result;
  }
  const capability = provider.freeImage?.configured ? provider.freeImage.references : undefined;
  if (!capability?.configured || capability.maxReferences < 1 || !Number.isFinite(capability.maxEdge) || capability.maxEdge < 16) {
    return { ok: false, code: "not_configured", error: "Reference image generation is not configured" };
  }
  const captured = captureStudioAiGeneratedAssetProvenance(studioFreeImageAiProviderContext(capability.model), "generated");
  const { prepareStudioFreeImageReference } = await import("./studio-ai-free-image-reference");
  const payload = await prepareStudioFreeImageReference(reference.dataUrl, capability.maxEdge);
  if (signal.aborted) return { ok: false, code: "network_error", error: "Request cancelled" };
  if (!payload) return { ok: false, code: "invalid_input", error: "The composition reference could not be read" };
  const { generateStudioServerFreeImage } = await import("../studio-server-ai-client");
  if (signal.aborted) return { ok: false, code: "network_error", error: "Request cancelled" };
  const result = await generateStudioServerFreeImage({
    prompt: `Reference image 0: ${reference.label ?? "composition reference"}. ${reference.guidance ?? "Preserve the camera, framing and pose staging. Replace the mannequin with the requested subject."}\n\n${prompt}`,
    references: [payload],
  }, signal);
  return result.ok ? {
    ok: true,
    data: {
      dataUrl: result.data.dataUrl,
      aiProvenance: { ...captured, provider: result.data.provider, model: result.data.model },
    },
  } : result;
}

/** 제공자 반환 이미지의 실제 크기를 읽는다. 원본 3D 캡처의 크기를 추측해서 쓰지 않는다. */
export function measureStudioCompositionImage(dataUrl: string, signal: AbortSignal): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const cleanup = () => { image.onload = null; image.onerror = null; signal.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); image.removeAttribute("src"); reject(new DOMException("Aborted", "AbortError")); };
    if (signal.aborted) { abort(); return; }
    image.onload = () => {
      const size = { width: image.naturalWidth, height: image.naturalHeight };
      cleanup();
      if (size.width > 0 && size.height > 0) resolve(size);
      else reject(new Error("Empty generated image"));
    };
    image.onerror = () => { cleanup(); reject(new Error("Generated image could not be decoded")); };
    signal.addEventListener("abort", abort, { once: true });
    image.src = dataUrl;
  });
}
