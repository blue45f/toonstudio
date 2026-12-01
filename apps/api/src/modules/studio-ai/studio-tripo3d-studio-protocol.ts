import { Studio3dGenerationProviderError } from "./studio-3d-generation-provider";

export const TRIPO_STUDIO_TOOL_COUNT = 39 as const;
export const TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS = 128 as const;
export const TRIPO_STUDIO_MOTION_SEGMENT_MIN = 1 as const;
export const TRIPO_STUDIO_MOTION_SEGMENT_MAX = 5 as const;

export const TRIPO_TASK_ID_REGEX = /^[A-Za-z0-9._-]{1,128}$/u;

export const TRIPO_STUDIO_ADVANCED_TASK_KINDS = [
  "segment_model",
  "complete_model",
  "smart_low_poly_model",
  "rig_model",
  "text_to_motion",
  "retarget_model",
  "texture_upscale",
  "generate_pbr",
  "generate_multiview_images",
  "split_image",
  "import_model",
  "export_model",
] as const;

export type TripoStudioAdvancedTaskKind = (typeof TRIPO_STUDIO_ADVANCED_TASK_KINDS)[number];

export type TripoStudioCapabilityCategory =
  | "image-prep"
  | "topology-parts"
  | "rigging-motion"
  | "texturing"
  | "asset-io";

export interface TripoStudioCapabilityDescriptor {
  readonly kind: TripoStudioAdvancedTaskKind;
  readonly mcpToolName: string;
  readonly openapiEndpoint: string;
  readonly category: TripoStudioCapabilityCategory;
  readonly zeroCredit: boolean;
  readonly estimatedCredits: number;
  readonly supportsAutoRig?: boolean;
  readonly maxParts?: number;
  readonly segmentRange?: readonly [number, number];
  readonly supportedResolutions?: readonly ("4k" | "8k")[];
  readonly supportedFormats?: readonly ("glb" | "fbx" | "obj" | "usdz" | "stl" | "vrm" | "vrma")[];
  readonly summaryKo: string;
}

/**
 * Tripo Studio 39-도구 생태계의 핵심 고급·무료(0cr) 12대 기능 정본 디스크립터.
 * 무료 전처리·보수·입출력 도구(0cr)와 유료 토폴로지·리깅·모션·4K/8K 업스케일 도구를 명확히 구분한다.
 */
export const TRIPO_STUDIO_CAPABILITY_DESCRIPTORS: Readonly<
  Record<TripoStudioAdvancedTaskKind, TripoStudioCapabilityDescriptor>
