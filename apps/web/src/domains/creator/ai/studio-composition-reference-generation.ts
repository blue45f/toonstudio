import type { StudioCompositionGeneratedImage } from "./studio-composition-reference-runtime";
import type { StudioMannequinReferenceBundle } from "../scene-3d/perspective/studio-mannequin-reference-bundle";
import type { StudioMannequinCaptureResult, StudioMannequinSceneHandle } from "../scene-3d/studio-mannequin-scene";
import type { StudioAiResult } from "./studio-ai-client";
import { dataUrlToBlob, inspectStudioAiReferenceImageDataUrl, matchesStudioAiReferenceImageSignature, prepareStudioAiRoleReferences, type StudioAiResolvedImageReference } from "./studio-ai-reference-images";
import type { CompositionGenerationRequest } from "./studio-composition-generation-brief";

export const STUDIO_COMPOSITION_GENERATION_TIMEOUT_MS = 120_000;

export type StudioCompositionReferenceKind = "composition" | "openpose";

export type StudioCompositionReferenceFailure = "cancelled" | "capture" | "provider" | "output" | "document";
export type StudioCompositionReferenceOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: StudioCompositionReferenceFailure; readonly detail?: string };

export interface StudioCompositionReferenceGenerationInput {
  readonly request: CompositionGenerationRequest;
  readonly signal: AbortSignal;
  readonly capture: (signal: AbortSignal) => Promise<StudioMannequinCaptureResult>;
  readonly referenceKind?: StudioCompositionReferenceKind;
  readonly captureBundle?: (signal: AbortSignal) => Promise<StudioMannequinReferenceBundle>;
  readonly generate: (reference: StudioAiResolvedImageReference, prompt: string, signal: AbortSignal, additionalReferences?: readonly StudioAiResolvedImageReference[]) => Promise<StudioAiResult<StudioCompositionGeneratedImage>>;
  readonly measure: (dataUrl: string, signal: AbortSignal) => Promise<{ width: number; height: number }>;
  readonly isCurrent: () => boolean;
  readonly onInsert: (result: StudioMannequinCaptureResult) => Promise<boolean | void> | boolean | void;
}

