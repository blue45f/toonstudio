import { z } from "zod";

import {
  inspectStrictJpegDimensions,
  inspectStrictStaticWebpDimensions,
} from "./strict-raster-image-inspector";
import { inspectStudioPngStructure } from "./studio-png-structure";

import type { ScenarioNodeGraphDocument } from "./scenario-node-types";

/**
 * 시나리오 노드 파이프라인용 고정·감사 가능 ComfyUI 커스텀 노드 워크플로 템플릿 카탈로그.
 *
 * 지원 템플릿:
 * - `sdxl-base`: 내장 기본 노드 기반 표준 SDXL 콘티 생성
 * - `controlnet-lineart`: 스케치·선화 구도 고정 (`LineArtPreprocessor` + `ControlNetApplyAdvanced`)
 * - `ipadapter-faceid`: 장기 연재 캐릭터 얼굴·인상 고정 (`IPAdapterUnifiedLoaderFaceID` + `IPAdapterFaceID`)
 * - `controlnet-ipadapter-hybrid`: 선화 구도 + 캐릭터 얼굴 동시 고정 복합 파이프라인
 * - `wanvideo-i2v`: 디렉터 샷 콘티→모션 WebM 영상 변환 (`Wan22ImageToVideoLatent` + `SaveWEBM`)
 */

export const COMFY_WORKFLOW_TEMPLATE_IDS = [
  "sdxl-base",
  "controlnet-lineart",
  "ipadapter-faceid",
  "controlnet-ipadapter-hybrid",
  "wanvideo-i2v",
] as const;

export type ComfyWorkflowTemplateId = (typeof COMFY_WORKFLOW_TEMPLATE_IDS)[number];

export const comfyWorkflowTemplateIdSchema = z.enum(COMFY_WORKFLOW_TEMPLATE_IDS);

const SAFE_COMFY_ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,198}$/u;

export const comfySafeAssetNameSchema = z
  .string()
  .trim()
  .regex(SAFE_COMFY_ASSET_NAME, {
    message: "모델·입력 이미지 파일명에는 경로 구분자(/, \\, ..)나 특수문자를 넣을 수 없어요.",
  })
  .refine((val) => !val.includes(".."), {
    message: "상위 경로(..) 참조는 허용되지 않아요.",
  });

export interface ComfyWorkflowTemplateSpec {
  readonly id: ComfyWorkflowTemplateId;
  readonly stage: "conti-t2i" | "director-i2v";
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly requiredNodeClasses: readonly string[];
}

export const COMFY_WORKFLOW_TEMPLATES: Readonly<
  Record<ComfyWorkflowTemplateId, ComfyWorkflowTemplateSpec>
