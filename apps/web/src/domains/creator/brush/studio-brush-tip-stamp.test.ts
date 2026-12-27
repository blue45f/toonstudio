import { describe, expect, it } from "vitest";

import {
  planStudioDynamicBrush,
  normalizeStudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";
import {
  buildStudioBrushTipAlphaMap,
  countStudioBrushTipStampSamples,
  DEFAULT_STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE,
  STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE,
  STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_MAX_CHARS,
  STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_SOURCE_MAX_CHARS,
  STUDIO_BRUSH_TIP_ALPHA_MAP_CACHE_LIMIT,
  STUDIO_BRUSH_TIP_ALPHA_MAP_MAX_BYTES,
  STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE,
  decodeStudioBrushTipAlphaMapBase64,
  encodeStudioBrushTipAlphaMapBase64,
  isStudioBrushTipParametricShapeId,
  normalizeStudioBrushTipParametricSettings,
  normalizeStudioBrushTipSettings,
  planStudioBrushTipStamp,
  planStudioBrushTipStampWorldSamples,
  sampleStudioBrushTipProceduralAlpha,
  studioBrushTipAlphaMapToBase64,
  studioBrushTipUsesSolidEllipse,
  visitStudioBrushTipStampSamples,
} from "./studio-brush-tip-stamp";

describe("studio brush tip alpha maps", () => {
  it("normalizes unknown tip payloads to safe round defaults", () => {
    const tip = normalizeStudioBrushTipSettings({
      shape: "not-a-shape",
      softness: 9,
      alphaMapSize: 2,
      alphaMapBase64: "%%%",
    });
    expect(tip).toEqual({
      shape: "round",
      softness: 1,
      alphaMapSize: 8,
      alphaMapBase64: null,
    });
    expect(studioBrushTipUsesSolidEllipse(tip)).toBe(true);
  });

  it("round-trips a custom PNG-alpha payload as base64 bytes", () => {
    const size = 12;
    const bytes = new Uint8Array(size * size);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 17) % 256;
    const encoded = encodeStudioBrushTipAlphaMapBase64(bytes);
    const decoded = decodeStudioBrushTipAlphaMapBase64(encoded);
    expect(decoded).not.toBeNull();
    expect(Array.from(decoded!)).toEqual(Array.from(bytes));

    const tip = normalizeStudioBrushTipSettings({
      shape: "grain",
      softness: 0,
      alphaMapBase64: encoded,
      alphaMapSize: size,
    });
    expect(tip.alphaMapBase64).toBe(encoded);
    expect(studioBrushTipUsesSolidEllipse(tip)).toBe(false);

    const map = buildStudioBrushTipAlphaMap(tip);
    expect(map.custom).toBe(true);
    expect(map.size).toBe(size);
    expect(map.alphas[0]).toBeCloseTo(bytes[0]! / 255, 5);
    expect(map.alphas[bytes.length - 1]).toBeCloseTo(bytes[bytes.length - 1]! / 255, 5);
  });

  it("keeps the no-argument procedural-to-custom helper inside the document boundary", () => {
    const payload = studioBrushTipAlphaMapToBase64("grain");
    expect(payload.alphaMapSize).toBe(STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE);
    const normalized = normalizeStudioBrushTipSettings({
      shape: "grain",
      ...payload,
    });
    expect(normalized.alphaMapBase64).toBe(payload.alphaMapBase64);
    expect(buildStudioBrushTipAlphaMap(normalized)).toMatchObject({
      custom: true,
      size: STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE,
    });
  });

  it("separates high-resolution procedural tips from bounded document payloads", () => {
    const normalized = normalizeStudioBrushTipSettings({
      shape: "grain",
    });
    const procedural = buildStudioBrushTipAlphaMap(normalized);
    expect(normalized.alphaMapSize).toBe(
      DEFAULT_STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE,
    );
    expect(procedural.size).toBe(DEFAULT_STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE);
    expect(STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE_RANGE.max).toBeGreaterThanOrEqual(
      DEFAULT_STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE,
    );
    expect(DEFAULT_STUDIO_BRUSH_TIP_ALPHA_MAP_SIZE).toBeGreaterThan(
      STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE,
    );
    // A 200px nib no longer magnifies one source texel into the old ~8px block.
    expect(200 / procedural.size).toBeLessThanOrEqual(1.6);

    const oversizedCustomBytes = new Uint8Array(
      (STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE + 1) ** 2,
    );
    oversizedCustomBytes.fill(255);
    const custom = normalizeStudioBrushTipSettings({
      shape: "grain",
      alphaMapSize: STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE + 1,
      alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(
        oversizedCustomBytes,
      ),
    });
    expect(custom.alphaMapBase64).toBeNull();
    expect(buildStudioBrushTipAlphaMap(custom).custom).toBe(false);
  });

  it("rejects oversized encoded alpha maps before allocating decoded output", () => {
    const maximumBytes = new Uint8Array(STUDIO_BRUSH_TIP_ALPHA_MAP_MAX_BYTES);
    maximumBytes.fill(255);
    const maximumPayload = encodeStudioBrushTipAlphaMapBase64(maximumBytes);
    expect(maximumPayload).toHaveLength(STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_MAX_CHARS);
    expect(decodeStudioBrushTipAlphaMapBase64(maximumPayload)).toHaveLength(maximumBytes.length);

    const decodedOverflow = `${maximumPayload.slice(0, -4)}AAAA`;
    expect(decodeStudioBrushTipAlphaMapBase64(decodedOverflow)).toBeNull();
    expect(decodeStudioBrushTipAlphaMapBase64(
      "A".repeat(STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_MAX_CHARS + 4)
    )).toBeNull();
    expect(decodeStudioBrushTipAlphaMapBase64(
      " \n".repeat(Math.ceil(STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_SOURCE_MAX_CHARS / 2) + 1)
    )).toBeNull();
  });

  it("reuses decoded and softened alpha maps with a bounded LRU", () => {
    const size = 8;
    const firstBytes = new Uint8Array(size * size);
    firstBytes[7] = 255;
    const firstTip = {
      shape: "grain" as const,
      softness: 0.314159,
      alphaMapSize: size,
      alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(firstBytes),
    };
    const first = buildStudioBrushTipAlphaMap(firstTip);
    expect(buildStudioBrushTipAlphaMap({ ...firstTip })).toBe(first);

    for (let index = 0; index < STUDIO_BRUSH_TIP_ALPHA_MAP_CACHE_LIMIT; index++) {
      const bytes = new Uint8Array(size * size);
      bytes[index % bytes.length] = 192;
      bytes[(index * 7 + 3) % bytes.length] = index + 1;
      buildStudioBrushTipAlphaMap({
        shape: "hard",
        softness: index / STUDIO_BRUSH_TIP_ALPHA_MAP_CACHE_LIMIT,
        alphaMapSize: size,
        alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(bytes),
      });
    }

    // 같은 설정 객체의 캐시와 내용 키 LRU는 별개다.
    expect(buildStudioBrushTipAlphaMap(firstTip)).toBe(first);
    const rebuilt = buildStudioBrushTipAlphaMap({ ...firstTip });
    expect(rebuilt).not.toBe(first);
    expect(Array.from(rebuilt.alphas)).toEqual(Array.from(first.alphas));
  });

  it("invalidates the identity cache when a live tip setting changes", () => {
    const bytes = new Uint8Array(64);
    bytes[27] = 255;
    const tip = { alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(bytes), alphaMapSize: 8, softness: 0 };
    const sharp = buildStudioBrushTipAlphaMap(tip);
    expect(buildStudioBrushTipAlphaMap(tip)).toBe(sharp);
    tip.softness = 1;
    const soft = buildStudioBrushTipAlphaMap(tip);
    expect(soft).not.toBe(sharp);
    expect(soft.alphas[26]).toBeGreaterThan(sharp.alphas[26] ?? 0);
    expect(buildStudioBrushTipAlphaMap({ ...tip })).toBe(soft);
  });

  it("applies the edge-softness control to imported PNG alpha without mutating its payload", () => {
    const size = 8;
    const bytes = new Uint8Array(size * size);
    bytes[3 * size + 3] = 255;
    bytes[3 * size + 4] = 255;
    bytes[4 * size + 3] = 255;
    bytes[4 * size + 4] = 255;
    const alphaMapBase64 = encodeStudioBrushTipAlphaMapBase64(bytes);
    const sharp = buildStudioBrushTipAlphaMap({ alphaMapBase64, alphaMapSize: size, softness: 0 });
    const soft = buildStudioBrushTipAlphaMap({ alphaMapBase64, alphaMapSize: size, softness: 1 });

    expect(sharp.alphas[3 * size + 2]).toBe(0);
    expect(soft.alphas[3 * size + 2]).toBeGreaterThan(0);
    expect(soft.alphas[3 * size + 3]).toBeLessThan(sharp.alphas[3 * size + 3]!);
    expect(normalizeStudioBrushTipSettings({ alphaMapBase64, alphaMapSize: size, softness: 1 }).alphaMapBase64)
      .toBe(alphaMapBase64);
  });

  it("builds distinct procedural alpha shapes with zero outside the tip", () => {
    const shapes = [
      "round",
      "soft",
      "hard",
      "flake",
      "grain",
      "bristle",
      "sponge",
      "sumi",
      "halftone",
      "star",
    ] as const;
    for (const shape of shapes) {
      expect(sampleStudioBrushTipProceduralAlpha(shape, 2, 0, 0.3)).toBe(0);
      expect(sampleStudioBrushTipProceduralAlpha(shape, 0, 0, 0.3)).toBeGreaterThan(0.2);
    }
    expect(sampleStudioBrushTipProceduralAlpha("hard", 0, 0, 0)).toBe(1);
    expect(sampleStudioBrushTipProceduralAlpha("soft", 0.2, 0, 0.9))
      .toBeLessThan(sampleStudioBrushTipProceduralAlpha("hard", 0.2, 0, 0));
  });

  it("keeps a soft tip's centre at full energy while softness changes only radial falloff", () => {
    for (const softness of [0, 0.25, 0.5, 0.75, 1]) {
      expect(sampleStudioBrushTipProceduralAlpha("soft", 0, 0, softness)).toBe(1);
      // Even-sized maps do not contain the analytic centre texel; their sampled peak is normalized
      // so map resolution cannot make the same airbrush unexpectedly fainter.
      expect(Math.max(...buildStudioBrushTipAlphaMap({
        shape: "soft",
        softness,
        alphaMapSize: 24,
      }).alphas)).toBe(1);
    }
    const nearEdgeAtHarderSetting = sampleStudioBrushTipProceduralAlpha(
      "soft",
      0.72,
      0,
      0
    );
    const nearEdgeAtSofterSetting = sampleStudioBrushTipProceduralAlpha(
      "soft",
      0.72,
      0,
      1
    );
    expect(nearEdgeAtSofterSetting).toBeLessThan(nearEdgeAtHarderSetting);
  });

  it("ships visually distinct texture signatures for every bundled tip", () => {
    const signatures = new Set(
      ["round", "soft", "hard", "flake", "grain", "bristle", "sponge", "sumi", "halftone", "star"]
        .map((shape) => [
          [0, 0],
          [0.18, 0.11],
          [0.42, -0.27],
          [-0.58, 0.21],
          [0.73, -0.08],
        ].map(([x, y]) => Math.round(sampleStudioBrushTipProceduralAlpha(
          shape as Parameters<typeof sampleStudioBrushTipProceduralAlpha>[0],
          x!,
          y!,
          0.32
        ) * 255)).join(","))
    );

    expect(signatures.size).toBe(10);
  });
});

