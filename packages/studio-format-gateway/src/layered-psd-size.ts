/** 픽셀 버퍼를 만들기 전에 PSD/PSB 저장 길이를 계산한다. */
import {
  LAYERED_PSD_LIMITS,
  assertLayeredPsdDimensions,
} from "./layered-psd-types";

export type LayeredPsdSizeNode =
  | {
      readonly kind: "raster";
      readonly name: string;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: "folder";
      readonly name: string;
      readonly children: readonly LayeredPsdSizeNode[];
    };

export interface LayeredPsdSizeOptions {
  readonly format?: "psd" | "psb";
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly layers: readonly LayeredPsdSizeNode[];
}

export function layeredPsdRecordExtraBytes(
  name: string,
  divider: boolean,
  sectionBlend: boolean
): number {
  const pascalLength = Math.ceil((Math.min(255, name.length) + 1) / 4) * 4;
  return (
    8 +
    pascalLength +
    12 +
    4 +
    name.length * 2 +
    (divider ? 12 + (sectionBlend ? 12 : 4) : 0)
  );
}

/** 이름·구획·raw 채널·합성 이미지·정렬 바이트까지 writer와 같은 계산을 쓴다. */
export function planLayeredPsdEncoding(options: LayeredPsdSizeOptions) {
  if (
    options.format !== undefined &&
    options.format !== "psd" &&
    options.format !== "psb"
  )
    throw new Error("지원하지 않는 PSD 저장 형식이에요.");
  const pixels = assertLayeredPsdDimensions(
    options.canvasWidth,
    options.canvasHeight
  );
  if (!Array.isArray(options.layers) || options.layers.length === 0)
    throw new Error(
      "PSD 투명도를 보존하려면 내보낼 레이어가 하나 이상 필요해요."
    );
  const psb = options.format === "psb";
  let recordBytes = 0;
  let channelBytes = 0;
  let nodes = 0;
  let rasterPixels = 0;
  const visiting = new Set<LayeredPsdSizeNode>();
  const record = (
    name: string,
    divider: boolean,
    sectionBlend: boolean,
    count: number
  ) => {
    recordBytes +=
      34 +
      4 * (psb ? 10 : 6) +
      layeredPsdRecordExtraBytes(name, divider, sectionBlend);
    channelBytes += 8 + count * 4;
  };
  const visit = (node: LayeredPsdSizeNode, depth: number): void => {
    nodes += 1;
    if (
      !node ||
      nodes > LAYERED_PSD_LIMITS.maxNodes ||
      depth > LAYERED_PSD_LIMITS.maxDepth ||
      visiting.has(node)
    )
      throw new Error("PSD 레이어 수·중첩 한도를 넘었거나 순환 폴더가 있어요.");
    if (
      typeof node.name !== "string" ||
      node.name.includes("\0") ||
      node.name.length > LAYERED_PSD_LIMITS.maxNameCodeUnits
    )
      throw new Error("PSD 레이어 이름이 올바르지 않아요.");
    visiting.add(node);
    if (node.kind === "folder") {
      if (!Array.isArray(node.children))
        throw new Error("PSD 폴더의 자식 목록이 올바르지 않아요.");
      record("</Layer group>", true, false, 0);
      for (const child of node.children) visit(child, depth + 1);
      record(node.name, true, true, 0);
    } else if (node.kind === "raster") {
      const count = assertLayeredPsdDimensions(node.width, node.height, false);
      rasterPixels += count;
      if (rasterPixels > LAYERED_PSD_LIMITS.maxRasterPixels)
        throw new Error("PSD 전체 래스터 픽셀 수가 지원 한도를 초과했어요.");
      record(node.name, false, false, count);
    } else throw new Error("지원하지 않는 PSD 레이어 종류예요.");
    visiting.delete(node);
  };
  for (const node of options.layers) visit(node, 1);
  const unpaddedLayerLength = 2 + recordBytes + channelBytes;
  const layerLength = unpaddedLayerLength + (unpaddedLayerLength % 2);
  const maskLength = (psb ? 8 : 4) + layerLength + 4;
  const fileLength = 26 + 4 + 4 + (psb ? 8 : 4) + maskLength + 2 + pixels * 4;
  return { unpaddedLayerLength, layerLength, maskLength, fileLength };
}

export function estimateLayeredPsdOrPsbBytes(
  options: LayeredPsdSizeOptions
): number {
  return planLayeredPsdEncoding(options).fileLength;
}

export function assertLayeredPsdExportFits(
  options: LayeredPsdSizeOptions
): number {
  const bytes = estimateLayeredPsdOrPsbBytes(options);
  if (bytes > LAYERED_PSD_LIMITS.maxBytes)
    throw new Error(
      "PSD/PSB 저장 파일이 128MiB 지원 한도를 초과해요. 레이어 크기나 수를 줄여 주세요."
    );
  return bytes;
}
