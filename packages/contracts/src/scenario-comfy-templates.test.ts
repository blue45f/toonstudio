import { describe, expect, it } from "vitest";

import {
  COMFY_WORKFLOW_TEMPLATES,
  buildComfyTemplateNodeGraph,
  exportComfyUiContiWorkflowJson,
  findMissingNodesForWorkflowGraph,
  inspectComfyInputRasterBytes,
  inspectComfyObjectInfoForTemplates,
  normalizeComfyUploadFileName,
  parseComfyUploadResponsePayload,
  parseScenarioToNodeGraph,
} from "./scenario-node-pipeline";

const SCRIPT = `S#1. 중앙역 승강장 (밤)
주은이 열차 안내판을 올려다본다.
주은: "선화 구도와 캐릭터 얼굴을 모두 고정해서 렌더링하자."

S#2. 객실 내부 (노을)
도윤: "콘티가 나오면 바로 WanVideo I2V 샷으로 넘기자."`;

describe("scenario-comfy-templates (ControlNet Lineart, IPAdapter FaceID, Hybrid & WanVideo I2V)", () => {
  it("compiles valid node graphs for all 5 ComfyUI workflow templates and blocks path-traversal asset names", () => {
    const graph = parseScenarioToNodeGraph({
      title: "커스텀 노드 파이프라인",
      rawScenarioText: SCRIPT,
    });

    // 1. Default sdxl-base backward compatibility
    const baseJson = JSON.parse(exportComfyUiContiWorkflowJson(graph, "scene-1-cut-1")) as {
      templateId: string;
      workflow: Record<string, { class_type: string; inputs: Record<string, unknown> }>;
    };
    expect(baseJson.templateId).toBe("sdxl-base");
    expect(baseJson.workflow["1"]?.class_type).toBe("CheckpointLoaderSimple");
    expect(baseJson.workflow["13"]?.class_type).toBe("KSampler");

    // 2. ControlNet Lineart
    const cn = buildComfyTemplateNodeGraph(graph, "scene-1-cut-1", {
      templateId: "controlnet-lineart",
      controlNetName: "control_v11p_sd15_lineart.safetensors",
      guideImageName: "scene1_rough_sketch.png",
      controlStrength: 0.9,
    });
    expect(cn.workflow["5"]?.class_type).toBe("ControlNetLoader");
    expect(cn.workflow["7"]?.class_type).toBe("LineArtPreprocessor");
    expect(cn.workflow["16"]?.class_type).toBe("ControlNetApplyAdvanced");
    expect(cn.workflow["16"]?.inputs.strength).toBe(0.9);
    expect(cn.workflow["13"]?.inputs.positive).toEqual(["16", 0]);

    // 3. IPAdapter FaceID
    const ipa = buildComfyTemplateNodeGraph(graph, "scene-1-cut-1", {
      templateId: "ipadapter-faceid",
      faceReferenceImageName: "jueun_front_sheet.png",
      faceWeight: 0.88,
    });
    expect(ipa.workflow["2"]?.class_type).toBe("IPAdapterUnifiedLoaderFaceID");
    expect(ipa.workflow["4"]?.class_type).toBe("IPAdapterFaceID");
    expect(ipa.workflow["4"]?.inputs.weight).toBe(0.88);
    expect(ipa.workflow["13"]?.inputs.model).toEqual(["4", 0]);

    // 4. Hybrid ControlNet Lineart + IPAdapter FaceID
    const hybrid = buildComfyTemplateNodeGraph(graph, "scene-1-cut-1", {
      templateId: "controlnet-ipadapter-hybrid",
      guideImageName: "pose_sketch.png",
      faceReferenceImageName: "jueun_face.png",
    });
    expect(hybrid.workflow["13"]?.inputs.model).toEqual(["4", 0]);
    expect(hybrid.workflow["13"]?.inputs.positive).toEqual(["16", 0]);

    // 5. WanVideo I2V Director Shot
    const wan = buildComfyTemplateNodeGraph(graph, "scene-1-cut-1", {
      templateId: "wanvideo-i2v",
      wanUnetName: "wan2.2_ti2v_5B_fp16.safetensors",
      guideImageName: "cut1_approved.png",
    });
    expect(wan.stage).toBe("director-i2v");
    expect(wan.workflow["1"]?.class_type).toBe("UNETLoader");
    expect(wan.workflow["7"]?.class_type).toBe("Wan22ImageToVideoLatent");
    expect(wan.workflow["11"]?.class_type).toBe("SaveWEBM");

    // Security: path traversal in asset filenames must throw
    expect(() =>
      buildComfyTemplateNodeGraph(graph, "scene-1-cut-1", {
        templateId: "controlnet-lineart",
        guideImageName: "../secrets.png",
      }),
    ).toThrow();
  });

  it("inspects ComfyUI /object_info to report ready vs. missing custom nodes and installed models", () => {
    const partialObjectInfo = {
      CheckpointLoaderSimple: {
        input: { required: { ckpt_name: [["webtoon_xl.safetensors"]] } },
      },
      CLIPTextEncode: {},
      EmptyLatentImage: {},
      KSampler: {},
      VAEDecode: {},
      SaveImage: {},
      LoadImage: {
        input: { required: { image: [["guide_01.png", "face_01.png"]] } },
      },
      ControlNetLoader: {
        input: { required: { control_net_name: [["cn_lineart_xl.safetensors"]] } },
      },
      LineArtPreprocessor: {},
      ControlNetApplyAdvanced: {},
    };

    const inspection = inspectComfyObjectInfoForTemplates(partialObjectInfo);
    expect(inspection.checkpoints).toEqual(["webtoon_xl.safetensors"]);
    expect(inspection.controlNets).toEqual(["cn_lineart_xl.safetensors"]);
    expect(inspection.inputImages).toEqual(["guide_01.png", "face_01.png"]);

    expect(inspection.templates["sdxl-base"].ready).toBe(true);
    expect(inspection.templates["controlnet-lineart"].ready).toBe(true);
    expect(inspection.templates["ipadapter-faceid"].ready).toBe(false);
    expect(inspection.templates["ipadapter-faceid"].missingNodes).toEqual([
      "IPAdapterUnifiedLoaderFaceID",
      "IPAdapterFaceID",
    ]);
    expect(inspection.templates["wanvideo-i2v"].ready).toBe(false);
    expect(inspection.templates["wanvideo-i2v"].missingNodes).toContain(
      "Wan22ImageToVideoLatent",
    );

    const graph = parseScenarioToNodeGraph({ title: "노드 점검", rawScenarioText: SCRIPT });
    const ipaWorkflow = buildComfyTemplateNodeGraph(graph, "scene-1-cut-1", {
      templateId: "ipadapter-faceid",
    }).workflow;
    expect(findMissingNodesForWorkflowGraph(ipaWorkflow, partialObjectInfo)).toEqual([
      "IPAdapterUnifiedLoaderFaceID",
      "IPAdapterFaceID",
    ]);
    expect(Object.keys(COMFY_WORKFLOW_TEMPLATES)).toHaveLength(5);
  });

  it("sanitizes ComfyUI /upload/image filenames, validates raster headers, and blocks subfolder traversal", () => {
    expect(
      normalizeComfyUploadFileName("../주은 스케치 (최종).png", "image/png", "a1b2c3d4"),
    ).toBe("studio_input_a1b2c3d4.png");
    expect(
      normalizeComfyUploadFileName("jueun_turnaround 정면.webp", "image/webp", "99ff0011"),
    ).toBe("jueun_turnaround_99ff0011.webp");
    expect(
      normalizeComfyUploadFileName("--hero___pose--.tar.png", "image/png", "12ab34cd"),
    ).toBe("hero_pose--_tar_12ab34cd.png");

    const dashFloodStart = globalThis.performance.now();
    const normalizedFlood = normalizeComfyUploadFileName(
      `a${"-".repeat(60_000)}!`,
      "image/jpeg",
      "cafe1234",
    );
    expect(globalThis.performance.now() - dashFloodStart).toBeLessThan(250);
    expect(normalizedFlood).toBe("a_cafe1234.jpg");

    expect(() =>
      inspectComfyInputRasterBytes(new TextEncoder().encode("<svg></svg>")),
    ).toThrow();

    expect(
      parseComfyUploadResponsePayload({ name: "jueun_turnaround_99ff0011.png", subfolder: "", type: "input" }),
    ).toBe("jueun_turnaround_99ff0011.png");
    expect(() =>
      parseComfyUploadResponsePayload({ name: "../escape.png", subfolder: "" }),
    ).toThrow();
    expect(() =>
      parseComfyUploadResponsePayload({ name: "valid.png", subfolder: "nested" }),
    ).toThrow();
    expect(() =>
      parseComfyUploadResponsePayload({ name: "sketch (1).png", subfolder: "" }),
    ).toThrow();
  });
});
