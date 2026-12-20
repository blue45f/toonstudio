/**
 * 2.5D 의사 깊이 맵(Pseudo-Depth Field) 합성 및 양안·카메라 다중 평면 패럴랙스(Multi-Plane Parallax) 변위 렌더러.
 *
 * - OKLab 전경 피사체 분할 마스크 + 지면 원근 수직 깊이 구배 + 분리형 박스 페더링으로 연속 `[0..1]` 깊이장을 합성하고,
 *   배경 비가림(Disocclusion) 경계 인페인팅 + Z-버퍼 전경 역투영 스플래팅으로 이중 실루엣 잔상과 빈 구멍 없이
 *   입체 모션 웹툰/GIF89a 서브프레임을 생성한다.
 */
import { segmentForegroundMaskOklab } from "./story-cut-pixel-kernels";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";

/**
 * RGBA 컷 버퍼로부터 `[0..1]` 연속 의사 깊이 맵(`1.0` = 최근접 전경 인물, `0.08..0.45` = 원경 하늘·지면)을
 * 선할당 `Float32Array(w * h)`에 무할당 루프로 추정한다.
 */
export function estimateCutPseudoDepthField(
  source: KernelRgbaBuffer,
  outDepth?: Float32Array,
): Float32Array {
  const { width: w, height: h, pixels } = source;
  const total = w * h;
  const depth = outDepth && outDepth.length >= total ? outDepth : new Float32Array(total);
  const scratch = new Float32Array(total);
  const fgMask = segmentForegroundMaskOklab(source);

  const invH = 1 / Math.max(1, h - 1);
  for (let y = 0; y < h; y += 1) {
    const vNorm = y * invH;
    // 원경 하늘(상단 0.12) -> 중경 지면(하단 0.44) 원근 구배
    const stageDepth = 0.12 + 0.32 * Math.pow(vNorm, 1.25);
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      const idx = rowOff + x;
      const p = idx * 4;
      const lum =
        (pixels[p] ?? 255) * 0.2126 +
        (pixels[p + 1] ?? 255) * 0.7152 +
        (pixels[p + 2] ?? 255) * 0.0722;
      const isFg = (fgMask[idx] ?? 0) > 0;
      // 전경 피사체 내부와 그 외곽 먹선은 최근접 평면(0.92~1.0)에 배치
      if (isFg) {
        depth[idx] = lum <= 68 ? 1.0 : 0.94;
      } else {
        depth[idx] = stageDepth;
      }
    }
  }

  // 3x3 분리형 부드러운 깊이 경계 페더링 (급격한 절단 아티팩트 완화)
  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < w ? x + 1 : w - 1;
      scratch[rowOff + x] =
        ((depth[rowOff + xm] ?? 0) + 2 * (depth[rowOff + x] ?? 0) + (depth[rowOff + xp] ?? 0)) * 0.25;
    }
  }
  for (let y = 0; y < h; y += 1) {
    const ym = y > 0 ? (y - 1) * w : 0;
    const yc = y * w;
    const yp = y + 1 < h ? (y + 1) * w : (h - 1) * w;
    for (let x = 0; x < w; x += 1) {
      depth[yc + x] =
        ((scratch[ym + x] ?? 0) + 2 * (scratch[yc + x] ?? 0) + (scratch[yp + x] ?? 0)) * 0.25;
    }
  }

  return depth;
}

/**
 * 2.5D 깊이 맵 기반 다중 평면 패럴랙스 변위 프레임을 합성한다.
 *
 * 1) 전경 피사체가 이동하면서 드러나는 뒤쪽 빈자리(Disocclusion)를 행 방향 최근접 배경 픽셀로 무봉합 인페인팅한 뒤,
 * 2) 깊이 비례 시차(`parallaxShift = shiftPx * (0.25 + 1.15 * depth)`)와 Z-버퍼 스플래팅으로 전경을 얹어
 *    전경 인물이 원경 배경보다 약 3.6배 입체적으로 움직이는 프레임을 만든다.
 */
