import type { StudioLift3dEncodedGlb } from "../lift3d/studio-lift3d-glb";
import { decodeStudioLift3dFile, type StudioLift3dDecodedFile } from "../lift3d/studio-lift3d-image-decode";
import type { StudioLift3dRightsDeclaration } from "../lift3d/studio-lift3d-library-handoff";
import { resampleStudioLift3dImage } from "../lift3d/studio-lift3d-mask";
import { canExportStudioArtwork, createStudioArtworkPropFile } from "../lift3d/studio-lift3d-prop-file";
import { liftStudioImageTo3dGlb, STUDIO_LIFT3D_PRESETS } from "../lift3d/studio-lift3d-pipeline";
import { isolateReversePropBody, ReversePropPlateRequired, reversePropOutline } from "./reverse-prop-outline";
import {
  buildConfirmedPanelImportRightsForDataUrl, requireConfirmedSourceRights, sha256PrefixedBytes,
  validateSourceDimensions, validateSourceImageDataUrl, type ExtractedPropResult,
} from "./slimsam-prop-extractor";

export type PlaceReverseProp = (
  file: File, declaration: StudioLift3dRightsDeclaration, signal: AbortSignal, heightMeters: number,
) => Promise<boolean>;

export interface ReversePropSource {
  readonly sourceDataUrl: string;
  readonly sourceFileName: string;
  readonly extracted: ExtractedPropResult | null;
  readonly confirmed: boolean;
}

export interface ReversePropShape {
  readonly heightCm: number;
  readonly thicknessPercent: number;
  readonly flatBack: boolean;
  readonly mirrorX?: boolean;
  readonly sceneLighting?: boolean;
}

export interface ReversePropModel {
  readonly glb: StudioLift3dEncodedGlb;
  readonly widthMeters: number;
  readonly heightMeters: number;
  readonly depthMeters: number;
}

export type ReversePropGrip = "phone" | "cup" | "height" | "shape" | "unavailable";

// 작은 그림의 격자를 무작정 키우지 않고, 고해상도 실루엣은 소품 프리셋 해상도까지 보존한다.
function propResolution({ naturalWidth, naturalHeight }: StudioLift3dDecodedFile) {
  return Math.max(48, Math.min(STUDIO_LIFT3D_PRESETS.prop.resolution, Math.max(naturalWidth, naturalHeight)));
}

