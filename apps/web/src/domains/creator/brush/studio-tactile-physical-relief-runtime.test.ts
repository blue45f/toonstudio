import { afterEach, describe, expect, it } from "vitest";

import { studioLiveReliefPreviewKey } from "../live/studio-live-dynamic-relief-preview-receipt";
import {
  resetStudioDocumentPaperSurface,
  setStudioDocumentPaperSurface,
} from "./studio-paper-granulation-runtime";
import {
  applyStudioTactilePhysicalReliefToRgba,
  applyStudioTactileReliefToTileContext,
  cycleStudioTactileReliefMode,
  getStudioTactileReliefMode,
  hydrateInteractiveStudioTactileReliefMode,
  resetStudioTactileReliefRuntimeForTests,
  resolveStudioTactileReliefProfileForBrush,
  sampleDeterministicPaperToothHeight,
  setStudioTactileReliefMode,
} from "./studio-tactile-physical-relief-runtime";

function createSoftCircleRgba(
  size: number,
  color: readonly [number, number, number],
  maxAlpha = 235,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const cx = (size - 1) * 0.5;
  const cy = (size - 1) * 0.5;
  const radius = size * 0.36;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist >= radius) continue;
      const t = 1 - dist / radius;
      const smooth = t * t * (3 - 2 * t);
      const idx = (y * size + x) * 4;
      rgba[idx] = color[0];
      rgba[idx + 1] = color[1];
      rgba[idx + 2] = color[2];
      rgba[idx + 3] = Math.round(smooth * maxAlpha);
    }
  }
  return rgba;
}