> = Object.freeze({
  segment_model: Object.freeze({
    kind: "segment_model",
    mcpToolName: "tripo_segment_model",
    openapiEndpoint: "/v3/postprocess/segment",
    category: "topology-parts",
    zeroCredit: false,
    estimatedCredits: 10,
    maxParts: TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS,
    summaryKo: "단일 3D 메시를 의미론적 파츠(문짝·의상·무기·소품) 단위로 자동 분할한다.",
  }),
  complete_model: Object.freeze({
    kind: "complete_model",
    mcpToolName: "tripo_complete_model",
    openapiEndpoint: "/v3/postprocess/complete",
    category: "topology-parts",
    zeroCredit: true,
    estimatedCredits: 0,
    summaryKo: "분할된 파츠 내부의 열린 경계·가려진 빈 면을 0크레딧으로 수밀 보수한다.",
  }),
  smart_low_poly_model: Object.freeze({
    kind: "smart_low_poly_model",
    mcpToolName: "tripo_smart_low_poly_model",
    openapiEndpoint: "/v3/postprocess/smart-low-poly",
    category: "topology-parts",
    zeroCredit: false,
    estimatedCredits: 15,
    maxParts: TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS,
    summaryKo: "최대 128개 파츠 계층을 유지하면서 웹툰·모바일 예산용 경량 토폴로지로 정리한다.",
  }),
  rig_model: Object.freeze({
    kind: "rig_model",
    mcpToolName: "tripo_rig_model",
    openapiEndpoint: "/v3/postprocess/rig",
    category: "rigging-motion",
    zeroCredit: false,
    estimatedCredits: 15,
    supportsAutoRig: true,
    summaryKo: "휴머노이드·사족 캐릭터 메시를 자동 스켈레탈 리깅한다.",
  }),
  text_to_motion: Object.freeze({
    kind: "text_to_motion",
    mcpToolName: "tripo_text_to_motion",
    openapiEndpoint: "/v3/motion/text-to-motion",
    category: "rigging-motion",
    zeroCredit: false,
    estimatedCredits: 10,
    segmentRange: Object.freeze([TRIPO_STUDIO_MOTION_SEGMENT_MIN, TRIPO_STUDIO_MOTION_SEGMENT_MAX] as const),
    supportedFormats: Object.freeze(["vrma", "glb", "fbx"] as const),
    summaryKo: "텍스트 지시로 1~5개 연속 세그먼트 모션을 합성해 .vrma/GLB 포즈 자산으로 만든다.",
  }),
  retarget_model: Object.freeze({
    kind: "retarget_model",
    mcpToolName: "tripo_retarget_model",
    openapiEndpoint: "/v3/postprocess/retarget",
    category: "rigging-motion",
    zeroCredit: false,
    estimatedCredits: 10,
    supportsAutoRig: true,
    supportedFormats: Object.freeze(["glb", "vrm", "vrma", "fbx"] as const),
    summaryKo: "생성된 모션·프리셋 애니메이션을 리깅된 대상 캐릭터 스켈레톤에 리타겟팅한다.",
  }),
  texture_upscale: Object.freeze({
    kind: "texture_upscale",
    mcpToolName: "tripo_texture_upscale",
    openapiEndpoint: "/v3/postprocess/texture-upscale",
    category: "texturing",
    zeroCredit: false,
    estimatedCredits: 10,
    supportedResolutions: Object.freeze(["4k", "8k"] as const),
    summaryKo: "UV 전개된 3D 모델 텍스처를 4K/8K 초고해상도로 업스케일한다.",
  }),
  generate_pbr: Object.freeze({
    kind: "generate_pbr",
    mcpToolName: "tripo_generate_pbr",
    openapiEndpoint: "/v3/postprocess/generate-pbr",
    category: "texturing",
    zeroCredit: false,
    estimatedCredits: 10,
    summaryKo: "알베도 기반 모델에 러프니스·메탈릭·노멀 PBR 맵 세트를 생성한다.",
  }),
  generate_multiview_images: Object.freeze({
    kind: "generate_multiview_images",
    mcpToolName: "tripo_generate_multiview_images",
    openapiEndpoint: "/v3/image/multiview",
    category: "image-prep",
    zeroCredit: true,
    estimatedCredits: 0,
    summaryKo: "단일 정면 캐릭터·소품 일러스트에서 4방향 정합 멀티뷰 시트를 0크레딧으로 생성한다.",
  }),
  split_image: Object.freeze({
    kind: "split_image",
    mcpToolName: "tripo_split_image",
    openapiEndpoint: "/v3/image/split",
    category: "image-prep",
    zeroCredit: true,
    estimatedCredits: 0,
    summaryKo: "복합 웹툰 배경·소품 시트 이미지를 개별 오브젝트 단위로 0크레딧 분리한다.",
  }),
  import_model: Object.freeze({
    kind: "import_model",
    mcpToolName: "tripo_import_model",
    openapiEndpoint: "/v3/assets/import",
    category: "asset-io",
    zeroCredit: true,
    estimatedCredits: 0,
    supportedFormats: Object.freeze(["glb", "fbx", "obj", "usdz", "stl", "vrm"] as const),
    summaryKo: "로컬·외부 3D 메시를 Tripo Studio 작업 공간으로 0크레딧 반입한다.",
  }),
  export_model: Object.freeze({
    kind: "export_model",
    mcpToolName: "tripo_export_model",
    openapiEndpoint: "/v3/assets/export",
    category: "asset-io",
    zeroCredit: true,
    estimatedCredits: 0,
    supportedFormats: Object.freeze(["glb", "fbx", "obj", "usdz", "stl", "vrm", "vrma"] as const),
    summaryKo: "완성된 메시·리깅·모션 자산을 대상 포맷(GLB/VRM/VRMA/FBX)으로 0크레딧 내보낸다.",
  }),
});