> = Object.freeze({
  "sdxl-base": {
    id: "sdxl-base",
    stage: "conti-t2i",
    labelKo: "표준 SDXL 콘티 (내장 기본 노드)",
    summaryKo: "외부 커스텀 노드 없이 시드 고정만으로 콘티 이미지를 생성해요.",
    requiredNodeClasses: [
      "CheckpointLoaderSimple",
      "CLIPTextEncode",
      "EmptyLatentImage",
      "KSampler",
      "VAEDecode",
      "SaveImage",
    ],
  },
  "controlnet-lineart": {
    id: "controlnet-lineart",
    stage: "conti-t2i",
    labelKo: "ControlNet Lineart (스케치·선화 구도 고정)",
    summaryKo: "러프 스케치나 3D 가이드의 선화 구도를 유지한 채 콘티를 완성해요.",
    requiredNodeClasses: [
      "CheckpointLoaderSimple",
      "LoadImage",
      "LineArtPreprocessor",
      "ControlNetLoader",
      "ControlNetApplyAdvanced",
      "CLIPTextEncode",
      "EmptyLatentImage",
      "KSampler",
      "VAEDecode",
      "SaveImage",
    ],
  },
  "ipadapter-faceid": {
    id: "ipadapter-faceid",
    stage: "conti-t2i",
    labelKo: "IPAdapter FaceID (장기 연재 캐릭터 얼굴 고정)",
    summaryKo: "캐릭터 기준 시트 이미지를 참조해 회차 간 얼굴과 눈매 흔들림을 억제해요.",
    requiredNodeClasses: [
      "CheckpointLoaderSimple",
      "IPAdapterUnifiedLoaderFaceID",
      "LoadImage",
      "IPAdapterFaceID",
      "CLIPTextEncode",
      "EmptyLatentImage",
      "KSampler",
      "VAEDecode",
      "SaveImage",
    ],
  },
  "controlnet-ipadapter-hybrid": {
    id: "controlnet-ipadapter-hybrid",
    stage: "conti-t2i",
    labelKo: "ControlNet Lineart + IPAdapter FaceID (선화·얼굴 복합 고정)",
    summaryKo: "스케치 구도 제어와 캐릭터 얼굴 고정을 한 그래프에서 동시에 적용해요.",
    requiredNodeClasses: [
      "CheckpointLoaderSimple",
      "IPAdapterUnifiedLoaderFaceID",
      "IPAdapterFaceID",
      "LoadImage",
      "LineArtPreprocessor",
      "ControlNetLoader",
      "ControlNetApplyAdvanced",
      "CLIPTextEncode",
      "EmptyLatentImage",
      "KSampler",
      "VAEDecode",
      "SaveImage",
    ],
  },
  "wanvideo-i2v": {
    id: "wanvideo-i2v",
    stage: "director-i2v",
    labelKo: "WanVideo I2V (디렉터 샷 콘티 → WebM 영상)",
    summaryKo: "콘티 시작 이미지와 디렉터 샷 프롬프트로 24fps VP9 WebM 모션 클립을 생성해요.",
    requiredNodeClasses: [
      "UNETLoader",
      "CLIPLoader",
      "VAELoader",
      "LoadImage",
      "CLIPTextEncode",
      "Wan22ImageToVideoLatent",
      "ModelSamplingSD3",
      "KSampler",
      "VAEDecode",
      "SaveWEBM",
    ],
  },
});

export interface ComfyTemplateBuildOptions {
  readonly templateId?: ComfyWorkflowTemplateId;
  readonly checkpointName?: string;
  readonly controlNetName?: string;
  readonly guideImageName?: string;
  readonly faceReferenceImageName?: string;
  readonly wanUnetName?: string;
  readonly wanClipName?: string;
  readonly wanVaeName?: string;
  readonly controlStrength?: number;
  readonly faceWeight?: number;
}

export interface ComfyTemplateReadinessEntry {
  readonly templateId: ComfyWorkflowTemplateId;
  readonly ready: boolean;
  readonly missingNodes: readonly string[];
}

export interface ComfyObjectInfoInspection {
  readonly checkpoints: readonly string[];
  readonly controlNets: readonly string[];
  readonly wanUnets: readonly string[];
  readonly inputImages: readonly string[];
  readonly templates: Readonly<Record<ComfyWorkflowTemplateId, ComfyTemplateReadinessEntry>>;
}

export type ComfyRawNodeGraph = Record<
  string,
  { readonly class_type: string; readonly inputs: Record<string, unknown> }
>;

const DEFAULT_SDXL_CKPT = "toonstudio_webtoon_xl_base.safetensors";
const DEFAULT_CONTROLNET_LINEART = "control_lora_rank128_v11p_sd15_lineart_fp16.safetensors";
const DEFAULT_GUIDE_IMAGE = "conti_sketch_guide.png";
const DEFAULT_FACE_IMAGE = "character_turnaround_front.png";
const DEFAULT_WAN_UNET = "wan2.2_ti2v_5B_fp16.safetensors";
const DEFAULT_WAN_CLIP = "umt5_xxl_fp8_e4m3fn_scaled.safetensors";
const DEFAULT_WAN_VAE = "wan2.2_vae.safetensors";

function safeAsset(candidate: string | undefined, fallback: string): string {
  const trimmed = candidate?.trim();
  if (!trimmed) return fallback;
  return comfySafeAssetNameSchema.parse(trimmed);
}

function clampUnit(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Number(Math.min(1, Math.max(0.05, value)).toFixed(2));
}

function durationToWanFrames(durationSec: number): 49 | 81 | 121 {
  if (durationSec <= 2.5) return 49;
  if (durationSec <= 4.2) return 81;
  return 121;
}

