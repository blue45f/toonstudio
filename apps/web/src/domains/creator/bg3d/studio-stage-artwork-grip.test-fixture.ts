import { liftStudioImageTo3dGlb } from "../lift3d/studio-lift3d-pipeline";
import { createStudioArtworkPropFile } from "../lift3d/studio-lift3d-prop-file";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioGeneric3dClassification } from "../workspace/generic-3d-workflow-metadata";
import { prepareVerifiedBg3dModelRecord } from "./bg3d-model-library";
import { deriveStudioBg3dGlbValidationPolicy, resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { studioBg3dPlacementIngress } from "./studio-bg3d-import-placement";
import { planStudioBg3dImportBindings, resolveStudioBg3dImportDimensions } from "./studio-bg3d-import-source-binding";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import {
  admitAndCacheStudioBg3dModel, disposeStudioBg3dModelCache, type StudioBg3dModelRootCacheEntry,
} from "./studio-bg3d-model-runtime-admission";
import { createDefaultStudioBg3dSceneDocument, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";

/** 원화 판독·입체화부터 실제 입장 검증까지 거친 임시 소품. 호출하는 테스트가 검증 워커를 준비한다. */
export async function createStageArtworkGripFixture(depthScale = 0.09) {
  const width = 64, height = 112;
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 6; y < 106; y++) {
    for (let x = 5; x < 59; x++) pixels.set([219, 137, 78, 255], (y * width + x) * 4);
  }
  const result = liftStudioImageTo3dGlb({ width, height, pixels }, {
    subject: "prop", maskMode: "alpha", keepLargestPart: false, resolution: 112,
    targetHeight: 0.14, depthScale, frontRatio: 0.5,
  }, { name: "작가의 소품" });
  if (!result.ok) throw new Error(result.detail);
  const rights = { status: "owned", commercialUse: false } as const;
  const file = createStudioArtworkPropFile(result.value.glb, rights);
  const placement = { source: "studio-generated", classification: "prop" } as const;
  const document = createDefaultStudioBg3dSceneDocument();
  const quality = resolveStudioBg3dDeviceQuality({
    document, mode: "edit", preference: "desktop",
    signals: { cssWidth: 1440, cssHeight: 900, devicePixelRatio: 1, pointer: "fine", saveData: false, deviceMemoryGb: 8, hardwareConcurrency: 8 },
  });
  const policy = deriveStudioBg3dGlbValidationPolicy(document, quality);
  const record = await prepareVerifiedBg3dModelRecord({
    file, rights, ingress: studioBg3dPlacementIngress(placement, file, rights),
  }, policy);
  const cache = new Map<string, StudioBg3dModelRootCacheEntry>();
  const host = {
    modelRootCacheRef: { current: cache }, materialBackend: "webgl" as const,
    attachmentByStorageModelIdRef: { current: new Map<string, StudioBg3dModelAttachment>() },
    storageModelIdByAttachmentIdRef: { current: new Map<string, string>() },
    genericModelClassifications: new Map<string, StudioGeneric3dClassification>([[record.id, "prop"]]),
  };
  const plan = await planStudioBg3dImportBindings({
    ctx: host, records: [record], formats: ["glb"], placements: [placement], sessionPolicy: policy, assertCurrent: () => undefined,
  });
  const binding = plan.bindings[0];
  if (!binding) throw new Error("원화 소품의 장면 연결을 만들지 못했습니다.");
  const entry = await admitAndCacheStudioBg3dModel({
    record, document, quality, cumulativeUsedBytes: 0, renderer: null, materialBackend: host.materialBackend,
    cache, pending: new Map(), isActive: () => true,
  });
  const { attachment, scale } = resolveStudioBg3dImportDimensions(binding, entry, plan.nextAttachmentByStorageId);
  plan.assertBindingsCurrent();
  host.attachmentByStorageModelIdRef.current = plan.nextAttachmentByStorageId;
  host.storageModelIdByAttachmentIdRef.current = plan.nextStorageIdByAttachment;
  const model = createBgCustomModelInstance(record.id, 0, scale);
  const key = studioBg3dModelCacheKey(record.id, host.materialBackend);
  return { host, model, attachment, entry, key, record, dispose: () => disposeStudioBg3dModelCache(cache) };
}