export const TRIPO_STUDIO_ZERO_CREDIT_TOOLS: readonly TripoStudioAdvancedTaskKind[] = Object.freeze(
  TRIPO_STUDIO_ADVANCED_TASK_KINDS.filter(
    (kind) => TRIPO_STUDIO_CAPABILITY_DESCRIPTORS[kind].zeroCredit,
  ),
);

export type TripoStudioAdvancedTaskRequest =
  | {
      readonly kind: "segment_model";
      readonly requestId: string;
      readonly originalModelTaskId: string;
      readonly maxParts?: number;
    }
  | {
      readonly kind: "complete_model";
      readonly requestId: string;
      readonly originalModelTaskId: string;
      readonly partNames?: readonly string[];
    }
  | {
      readonly kind: "smart_low_poly_model";
      readonly requestId: string;
      readonly originalModelTaskId: string;
      readonly faceLimit?: number;
      readonly quad?: boolean;
      readonly maxParts?: number;
    }
  | {
      readonly kind: "rig_model";
      readonly requestId: string;
      readonly originalModelTaskId: string;
      readonly rigType?: "biped" | "quadruped" | "auto";
      readonly outFormat?: "glb" | "fbx" | "vrm";
    }
  | {
      readonly kind: "text_to_motion";
      readonly requestId: string;
      readonly prompt: string;
      readonly segments?: number;
      readonly durationSeconds?: number;
      readonly exportVrma?: boolean;
    }
  | {
      readonly kind: "retarget_model";
      readonly requestId: string;
      readonly riggedModelTaskId: string;
      readonly motionAssetId?: string;
      readonly motionPreset?: string;
      readonly outFormat?: "glb" | "vrm" | "vrma" | "fbx";
    }
  | {
      readonly kind: "texture_upscale";
      readonly requestId: string;
      readonly originalModelTaskId: string;
      readonly targetResolution: "4k" | "8k";
      readonly delight?: boolean;
    }
  | {
      readonly kind: "generate_pbr";
      readonly requestId: string;
      readonly originalModelTaskId: string;
      readonly textureQuality?: "standard" | "detailed";
    }
  | {
      readonly kind: "generate_multiview_images";
      readonly requestId: string;
      readonly imageToken: string;
      readonly viewCount?: 2 | 4;
      readonly prompt?: string;
    }
  | {
      readonly kind: "split_image";
      readonly requestId: string;
      readonly imageToken: string;
      readonly maxObjects?: number;
    }
  | {
      readonly kind: "import_model";
      readonly requestId: string;
      readonly fileToken?: string;
      readonly modelUrl?: string;
      readonly format?: "glb" | "fbx" | "obj" | "usdz" | "stl" | "vrm";
    }
  | {
      readonly kind: "export_model";
      readonly requestId: string;
      readonly originalModelTaskId: string;
      readonly format: "glb" | "fbx" | "obj" | "usdz" | "stl" | "vrm" | "vrma";
      readonly pivotToBottom?: boolean;
      readonly faceLimit?: number;
    };

export interface TripoStudioBuiltTask {
  readonly kind: TripoStudioAdvancedTaskKind;
  readonly mcpToolName: string;
  readonly endpoint: string;
  readonly body: Readonly<Record<string, unknown>>;
  readonly zeroCredit: boolean;
  readonly estimatedCredits: number;
}

export interface TripoStudioCapabilitiesSummary {
  readonly providerId: "tripo-3d";
  readonly studioToolCount: typeof TRIPO_STUDIO_TOOL_COUNT;
  readonly supportsAutoRig: true;
  readonly maxSmartLowPolyParts: typeof TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS;
  readonly zeroCreditTools: readonly TripoStudioAdvancedTaskKind[];
  readonly descriptors: Readonly<
    Record<TripoStudioAdvancedTaskKind, TripoStudioCapabilityDescriptor>
  >;
}

function assertValidTaskId(value: string, fieldName: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!TRIPO_TASK_ID_REGEX.test(trimmed)) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: `Tripo Studio ${fieldName} must be a valid task or asset identifier.`,
    });
  }
  return trimmed;
}