export function buildComfyTemplateNodeGraph(
  graph: ScenarioNodeGraphDocument,
  cutId?: string,
  options: ComfyTemplateBuildOptions = {},
): {
  readonly templateId: ComfyWorkflowTemplateId;
  readonly stage: "conti-t2i" | "director-i2v";
  readonly workflow: ComfyRawNodeGraph;
} {
  const templateId: ComfyWorkflowTemplateId = options.templateId ?? "sdxl-base";
  const spec = COMFY_WORKFLOW_TEMPLATES[templateId];

  const allCuts = graph.scenes.flatMap((scene) =>
    scene.cuts.map((cut) => ({ scene, cut })),
  );
  const selected =
    cutId !== undefined ? allCuts.filter((item) => item.cut.id === cutId) : allCuts;
  if (cutId !== undefined && selected.length !== 1) {
    throw new Error("내보낼 콘티 컷을 찾을 수 없어요.");
  }
  if (selected.length === 0) {
    throw new Error("내보낼 콘티 컷이 없어요.");
  }

  if (
    spec.stage === "conti-t2i" &&
    selected.some(({ cut }) => cut.comfyWorkflowTarget !== "comfyui-sdxl-controlnet")
  ) {
    throw new Error("관리형 T2I 계획은 ComfyUI 워크플로로 제출할 수 없어요.");
  }

  if (templateId === "wanvideo-i2v") {
    const first = selected[0]!;
    const shot =
      first.scene.shots.find((s) => s.cutId === first.cut.id) ?? first.scene.shots[0];
    if (!shot) {
      throw new Error("영상 워크플로를 생성할 디렉터 샷이 없어요.");
    }
    const activeTake = shot.retakes[shot.activeRetakeIndex] ?? shot.retakes[0];
    if (!activeTake) {
      throw new Error("디렉터 샷에 활성 테이크가 없어요.");
    }
    const unetName = safeAsset(options.wanUnetName, DEFAULT_WAN_UNET);
    const clipName = safeAsset(options.wanClipName, DEFAULT_WAN_CLIP);
    const vaeName = safeAsset(options.wanVaeName, DEFAULT_WAN_VAE);
    const startImage = safeAsset(options.guideImageName, DEFAULT_GUIDE_IMAGE);
    const frames = durationToWanFrames(activeTake.durationSec);

    const workflow: ComfyRawNodeGraph = {
      "1": { class_type: "UNETLoader", inputs: { unet_name: unetName, weight_dtype: "default" } },
      "2": { class_type: "CLIPLoader", inputs: { clip_name: clipName, type: "wan", device: "default" } },
      "3": { class_type: "VAELoader", inputs: { vae_name: vaeName } },
      "4": { class_type: "LoadImage", inputs: { image: startImage } },
      "5": {
        class_type: "CLIPTextEncode",
        inputs: {
          clip: ["2", 0],
          text: `${activeTake.videoPrompt}. 캐릭터 얼굴·의상·선화 일관성 유지, 자연스러운 모션 웹툰 카메라 연출.`,
        },
      },
      "6": {
        class_type: "CLIPTextEncode",
        inputs: {
          clip: ["2", 0],
          text: "캐릭터 얼굴 변형, 깜빡임, 워터마크, 자막 깨짐, 흐릿한 윤곽선",
        },
      },
      "7": {
        class_type: "Wan22ImageToVideoLatent",
        inputs: {
          vae: ["3", 0],
          start_image: ["4", 0],
          width: 832,
          height: 480,
          length: frames,
          batch_size: 1,
        },
      },
      "8": { class_type: "ModelSamplingSD3", inputs: { model: ["1", 0], shift: 8 } },
      "9": {
        class_type: "KSampler",
        inputs: {
          model: ["8", 0],
          positive: ["5", 0],
          negative: ["6", 0],
          latent_image: ["7", 0],
          seed: activeTake.seed,
          steps: 20,
          cfg: 5.0,
          sampler_name: "uni_pc",
          scheduler: "simple",
          denoise: 1.0,
        },
      },
      "10": { class_type: "VAEDecode", inputs: { samples: ["9", 0], vae: ["3", 0] } },
      "11": {
        class_type: "SaveWEBM",
        inputs: {
          images: ["10", 0],
          filename_prefix: `${graph.projectId}_${shot.id}_r${activeTake.versionIndex}`,
          codec: "vp9",
          fps: 24,
          crf: 20,
        },
      },
    };
    return { templateId, stage: spec.stage, workflow };
  }

  const ckptName = safeAsset(options.checkpointName, DEFAULT_SDXL_CKPT);
  const controlNetName = safeAsset(options.controlNetName, DEFAULT_CONTROLNET_LINEART);
  const guideImage = safeAsset(options.guideImageName, DEFAULT_GUIDE_IMAGE);
  const faceImage = safeAsset(options.faceReferenceImageName, DEFAULT_FACE_IMAGE);
  const controlStrength = clampUnit(options.controlStrength, 0.85);
  const faceWeight = clampUnit(options.faceWeight, 0.85);

  const usesControlNet =
    templateId === "controlnet-lineart" || templateId === "controlnet-ipadapter-hybrid";
  const usesIpAdapter =
    templateId === "ipadapter-faceid" || templateId === "controlnet-ipadapter-hybrid";

  const nodes: ComfyRawNodeGraph = {
    "1": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: ckptName },
    },
  };

  let activeModelRef: readonly [string, number] = ["1", 0];
  if (usesIpAdapter) {
    nodes["2"] = {
      class_type: "IPAdapterUnifiedLoaderFaceID",
      inputs: {
        model: ["1", 0],
        preset: "FACEID PLUS V2",
        lora_strength: 0.65,
        provider: "CUDA",
      },
    };
    nodes["3"] = {
      class_type: "LoadImage",
      inputs: { image: faceImage },
    };
    nodes["4"] = {
      class_type: "IPAdapterFaceID",
      inputs: {
        model: ["2", 0],
        ipadapter: ["2", 1],
        image: ["3", 0],
        weight: faceWeight,
        weight_faceidv2: 1.0,
        weight_type: "linear",
        combine_embeds: "concat",
        start_at: 0.0,
        end_at: 1.0,
        embeds_scaling: "V only",
      },
    };
    activeModelRef = ["4", 0];
  }

  if (usesControlNet) {
    nodes["5"] = {
      class_type: "ControlNetLoader",
      inputs: { control_net_name: controlNetName },
    };
    nodes["6"] = {
      class_type: "LoadImage",
      inputs: { image: guideImage },
    };
    nodes["7"] = {
      class_type: "LineArtPreprocessor",
      inputs: { image: ["6", 0], coarse: "disable", resolution: 1024 },
    };
  }

  selected.forEach(({ scene, cut }, idx) => {
    const baseId = idx * 10 + 10;
    const primaryChar =
      graph.characters.find((c) => scene.characterIds.includes(c.id)) ??
      graph.characters[0];
    const seed = primaryChar?.consistencySeed ?? 424242;

    nodes[String(baseId)] = {
      class_type: "CLIPTextEncode",
      inputs: { text: cut.t2iPrompt, clip: ["1", 1] },
    };
    nodes[String(baseId + 1)] = {
      class_type: "CLIPTextEncode",
      inputs: {
        text: "흐릿한 선화, 캐릭터 얼굴 변형, 일관성 깨짐, 워터마크",
        clip: ["1", 1],
      },
    };
    nodes[String(baseId + 2)] = {
      class_type: "EmptyLatentImage",
      inputs: { width: 1024, height: 1024, batch_size: 1 },
    };

    let positiveRef: readonly [string, number] = [String(baseId), 0];
    let negativeRef: readonly [string, number] = [String(baseId + 1), 0];

    if (usesControlNet) {
      const cnApplyId = String(baseId + 6);
      nodes[cnApplyId] = {
        class_type: "ControlNetApplyAdvanced",
        inputs: {
          positive: [String(baseId), 0],
          negative: [String(baseId + 1), 0],
          control_net: ["5", 0],
          image: ["7", 0],
          vae: ["1", 2],
          strength: controlStrength,
          start_percent: 0.0,
          end_percent: 0.88,
        },
      };
      positiveRef = [cnApplyId, 0];
      negativeRef = [cnApplyId, 1];
    }

    nodes[String(baseId + 3)] = {
      class_type: "KSampler",
      inputs: {
        seed,
        steps: 28,
        cfg: 7.0,
        sampler_name: "euler_ancestral",
        scheduler: "normal",
        denoise: 1.0,
        model: [...activeModelRef],
        positive: [...positiveRef],
        negative: [...negativeRef],
        latent_image: [String(baseId + 2), 0],
      },
    };
    nodes[String(baseId + 4)] = {
      class_type: "VAEDecode",
      inputs: { samples: [String(baseId + 3), 0], vae: ["1", 2] },
    };
    nodes[String(baseId + 5)] = {
      class_type: "SaveImage",
      inputs: {
        filename_prefix: `${graph.projectId}_${cut.id}`,
        images: [String(baseId + 4), 0],
      },
    };
  });

  return { templateId, stage: spec.stage, workflow: nodes };
}