describe("studio brush tip stamp planner", () => {
  it("honors dab size, angle, roundness and produces deterministic samples", () => {
    const dab = {
      x: 40,
      y: 20,
      size: 16,
      angle: 90,
      roundness: 0.5,
      opacity: 1,
      flow: 1,
    };
    const tip = { shape: "flake" as const, softness: 0.3 };
    const first = planStudioBrushTipStamp(dab, tip, { grid: 7 });
    const second = planStudioBrushTipStamp(dab, tip, { grid: 7 });
    expect(first).toEqual(second);
    expect(countStudioBrushTipStampSamples(tip, { grid: 7 })).toBe(first.samples.length);
    expect(first.samples.length).toBeGreaterThan(4);
    for (const sample of first.samples) {
      expect(sample.alpha).toBeGreaterThan(0);
      expect(sample.alpha).toBeLessThanOrEqual(1);
      expect(Number.isFinite(sample.dx)).toBe(true);
      expect(Number.isFinite(sample.dy)).toBe(true);
    }
    // 90° rotation + roundness 0.5 should stretch along Y in world space more than X.
    const maxAbsDx = Math.max(...first.samples.map((sample) => Math.abs(sample.dx)));
    const maxAbsDy = Math.max(...first.samples.map((sample) => Math.abs(sample.dy)));
    expect(maxAbsDy).toBeGreaterThan(maxAbsDx);
  });

  it("emits the exact plan sequence through the allocation-free sample visitor", () => {
    const size = 8;
    const bytes = new Uint8Array(size * size);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = index % 3 === 0 ? 255 : index % 5 === 0 ? 96 : 0;
    }
    const tip = {
      shape: "grain" as const,
      softness: 0.2,
      alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(bytes),
      alphaMapSize: size,
    };
    const map = buildStudioBrushTipAlphaMap(tip);

    for (const grid of [3, 5, 7]) {
      for (const dab of [
        { x: 10, y: 20, size: 5, angle: 0, roundness: 1, opacity: 1, flow: 1 },
        { x: -4, y: 8, size: 19, angle: 37, roundness: 0.42, opacity: 0.7, flow: 0.8 },
      ]) {
        const plan = planStudioBrushTipStamp(dab, tip, { alphaMap: map, grid });
        const visited: typeof plan.samples = [];
        const count = visitStudioBrushTipStampSamples(
          dab,
          map,
          (dx, dy, alpha, radius) => visited.push({ dx, dy, alpha, radius }),
          { grid }
        );
        expect(count).toBe(plan.samples.length);
        expect(visited).toEqual(plan.samples);
      }
    }
  });

  it("reuses an immutable alpha-grid template without rescanning texture pixels per dab", () => {
    const size = 8;
    let alphaReads = 0;
    const alphas = new Proxy(
      Array.from({ length: size * size }, (_, index) => (
        index % size >= 2 && index % size <= 5 ? 0.8 : 0
      )),
      {
        get(target, property, receiver) {
          if (typeof property === "string" && /^\d+$/.test(property)) alphaReads += 1;
          return Reflect.get(target, property, receiver);
        },
      }
    ) as unknown as Float32Array;
    const alphaMap = {
      size,
      alphas,
      shape: "grain" as const,
      softness: 0.2,
      custom: true,
      revision: "immutable-proxy-v1",
    };
    const dab = {
      x: 12,
      y: 18,
      size: 20,
      angle: 25,
      roundness: 0.6,
      opacity: 0.9,
      flow: 0.7,
    };
    const tip = { shape: "grain" as const, softness: 0.2 };

    const first = planStudioBrushTipStamp(dab, tip, { alphaMap, grid: 9 });
    const firstPassReads = alphaReads;
    const second = planStudioBrushTipStamp(dab, tip, { alphaMap, grid: 9 });

    expect(firstPassReads).toBeGreaterThan(0);
    expect(alphaReads).toBe(firstPassReads);
    expect(second).toEqual(first);
    second.tip.softness = 1;
    expect(planStudioBrushTipStamp(dab, tip, { alphaMap, grid: 9 }).tip.softness).toBe(0.2);
  });

  it("resamples an editable alpha map after an in-place update", () => {
    const alphaMap = {
      size: 8,
      alphas: new Float32Array(8 * 8),
      shape: "hard" as const,
      softness: 0,
      custom: true,
    };
    const dab = {
      x: 0,
      y: 0,
      size: 20,
      angle: 0,
      roundness: 1,
      opacity: 1,
      flow: 1,
    };

    expect(planStudioBrushTipStamp(dab, undefined, { alphaMap, grid: 9 }).samples).toHaveLength(1);
    alphaMap.alphas.fill(1);
    expect(planStudioBrushTipStamp(dab, undefined, { alphaMap, grid: 9 }).samples).toHaveLength(81);
  });

  it("keeps malformed raw settings with embedded separators from poisoning the tip cache", () => {
    const dab = {
      x: 0,
      y: 0,
      size: 20,
      angle: 0,
      roundness: 1,
      opacity: 1,
      flow: 1,
    };
    const invalidFirst = {
      shape: "round\u00000",
      alphaMapBase64: "x",
    };
    const validSecond = {
      shape: "round",
      softness: 0,
      alphaMapBase64: "\u0000x",
    };

    expect(planStudioBrushTipStamp(dab, invalidFirst).tip.softness).toBe(0.35);
    expect(planStudioBrushTipStamp(dab, validSecond).tip.softness).toBe(0);
  });

  it("places stamps on dynamics spacing stations and respects scatter seed", () => {
    const settings = normalizeStudioBrushDynamicsSettings({
      seed: 42,
      spacing: { base: 10, mappings: [] },
      scatter: { base: 6, mappings: [] },
      width: { base: 8, mappings: [] },
      taper: { enabled: false },
      tip: { shape: "grain", softness: 0.4 },
    });
    const plan = planStudioDynamicBrush({
      points: [0, 0, 40, 0],
      pressures: [0.7, 0.7],
      baseWidth: 8,
      baseOpacity: 1,
      settings,
      seed: 42,
    });
    expect(plan.dabs.length).toBeGreaterThan(2);
    // Constant spacing stations along the path (before scatter).
    expect(plan.dabs[0]!.sourceX).toBe(0);
    expect(plan.dabs[1]!.sourceX).toBe(10);
    // Scatter moves rendered positions off the path for at least one dab.
    const scattered = plan.dabs.some(
      (dab) => Math.hypot(dab.x - dab.sourceX, dab.y - dab.sourceY) > 0.5
    );
    expect(scattered).toBe(true);

    const alphaMap = buildStudioBrushTipAlphaMap(settings.tip);
    const worldA = plan.dabs.flatMap((dab) =>
      planStudioBrushTipStampWorldSamples(dab, settings.tip, { alphaMap, grid: 5 })
    );
    const worldB = plan.dabs.flatMap((dab) =>
      planStudioBrushTipStampWorldSamples(dab, settings.tip, { alphaMap, grid: 5 })
    );
    expect(worldA).toEqual(worldB);
    expect(worldA.length).toBeGreaterThan(plan.dabs.length);
  });

  it("custom alpha payload from procedural hard tip survives export helper", () => {
    const payload = studioBrushTipAlphaMapToBase64("hard", 0.15, 16);
    const map = buildStudioBrushTipAlphaMap({
      shape: "soft",
      alphaMapBase64: payload.alphaMapBase64,
      alphaMapSize: payload.alphaMapSize,
    });
    expect(map.custom).toBe(true);
    // Centre of a hard tip is fully opaque.
    const centre = map.alphas[Math.floor(map.size / 2) * map.size + Math.floor(map.size / 2)]!;
    expect(centre).toBeGreaterThan(0.95);
  });
});