function assertBoundedInt(
  value: number,
  min: number,
  max: number,
  fieldName: string,
): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: `Tripo Studio ${fieldName} must be an integer between ${min} and ${max}.`,
    });
  }
  return value;
}

function assertSafeHttpsUrl(rawUrl: string, fieldName: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: `Tripo Studio ${fieldName} must be a valid URL.`,
    });
  }
  if (parsed.username || parsed.password) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: `Tripo Studio ${fieldName} must not embed credentials.`,
    });
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === "localhost" || host === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(isLocal && parsed.protocol === "http:")) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: `Tripo Studio ${fieldName} must use HTTPS.`,
    });
  }
  return parsed.toString();
}

export function redactTripoSensitiveMessage(message: string, apiKey: string): string {
  let clean = apiKey ? message.split(apiKey).join("[redacted]") : message;
  clean = clean.replace(/https?:\/\/[^\s"'<>]+/giu, "[redacted-url]");
  clean = clean.replace(/\b(?:Bearer\s+[A-Za-z0-9._-]+|(?:tsk|msy|sk)_[A-Za-z0-9_-]{6,})\b/gu, "[redacted]");
  return clean.slice(0, 240);
}

/**
 * Tripo Studio 12대 고급 작업 요청을 Fail-Closed 검증해 OpenAPI/MCP 실행 페이로드로 조립한다.
 */
export function buildTripoStudioTaskPayload(
  request: TripoStudioAdvancedTaskRequest,
): TripoStudioBuiltTask {
  const descriptor = TRIPO_STUDIO_CAPABILITY_DESCRIPTORS[request.kind];
  if (!descriptor) {
    throw new Studio3dGenerationProviderError({
      code: "invalid-request",
      message: `Unsupported Tripo Studio task kind: ${String((request as { kind?: unknown }).kind)}.`,
    });
  }

  let body: Record<string, unknown>;
  switch (request.kind) {
    case "segment_model": {
      const originalId = assertValidTaskId(request.originalModelTaskId, "originalModelTaskId");
      const maxParts =
        request.maxParts !== undefined
          ? assertBoundedInt(request.maxParts, 2, TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS, "maxParts")
          : undefined;
      body = {
        original_model_task_id: originalId,
        ...(maxParts !== undefined ? { max_parts: maxParts } : {}),
      };
      break;
    }
    case "complete_model": {
      const originalId = assertValidTaskId(request.originalModelTaskId, "originalModelTaskId");
      const partNames = request.partNames
        ?.map((item) => item.trim())
        .filter(Boolean)
        .slice(0, TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS);
      body = {
        original_model_task_id: originalId,
        ...(partNames && partNames.length > 0 ? { part_names: partNames } : {}),
      };
      break;
    }
    case "smart_low_poly_model": {
      const originalId = assertValidTaskId(request.originalModelTaskId, "originalModelTaskId");
      const maxParts = assertBoundedInt(
        request.maxParts ?? TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS,
        1,
        TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS,
        "maxParts",
      );
      const faceLimit =
        request.faceLimit !== undefined
          ? assertBoundedInt(request.faceLimit, 48, 50_000, "faceLimit")
          : undefined;
      body = {
        original_model_task_id: originalId,
        max_parts: maxParts,
        quad: Boolean(request.quad ?? true),
        ...(faceLimit !== undefined ? { face_limit: faceLimit } : {}),
      };
      break;
    }
    case "rig_model": {
      const originalId = assertValidTaskId(request.originalModelTaskId, "originalModelTaskId");
      body = {
        original_model_task_id: originalId,
        rig_type: request.rigType ?? "biped",
        out_format: request.outFormat ?? "glb",
      };
      break;
    }
    case "text_to_motion": {
      const prompt = typeof request.prompt === "string" ? request.prompt.trim().slice(0, 1024) : "";
      if (!prompt) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo Studio text_to_motion requires a non-empty prompt.",
        });
      }
      const segments = assertBoundedInt(
        request.segments ?? 1,
        TRIPO_STUDIO_MOTION_SEGMENT_MIN,
        TRIPO_STUDIO_MOTION_SEGMENT_MAX,
        "segments",
      );
      const durationSeconds =
        request.durationSeconds !== undefined
          ? assertBoundedInt(request.durationSeconds, 1, 30, "durationSeconds")
          : undefined;
      body = {
        prompt,
        segments,
        export_vrma: request.exportVrma !== false,
        ...(durationSeconds !== undefined ? { duration_seconds: durationSeconds } : {}),
      };
      break;
    }
    case "retarget_model": {
      const riggedId = assertValidTaskId(request.riggedModelTaskId, "riggedModelTaskId");
      const motionAssetId = request.motionAssetId
        ? assertValidTaskId(request.motionAssetId, "motionAssetId")
        : undefined;
      const motionPreset = request.motionPreset?.trim().slice(0, 128) || undefined;
      if (!motionAssetId && !motionPreset) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo Studio retarget_model requires motionAssetId or motionPreset.",
        });
      }
      body = {
        rigged_model_task_id: riggedId,
        ...(motionAssetId ? { motion_asset_id: motionAssetId } : {}),
        ...(motionPreset ? { motion_preset: motionPreset } : {}),
        out_format: request.outFormat ?? "glb",
      };
      break;
    }
    case "texture_upscale": {
      const originalId = assertValidTaskId(request.originalModelTaskId, "originalModelTaskId");
      if (request.targetResolution !== "4k" && request.targetResolution !== "8k") {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo Studio texture_upscale targetResolution must be '4k' or '8k'.",
        });
      }
      body = {
        original_model_task_id: originalId,
        target_resolution: request.targetResolution,
        ...(request.delight ? { delight: true } : {}),
      };
      break;
    }
    case "generate_pbr": {
      const originalId = assertValidTaskId(request.originalModelTaskId, "originalModelTaskId");
      body = {
        original_model_task_id: originalId,
        texture_quality: request.textureQuality ?? "detailed",
        pbr: true,
      };
      break;
    }
    case "generate_multiview_images": {
      const imageToken = assertValidTaskId(request.imageToken, "imageToken");
      const viewCount = request.viewCount ?? 4;
      if (viewCount !== 2 && viewCount !== 4) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo Studio generate_multiview_images viewCount must be 2 or 4.",
        });
      }
      body = {
        image_token: imageToken,
        view_count: viewCount,
        ...(request.prompt?.trim() ? { prompt: request.prompt.trim().slice(0, 1024) } : {}),
      };
      break;
    }
    case "split_image": {
      const imageToken = assertValidTaskId(request.imageToken, "imageToken");
      const maxObjects =
        request.maxObjects !== undefined
          ? assertBoundedInt(request.maxObjects, 2, 16, "maxObjects")
          : 8;
      body = {
        image_token: imageToken,
        max_objects: maxObjects,
      };
      break;
    }
    case "import_model": {
      const fileToken = request.fileToken ? assertValidTaskId(request.fileToken, "fileToken") : undefined;
      const modelUrl = request.modelUrl ? assertSafeHttpsUrl(request.modelUrl, "modelUrl") : undefined;
      if (!fileToken && !modelUrl) {
        throw new Studio3dGenerationProviderError({
          code: "invalid-request",
          message: "Tripo Studio import_model requires fileToken or modelUrl.",
        });
      }
      body = {
        ...(fileToken ? { file_token: fileToken } : {}),
        ...(modelUrl ? { model_url: modelUrl } : {}),
        format: request.format ?? "glb",
      };
      break;
    }
    case "export_model": {
      const originalId = assertValidTaskId(request.originalModelTaskId, "originalModelTaskId");
      const faceLimit =
        request.faceLimit !== undefined
          ? assertBoundedInt(request.faceLimit, 48, 2_000_000, "faceLimit")
          : undefined;
      body = {
        original_model_task_id: originalId,
        format: request.format,
        pivot_to_bottom: request.pivotToBottom !== false,
        ...(faceLimit !== undefined ? { face_limit: faceLimit } : {}),
      };
      break;
    }
  }

  return Object.freeze({
    kind: request.kind,
    mcpToolName: descriptor.mcpToolName,
    endpoint: descriptor.openapiEndpoint,
    body: Object.freeze(body),
    zeroCredit: descriptor.zeroCredit,
    estimatedCredits: descriptor.estimatedCredits,
  });
}