function asObj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function extractDropdownOptions(
  objectInfo: Record<string, unknown>,
  nodeClass: string,
  fieldName: string,
  maxItems = 30,
): readonly string[] {
  const node = asObj(objectInfo[nodeClass]);
  const input = asObj(node.input);
  const req = asObj(input.required);
  const spec = req[fieldName];
  const list = Array.isArray(spec) ? spec[0] : null;
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (item): item is string =>
        typeof item === "string" && item.length > 0 && item.length <= 200,
    )
    .slice(0, maxItems);
}

export function inspectComfyObjectInfoForTemplates(
  objectInfo: unknown,
): ComfyObjectInfoInspection {
  const info = asObj(objectInfo);
  const checkpoints = extractDropdownOptions(info, "CheckpointLoaderSimple", "ckpt_name");
  const controlNets = extractDropdownOptions(info, "ControlNetLoader", "control_net_name");
  const wanUnets = extractDropdownOptions(info, "UNETLoader", "unet_name");
  const inputImages = extractDropdownOptions(info, "LoadImage", "image");

  const entries = {} as Record<ComfyWorkflowTemplateId, ComfyTemplateReadinessEntry>;
  for (const id of COMFY_WORKFLOW_TEMPLATE_IDS) {
    const spec = COMFY_WORKFLOW_TEMPLATES[id];
    const missingNodes = spec.requiredNodeClasses.filter(
      (className) => !(className in info) || typeof info[className] !== "object" || info[className] === null,
    );
    entries[id] = {
      templateId: id,
      ready: missingNodes.length === 0,
      missingNodes,
    };
  }

  return {
    checkpoints,
    controlNets,
    wanUnets,
    inputImages,
    templates: entries,
  };
}

