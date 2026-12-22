/**
 * 프로 스프라이트 랩 픽셀 파워 툴 (순수 RGBA8 이미지 처리)
 *
 * 1. `removeSpriteSheetSolidBackground`:
 *    셀 외곽(테두리) 픽셀에서 시작하는 연결 성분 BFS 크로마키 플러드 필로
 *    단색·체커보드 배경만 투명화(`alpha = 0`)하고 경계 1px 안티에일리어싱 페더링을 적용한다.
 *    캐릭터 내부의 흰자위·하이라이트·치아·의상 무늬는 외곽과 분리되어 100% 보존된다.
 *
 * 2. `stabilizeSpriteSheetCellAlignment`:
 *    각 방향(행)별로 프레임마다 알파 가중 수평 무게중심(centroid X)과 발끝 접지선(bottom Y)을 계측해
 *    보행 프레임 간 좌우 흔들림(jitter)과 공중 부양 오차를 픽셀 단위로 정렬한다.
 */

export interface SpriteSheetBackgroundRemovalOptions {
  /** 배경 스와치와 동일 배경으로 판정할 RGB 유클리드 거리 허용치 (기본 34). */
  readonly tolerance?: number;
  /** 제거된 배경과 맞닿은 외곽선의 반투명 페더링 폭 (기본 26). */
  readonly feather?: number;
}

export interface SpriteSheetBackgroundRemovalResult {
  readonly pixels: Uint8ClampedArray;
  readonly removedPixels: number;
  readonly featheredPixels: number;
  readonly detectedHex: string | null;
}

export interface SpriteSheetStabilizeResult {
  readonly pixels: Uint8ClampedArray;
  readonly adjustedCells: number;
  readonly maxShiftX: number;
  readonly maxShiftY: number;
}

interface RgbSwatch {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function rgbDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  // 인간 시각 민감도 가중 유클리드 근사 (Redmean 경량형)
  return Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11) * 1.732;
}

