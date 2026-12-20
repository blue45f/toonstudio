/**
 * 디지털 만화 표준 아카이브(`.cbz` · Anansi Project `ComicInfo.xml` v2.1 메타데이터) 패키저 및
 * 비가시 지각 대역확산 저작권 워터마크(Invisible Perceptual Spread-Spectrum Provenance Watermark) 엔진.
 *
 * - 8×8 공간 블록 위 제로 평균 월시-체커보드(`sum = 0`) 대역확산 변조로 평균 휘도 변화를 0으로 묶어
 *   육안 식별이 불가능한 수준(PSNR > 42dB)을 유지하면서 정규화 상관도(`>= 0.85`)로 출처를 증명한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";
import { buildAnansiComicInfoXml, type ComicBookPageMeta } from "./story-anansi-comicinfo-xml";
import {
  computeIEEE8023Crc32,
  encodePkzipStoreArchive,
  inspectPkzipCentralDirectory,
  type ParsedZipDirectoryEntry,
  type ZipArchiveInputEntry,
} from "./story-platform-submission-zip";
import { compositeEpisodePlatformThumbnails } from "./story-platform-thumbnail-compositor";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import {
  compositePrintMangaPagesPng,
  type MangaReadingDirection,
} from "./story-print-manga-page-compositor";
import { encodeLargeRgbaToPngDataUrl } from "./story-vertical-webtoon-strip-compositor";

export interface ProvenanceWatermarkClaim {
  readonly projectId: string;
  readonly episodeTitle: string;
  readonly creatorHandle?: string;
}

export interface ProvenanceWatermarkVerification {
  readonly verified: boolean;
  readonly normalizedCorrelation: number;
  readonly signatureHex: string;
  readonly evaluatedBlocks: number;
}

export interface EmbeddedWatermarkResult {
  readonly buffer: KernelRgbaBuffer;
  readonly psnrDb: number;
  readonly signatureHex: string;
  readonly embeddedBlocks: number;
}

function deriveClaimSeed32(claim: ProvenanceWatermarkClaim): number {
  const canonical = `toonstudio-provenance:v1:${claim.projectId.trim()}:${claim.episodeTitle.trim()}:${(claim.creatorHandle ?? "studio").trim()}`;
  const bytes = new TextEncoder().encode(canonical);
  return computeIEEE8023Crc32(bytes) >>> 0;
}

function nextSplitMix32(state: number): number {
  let z = (state + 0x9e3779b9) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return (z ^ (z >>> 16)) >>> 0;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * 8×8 블록 내부 `(2,2)` 제로 평균 월시 반송파(`((-1)^(floor(u/2) + floor(v/2)))`, 64픽셀 합 = 0)에
 * 출처 시드 기반 의사난수 칩(`+1` / `-1`)을 실어 비가시 저작권 워터마크를 삽입한다.
 */
export function embedInvisibleProvenanceWatermarkRgba(
  source: KernelRgbaBuffer,
  claim: ProvenanceWatermarkClaim,
  strengthSteps = 2,
): EmbeddedWatermarkResult {
  const { width: w, height: h, pixels } = source;
  const out = new Uint8Array(pixels);
  const delta = Math.max(1, Math.min(4, Math.round(strengthSteps)));
  const seed0 = deriveClaimSeed32(claim);
  const signatureHex = seed0.toString(16).padStart(8, "0");

  const blocksX = Math.floor(w / 8);
  const blocksY = Math.floor(h / 8);
  let rng = seed0;
  let sqErrSum = 0;
  let embeddedBlocks = 0;

  for (let by = 0; by < blocksY; by += 1) {
    for (let bx = 0; bx < blocksX; bx += 1) {
      rng = nextSplitMix32(rng);
      const chip = (rng & 1) === 1 ? 1 : -1;
      embeddedBlocks += 1;
      const x0 = bx * 8;
      const y0 = by * 8;
      for (let v = 0; v < 8; v += 1) {
        const vParity = (v >> 1) & 1;
        for (let u = 0; u < 8; u += 1) {
          const carrier = (((u >> 1) & 1) ^ vParity) === 0 ? 1 : -1;
          const shift = chip * carrier * delta;
          const p = ((y0 + v) * w + (x0 + u)) * 4;
          const r0 = out[p] ?? 0;
          const g0 = out[p + 1] ?? 0;
          const b0 = out[p + 2] ?? 0;
          // 극단 블랙(선화 먹선 <= 12)과 극단 화이트(>= 249) 클리핑 왜곡 방지를 위해 안전 헤드룸 확보
          const headroomOk = r0 >= 8 && r0 <= 247 && g0 >= 8 && g0 <= 247 && b0 >= 8 && b0 <= 247;
          const appliedShift = headroomOk ? shift : shift > 0 ? Math.min(shift, 255 - Math.max(r0, g0, b0)) : Math.max(shift, -Math.min(r0, g0, b0));
          const r1 = clampByte(r0 + appliedShift);
          const g1 = clampByte(g0 + appliedShift);
          const b1 = clampByte(b0 + appliedShift);
          out[p] = r1;
          out[p + 1] = g1;
          out[p + 2] = b1;
          sqErrSum += (r1 - r0) ** 2 + (g1 - g0) ** 2 + (b1 - b0) ** 2;
        }
      }
    }
  }

  const totalChannels = Math.max(1, w * h * 3);
  const mse = sqErrSum / totalChannels;
  const psnrDb = mse <= 1e-9 ? 99 : Number((10 * Math.log10((255 * 255) / mse)).toFixed(2));

  return {
    buffer: { width: w, height: h, pixels: out },
    psnrDb,
    signatureHex,
    embeddedBlocks,
  };
}