/** 중단을 무시하는 캡처·공급자도 늦은 결과를 삽입하지 못하게 한다. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new DOMException("Aborted", "AbortError"));
    if (signal.aborted) {
      void work.catch(() => undefined);
      abort();
      return;
    }
    signal.addEventListener("abort", abort, { once: true });
    void work.then(
      (value) => { signal.removeEventListener("abort", abort); resolve(value); },
      (error: unknown) => { signal.removeEventListener("abort", abort); reject(error); },
    );
  });
}

export function captureStudioCompositionReference(
  scene: (Pick<StudioMannequinSceneHandle, "captureDataUrl"> & Partial<Pick<StudioMannequinSceneHandle, "captureOpenPoseDataUrl">>) | null,
  scale: number,
  hydrated: boolean,
  signal?: AbortSignal,
  kind: StudioCompositionReferenceKind = "composition",
): Promise<StudioMannequinCaptureResult> {
  if (!scene || !hydrated) return Promise.reject(new Error("Composition capture is not ready"));
  if (signal?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  if (kind === "openpose") {
    if (!scene.captureOpenPoseDataUrl) return Promise.reject(new Error("OpenPose capture is not available"));
    return scene.captureOpenPoseDataUrl(scale, { signal });
  }
  return signal ? scene.captureDataUrl(scale, { signal }) : scene.captureDataUrl(scale);
}

export function captureStudioCompositionReferenceBundle(
  scene: Pick<StudioMannequinSceneHandle, "captureReferenceBundle"> | null,
  scale: number,
  hydrated: boolean,
  signal?: AbortSignal,
  kind: StudioCompositionReferenceKind = "composition",
): Promise<StudioMannequinReferenceBundle> {
  if (!scene?.captureReferenceBundle || !hydrated) return Promise.reject(new Error("Hand reference capture is not ready"));
  if (signal?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  return scene.captureReferenceBundle(scale, kind, { signal });
}

async function admittedImage(dataUrl: string): Promise<boolean> {
  const metadata = inspectStudioAiReferenceImageDataUrl(dataUrl);
  return metadata.ok && matchesStudioAiReferenceImageSignature(dataUrlToBlob(dataUrl), metadata.data.mimeType);
}

/** 실제 캡처를 필수 참조로 전달한다. 참조 없는 생성이나 자동 재시도는 하지 않는다. */
export async function runStudioCompositionReferenceGeneration(
  input: StudioCompositionReferenceGenerationInput,
): Promise<StudioCompositionReferenceOutcome> {
  const guard = (): StudioCompositionReferenceOutcome | null =>
    input.signal.aborted ? { ok: false, reason: "cancelled" }
      : !input.isCurrent() ? { ok: false, reason: "document" } : null;
  let stage: StudioCompositionReferenceFailure = "capture";
  try {
    const initial = guard();
    if (initial) return initial;
    const bundle = input.captureBundle ? await abortable(input.captureBundle(input.signal), input.signal) : null;
    const capture = bundle?.primary ?? await abortable(input.capture(input.signal), input.signal);
    const afterCapture = guard();
    if (afterCapture) return afterCapture;
    if (!Number.isFinite(capture.width) || capture.width <= 0 || !Number.isFinite(capture.height) || capture.height <= 0) {
      return { ok: false, reason: "capture" };
    }
    const openPose = input.referenceKind === "openpose";
    const reference: StudioAiResolvedImageReference = {
      referenceId: openPose ? "composition-openpose" : "composition-capture", role: "method", dataUrl: capture.pngDataUrl,
      label: openPose ? "OpenPose COCO 18 pose reference" : "Current 3D composition",
      guidance: openPose
        ? "Use the colored skeleton as a pose and framing reference for the requested subjects. Do not reproduce the colored bones, dots or black background."
        : "Follow the camera, framing and pose staging. Replace the mannequin with the requested subject.",
    };
    const additionalReferences: StudioAiResolvedImageReference[] = [];
    if (bundle) {
      const hands = bundle.hands;
      if (!Number.isFinite(hands.width) || hands.width <= 0 || !Number.isFinite(hands.height) || hands.height <= 0) return { ok: false, reason: "capture" };
      additionalReferences.push({
        referenceId: "composition-hands", role: "method", dataUrl: hands.pngDataUrl,
        label: "Left and right hand close-ups",
        guidance: "The left half shows the subject's left hand and the right half shows its right hand. Preserve their current finger poses in the primary composition; do not reproduce the two-panel layout.",
      });
    }
    const references = [reference, ...additionalReferences];
    const prepared = prepareStudioAiRoleReferences(references);
    if (!prepared.ok) return { ok: false, reason: "capture" };
    for (const item of references) {
      if (!(await abortable(admittedImage(item.dataUrl), input.signal))) return { ok: false, reason: "capture" };
    }
    const beforeGeneration = guard();
    if (beforeGeneration) return beforeGeneration;
    stage = "provider";
    const prompt = [input.request.prompt, input.request.negativePrompt ? `Avoid: ${input.request.negativePrompt}` : ""].filter(Boolean).join("\n");
    const generated = await abortable(additionalReferences.length
      ? input.generate(reference, prompt, input.signal, additionalReferences)
      : input.generate(reference, prompt, input.signal), input.signal);
    const afterGeneration = guard();
    if (afterGeneration) return afterGeneration;
    if (!generated.ok) return { ok: false, reason: "provider", detail: generated.error };
    stage = "output";
    const outputAdmission = prepareStudioAiRoleReferences([{ ...reference, dataUrl: generated.data.dataUrl }]);
    if (!outputAdmission.ok || !(await abortable(admittedImage(generated.data.dataUrl), input.signal))) return { ok: false, reason: "output" };
    const size = await abortable(input.measure(generated.data.dataUrl, input.signal), input.signal);
    const beforeInsert = guard();
    if (beforeInsert) return beforeInsert;
    if (!Number.isFinite(size.width) || size.width <= 0 || !Number.isFinite(size.height) || size.height <= 0) {
      return { ok: false, reason: "output" };
    }
    stage = "document";
    const accepted = await input.onInsert({
      pngDataUrl: generated.data.dataUrl, width: size.width, height: size.height,
      aiProvenance: generated.data.aiProvenance,
    });
    return accepted === false ? { ok: false, reason: "document" } : { ok: true };
  } catch {
    return guard() ?? { ok: false, reason: stage };
  }
}