function toHexColor(swatch: RgbSwatch): string {
  const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${hex(swatch.r)}${hex(swatch.g)}${hex(swatch.b)}`;
}

function quantizeRgbKey(r: number, g: number, b: number): number {
  return ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
}

/**
 * 셀 외곽 테두리 픽셀에서 지배적인 배경 색상(최대 2개 — 단색 및 2톤 체커보드 대응)을 추출한다.
 * 이미 외곽의 85% 이상이 투명하면 빈 배열을 반환해 정상 투명 시트를 재가공하지 않는다.
 */
function detectCellPerimeterSwatches(
  rgba: Uint8ClampedArray,
  sheetWidth: number,
  cellX0: number,
  cellY0: number,
  cellW: number,
  cellH: number,
): readonly RgbSwatch[] {
  const buckets = new Map<number, { count: number; sumR: number; sumG: number; sumB: number }>();
  let totalPerimeter = 0;
  let opaquePerimeter = 0;

  const samplePixel = (px: number, py: number) => {
    totalPerimeter += 1;
    const idx = (py * sheetWidth + px) * 4;
    const a = rgba[idx + 3] ?? 0;
    if (a < 48) return;
    opaquePerimeter += 1;
    const r = rgba[idx] ?? 0;
    const g = rgba[idx + 1] ?? 0;
    const b = rgba[idx + 2] ?? 0;
    const key = quantizeRgbKey(r, g, b);
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.sumR += r;
      existing.sumG += g;
      existing.sumB += b;
    } else {
      buckets.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
    }
  };

  for (let x = 0; x < cellW; x += 1) {
    samplePixel(cellX0 + x, cellY0);
    if (cellH > 1) samplePixel(cellX0 + x, cellY0 + cellH - 1);
  }
  for (let y = 1; y < cellH - 1; y += 1) {
    samplePixel(cellX0, cellY0 + y);
    if (cellW > 1) samplePixel(cellX0 + cellW - 1, cellY0 + y);
  }

  if (totalPerimeter === 0 || opaquePerimeter / totalPerimeter < 0.15) {
    return [];
  }

  const sorted = [...buckets.values()].sort((a, b) => b.count - a.count);
  const top = sorted[0];
  if (!top || top.count < Math.max(3, Math.floor(opaquePerimeter * 0.2))) {
    return [];
  }

  const primary: RgbSwatch = {
    r: top.sumR / top.count,
    g: top.sumG / top.count,
    b: top.sumB / top.count,
  };
  const swatches: RgbSwatch[] = [primary];

  // 2톤 체커보드 배경인 경우 두 번째 지배 스와치도 함께 등록
  const second = sorted[1];
  if (second && second.count >= Math.max(3, Math.floor(opaquePerimeter * 0.16))) {
    const candidate: RgbSwatch = {
      r: second.sumR / second.count,
      g: second.sumG / second.count,
      b: second.sumB / second.count,
    };
    if (rgbDistance(primary.r, primary.g, primary.b, candidate.r, candidate.g, candidate.b) <= 96) {
      swatches.push(candidate);
    }
  }
  return swatches;
}

function minSwatchDistance(r: number, g: number, b: number, swatches: readonly RgbSwatch[]): {
  readonly dist: number;
  readonly swatch: RgbSwatch;
} {
  let bestDist = Infinity;
  let bestSwatch = swatches[0]!;
  for (const swatch of swatches) {
    const dist = rgbDistance(r, g, b, swatch.r, swatch.g, swatch.b);
    if (dist < bestDist) {
      bestDist = dist;
      bestSwatch = swatch;
    }
  }
  return { dist: bestDist, swatch: bestSwatch };
}

/**
 * 셀 외곽에서 연결된 단색·체커보드 배경만 BFS 플러드 필로 투명화하고 경계 헤일로를 부드럽게 감쇠한다.
 */
export function removeSpriteSheetSolidBackground(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  frameWidth: number,
  frameHeight: number,
  options?: SpriteSheetBackgroundRemovalOptions,
): SpriteSheetBackgroundRemovalResult {
  const out = new Uint8ClampedArray(rgba);
  if (width <= 0 || height <= 0 || frameWidth <= 0 || frameHeight <= 0) {
    return { pixels: out, removedPixels: 0, featheredPixels: 0, detectedHex: null };
  }
  const tolerance = Math.max(4, Math.min(140, options?.tolerance ?? 34));
  const feather = Math.max(0, Math.min(90, options?.feather ?? 26));

  const cols = Math.max(1, Math.floor(width / frameWidth));
  const rows = Math.max(1, Math.floor(height / frameHeight));
  const cellArea = frameWidth * frameHeight;
  const visited = new Uint8Array(cellArea);
  const queue = new Int32Array(cellArea);

  let removedPixels = 0;
  let featheredPixels = 0;
  let firstDetectedSwatch: RgbSwatch | null = null;

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const cellX0 = col * frameWidth;
      const cellY0 = row * frameHeight;
      const cellW = Math.min(frameWidth, width - cellX0);
      const cellH = Math.min(frameHeight, height - cellY0);
      if (cellW <= 1 || cellH <= 1) continue;

      const swatches = detectCellPerimeterSwatches(out, width, cellX0, cellY0, cellW, cellH);
      if (swatches.length === 0) continue;
      if (!firstDetectedSwatch) firstDetectedSwatch = swatches[0] ?? null;

      visited.fill(0, 0, cellW * cellH);
      let head = 0;
      let tail = 0;

      const tryEnqueue = (lx: number, ly: number) => {
        const localIdx = ly * cellW + lx;
        if (visited[localIdx] !== 0) return;
        const sheetIdx = ((cellY0 + ly) * width + (cellX0 + lx)) * 4;
        const a = out[sheetIdx + 3] ?? 0;
        if (a === 0) {
          visited[localIdx] = 1;
          queue[tail] = localIdx;
          tail += 1;
          return;
        }
        const r = out[sheetIdx] ?? 0;
        const g = out[sheetIdx + 1] ?? 0;
        const b = out[sheetIdx + 2] ?? 0;
        const { dist } = minSwatchDistance(r, g, b, swatches);
        if (dist <= tolerance) {
          visited[localIdx] = 2;
          queue[tail] = localIdx;
          tail += 1;
        }
      };

      for (let lx = 0; lx < cellW; lx += 1) {
        tryEnqueue(lx, 0);
        if (cellH > 1) tryEnqueue(lx, cellH - 1);
      }
      for (let ly = 1; ly < cellH - 1; ly += 1) {
        tryEnqueue(0, ly);
        if (cellW > 1) tryEnqueue(cellW - 1, ly);
      }

      while (head < tail) {
        const current = queue[head]!;
        head += 1;
        const ly = Math.floor(current / cellW);
        const lx = current - ly * cellW;
        if (visited[current] === 2) {
          const sheetIdx = ((cellY0 + ly) * width + (cellX0 + lx)) * 4;
          out[sheetIdx + 3] = 0;
          removedPixels += 1;
        }
        if (lx > 0) tryEnqueue(lx - 1, ly);
        if (lx + 1 < cellW) tryEnqueue(lx + 1, ly);
        if (ly > 0) tryEnqueue(lx, ly - 1);
        if (ly + 1 < cellH) tryEnqueue(lx, ly + 1);
      }

      // 제거된 배경에 인접한 1px 경계 픽셀에 소프트 알파 페더링 및 배경 색 번짐 감쇠 적용
      if (feather > 0) {
        for (let ly = 0; ly < cellH; ly += 1) {
          for (let lx = 0; lx < cellW; lx += 1) {
            const localIdx = ly * cellW + lx;
            if (visited[localIdx] !== 0) continue;
            const touchesRemoved =
              (lx > 0 && visited[localIdx - 1] !== 0) ||
              (lx + 1 < cellW && visited[localIdx + 1] !== 0) ||
              (ly > 0 && visited[localIdx - cellW] !== 0) ||
              (ly + 1 < cellH && visited[localIdx + cellW] !== 0);
            if (!touchesRemoved) continue;

            const sheetIdx = ((cellY0 + ly) * width + (cellX0 + lx)) * 4;
            const a = out[sheetIdx + 3] ?? 0;
            if (a === 0) continue;
            const r = out[sheetIdx] ?? 0;
            const g = out[sheetIdx + 1] ?? 0;
            const b = out[sheetIdx + 2] ?? 0;
            const { dist, swatch } = minSwatchDistance(r, g, b, swatches);
            if (dist < tolerance + feather) {
              const ratio = Math.max(0.08, Math.min(1, (dist - tolerance) / feather));
              const nextAlpha = Math.round(a * ratio);
              if (nextAlpha < a) {
                // 배경 색 번짐(fringe) 역보정
                const inv = 1 / Math.max(0.2, ratio);
                out[sheetIdx] = Math.max(0, Math.min(255, Math.round((r - swatch.r * (1 - ratio)) * inv)));
                out[sheetIdx + 1] = Math.max(0, Math.min(255, Math.round((g - swatch.g * (1 - ratio)) * inv)));
                out[sheetIdx + 2] = Math.max(0, Math.min(255, Math.round((b - swatch.b * (1 - ratio)) * inv)));
                out[sheetIdx + 3] = nextAlpha;
                featheredPixels += 1;
              }
            }
          }
        }
      }
    }
  }

  return {
    pixels: out,
    removedPixels,
    featheredPixels,
    detectedHex: firstDetectedSwatch ? toHexColor(firstDetectedSwatch) : null,
  };
}

interface CellMetrics {
  readonly col: number;
  readonly empty: boolean;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly centroidX: number;
}

function medianOfSorted(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 === 1 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
}

/**
 * 각 행(방향) 내에서 프레임별 수평 무게중심과 접지 기준선을 중앙값에 맞춰 정렬한다.
 * 픽셀 클리핑이 절대 발생하지 않도록 셀 여백 범위 안으로 이동량을 안전하게 클램프한다.
 */
export function stabilizeSpriteSheetCellAlignment(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  frameWidth: number,
  frameHeight: number,
  directionCount: number,
  framesPerDirection: number,
): SpriteSheetStabilizeResult {
  const out = new Uint8ClampedArray(rgba.length);
  if (width <= 0 || height <= 0 || frameWidth <= 0 || frameHeight <= 0) {
    out.set(rgba);
    return { pixels: out, adjustedCells: 0, maxShiftX: 0, maxShiftY: 0 };
  }
  // 격자 바깥 여백 픽셀 보존을 위해 원본 복사 후 셀 영역만 재작성
  out.set(rgba);

  const rows = Math.max(1, Math.min(directionCount, Math.floor(height / frameHeight)));
  const cols = Math.max(1, Math.min(framesPerDirection, Math.floor(width / frameWidth)));

  let adjustedCells = 0;
  let maxShiftX = 0;
  let maxShiftY = 0;

  for (let row = 0; row < rows; row += 1) {
    const cellY0 = row * frameHeight;
    const metrics: CellMetrics[] = [];

    for (let col = 0; col < cols; col += 1) {
      const cellX0 = col * frameWidth;
      let minX = frameWidth;
      let maxX = -1;
      let minY = frameHeight;
      let maxY = -1;
      let weightedX = 0;
      let weightSum = 0;

      for (let ly = 0; ly < frameHeight; ly += 1) {
        const sy = cellY0 + ly;
        if (sy >= height) break;
        for (let lx = 0; lx < frameWidth; lx += 1) {
          const sx = cellX0 + lx;
          if (sx >= width) break;
          const a = rgba[(sy * width + sx) * 4 + 3] ?? 0;
          if (a < 24) continue;
          if (lx < minX) minX = lx;
          if (lx > maxX) maxX = lx;
          if (ly < minY) minY = ly;
          if (ly > maxY) maxY = ly;
          weightedX += (lx + 0.5) * a;
          weightSum += a;
        }
      }

      if (maxX < minX || weightSum <= 0) {
        metrics.push({ col, empty: true, minX: 0, maxX: 0, minY: 0, maxY: 0, centroidX: frameWidth / 2 });
      } else {
        metrics.push({
          col,
          empty: false,
          minX,
          maxX,
          minY,
          maxY,
          centroidX: weightedX / weightSum,
        });
      }
    }

    const active = metrics.filter((m) => !m.empty);
    if (active.length <= 1) continue;

    const sortedCentroids = active.map((m) => m.centroidX).sort((a, b) => a - b);
    const targetCentroidX = medianOfSorted(sortedCentroids);
    const sortedBottoms = active.map((m) => m.maxY).sort((a, b) => a - b);
    // 보행 중 발을 살짝 든 프레임까지 강제로 바닥에 짓누르지 않도록 상위 접지선과 2px 이상 벌어진 부양만 보정
    const targetBottomY = medianOfSorted(sortedBottoms);

    for (const cell of active) {
      const rawDx = Math.round(targetCentroidX - cell.centroidX);
      const rawBottomDiff = targetBottomY - cell.maxY;
      // 아래로 처진 프레임은 즉시 끌어올리고, 과도하게 들린 정지·오차 프레임은 부드럽게 당긴다.
      const rawDy =
        rawBottomDiff < 0
          ? Math.round(rawBottomDiff)
          : rawBottomDiff > 2
            ? Math.round(rawBottomDiff - 1)
            : 0;

      const clampedDx = Math.max(-cell.minX, Math.min(frameWidth - 1 - cell.maxX, rawDx));
      const clampedDy = Math.max(-cell.minY, Math.min(frameHeight - 1 - cell.maxY, rawDy));
      if (clampedDx === 0 && clampedDy === 0) continue;

      adjustedCells += 1;
      maxShiftX = Math.max(maxShiftX, Math.abs(clampedDx));
      maxShiftY = Math.max(maxShiftY, Math.abs(clampedDy));

      const cellX0 = cell.col * frameWidth;
      // 대상 셀 영역 초기화
      for (let ly = 0; ly < frameHeight; ly += 1) {
        const dy = cellY0 + ly;
        for (let lx = 0; lx < frameWidth; lx += 1) {
          const dstIdx = (dy * width + (cellX0 + lx)) * 4;
          out[dstIdx] = 0;
          out[dstIdx + 1] = 0;
          out[dstIdx + 2] = 0;
          out[dstIdx + 3] = 0;
        }
      }
      // 이동된 좌표로 픽셀 복사
      for (let ly = cell.minY; ly <= cell.maxY; ly += 1) {
        const targetLy = ly + clampedDy;
        if (targetLy < 0 || targetLy >= frameHeight) continue;
        const srcY = cellY0 + ly;
        const dstY = cellY0 + targetLy;
        for (let lx = cell.minX; lx <= cell.maxX; lx += 1) {
          const targetLx = lx + clampedDx;
          if (targetLx < 0 || targetLx >= frameWidth) continue;
          const srcIdx = (srcY * width + (cellX0 + lx)) * 4;
          const dstIdx = (dstY * width + (cellX0 + targetLx)) * 4;
          out[dstIdx] = rgba[srcIdx] ?? 0;
          out[dstIdx + 1] = rgba[srcIdx + 1] ?? 0;
          out[dstIdx + 2] = rgba[srcIdx + 2] ?? 0;
          out[dstIdx + 3] = rgba[srcIdx + 3] ?? 0;
        }
      }
    }
  }

  return { pixels: out, adjustedCells, maxShiftX, maxShiftY };
}

/**
 * 로드된 `HTMLImageElement`에 순수 RGBA8 픽셀 변환을 적용하고 새 PNG data URL을 반환한다.
 */
export function runSpriteSheetCanvasPixelTransform<T extends { readonly pixels: Uint8ClampedArray }>(
  img: HTMLImageElement,
  transform: (rgba: Uint8ClampedArray, width: number, height: number) => T,
): (T & { readonly dataUrl: string }) | null {
  if (typeof document === "undefined" || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = transform(imageData.data, canvas.width, canvas.height);
  const outData = new ImageData(new Uint8ClampedArray(result.pixels), canvas.width, canvas.height);
  ctx.putImageData(outData, 0, 0);
  return {
    ...result,
    dataUrl: canvas.toDataURL("image/png"),
  };
}