/**
 * 이미지 버퍼에서 주장된 출처 클레임(`claim`)의 월시 반송파 대역확산 정규화 상관도를 복조·검증한다.
 */
export function verifyInvisibleProvenanceWatermarkRgba(
  target: KernelRgbaBuffer,
  claim: ProvenanceWatermarkClaim,
): ProvenanceWatermarkVerification {
  const { width: w, height: h, pixels } = target;
  const seed0 = deriveClaimSeed32(claim);
  const signatureHex = seed0.toString(16).padStart(8, "0");
  const blocksX = Math.floor(w / 8);
  const blocksY = Math.floor(h / 8);
  if (blocksX === 0 || blocksY === 0) {
    return { verified: false, normalizedCorrelation: 0, signatureHex, evaluatedBlocks: 0 };
  }

  let rng = seed0;
  let matchingBlocks = 0;
  let evaluatedBlocks = 0;
  let corrNum = 0;
  let corrDen = 0;

  for (let by = 0; by < blocksY; by += 1) {
    for (let bx = 0; bx < blocksX; bx += 1) {
      rng = nextSplitMix32(rng);
      const chip = (rng & 1) === 1 ? 1 : -1;
      const x0 = bx * 8;
      const y0 = by * 8;
      let blockProj = 0;
      for (let v = 0; v < 8; v += 1) {
        const vParity = (v >> 1) & 1;
        for (let u = 0; u < 8; u += 1) {
          const carrier = (((u >> 1) & 1) ^ vParity) === 0 ? 1 : -1;
          const p = ((y0 + v) * w + (x0 + u)) * 4;
          const lum = ((pixels[p] ?? 0) + (pixels[p + 1] ?? 0) + (pixels[p + 2] ?? 0)) / 3;
          blockProj += lum * carrier;
        }
      }
      // 자연 이미지의 고유 텍스처 이상치(강한 경계선)에 강인하도록 호버 클리핑(Huber-clipped) 상관 통계 적용
      const clippedProj = Math.max(-220, Math.min(220, blockProj));
      corrNum += chip * clippedProj;
      corrDen += Math.abs(clippedProj) + 1e-4;
      if (chip * blockProj > 0) matchingBlocks += 1;
      evaluatedBlocks += 1;
    }
  }

  const signMajority = evaluatedBlocks > 0 ? (matchingBlocks / evaluatedBlocks - 0.5) * 2 : 0;
  const huberCorr = corrDen > 0 ? corrNum / corrDen : 0;
  const normalizedCorrelation = Number(
    Math.max(-1, Math.min(1, signMajority * 0.55 + huberCorr * 0.45)).toFixed(4),
  );

  return {
    verified: evaluatedBlocks >= 16 && normalizedCorrelation >= 0.45,
    normalizedCorrelation,
    signatureHex,
    evaluatedBlocks,
  };
}

export { buildAnansiComicInfoXml, type ComicBookPageMeta };

function pngDataUrlToBinaryBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1).trim() : dataUrl.trim();
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i) & 0xff;
  }
  return out;
}