describe("studio-tactile-physical-relief-runtime", () => {
  afterEach(() => {
    resetStudioTactileReliefRuntimeForTests();
    resetStudioDocumentPaperSurface();
  });

  it("매체별 브러시 ID를 정확한 2.5D 실물 질감 프로파일로 매핑하고 선화 펜은 무변형으로 유지한다", () => {
    expect(resolveStudioTactileReliefProfileForBrush("oil")).toBe("impasto-oil");
    expect(resolveStudioTactileReliefProfileForBrush("watercolor")).toBe("watercolor-granulation");
    expect(resolveStudioTactileReliefProfileForBrush("ink-wash")).toBe("watercolor-granulation");
    expect(resolveStudioTactileReliefProfileForBrush("pencil")).toBe("dry-contact-tooth");
    expect(resolveStudioTactileReliefProfileForBrush("dry-media")).toBe("dry-contact-tooth");
    expect(resolveStudioTactileReliefProfileForBrush("pastel")).toBe("dry-contact-tooth");
    expect(resolveStudioTactileReliefProfileForBrush("brush")).toBe("wet-bristle-ink");
    expect(resolveStudioTactileReliefProfileForBrush("gpen")).toBe("none");
    expect(resolveStudioTactileReliefProfileForBrush("pen")).toBe("none");
  });

  it("단위 테스트 기본 모드는 off로 기존 바이트 동결 계약을 보존하고 대화형 하이드레이션 시 sculpted로 전환된다", () => {
    expect(getStudioTactileReliefMode()).toBe("off");
    expect(hydrateInteractiveStudioTactileReliefMode()).toBe("sculpted");
    expect(cycleStudioTactileReliefMode()).toBe("vivid");
    expect(cycleStudioTactileReliefMode()).toBe("off");
    expect(cycleStudioTactileReliefMode()).toBe("sculpted");
  });

  it("유화 임파스토(impasto-oil)는 좌상단 35° 측면 광원 쪽이 밝고 우하단 이랑이 어두운 실측 3D 명암 대비를 만든다", () => {
    const size = 64;
    const rgba = createSoftCircleRgba(size, [180, 96, 58], 240);
    const touched = applyStudioTactilePhysicalReliefToRgba(rgba, {
      width: size,
      height: size,
      profile: "impasto-oil",
      mode: "sculpted",
      worldOriginX: 10,
      worldOriginY: 20,
      worldScale: 1,
      paperSeed: 7,
    });
    expect(touched).toBeGreaterThan(200);

    // 좌상단(광원 방향) 경사 vs 우하단(그림자 방향) 경사 평균 휘도 비교
    let litSum = 0;
    let litCount = 0;
    let shadowSum = 0;
    let shadowCount = 0;
    const c = size * 0.5;
    for (let y = 14; y < size - 14; y += 1) {
      for (let x = 14; x < size - 14; x += 1) {
        const idx = (y * size + x) * 4;
        if ((rgba[idx + 3] ?? 0) < 90) continue;
        const luma = 0.299 * (rgba[idx] ?? 0) + 0.587 * (rgba[idx + 1] ?? 0) + 0.114 * (rgba[idx + 2] ?? 0);
        if (x < c - 3 && y < c - 3) {
          litSum += luma;
          litCount += 1;
        } else if (x > c + 3 && y > c + 3) {
          shadowSum += luma;
          shadowCount += 1;
        }
      }
    }
    expect(litCount).toBeGreaterThan(20);
    expect(shadowCount).toBeGreaterThan(20);
    expect(litSum / litCount).toBeGreaterThan(shadowSum / shadowCount + 8);
  });

  it("수채화(watercolor-granulation)는 가장자리 물고임(Coffee-Ring Backrun)이 중심부보다 진하게 응집된다", () => {
    const size = 64;
    // 내부는 평탄(alpha=200), 경계는 급격히 하강하는 수채 물웅덩이 마스크
    const rgba = new Uint8ClampedArray(size * size * 4);
    const c = (size - 1) * 0.5;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const d = Math.hypot(x - c, y - c);
        if (d > 22) continue;
        const a = d <= 17 ? 200 : Math.round(((22 - d) / 5) * 200);
        const idx = (y * size + x) * 4;
        rgba[idx] = 88;
        rgba[idx + 1] = 152;
        rgba[idx + 2] = 224;
        rgba[idx + 3] = a;
      }
    }
    applyStudioTactilePhysicalReliefToRgba(rgba, {
      width: size,
      height: size,
      profile: "watercolor-granulation",
      mode: "vivid",
      paperSeed: 11,
    });

    let centerLuma = 0;
    let centerCount = 0;
    let rimLuma = 0;
    let rimCount = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const d = Math.hypot(x - c, y - c);
        const idx = (y * size + x) * 4;
        if ((rgba[idx + 3] ?? 0) < 40) continue;
        const luma = 0.299 * (rgba[idx] ?? 0) + 0.587 * (rgba[idx + 1] ?? 0) + 0.114 * (rgba[idx + 2] ?? 0);
        if (d < 9) {
          centerLuma += luma;
          centerCount += 1;
        } else if (d >= 17.5 && d <= 20.5) {
          rimLuma += luma;
          rimCount += 1;
        }
      }
    }
    expect(centerCount).toBeGreaterThan(20);
    expect(rimCount).toBeGreaterThan(20);
    // 가장자리가 중심보다 눈에 띄게 어둡고 진하게 응집됨
    expect(rimLuma / rimCount).toBeLessThan(centerLuma / centerCount - 10);
  });

  it("연필·목탄(dry-contact-tooth)은 종이 봉우리(Peak)에 더 진하게 남고 골짜기(Valley)에 미세 여백을 만든다", () => {
    const size = 48;
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i += 1) {
      rgba[i * 4] = 64;
      rgba[i * 4 + 1] = 64;
      rgba[i * 4 + 2] = 68;
      rgba[i * 4 + 3] = 140;
    }
    applyStudioTactilePhysicalReliefToRgba(rgba, {
      width: size,
      height: size,
      profile: "dry-contact-tooth",
      mode: "sculpted",
      worldOriginX: 0,
      worldOriginY: 0,
      worldScale: 1,
      paperSeed: 19,
    });

    let peakAlpha = 0;
    let peakCount = 0;
    let valleyAlpha = 0;
    let valleyCount = 0;
    for (let y = 2; y < size - 2; y += 1) {
      for (let x = 2; x < size - 2; x += 1) {
        const tooth = sampleDeterministicPaperToothHeight(x, y, 19);
        const a = rgba[(y * size + x) * 4 + 3] ?? 0;
        if (tooth > 0.62) {
          peakAlpha += a;
          peakCount += 1;
        } else if (tooth < 0.38) {
          valleyAlpha += a;
          valleyCount += 1;
        }
      }
    }
    expect(peakCount).toBeGreaterThan(10);
    expect(valleyCount).toBeGreaterThan(10);
    expect(peakAlpha / peakCount).toBeGreaterThan(valleyAlpha / valleyCount + 8);
  });

  it("스텁 컨텍스트(getImageData 부재)나 off 모드에서는 안전하게 원본 픽셀을 건드리지 않고 false를 반환한다", () => {
    setStudioTactileReliefMode("off");
    expect(
      applyStudioTactileReliefToTileContext({}, {
        width: 32,
        height: 32,
        brushIdOrFamily: "oil",
        worldOriginX: 0,
        worldOriginY: 0,
        worldScale: 1,
      }),
    ).toBe(false);

    setStudioTactileReliefMode("sculpted");
    expect(
      applyStudioTactileReliefToTileContext({}, {
        width: 32,
        height: 32,
        brushIdOrFamily: "oil",
        worldOriginX: 0,
        worldOriginY: 0,
        worldScale: 1,
      }),
    ).toBe(false);
  });

  it("풀링된 버퍼가 이전 타일 잔류값을 투명 픽셀 이웃으로 누출하지 않는다", () => {
    for (const profile of ["dry-contact-tooth", "watercolor-granulation"] as const) {
      const size = 24;
      const sparse = new Uint8ClampedArray(size * size * 4);
      const off = (12 * size + 12) * 4;
      sparse[off] = 90; sparse[off + 1] = 110; sparse[off + 2] = 130; sparse[off + 3] = 180;
      const clean = new Uint8ClampedArray(sparse);
      resetStudioTactileReliefRuntimeForTests();
      applyStudioTactilePhysicalReliefToRgba(clean, { width: size, height: size, profile, mode: "vivid", paperSeed: 5 });

      const dense = createSoftCircleRgba(size, [200, 120, 60], 255);
      applyStudioTactilePhysicalReliefToRgba(dense, { width: size, height: size, profile, mode: "vivid", paperSeed: 99 });
      const afterDense = new Uint8ClampedArray(sparse);
      applyStudioTactilePhysicalReliefToRgba(afterDense, { width: size, height: size, profile, mode: "vivid", paperSeed: 5 });
      expect(afterDense).toEqual(clean);
    }
  });

  it("빈 타일은 즉시 0을 반환하며, 듬성한 스트로크의 활성 bbox 클램프는 4종 프로파일 모두 경계 픽셀까지 보존한다", () => {
    const empty = new Uint8ClampedArray(64 * 64 * 4);
    for (const profile of ["impasto-oil", "wet-bristle-ink", "watercolor-granulation", "dry-contact-tooth"] as const) {
      expect(
        applyStudioTactilePhysicalReliefToRgba(empty, {
          width: 64,
          height: 64,
          profile,
          mode: "vivid",
          paperSeed: 11,
        }),
      ).toBe(0);
    }
    expect(empty.every((v) => v === 0)).toBe(true);

    // Corner-adjacent and interior sparse opaque pixels verify 1px Sobel halo & clamp-to-edge behavior
    const w = 48;
    const h = 48;
    const sparse = new Uint8ClampedArray(w * h * 4);
    const coords = [[0, 0], [1, 0], [0, 1], [47, 47], [20, 20], [21, 20], [20, 21], [21, 21]] as const;
    for (const [x, y] of coords) {
      const p = (y * w + x) * 4;
      sparse[p] = 160; sparse[p + 1] = 100; sparse[p + 2] = 70; sparse[p + 3] = 220;
    }
    for (const profile of ["impasto-oil", "wet-bristle-ink"] as const) {
      const out = new Uint8ClampedArray(sparse);
      const touched = applyStudioTactilePhysicalReliefToRgba(out, {
        width: w,
        height: h,
        profile,
        mode: "vivid",
        paperSeed: 13,
      });
      expect(touched).toBe(coords.length);
      // Pixels strictly outside the 1px halo of every opaque pixel stay untouched.
      const untouchedIdx = (10 * w + 10) * 4;
      expect(Array.from(out.subarray(untouchedIdx, untouchedIdx + 4))).toEqual([0, 0, 0, 0]);
      // Active corner pixel still shaded without error.
      expect(out[3]).toBe(220);
    }
  });

  it("문서 종이 종류(bristol · cold-press · rough · linen-canvas · washi · sanded-pastel)마다 고유한 요철 높이장과 릴리프를 만든다", () => {
    const kinds = ["bristol", "cold-press", "rough", "linen-canvas", "washi", "sanded-pastel"] as const;
    const size = 40;
    const base = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i += 1) {
      base[i * 4] = 84; base[i * 4 + 1] = 84; base[i * 4 + 2] = 90; base[i * 4 + 3] = 160;
    }
    const outputs = new Map<string, Uint8ClampedArray>();
    const toothStd = new Map<string, number>();

    for (const kind of kinds) {
      setStudioDocumentPaperSurface({ kind, seed: 13 });
      const buf = new Uint8ClampedArray(base);
      applyStudioTactilePhysicalReliefToRgba(buf, {
        width: size, height: size, profile: "dry-contact-tooth", mode: "sculpted",
      });
      outputs.set(kind, buf);

      let sum = 0, sumSq = 0;
      const n = 32 * 32;
      for (let y = 0; y < 32; y += 1) {
        for (let x = 0; x < 32; x += 1) {
          const t = sampleDeterministicPaperToothHeight(x, y, 13, kind);
          sum += t; sumSq += t * t;
        }
      }
      toothStd.set(kind, Math.sqrt(Math.max(0, sumSq / n - (sum / n) ** 2)));
    }

    // 매끈한 브리스톨지는 거친 황목(rough)보다 요철 표준편차가 뚜렷이 작아야 한다.
    expect(toothStd.get("bristol")!).toBeLessThan(toothStd.get("rough")! * 0.55);

    // 모든 종이 쌍이 실질적으로 다른 릴리프 픽셀을 생성한다.
    for (let i = 0; i < kinds.length; i += 1) {
      for (let j = i + 1; j < kinds.length; j += 1) {
        const a = outputs.get(kinds[i]!)!;
        const b = outputs.get(kinds[j]!)!;
        let totalDiff = 0;
        for (let k = 0; k < a.length; k += 1) totalDiff += Math.abs(a[k]! - b[k]!);
        expect(totalDiff / (size * size), `${kinds[i]} vs ${kinds[j]}`).toBeGreaterThan(2);
      }
    }
  });

  it("임파스토 붓결은 22.4° 고정 사선이 아니라 실제 획 방향(가로·세로)을 따라 이방성으로 정렬되며 인접 타일 경계에 이음새가 없다", () => {
    const paintDomedStroke = (w: number, h: number, horizontal: boolean): Uint8ClampedArray => {
      const rgba = new Uint8ClampedArray(w * h * 4);
      const halfSpan = 8;
      const center = (horizontal ? h : w) * 0.5;
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const along = horizontal ? x : y;
          const across = Math.abs((horizontal ? y : x) - center);
          if (along < 4 || along >= (horizontal ? w : h) - 4 || across >= halfSpan) continue;
          const profile = Math.cos((across / halfSpan) * (Math.PI * 0.5));
          const p = (y * w + x) * 4;
          rgba[p] = 148; rgba[p + 1] = 112; rgba[p + 2] = 92;
          rgba[p + 3] = Math.round(90 + 155 * profile);
        }
      }
      return rgba;
    };
    const luma = (buf: Uint8ClampedArray, w: number, x: number, y: number): number => {
      const p = (y * w + x) * 4;
      return 0.299 * buf[p]! + 0.587 * buf[p + 1]! + 0.114 * buf[p + 2]!;
    };

    const hBuf = paintDomedStroke(80, 28, true);
    applyStudioTactilePhysicalReliefToRgba(hBuf, {
      width: 80, height: 28, profile: "impasto-oil", mode: "vivid", paperKind: "bristol", paperSeed: 5,
    });
    let hDx = 0, hDy = 0;
    for (let y = 8; y < 20; y += 1) {
      for (let x = 14; x < 66; x += 1) {
        hDx += Math.abs(luma(hBuf, 80, x + 1, y) - luma(hBuf, 80, x, y));
        hDy += Math.abs(luma(hBuf, 80, x, y + 1) - luma(hBuf, 80, x, y));
      }
    }
    // 가로 획: 붓결 이랑이 가로로 뻗으므로 세로(수직) 방향 명암 변화가 가로 방향보다 커야 한다.
    expect(hDy).toBeGreaterThan(hDx * 1.4);

    const vBuf = paintDomedStroke(28, 80, false);
    applyStudioTactilePhysicalReliefToRgba(vBuf, {
      width: 28, height: 80, profile: "impasto-oil", mode: "vivid", paperKind: "bristol", paperSeed: 5,
    });
    let vDx = 0, vDy = 0;
    for (let y = 14; y < 66; y += 1) {
      for (let x = 8; x < 20; x += 1) {
        vDx += Math.abs(luma(vBuf, 28, x + 1, y) - luma(vBuf, 28, x, y));
        vDy += Math.abs(luma(vBuf, 28, x, y + 1) - luma(vBuf, 28, x, y));
      }
    }
    // 세로 획: 붓결 이랑이 세로로 뻗으므로 가로(수평) 방향 명암 변화가 세로 방향보다 커야 한다.
    expect(vDx).toBeGreaterThan(vDy * 1.4);

    // MAJOR #3 회귀: 큰 월드 좌표(wx=10000)에서 한 가로 획을 두 인접 서브타일(4px 블리드)로 나눠 렌더링해도 경계 이음새가 0이다.
    const fullW = 96, fullH = 28;
    const baseFull = paintDomedStroke(fullW, fullH, true);
    const fullOut = new Uint8ClampedArray(baseFull);
    applyStudioTactilePhysicalReliefToRgba(fullOut, {
      width: fullW, height: fullH, profile: "impasto-oil", mode: "vivid",
      worldOriginX: 10_000, worldOriginY: 4_000, worldScale: 1, paperKind: "cold-press", paperSeed: 17,
    });
    const cropRect = (sx: number, sw: number): Uint8ClampedArray => {
      const sub = new Uint8ClampedArray(sw * fullH * 4);
      for (let y = 0; y < fullH; y += 1) {
        sub.set(baseFull.subarray((y * fullW + sx) * 4, (y * fullW + sx + sw) * 4), y * sw * 4);
      }
      return sub;
    };
    const bleed = 4, splitX = 48;
    const leftSub = cropRect(0, splitX + bleed);
    applyStudioTactilePhysicalReliefToRgba(leftSub, {
      width: splitX + bleed, height: fullH, profile: "impasto-oil", mode: "vivid",
      worldOriginX: 10_000, worldOriginY: 4_000, worldScale: 1, paperKind: "cold-press", paperSeed: 17,
      innerX: 0, innerY: 0, innerWidth: splitX, innerHeight: fullH,
    });
    const rightSub = cropRect(splitX - bleed, fullW - (splitX - bleed));
    const rightW = fullW - (splitX - bleed);
    applyStudioTactilePhysicalReliefToRgba(rightSub, {
      width: rightW, height: fullH, profile: "impasto-oil", mode: "vivid",
      worldOriginX: 10_000 + (splitX - bleed), worldOriginY: 4_000, worldScale: 1, paperKind: "cold-press", paperSeed: 17,
      innerX: bleed, innerY: 0, innerWidth: fullW - splitX, innerHeight: fullH,
    });
    for (let y = 0; y < fullH; y += 1) {
      for (let x = splitX - 2; x < splitX; x += 1) {
        const lOff = (y * (splitX + bleed) + x) * 4, fOff = (y * fullW + x) * 4;
        expect(Array.from(leftSub.subarray(lOff, lOff + 4))).toEqual(Array.from(fullOut.subarray(fOff, fOff + 4)));
      }
      for (let x = splitX; x < splitX + 2; x += 1) {
        const rOff = (y * rightW + (x - (splitX - bleed))) * 4, fOff = (y * fullW + x) * 4;
        expect(Array.from(rightSub.subarray(rOff, rOff + 4))).toEqual(Array.from(fullOut.subarray(fOff, fOff + 4)));
      }
    }
  });

  it("라이브 릴리프 프리뷰 캐시 키는 같은 paper.seed라도 paper.kind가 달라지면 갱신된다", () => {
    setStudioTactileReliefMode("sculpted");
    setStudioDocumentPaperSurface({ kind: "bristol", seed: 13 });
    const bristolKey = studioLiveReliefPreviewKey(1, "oil");
    setStudioDocumentPaperSurface({ kind: "rough", seed: 13 });
    const roughKey = studioLiveReliefPreviewKey(1, "oil");
    setStudioDocumentPaperSurface({ kind: "linen-canvas", seed: 13 });
    const linenKey = studioLiveReliefPreviewKey(1, "oil");
    expect(new Set([bristolKey, roughKey, linenKey]).size).toBe(3);
  });

  it("어두운 유화 안료에서도 무채 회색 대신 난색 하이라이트(#FFF6E5)와 채도 보존 한색 섀도우(#C8D8F0)를 만든다", () => {
    const size = 64;
    const baseColor: readonly [number, number, number] = [92, 86, 108];
    const rgba = createSoftCircleRgba(size, baseColor, 240);
    applyStudioTactilePhysicalReliefToRgba(rgba, {
      width: size, height: size, profile: "impasto-oil", mode: "vivid", paperSeed: 7,
    });

    let warmLitCount = 0, warmRedBias = 0;
    let coolShadowCount = 0, coolBlueRetention = 0;
    const baseLuma = 0.299 * baseColor[0] + 0.587 * baseColor[1] + 0.114 * baseColor[2];
    for (let y = 12; y < size - 12; y += 1) {
      for (let x = 12; x < size - 12; x += 1) {
        const p = (y * size + x) * 4;
        if ((rgba[p + 3] ?? 0) < 120) continue;
        const r = rgba[p]!, g = rgba[p + 1]!, b = rgba[p + 2]!;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > baseLuma + 10) {
          warmLitCount += 1;
          warmRedBias += (r - baseColor[0]) - (b - baseColor[2]);
        } else if (lum < baseLuma - 10) {
          coolShadowCount += 1;
          coolBlueRetention += b / baseColor[2] - r / baseColor[0];
        }
      }
    }
    expect(warmLitCount).toBeGreaterThan(25);
    expect(coolShadowCount).toBeGreaterThan(25);
    expect(warmRedBias / warmLitCount).toBeGreaterThan(1.5);
    expect(coolBlueRetention / coolShadowCount).toBeGreaterThan(0.02);
  });
});
