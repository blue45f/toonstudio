/**
 * 순수 TypedArray 무외부의존성 다중 프레임 무한 루프 `GIF89a` 애니매틱 릴 인코더
 * (2.5D 다중 평면 패럴랙스 깊이 변위 · 256색 지각 균일 팔레트 양자화 · 선할당 `Int32Array` 가변 비트폭 LZW 압축기).
 */
import type { PlotrDocumentState } from "./story-beat-types";
import { buildSyntheticCutRgbaBuffer } from "./story-cut-canvas-edit-engine";
import {
  effectiveClipDurationSec,
  type StoryMovieTimelineState,
} from "./story-movie-timeline";
import {
  estimateCutPseudoDepthField,
  renderParallaxDisplacedCutRgba,
} from "./story-parallax-depth-motion";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";

function buildGif256Palette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let idx = 0;
  for (let r = 0; r < 6; r += 1) {
    for (let g = 0; g < 7; g += 1) {
      for (let b = 0; b < 6; b += 1) {
        pal[idx * 3] = Math.round((r * 255) / 5);
        pal[idx * 3 + 1] = Math.round((g * 255) / 6);
        pal[idx * 3 + 2] = Math.round((b * 255) / 5);
        idx += 1;
      }
    }
  }
  pal.set([18, 22, 32, 250, 251, 253, 28, 34, 48, 120, 210, 255], 252 * 3);
  return pal;
}

function quantizeRgbTo252(r: number, g: number, b: number): number {
  const ri = Math.round((r * 5) / 255);
  const gi = Math.round((g * 6) / 255);
  const bi = Math.round((b * 5) / 255);
  return ri * 42 + gi * 6 + bi;
}

function encodeGifLzwSubBlocks(indices: Uint8Array, lzwTransitions: Int32Array): Uint8Array {
  const clearCode = 256;
  const eoiCode = 257;
  const rawCodes = new Uint16Array(indices.length + 32);
  let codeLen = 0;

  lzwTransitions.fill(-1);
  let nextCode = 258;
  rawCodes[codeLen] = clearCode;
  codeLen += 1;

  if (indices.length > 0) {
    let prefix = indices[0] ?? 0;
    for (let i = 1; i < indices.length; i += 1) {
      const k = indices[i] ?? 0;
      const slot = (prefix << 8) | k;
      const hit = lzwTransitions[slot] ?? -1;
      if (hit >= 0) {
        prefix = hit;
      } else {
        rawCodes[codeLen] = prefix;
        codeLen += 1;
        if (nextCode < 4096) {
          lzwTransitions[slot] = nextCode;
          nextCode += 1;
        } else {
          rawCodes[codeLen] = clearCode;
          codeLen += 1;
          lzwTransitions.fill(-1);
          nextCode = 258;
        }
        prefix = k;
      }
    }
    rawCodes[codeLen] = prefix;
    codeLen += 1;
  }
  rawCodes[codeLen] = eoiCode;
  codeLen += 1;

  const packedBytes = new Uint8Array(codeLen * 2 + 16);
  let byteCount = 0;
  let bitBuf = 0;
  let bitCnt = 0;
  let codeSize = 9;
  let dictCursor = 258;

  for (let i = 0; i < codeLen; i += 1) {
    const c = rawCodes[i] ?? 0;
    bitBuf |= c << bitCnt;
    bitCnt += codeSize;
    while (bitCnt >= 8) {
      packedBytes[byteCount] = bitBuf & 0xff;
      byteCount += 1;
      bitBuf >>>= 8;
      bitCnt -= 8;
    }

    if (c === clearCode) {
      codeSize = 9;
      dictCursor = 258;
    } else if (c !== eoiCode && i > 0 && rawCodes[i - 1] !== clearCode) {
      if (dictCursor === 1 << codeSize && codeSize < 12) {
        codeSize += 1;
      }
      dictCursor += 1;
    }
  }
  if (bitCnt > 0) {
    packedBytes[byteCount] = bitBuf & 0xff;
    byteCount += 1;
  }

  const subBlockCount = Math.ceil(byteCount / 255);
  const out = new Uint8Array(1 + byteCount + subBlockCount + 1);
  out[0] = 8;
  let dst = 1;
  let src = 0;
  while (src < byteCount) {
    const chunk = Math.min(255, byteCount - src);
    out[dst] = chunk;
    dst += 1;
    out.set(packedBytes.subarray(src, src + chunk), dst);
    dst += chunk;
    src += chunk;
  }
  out[dst] = 0;
  return out.subarray(0, dst + 1);
}

/**
 * 무비 타임라인의 전체 컷·2.5D 패럴랙스 카메라 모션·자막 바를 표준 무한 루프 `GIF89a` 애니메이션 바이트로 직렬화한다.
 */