function imageBytes(url: string, pngOnly: boolean): Uint8Array<ArrayBuffer> {
  const limit = 16 * 1024 * 1024;
  if (url.length > 4 * Math.ceil(limit / 3) + 64) throw new Error("16MB 이하의 그림을 골라 주세요.");
  const { mimeType, approxBytes } = validateSourceImageDataUrl(url);
  if ((pngOnly && mimeType !== "image/png") || !approxBytes || approxBytes > limit) {
    throw new Error("16MB 이하의 투명 PNG를 골라 주세요.");
  }
  const binary = atob(url.slice(url.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (pngOnly && (bytes.length < 24 || new DataView(bytes.buffer).getUint32(0) !== 0x89504e47
    || new DataView(bytes.buffer).getUint32(4) !== 0x0d0a1a0a)) {
    throw new Error("투명 PNG 형식을 확인해 주세요.");
  }
  return bytes;
}

/** 권리와 픽셀 원본이 일치한 경우에만 기기 안에서 한 번 디코딩한다. */
export async function prepareReverseProp(input: ReversePropSource, signal: AbortSignal) {
  signal.throwIfAborted();
  const { extracted, sourceDataUrl, confirmed, sourceFileName } = input;
  if (!confirmed) throw new Error("원본 그림을 이용할 권리를 먼저 확인해 주세요.");
  const bytes = imageBytes(extracted?.dataUrl ?? sourceDataUrl, true);
  const header = new DataView(bytes.buffer);
  validateSourceDimensions(header.getUint32(16), header.getUint32(20));
  if (extracted) {
    const receipt = requireConfirmedSourceRights(extracted.sourceRights);
    if (extracted.role !== "serial-prop" || extracted.contentHash !== await sha256PrefixedBytes(bytes)
      || "sha256:" + receipt.source.sha256 !== await sha256PrefixedBytes(imageBytes(sourceDataUrl, false))) {
      throw new Error("원고와 소품 정보가 달라졌어요. 소품을 다시 골라 주세요.");
    }
  }
  signal.throwIfAborted();
  const file = new File([bytes], "prop.png", { type: "image/png" });
  const decoded = await decodeStudioLift3dFile(file, { cleanPngTexture: !extracted, signal });
  signal.throwIfAborted();
  const { naturalWidth: width, naturalHeight: height } = decoded;
  validateSourceDimensions(width, height);
  if (extracted && (width !== extracted.width || height !== extracted.height)) {
    throw new Error("소품 크기가 달라졌어요. 원고에서 다시 골라 주세요.");
  }
  if (!extracted) {
    requireConfirmedSourceRights(await buildConfirmedPanelImportRightsForDataUrl({
      dataUrl: sourceDataUrl, fileName: sourceFileName, confirmed, width, height, note: "원고 소품 입체화",
    }));
  }
  signal.throwIfAborted();
  if (!decoded.texture?.bytes.length || decoded.texture.mimeType !== "image/png") {
    throw new Error("소품의 그림을 저장할 수 없어요. 원화 크기를 줄여 주세요.");
  }
  const grid = resampleStudioLift3dImage(decoded.source, propResolution(decoded));
  const outline = reversePropOutline(decoded, grid);
  return { decoded, isolate: outline ? (signal: AbortSignal) => isolateReversePropBody(decoded, outline, signal) : null };
}

/** 판을 만들 수 있는 경우만 별도 선택지로 돌려준다. 검증 실패나 빈 그림은 그대로 거절한다. */
export function reversePropPlateCandidate(error: unknown) {
  return error instanceof ReversePropPlateRequired ? error.decoded : null;
}

export function buildReverseProp(decoded: StudioLift3dDecodedFile, name: string, shape: ReversePropShape): ReversePropModel {
  const result = liftStudioImageTo3dGlb(decoded.source, {
    subject: "prop", maskMode: "alpha", keepLargestPart: false, resolution: propResolution(decoded),
    targetHeight: shape.heightCm / 100, depthScale: shape.thicknessPercent / 100, frontRatio: shape.flatBack ? 1 : 0.5,
  }, {
    texture: decoded.texture, name: name.trim().slice(0, 80) || "원고 소품",
    unlit: !shape.sceneLighting, mirrorX: shape.mirrorX,
  });
  if (!result.ok) throw new Error(result.detail);
  if (!result.value.glb.metrics.textureByteLength) throw new Error("그림이 빠진 소품은 저장할 수 없어요.");
  const { min, max } = result.value.lift.geometry.bounds;
  return {
    glb: result.value.glb, widthMeters: max.x - min.x, heightMeters: max.y - min.y, depthMeters: max.z - min.z,
  };
}

/** 원본의 치수만으로 쥘 수 있다고 판단하지 않는다. 장면과 같은 판정기에 GLB의 최종 정점을 넘긴다. */
export async function checkReversePropGrip(model: ReversePropModel, signal: AbortSignal): Promise<ReversePropGrip> {
  signal.throwIfAborted();
  // 일반 크기 소품에는 손 도구를 불러오지 않는다. 경계값은 실제로 저장한 단정밀도 좌표로 확인한다.
  const height = Math.fround(model.heightMeters);
  if (height < 0.09 || height > 0.25) return "height";
  const [{ BufferAttribute, BufferGeometry, Mesh }, { readStageArtworkGripGeometry }] = await Promise.all([
    import("three"), import("../bg3d/studio-stage-artwork-grip-geometry"),
  ]);
  signal.throwIfAborted();
  const { positions, indices } = model.glb.buffers;
  const geometry = new BufferGeometry();
  try {
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setIndex(new BufferAttribute(indices, 1));
    return readStageArtworkGripGeometry(new Mesh(geometry, []))?.kind ?? "shape";
  } finally {
    geometry.dispose();
  }
}

/** 같은 GLB를 보관함 또는 현재 장면에 한 번만 전달한다. */
export async function sendReverseProp(
  model: ReversePropModel, rights: StudioLift3dRightsDeclaration, signal: AbortSignal, place?: PlaceReverseProp,
) {
  signal.throwIfAborted();
  const { glb, heightMeters } = model;
  const declaration = { status: rights.status, commercialUse: rights.status !== "unknown" && rights.commercialUse };
  if (place) {
    const file = createStudioArtworkPropFile(glb, declaration);
    if (!await place(file, declaration, signal, heightMeters)) {
      throw new Error("장면에 놓지 못했어요. 현재 컷과 저장 공간을 확인한 뒤 다시 시도해 주세요.");
    }
  } else {
    const { saveStudioLift3dToBg3dLibrary } = await import("../lift3d/studio-lift3d-library-handoff");
    signal.throwIfAborted();
    const result = await saveStudioLift3dToBg3dLibrary(glb, declaration, { signal });
    if (!result.ok) throw new Error(result.detail);
  }
}

export async function downloadReverseProp(
  { glb }: ReversePropModel, rights: StudioLift3dRightsDeclaration, signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (!canExportStudioArtwork(rights.status)) {
    throw new Error("GLB 파일을 반출하려면 원화 이용 권리를 확인해 주세요.");
  }
  const { downloadBlob } = await import("../export/studio-export");
  signal.throwIfAborted();
  downloadBlob(new Blob([glb.bytes], { type: glb.mimeType }), glb.fileName);
}