export function renderParallaxDisplacedCutRgba(
  source: KernelRgbaBuffer,
  depthField: Float32Array,
  options: {
    readonly shiftXPx: number;
    readonly shiftYPx?: number;
    readonly zoomScale?: number;
  },
): KernelRgbaBuffer {
  const { width: w, height: h, pixels } = source;
  const total = w * h;
  const shiftX = options.shiftXPx;
  const shiftY = options.shiftYPx ?? 0;
  const zoom = Math.max(0.75, Math.min(1.45, options.zoomScale ?? 1));

  // 1단계: 전경(depth >= 0.68) 뒤쪽을 행 단위 양방향 배경 전파로 메운 깨끗한 배경판 생성
  const cleanBg = new Uint8Array(pixels);
  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w;
    let lastR = 238;
    let lastG = 240;
    let lastB = 246;
    for (let x = 0; x < w; x += 1) {
      const idx = rowOff + x;
      if ((depthField[idx] ?? 0) < 0.68) {
        const p = idx * 4;
        lastR = pixels[p] ?? lastR;
        lastG = pixels[p + 1] ?? lastG;
        lastB = pixels[p + 2] ?? lastB;
        break;
      }
    }
    for (let x = 0; x < w; x += 1) {
      const idx = rowOff + x;
      const p = idx * 4;
      if ((depthField[idx] ?? 0) < 0.68) {
        lastR = pixels[p] ?? lastR;
        lastG = pixels[p + 1] ?? lastG;
        lastB = pixels[p + 2] ?? lastB;
      } else {
        cleanBg[p] = lastR;
        cleanBg[p + 1] = lastG;
        cleanBg[p + 2] = lastB;
        cleanBg[p + 3] = 255;
      }
    }
  }

  // 2단계: 원경 배경판을 약한 시차(0.28x)와 줌으로 역샘플링해 바닥 버퍼 초기화
  const out = new Uint8Array(total * 4);
  const zBuf = new Float32Array(total).fill(-1);
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const invZoom = 1 / zoom;

  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      const idx = rowOff + x;
      const bgD = Math.min(0.5, depthField[idx] ?? 0.25);
      const bx = cx + (x - cx - shiftX * (0.22 + bgD * 0.4)) * invZoom;
      const by = cy + (y - cy - shiftY * (0.22 + bgD * 0.4)) * invZoom;
      const sx = Math.max(0, Math.min(w - 1, Math.round(bx)));
      const sy = Math.max(0, Math.min(h - 1, Math.round(by)));
      const sp = (sy * w + sx) * 4;
      const dp = idx * 4;
      out[dp] = cleanBg[sp] ?? 240;
      out[dp + 1] = cleanBg[sp + 1] ?? 242;
      out[dp + 2] = cleanBg[sp + 2] ?? 246;
      out[dp + 3] = 255;
      zBuf[idx] = bgD;
    }
  }

  // 3단계: 전경 피사체(depth >= 0.62)를 강한 시차(1.25x)와 Z-버퍼 우선순위로 전방 스플래팅(2x2 풋프린트로 줌 확대 구멍 방지)
  const splatSpan = zoom > 1.03 ? 1 : 0;
  for (let sy = 0; sy < h; sy += 1) {
    const rowOff = sy * w;
    for (let sx = 0; sx < w; sx += 1) {
      const sIdx = rowOff + sx;
      const d = depthField[sIdx] ?? 0;
      if (d < 0.62) continue;

      const fgZoom = 1 + (zoom - 1) * (0.65 + 0.65 * d);
      const dxFloat = cx + (sx - cx) * fgZoom + shiftX * (0.35 + 1.05 * d);
      const dyFloat = cy + (sy - cy) * fgZoom + shiftY * (0.35 + 1.05 * d);
      const dx0 = Math.round(dxFloat);
      const dy0 = Math.round(dyFloat);
      const sp = sIdx * 4;

      for (let oy = 0; oy <= splatSpan; oy += 1) {
        const ty = dy0 + oy;
        if (ty < 0 || ty >= h) continue;
        for (let ox = 0; ox <= splatSpan; ox += 1) {
          const tx = dx0 + ox;
          if (tx < 0 || tx >= w) continue;
          const dIdx = ty * w + tx;
          if (d >= (zBuf[dIdx] ?? -1)) {
            zBuf[dIdx] = d;
            const dp = dIdx * 4;
            out[dp] = pixels[sp] ?? 0;
            out[dp + 1] = pixels[sp + 1] ?? 0;
            out[dp + 2] = pixels[sp + 2] ?? 0;
            out[dp + 3] = 255;
          }
        }
      }
    }
  }

  return { width: w, height: h, pixels: out };
}
