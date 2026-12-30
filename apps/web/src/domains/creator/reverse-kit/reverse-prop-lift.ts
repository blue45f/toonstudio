import type { StudioLift3dEncodedGlb } from "../lift3d/studio-lift3d-glb";
import { decodeStudioLift3dFile, type StudioLift3dDecodedFile } from "../lift3d/studio-lift3d-image-decode";
import type { StudioLift3dRightsDeclaration } from "../lift3d/studio-lift3d-library-handoff";
import { resampleStudioLift3dImage, STUDIO_LIFT3D_DEFAULT_ALPHA_THRESHOLD, studioLift3dHasUsableAlpha } from "../lift3d/studio-lift3d-mask";
import { liftStudioImageTo3dGlb } from "../lift3d/studio-lift3d-pipeline";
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
}

export interface ReversePropModel {
  readonly glb: StudioLift3dEncodedGlb;
  readonly heightMeters: number;
}

const RESOLUTION = 112;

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
export async function prepareReverseProp(input: ReversePropSource, signal: AbortSignal): Promise<StudioLift3dDecodedFile> {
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
  const decoded = await decodeStudioLift3dFile(file);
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
  const grid = resampleStudioLift3dImage(decoded.source, RESOLUTION);
  if (!studioLift3dHasUsableAlpha(grid)
    || !grid.alpha.some((alpha) => alpha < STUDIO_LIFT3D_DEFAULT_ALPHA_THRESHOLD)
    || !grid.alpha.some((alpha) => alpha >= STUDIO_LIFT3D_DEFAULT_ALPHA_THRESHOLD)) {
    throw new Error("투명 배경과 소품이 함께 보여야 해요. 위 그림에서 소품을 눌러 배경을 지워 주세요.");
  }
  return decoded;
}

export function buildReverseProp(decoded: StudioLift3dDecodedFile, name: string, shape: ReversePropShape): ReversePropModel {
  const result = liftStudioImageTo3dGlb(decoded.source, {
    subject: "prop", maskMode: "alpha", keepLargestPart: false, resolution: RESOLUTION,
    targetHeight: shape.heightCm / 100, depthScale: shape.thicknessPercent / 100, frontRatio: shape.flatBack ? 1 : 0.5,
  }, { texture: decoded.texture, name: name.trim().slice(0, 80) || "원고 소품", unlit: true });
  if (!result.ok) throw new Error(result.detail);
  const { min, max } = result.value.lift.geometry.bounds;
  return { glb: result.value.glb, heightMeters: max.y - min.y };
}

/** 같은 GLB를 보관함 또는 현재 장면에 한 번만 전달한다. */
export async function sendReverseProp(
  model: ReversePropModel, rights: StudioLift3dRightsDeclaration, signal: AbortSignal, place?: PlaceReverseProp,
) {
  signal.throwIfAborted();
  const { glb, heightMeters } = model;
  const declaration = { status: rights.status, commercialUse: rights.status !== "unknown" && rights.commercialUse };
  if (place) {
    const file = new File([glb.bytes], glb.fileName, { type: glb.mimeType });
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
  if (rights.status !== "owned" && rights.status !== "public-domain") {
    throw new Error("GLB 파일을 반출하려면 원화 이용 권리를 확인해 주세요.");
  }
  const { downloadBlob } = await import("../export/studio-export");
  signal.throwIfAborted();
  downloadBlob(new Blob([glb.bytes], { type: glb.mimeType }), glb.fileName);
}
