import {
  Studio3dGenerationProviderError,
  type Studio3dGenerationImage,
  type Studio3dGenerationRequest,
} from "./studio-3d-generation-provider";
import { recordOf } from "./studio-tripo3d-http";

export type Tripo3dModelVersion =
  | "v3.1-20260211"
  | "P1-20260311"
  | "P2-20260801"
  | "v3.0-20250812";

const LOW_POLY_PROMPT_REGEX =
  /\b(low[-_\s]?poly|lowpoly|stylized\s+game\s+prop|mobile\s+mesh)\b|로우\s*폴리|저폴리곤/iu;

function invalidRequest(message: string): never {
  throw new Studio3dGenerationProviderError({ code: "invalid-request", message });
}

export function selectTripo3dModelVersion(options: {
  readonly requestedModel?: unknown;
  readonly prompt?: string;
  readonly quad?: boolean;
  readonly smartLowPoly?: boolean;
}): Tripo3dModelVersion {
  if (options.requestedModel === "v2.5-20250123") {
    invalidRequest("Tripo v2.5 was retired. Select v3.1 or a P-series model before submitting.");
  }
  // 기존 UI 별칭은 공식 H3.1 모델 식별자로 정규화한다.
  if (["H3.1-20260901", "h3.1", "tripo-h3.1"].includes(String(options.requestedModel))) {
    return "v3.1-20260211";
  }
  if (
    options.requestedModel === "v3.1-20260211" ||
    options.requestedModel === "P1-20260311" ||
    options.requestedModel === "P2-20260801" ||
    options.requestedModel === "v3.0-20250812"
  ) {
    return options.requestedModel;
  }
  const lowPoly = options.smartLowPoly || LOW_POLY_PROMPT_REGEX.test(options.prompt ?? "");
  return lowPoly ? (options.quad ? "P2-20260801" : "P1-20260311") : "v3.1-20260211";
}

/** 공식 v3 계약: https://developers.tripo3d.ai/en/docs/generation-text-to-model/standard */
export function buildTripoGenerationBody(request: Studio3dGenerationRequest): {
  readonly model: Tripo3dModelVersion;
  readonly body: Record<string, unknown>;
  readonly textureQuality: "standard" | "detailed";
} {
  const options = recordOf(request.options) ?? {};
  // H 시리즈 Quad 출력은 FBX이므로 GLB 전용 경로에서는 Raw 메쉬만 허용한다.
  if (options.meshMode === "Quad" || options.quad === true) {
    invalidRequest("Tripo GLB generation requires meshMode Raw. Quad output needs an FBX conversion workflow.");
  }
  if (options.geometryFormat && String(options.geometryFormat).toLowerCase() !== "glb") {
    invalidRequest("Tripo generation currently supports GLB output only.");
  }
  const model = selectTripo3dModelVersion({
    requestedModel: options.tripoModelVersion ?? options.tier,
    prompt: request.prompt,
    smartLowPoly: options.smartLowPoly === true,
  });
  const isPSeries = model.startsWith("P");
  const detailed = options.geometryQuality === "detailed" || options.quality === "high";
  const smartLowPoly = !isPSeries && options.smartLowPoly === true;
  const texture = options.material !== "None";
  const textureQuality =
    options.textureResolution === "High" || options.highDefinitionTexture === true ||
    options.textureQuality === "detailed" ? "detailed" : "standard";
  if (options.generateParts === true && texture && !isPSeries && !smartLowPoly) {
    invalidRequest("Tripo part generation requires material None.");
  }
  const body: Record<string, unknown> = {
    model,
    texture,
    pbr: texture && options.material !== "Shaded",
    texture_quality: textureQuality,
    auto_size: options.autoSize !== false,
  };
  const faces = options.targetFaceCount;
  if (typeof faces === "number" && Number.isFinite(faces) && faces > 0) {
    const min = model === "P1-20260311" ? 50 : model === "P2-20260801" ? 48 : smartLowPoly ? 500 : 1_000;
    const max = model === "P1-20260311" ? 20_000 : model === "P2-20260801" ? 50_000 :
      smartLowPoly ? 20_000 : detailed ? 2_000_000 : model === "v3.0-20250812" ? 1_000_000 : 1_500_000;
    body.face_limit = Math.max(min, Math.min(max, Math.round(faces)));
  }
  if (typeof options.seed === "number" && Number.isInteger(options.seed) && options.seed >= 0) {
    body.model_seed = options.seed;
  }
  if (!isPSeries) {
    if (smartLowPoly) body.smart_low_poly = true;
    if (options.generateParts === true && !smartLowPoly) body.generate_parts = true;
    if (detailed) body.geometry_quality = "detailed";
  }
  return { model, body, textureQuality };
}

export function tripoTextPrompt(request: Studio3dGenerationRequest): string {
  const prompt = request.prompt?.trim();
  if (!prompt || prompt.length > 1024) {
    invalidRequest("Tripo text-to-3d requires a prompt between 1 and 1024 characters.");
  }
  const options = recordOf(request.options) ?? {};
  const pose = options.pose === "T-Pose" || options.taPose === true ? ", T-pose" :
    options.pose === "A-Pose" ? ", A-pose" : "";
  // 사용자 프롬프트를 보존하고 남는 길이에만 자세 힌트를 덧붙인다.
  return prompt.length + pose.length <= 1024 ? `${prompt}${pose}` : prompt;
}

type TripoView = "front" | "left" | "back" | "right";
const VIEW_ORDER: readonly TripoView[] = ["front", "left", "back", "right"];
const VIEW_LABELS: Readonly<Record<string, TripoView>> = {
  F: "front", L: "left", B: "back", R: "right",
  front: "front", left: "left", back: "back", right: "right",
};

/** 무라벨/기존 view-N 입력은 UI에 안내된 정면·왼쪽·후면·오른쪽 순서로 해석한다. */
export function tripoMultiviewViews(images: readonly Studio3dGenerationImage[]): readonly TripoView[] {
  if (images.length < 2 || images.length > 4) {
    invalidRequest("Tripo multiview-to-3d requires 2 to 4 images including a front view.");
  }
  const labels = images.map((image) => image.label ? String(image.label) : "");
  const positional = labels.every((label) => !label || /^view-[1-4]$/u.test(label));
  const views = positional ? VIEW_ORDER.slice(0, images.length) : labels.map((label) => VIEW_LABELS[label]);
  if (views.some((view) => !view) || new Set(views).size !== views.length || !views.includes("front")) {
    invalidRequest("Tripo multiview images need distinct F/L/B/R labels and a front view, or front-left-back-right order.");
  }
  return views as readonly TripoView[];
}