export function findMissingNodesForWorkflowGraph(
  workflowGraph: Record<string, unknown>,
  objectInfo: unknown,
): readonly string[] {
  const info = asObj(objectInfo);
  const missing = new Set<string>();
  for (const rawNode of Object.values(workflowGraph)) {
    const node = asObj(rawNode);
    const classType = node.class_type;
    if (typeof classType !== "string" || !classType) {
      missing.add("unknown_class_type");
      continue;
    }
    if (!(classType in info) || typeof info[classType] !== "object" || info[classType] === null) {
      missing.add(classType);
    }
  }
  return [...missing];
}

export type ComfyInputRasterMime = "image/png" | "image/jpeg" | "image/webp";

export const MAX_COMFY_UPLOAD_IMAGE_BYTES = 16_000_000;

export function detectComfyInputRasterMime(
  bytes: Uint8Array,
): ComfyInputRasterMime | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function inspectComfyInputRasterBytes(bytes: Uint8Array): {
  readonly mime: ComfyInputRasterMime;
  readonly width: number;
  readonly height: number;
} {
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_COMFY_UPLOAD_IMAGE_BYTES) {
    throw new Error("업로드 이미지는 16MB 이하의 파일만 허용돼요.");
  }
  const mime = detectComfyInputRasterMime(bytes);
  if (!mime) {
    throw new Error("PNG·JPEG·WebP 래스터 이미지만 ComfyUI 입력으로 업로드할 수 있어요.");
  }
  let size: { readonly width: number; readonly height: number };
  if (mime === "image/png") {
    if (bytes.length < 24) throw new Error("PNG 파일 헤더가 손상되었어요.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    size = {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
    };
    if (
      !Number.isInteger(size.width) ||
      !Number.isInteger(size.height) ||
      size.width < 1 ||
      size.height < 1 ||
      size.width > 16_384 ||
      size.height > 16_384 ||
      size.width * size.height > 16_777_216
    ) {
      throw new Error("업로드 이미지 해상도가 허용 범위(최대 16,384px · 16MP)를 넘었어요.");
    }
    inspectStudioPngStructure(bytes, size.width, size.height);
  } else if (mime === "image/jpeg") {
    size = inspectStrictJpegDimensions(bytes);
  } else {
    size = inspectStrictStaticWebpDimensions(bytes);
  }
  if (
    !Number.isInteger(size.width) ||
    !Number.isInteger(size.height) ||
    size.width < 1 ||
    size.height < 1 ||
    size.width > 16_384 ||
    size.height > 16_384 ||
    size.width * size.height > 16_777_216
  ) {
    throw new Error("업로드 이미지 해상도가 허용 범위(최대 16,384px · 16MP)를 넘었어요.");
  }
  return { mime, width: size.width, height: size.height };
}

