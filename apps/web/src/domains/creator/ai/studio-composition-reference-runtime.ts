import { captureStudioAiGeneratedAssetProvenance, type StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";
import { studioFreeImageAiProviderContext, studioImageAiProviderContext } from "./studio-ai-provenance-recorder";
import type { StudioAiSettings } from "./studio-ai-settings";
import { isStudioAiConfigured } from "./studio-ai-settings";
import type { StudioServerFreeImageStatus } from "../workspace/server-ai-client";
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

export function studioCompositionReferenceProviderReady(provider: StudioCompositionReferenceProvider, referenceCount: 1 | 2 = 1): boolean {
  return isStudioAiConfigured(provider.settings) ||
    Boolean(provider.freeImage?.configured && provider.freeImage.references?.configured && provider.freeImage.references.maxReferences >= referenceCount);
}

/** 사용자 요청마다 선택된 경로를 한 번만 호출한다. 실패 시 유료·무료 전환은 하지 않는다. */
export async function generateStudioCompositionReferenceImage(
  provider: StudioCompositionReferenceProvider,
  reference: StudioAiResolvedImageReference,
  prompt: string,
  signal: AbortSignal,
  additionalReferences: readonly StudioAiResolvedImageReference[] = [],
): Promise<StudioAiResult<StudioCompositionGeneratedImage>> {
  if (additionalReferences.length > 1) return { ok: false, code: "invalid_input", error: "A composition accepts one combined hand reference" };
  const references = [reference, ...additionalReferences];
  if (signal.aborted) return { ok: false, code: "network_error", error: "Request cancelled" };
  if (isStudioAiConfigured(provider.settings)) {
    const aiProvenance = captureStudioAiGeneratedAssetProvenance(studioImageAiProviderContext(provider.settings), "generated");
    const { generateImageWithRoleReferences } = await import("./studio-ai-client");
    if (signal.aborted) return { ok: false, code: "network_error", error: "Request cancelled" };
    const result = await generateImageWithRoleReferences(provider.settings, references, prompt, { signal });
    return result.ok ? { ok: true, data: { dataUrl: result.data.dataUrl, aiProvenance } } : result;
  }
  const capability = provider.freeImage?.configured ? provider.freeImage.references : undefined;
  if (!capability?.configured || capability.maxReferences < references.length || !Number.isFinite(capability.maxEdge) || capability.maxEdge < 16) {
    return { ok: false, code: "not_configured", error: "Reference image generation is not configured" };
  }
  const captured = captureStudioAiGeneratedAssetProvenance(studioFreeImageAiProviderContext(capability.model), "generated");
  const { prepareStudioFreeImageReference } = await import("./studio-ai-free-image-reference");
  const payloads: NonNullable<Awaited<ReturnType<typeof prepareStudioFreeImageReference>>>[] = [];
  for (const item of references) {
    const payload = await prepareStudioFreeImageReference(item.dataUrl, capability.maxEdge);
    if (signal.aborted) return { ok: false, code: "network_error", error: "Request cancelled" };
    if (!payload) return { ok: false, code: "invalid_input", error: "A requested composition reference could not be read" };
    payloads.push(payload);
  }
  const { generateStudioServerFreeImage } = await import("../workspace/server-ai-client");
  if (signal.aborted) return { ok: false, code: "network_error", error: "Request cancelled" };
  const result = await generateStudioServerFreeImage({
    prompt: references.map((item, index) => `Reference image ${index}: ${item.label ?? "composition reference"}. ${item.guidance ?? "Preserve the camera, framing and pose staging. Replace the mannequin with the requested subject."}`).join("\n") + `\n\n${prompt}`,
    references: payloads,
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