describe("parametric tip fields in the tip catalog (spatter · rake · grass)", () => {
  it("선택 가능한 팁 모양으로 등록돼 있다", () => {
    for (const shape of ["spatter", "rake", "grass"] as const) {
      expect(isStudioBrushTipParametricShapeId(shape)).toBe(true);
      expect(normalizeStudioBrushTipSettings({ shape }).shape).toBe(shape);
    }
    expect(isStudioBrushTipParametricShapeId("round")).toBe(false);
  });

  it("시드·개수가 기본값으로 채워져 저장 형태로 정규화된다", () => {
    expect(normalizeStudioBrushTipSettings({ shape: "spatter" }).parametric)
      .toEqual({ seed: 101, count: 14 });
    expect(normalizeStudioBrushTipSettings({ shape: "rake" }).parametric)
      .toEqual({ seed: 707, count: 7 });
    expect(normalizeStudioBrushTipSettings({ shape: "grass" }).parametric)
      .toEqual({ seed: 505, count: 9 });
  });

  it("고정 모양은 parametric 키를 갖지 않아 기존 직렬화와 바이트 단위로 같다", () => {
    const tip = normalizeStudioBrushTipSettings({ shape: "round", parametric: { seed: 1, count: 2 } });
    expect("parametric" in tip).toBe(false);
    expect(normalizeStudioBrushTipParametricSettings("round", { seed: 1, count: 2 })).toBeUndefined();
  });

  it("개수는 필드 모듈 상한으로 클램프되고 깨진 값은 기본값으로 떨어진다", () => {
    expect(normalizeStudioBrushTipSettings({ shape: "spatter", parametric: { seed: 3, count: 9999 } }).parametric)
      .toEqual({ seed: 3, count: 64 });
    expect(normalizeStudioBrushTipSettings({ shape: "grass", parametric: { seed: Number.NaN, count: 0 } }).parametric)
      .toEqual({ seed: 505, count: 1 });
  });

  it("같은 시드·개수는 항상 같은 팁으로 복원되고 시드가 다르면 달라진다", () => {
    const settings = { shape: "spatter" as const, parametric: { seed: 42, count: 20 }, alphaMapSize: 32 };
    const a = buildStudioBrushTipAlphaMap(settings);
    const b = buildStudioBrushTipAlphaMap(JSON.parse(JSON.stringify(settings)) as typeof settings);
    expect(Array.from(a.alphas)).toEqual(Array.from(b.alphas));
    expect(a.parametric).toEqual({ seed: 42, count: 20 });
    const other = buildStudioBrushTipAlphaMap({ ...settings, parametric: { seed: 43, count: 20 } });
    expect(Array.from(other.alphas)).not.toEqual(Array.from(a.alphas));
  });

  it("세 팁 모두 잉크가 있고 rake·grass의 빈 모서리 계약을 지킨다", () => {
    for (const shape of ["spatter", "rake", "grass"] as const) {
      const map = buildStudioBrushTipAlphaMap({ shape, alphaMapSize: 32 });
      let sum = 0;
      for (const alpha of map.alphas) sum += alpha;
      expect(sum).toBeGreaterThan(1);
      expect(map.alphas[0]).toBe(0);
    }
  });

  it("베이크(base64) 경로도 시드를 반영해 결정적으로 재현된다", () => {
    const a = studioBrushTipAlphaMapToBase64("grass", 0.35, 32, { seed: 7, count: 12 });
    const b = studioBrushTipAlphaMapToBase64("grass", 0.35, 32, { seed: 7, count: 12 });
    const c = studioBrushTipAlphaMapToBase64("grass", 0.35, 32, { seed: 8, count: 12 });
    expect(a.alphaMapBase64).toBe(b.alphaMapBase64);
    expect(c.alphaMapBase64).not.toBe(a.alphaMapBase64);
  });

  it("단일 샘플 경로도 같은 필드를 읽는다", () => {
    const viaSampler = sampleStudioBrushTipProceduralAlpha("rake", 0, 0, 0.35, { seed: 707, count: 7 });
    expect(viaSampler).toBeGreaterThan(0);
    expect(sampleStudioBrushTipProceduralAlpha("rake", -1, -1, 0.35)).toBe(0);
    expect(sampleStudioBrushTipProceduralAlpha("round", 0, 0, 0.35)).toBe(1);
    expect(sampleStudioBrushTipProceduralAlpha("round", 1e-200, 0, 0.35)).toBe(1);
    expect(sampleStudioBrushTipProceduralAlpha("round", 1e200, 0, 0.35)).toBe(0);
    expect(sampleStudioBrushTipProceduralAlpha("round", Number.NaN, 0, 0.35)).toBe(0);
    expect(sampleStudioBrushTipProceduralAlpha("round", Number.POSITIVE_INFINITY, 0, 0.35)).toBe(0);
  });
});