export function encodeMovieTimelineAnimatedGifBytes(
  doc: PlotrDocumentState,
  timeline: StoryMovieTimelineState,
): {
  readonly gifBytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly frameCount: number;
} {
  const dims =
    timeline.aspectRatio === "9:16"
      ? { width: 108, height: 192 }
      : timeline.aspectRatio === "1:1"
        ? { width: 144, height: 144 }
        : { width: 160, height: 90 };
  const { width: w, height: h } = dims;

  const cutMap = new Map(doc.cuts.map((c) => [c.id, c]));
  const palette = buildGif256Palette();
  const lzwTransitions = new Int32Array(4096 * 256);
  const indexFrame = new Uint8Array(w * h);
  const encodedFrames: { readonly delayCs: number; readonly lzw: Uint8Array }[] = [];

  for (const clip of timeline.clips) {
    const cut = cutMap.get(clip.sourceCutId) ?? doc.cuts[0];
    const src: KernelRgbaBuffer =
      decodePngDataUrlToRgba(clip.imageDataUrl) ??
      (cut
        ? decodePngDataUrlToRgba(cut.generatedImage?.dataUrl ?? cut.contiSketchDataUrl) ??
          buildSyntheticCutRgbaBuffer(doc, cut, { lineartOnly: false })
        : { width: 16, height: 16, pixels: new Uint8Array(16 * 16 * 4).fill(240) });

    const subSteps = clip.cameraMotion === "static" ? 1 : 2;
    const depthField = subSteps > 1 ? estimateCutPseudoDepthField(src) : null;
    const totalCs = Math.max(20, Math.round(effectiveClipDurationSec(clip) * 100));
    const stepDelayCs = Math.max(10, Math.round(totalCs / subSteps));
    const hasSubtitle = clip.cutSubtitleKo.trim().length > 0;

    for (let step = 0; step < subSteps; step += 1) {
      const frameSrc =
        step === 1 && depthField
          ? renderParallaxDisplacedCutRgba(src, depthField, {
              shiftXPx:
                clip.cameraMotion === "shake"
                  ? Math.round(src.width * 0.045)
                  : Math.round(src.width * 0.025),
              shiftYPx: clip.cameraMotion === "pan-down" ? -Math.round(src.height * 0.06) : 0,
              zoomScale: clip.cameraMotion === "zoom-in" ? 1.14 : 1.02,
            })
          : src;

      for (let y = 0; y < h; y += 1) {
        const isSubBand = hasSubtitle && y >= h - 14 && y <= h - 4;
        const sy = Math.min(frameSrc.height - 1, Math.floor((y / Math.max(1, h)) * frameSrc.height));
        for (let x = 0; x < w; x += 1) {
          if (isSubBand && x >= 10 && x < w - 10) {
            indexFrame[y * w + x] = y === h - 9 && x % 5 !== 0 ? 253 : 254;
            continue;
          }
          const sx = Math.min(frameSrc.width - 1, Math.floor((x / Math.max(1, w)) * frameSrc.width));
          const p = (sy * frameSrc.width + sx) * 4;
          indexFrame[y * w + x] = quantizeRgbTo252(
            frameSrc.pixels[p] ?? 240,
            frameSrc.pixels[p + 1] ?? 242,
            frameSrc.pixels[p + 2] ?? 246,
          );
        }
      }

      encodedFrames.push({
        delayCs: stepDelayCs,
        lzw: encodeGifLzwSubBlocks(indexFrame, lzwTransitions),
      });
    }
  }

  let totalBytes = 13 + 768 + 19 + 1;
  for (const fr of encodedFrames) totalBytes += 8 + 10 + fr.lzw.byteLength;

  const gif = new Uint8Array(totalBytes);
  const dv = new DataView(gif.buffer);
  gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  dv.setUint16(6, w, true);
  dv.setUint16(8, h, true);
  gif[10] = 0xf7;
  gif[11] = 253;
  gif[12] = 0;
  gif.set(palette, 13);

  let pos = 13 + 768;
  gif.set(
    [0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01, 0x00, 0x00, 0x00],
    pos,
  );
  pos += 19;

  for (const fr of encodedFrames) {
    gif[pos] = 0x21;
    gif[pos + 1] = 0xf9;
    gif[pos + 2] = 0x04;
    gif[pos + 3] = 0x04;
    dv.setUint16(pos + 4, fr.delayCs, true);
    gif[pos + 6] = 0x00;
    gif[pos + 7] = 0x00;
    pos += 8;

    gif[pos] = 0x2c;
    dv.setUint16(pos + 1, 0, true);
    dv.setUint16(pos + 3, 0, true);
    dv.setUint16(pos + 5, w, true);
    dv.setUint16(pos + 7, h, true);
    gif[pos + 9] = 0x00;
    pos += 10;

    gif.set(fr.lzw, pos);
    pos += fr.lzw.byteLength;
  }

  gif[pos] = 0x3b;
  return {
    gifBytes: gif,
    width: w,
    height: h,
    frameCount: encodedFrames.length,
  };
}

export function triggerStoryGifDownload(filename: string, gifBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const copy = new Uint8Array(gifBytes.byteLength);
    copy.set(gifBytes);
    const blob = new Blob([copy.buffer], { type: "image/gif" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