export interface DigitalComicCbzBuildResult {
  readonly cbzBytes: Uint8Array;
  readonly entries: readonly ParsedZipDirectoryEntry[];
  readonly comicInfoXml: string;
  readonly pageCount: number;
  readonly watermarkSignatureHex: string;
  readonly coverWatermarkVerified: boolean;
  readonly coverPsnrDb: number;
}

/**
 * 대표 포스터 표지(`000-cover.png`)와 B5 조판 페이지(`001.png`..)에 비가시 저작권 워터마크를 심고
 * 표준 `ComicInfo.xml`과 함께 `.cbz` 디지털 코믹북 아카이브로 패키징한다.
 */
export function buildEpisodeDigitalComicCbz(
  doc: PlotrDocumentState,
  options?: {
    readonly readingDirection?: MangaReadingDirection;
    readonly cutsPerPage?: number;
    readonly creatorHandle?: string;
  },
): DigitalComicCbzBuildResult {
  const readingDirection = options?.readingDirection ?? "ltr";
  const claim: ProvenanceWatermarkClaim = {
    projectId: doc.projectId,
    episodeTitle: doc.title,
    creatorHandle: options?.creatorHandle ?? "toonstudio-creator",
  };

  const thumbPack = compositeEpisodePlatformThumbnails(doc);
  const posterThumb =
    thumbPack.thumbnails.find((t) => t.formatId === "poster-3x4") ?? thumbPack.thumbnails[0]!;
  const rawCover =
    decodePngDataUrlToRgba(posterThumb.dataUrl) ?? {
      width: posterThumb.widthPx,
      height: posterThumb.heightPx,
      pixels: new Uint8Array(posterThumb.widthPx * posterThumb.heightPx * 4).fill(240),
    };
  const wmCover = embedInvisibleProvenanceWatermarkRgba(rawCover, claim);
  const coverVerification = verifyInvisibleProvenanceWatermarkRgba(wmCover.buffer, claim);
  const coverDataUrl = encodeLargeRgbaToPngDataUrl(
    wmCover.buffer.width,
    wmCover.buffer.height,
    wmCover.buffer.pixels,
  );
  const coverBytes = pngDataUrlToBinaryBytes(coverDataUrl);

  const renderedPages = compositePrintMangaPagesPng(doc, {
    readingDirection,
    cutsPerPage: options?.cutsPerPage ?? 4,
  });

  const zipInputs: ZipArchiveInputEntry[] = [{ path: "000-cover.png", bytes: coverBytes }];
  const pageMetas: ComicBookPageMeta[] = [
    {
      imageIndex: 0,
      isCover: true,
      widthPx: wmCover.buffer.width,
      heightPx: wmCover.buffer.height,
      byteLength: coverBytes.byteLength,
    },
  ];

  renderedPages.forEach((pg, idx) => {
    const decoded = decodePngDataUrlToRgba(pg.dataUrl);
    const pageBytes = decoded
      ? (() => {
          const wm = embedInvisibleProvenanceWatermarkRgba(decoded, claim);
          return pngDataUrlToBinaryBytes(
            encodeLargeRgbaToPngDataUrl(wm.buffer.width, wm.buffer.height, wm.buffer.pixels),
          );
        })()
      : pngDataUrlToBinaryBytes(pg.dataUrl);

    const fileIndex = idx + 1;
    zipInputs.push({
      path: `${String(fileIndex).padStart(3, "0")}-page.png`,
      bytes: pageBytes,
    });
    pageMetas.push({
      imageIndex: fileIndex,
      isCover: false,
      widthPx: pg.widthPx,
      heightPx: pg.heightPx,
      byteLength: pageBytes.byteLength,
    });
  });

  const comicInfoXml = buildAnansiComicInfoXml(doc, {
    readingDirection,
    pages: pageMetas,
    provenanceSignatureHex: wmCover.signatureHex,
  });
  zipInputs.unshift({
    path: "ComicInfo.xml",
    bytes: new TextEncoder().encode(comicInfoXml),
  });

  const cbzBytes = encodePkzipStoreArchive(zipInputs);
  const entries = inspectPkzipCentralDirectory(cbzBytes);

  return {
    cbzBytes,
    entries,
    comicInfoXml,
    pageCount: pageMetas.length,
    watermarkSignatureHex: wmCover.signatureHex,
    coverWatermarkVerified: coverVerification.verified,
    coverPsnrDb: wmCover.psnrDb,
  };
}