function stripShortAsciiExtension(leaf: string): string {
  const dotIndex = leaf.lastIndexOf(".");
  if (dotIndex < 0) return leaf;
  const ext = leaf.slice(dotIndex + 1);
  return /^[A-Za-z0-9]{1,8}$/u.test(ext) ? leaf.slice(0, dotIndex) : leaf;
}

function sanitizeAsciiFileStem(withoutExt: string): string {
  let collapsed = "";
  let prevUnderscore = false;
  for (let i = 0; i < withoutExt.length; i += 1) {
    const code = withoutExt.charCodeAt(i);
    const isAlphaNumOrHyphen =
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      code === 0x2d;
    if (isAlphaNumOrHyphen) {
      collapsed += withoutExt[i]!;
      prevUnderscore = false;
    } else if (!prevUnderscore) {
      collapsed += "_";
      prevUnderscore = true;
    }
  }
  let start = 0;
  let end = collapsed.length;
  while (start < end && (collapsed[start] === "_" || collapsed[start] === "-")) {
    start += 1;
  }
  while (end > start && (collapsed[end - 1] === "_" || collapsed[end - 1] === "-")) {
    end -= 1;
  }
  return collapsed.slice(start, end).slice(0, 72);
}

export function normalizeComfyUploadFileName(
  rawName: string,
  mime: ComfyInputRasterMime,
  uniqueTag?: string,
): string {
  const lastSlash = Math.max(rawName.lastIndexOf("/"), rawName.lastIndexOf("\\"));
  const leaf = lastSlash >= 0 ? rawName.slice(lastSlash + 1) : rawName;
  const withoutExt = stripShortAsciiExtension(leaf);
  const asciiStem = sanitizeAsciiFileStem(withoutExt);
  const stem = asciiStem && /^[A-Za-z0-9]/u.test(asciiStem) ? asciiStem : "studio_input";
  const rawTag = (uniqueTag ?? "").replace(/[^A-Za-z0-9]/gu, "").slice(0, 16);
  const ext = mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : "webp";
  const candidate = rawTag ? `${stem}_${rawTag}.${ext}` : `${stem}.${ext}`;
  return comfySafeAssetNameSchema.parse(candidate);
}

export function parseComfyUploadResponsePayload(payload: unknown): string {
  const obj = asObj(payload);
  if (typeof obj.subfolder === "string" && obj.subfolder.trim() !== "") {
    throw new Error("ComfyUI 하위 폴더(subfolder) 경로 응답은 보안상 허용되지 않아요.");
  }
  if (typeof obj.name !== "string" || !obj.name.trim()) {
    throw new Error("ComfyUI 업로드 응답에서 저장된 파일명(name)을 확인하지 못했어요.");
  }
  const parsed = comfySafeAssetNameSchema.safeParse(obj.name.trim());
  if (!parsed.success) {
    throw new Error("ComfyUI 서버가 안전하지 않은 입력 파일명을 반환했어요.");
  }
  return parsed.data;
}
