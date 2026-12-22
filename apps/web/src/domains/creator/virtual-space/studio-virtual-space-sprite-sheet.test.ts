import { describe, expect, it, vi } from "vitest";

import type { ProceduralSheetDeps } from "./studio-virtual-space-character-procedural";
import {
  buildProceduralCharacterSheetConfig,
  calibrateSpriteSheetFootAnchor,
  customSpriteSheetSkin,
  detectHorizontalSpriteStrip,
  guessSpriteSheetGrid,
  planOffice2dCustomSpriteDraw,
  resolveCustomSpriteSheetImage,
  resolveSpriteDirectionFromVelocity,
  spriteSheetCell,
  spriteSheetConfigSchema,
  spriteSheetDirectionRow,
  spriteSheetFacingRow,
  spriteSheetIdleCell,
  spriteSheetOrigin,
  spriteSheetPreviewFrame,
  spriteSheetStrideDistance,
  studioCustomSpriteSheetSkinKey,
  studioSpriteSheetPreset,
  studioSpriteSheetPresetConfig,
  STUDIO_SPRITE_SHEET_MAX_FILE_BYTES,
  STUDIO_SPRITE_SHEET_PRESETS,
  synthesizeFourDirectionSheetFromStrip,
  validateSpriteSheetFile,
  type StudioSpriteSheetConfig,
} from "./studio-virtual-space-sprite-sheet";

const IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function baseConfig(overrides: Partial<StudioSpriteSheetConfig> = {}): StudioSpriteSheetConfig {
  return spriteSheetConfigSchema.parse({
    image: IMAGE,
    frameWidth: 48,
    frameHeight: 48,
    framesPerDirection: 4,
    directionCount: 4,
    ...overrides,
  });
}

function createMockDeps(dataUrl = "data:image/png;base64,MOCK-PRESET"): ProceduralSheetDeps {
  const ctx = new Proxy({} as CanvasRenderingContext2D, {
    get: (_target, prop: string | symbol) => {
      if (prop === "canvas") return undefined;
      return (..._args: unknown[]) => undefined;
    },
    set: () => true,
  });
  return {
    createCanvas: (width: number, height: number) =>
      ({ width, height, getContext: () => ctx, toDataURL: () => dataUrl }) as unknown as HTMLCanvasElement,
  };
}

describe("spriteSheetConfigSchema", () => {
  it("유효한 설정을 파싱하고 기본값을 채운다", () => {
    const parsed = spriteSheetConfigSchema.parse({
      image: IMAGE,
      frameWidth: 48,
      frameHeight: 48,
      framesPerDirection: 4,
      directionCount: 4,
    });
    expect(parsed.anchorX).toBe(0.5);
    expect(parsed.anchorY).toBe(0.95);
    expect(parsed.offsetX).toBe(0);
    expect(parsed.frameRate).toBe(8);
    expect(parsed.displayHeight).toBe(128);
  });

  it("잘못된 값을 거부한다", () => {
    const invalid = [
      { frameWidth: 0 },
      { frameHeight: 7 },
      { framesPerDirection: 17 },
      { directionCount: 6 },
      { anchorX: 1.5 },
      { frameRate: 0 },
      { displayHeight: 512 },
      { image: "" },
    ];
    for (const patch of invalid) {
      expect(spriteSheetConfigSchema.safeParse({ ...baseConfig(), ...patch }).success, JSON.stringify(patch)).toBe(false);
    }
  });

  it("걷기 프레임 수가 방향당 프레임 수를 넘으면 거부한다", () => {
    const result = spriteSheetConfigSchema.safeParse({ ...baseConfig(), walkFrames: 5 });
    expect(result.success).toBe(false);
  });

  it("walkFrames 생략 시 방향당 전체 열을 걷기로 쓴다", () => {
    const parsed = baseConfig();
    expect(parsed.walkFrames).toBeUndefined();
  });
});

describe("방향 → 시트 행 매핑", () => {
  it("4방향 시트는 RPG Maker 행 순서를 쓴다 (down, left, right, up)", () => {
    const config = baseConfig();
    expect(spriteSheetFacingRow(config, "down")).toBe(0);
    expect(spriteSheetFacingRow(config, "left")).toBe(1);
    expect(spriteSheetFacingRow(config, "right")).toBe(2);
    expect(spriteSheetFacingRow(config, "up")).toBe(3);
  });

  it("8방향 시트는 down부터 시계 방향 행 순서를 쓴다", () => {
    const config = baseConfig({ directionCount: 8 });
    expect(spriteSheetDirectionRow(config, "down")).toBe(0);
    expect(spriteSheetDirectionRow(config, "down-left")).toBe(1);
    expect(spriteSheetDirectionRow(config, "left")).toBe(2);
    expect(spriteSheetDirectionRow(config, "up-right")).toBe(5);
    expect(spriteSheetDirectionRow(config, "down-right")).toBe(7);
  });

  it("4방향 시트에 대각선을 물으면 가장 가까운 facing 행으로 접는다", () => {
    const config = baseConfig();
    expect(spriteSheetDirectionRow(config, "down-left")).toBe(0);
    expect(spriteSheetDirectionRow(config, "up-right")).toBe(3);
    expect(spriteSheetDirectionRow(config, "left")).toBe(1);
  });
});

describe("spriteSheetCell", () => {
  it("방향·프레임을 행/열/Phaser 프레임 인덱스로 바꾼다", () => {
    const config = baseConfig();
    expect(spriteSheetCell(config, "left", 2)).toEqual({ row: 1, column: 2, frameIndex: 6 });
    expect(spriteSheetCell(config, "up", 0)).toEqual({ row: 3, column: 0, frameIndex: 12 });
  });

  it("프레임 범위를 걷기 프레임 수 안으로 클램프한다", () => {
    const config = baseConfig({ walkFrames: 3 });
    expect(spriteSheetCell(config, "down", 99).column).toBe(2);
    expect(spriteSheetCell(config, "down", -5).column).toBe(0);
  });

  it("정지 셀은 걷기 프레임 뒤 첫 열을 쓴다", () => {
    const config = baseConfig({ walkFrames: 3 });
    expect(spriteSheetIdleCell(config, "right")).toEqual({ row: 2, column: 3, frameIndex: 11 });
  });

  it("걷기가 행 전체를 쓰면 정지 셀은 0열이다", () => {
    const config = baseConfig();
    expect(spriteSheetIdleCell(config, "down").column).toBe(0);
  });
});

describe("spriteSheetOrigin", () => {
  it("앵커와 오프셋을 origin으로 합친다", () => {
    const origin = spriteSheetOrigin({ anchorX: 0.5, anchorY: 0.95, offsetX: 4, offsetY: -8, frameWidth: 48, frameHeight: 48 });
    expect(origin.originX).toBeCloseTo(0.5 - 4 / 48);
    expect(origin.originY).toBeCloseTo(0.95 + 8 / 48);
  });
});

describe("spriteSheetPreviewFrame", () => {
  it("경과 시간으로 걷기 사이클 프레임을 구한다", () => {
    expect(spriteSheetPreviewFrame(0, 8, 6, false)).toBe(0);
    expect(spriteSheetPreviewFrame(125, 8, 6, false)).toBe(1);
    expect(spriteSheetPreviewFrame(750, 8, 6, false)).toBe(0);
  });

  it("reducedMotion이면 항상 0이다", () => {
    expect(spriteSheetPreviewFrame(1000, 8, 6, true)).toBe(0);
  });
});

describe("validateSpriteSheetFile", () => {
  it("PNG 및 WebP를 허용하고 다른 포맷은 거부한다", () => {
    expect(validateSpriteSheetFile({ type: "image/jpeg", size: 1000 })).toEqual({ ok: false, reason: "type" });
    expect(validateSpriteSheetFile({ type: "image/png", size: 1000 })).toEqual({ ok: true });
    expect(validateSpriteSheetFile({ type: "image/webp", size: 1000 })).toEqual({ ok: true });
  });

  it("용량 상한을 검사한다", () => {
    expect(validateSpriteSheetFile({ type: "image/png", size: STUDIO_SPRITE_SHEET_MAX_FILE_BYTES + 1 }))
      .toEqual({ ok: false, reason: "size" });
    expect(validateSpriteSheetFile({ type: "image/webp", size: 0 })).toEqual({ ok: false, reason: "size" });
    expect(validateSpriteSheetFile({ type: "image/webp", size: STUDIO_SPRITE_SHEET_MAX_FILE_BYTES }).ok).toBe(true);
  });
});

describe("guessSpriteSheetGrid & 1행 스트립 합성 · 발끝 피벗 보정", () => {
  it("RPG Maker식 192×192 4방향 시트와 ToonOffice 1152×768(9열×4행) 시트를 정확히 추측한다", () => {
    expect(guessSpriteSheetGrid(192, 192, 4)).toEqual({ frameWidth: 48, frameHeight: 48, framesPerDirection: 4 });
    expect(guessSpriteSheetGrid(1152, 768, 4)).toEqual({ frameWidth: 128, frameHeight: 192, framesPerDirection: 9 });
  });

  it("방향 수로 나누어떨어지지 않거나 비정상 크기면 null이다", () => {
    expect(guessSpriteSheetGrid(192, 190, 4)).toBeNull();
    expect(guessSpriteSheetGrid(0, 192, 4)).toBeNull();
    expect(guessSpriteSheetGrid(4096, 192, 4)).toBeNull();
  });

  it("1행 가로 스트립을 감지하고 4방향(down/left-flipped/right/up) 표준 시트로 합성한다", () => {
    const strip = detectHorizontalSpriteStrip(512, 64);
    expect(strip).toEqual({ frameWidth: 64, frameHeight: 64, framesPerDirection: 8 });
    expect(detectHorizontalSpriteStrip(64, 64)).toBeNull();

    const drawImage = vi.fn();
    const scale = vi.fn();
    const fakeCtx = {
      clearRect: vi.fn(),
      imageSmoothingEnabled: true,
      drawImage,
      save: vi.fn(),
      translate: vi.fn(),
      scale,
      restore: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    const url = synthesizeFourDirectionSheetFromStrip(
      {} as CanvasImageSource,
      64,
      64,
      4,
      (width, height) =>
        ({
          width,
          height,
          getContext: () => fakeCtx,
          toDataURL: () => "data:image/png;base64,SYNTHESIZED-4DIR",
        }) as unknown as HTMLCanvasElement,
    );
    expect(url).toBe("data:image/png;base64,SYNTHESIZED-4DIR");
    expect(scale).toHaveBeenCalledWith(-1, 1);
    expect(drawImage).toHaveBeenCalledTimes(3 + 4);
  });

  it("RGBA8 알파 버퍼에서 캐릭터의 좌우 무게중심과 최하단 발끝 Y 앵커를 자동 보정한다", () => {
    const sheetWidth = 40;
    const sheetHeight = 20;
    const rgba = new Uint8ClampedArray(sheetWidth * sheetHeight * 4);
    // 첫 프레임(20×20) 안에서 x=12, y=17 위치에 불투명 픽셀 배치
    const setOpaque = (x: number, y: number) => {
      const idx = (y * sheetWidth + x) * 4;
      rgba[idx + 3] = 255;
    };
    setOpaque(12, 10);
    setOpaque(12, 17);
    const calibrated = calibrateSpriteSheetFootAnchor(rgba, sheetWidth, sheetHeight, 20, 20, 2);
    expect(calibrated.opaquePixelCount).toBe(2);
    expect(calibrated.anchorX).toBeCloseTo(12.5 / 20, 2);
    expect(calibrated.anchorY).toBeCloseTo(18 / 20, 2);

    const empty = calibrateSpriteSheetFootAnchor(new Uint8ClampedArray(16), 2, 2, 2, 2, 1);
    expect(empty).toEqual({ anchorX: 0.5, anchorY: 0.95, opaquePixelCount: 0 });
  });
});

describe("내장 프리셋 팩 & 프로시저럴 시트 굽기", () => {
  it("6종 프리셋이 있고 Zero-Violet을 지키며 설정이 스키마를 통과한다", () => {
    expect(STUDIO_SPRITE_SHEET_PRESETS).toHaveLength(6);
    for (const preset of STUDIO_SPRITE_SHEET_PRESETS) {
      expect(preset.labelKo.length).toBeGreaterThan(0);
      expect(preset.palette.outfit).not.toMatch(/#7c3aed|#5b21b6|#8b5cf6/iu);
      const config = studioSpriteSheetPresetConfig(preset);
      expect(spriteSheetConfigSchema.safeParse(config).success).toBe(true);
      expect(config.image).toBe(`preset:${preset.key}`);
      expect(config.framesPerDirection).toBe(10);
      expect(config.walkFrames).toBe(6);
      expect(config.directionCount).toBe(8);
    }
  });

  it("아바타 파츠와 팔레트를 즉시 8방향 × 10프레임 시트 설정으로 굽는다", () => {
    const baked = buildProceduralCharacterSheetConfig(
      { skin: "#f2c49b", hair: "#292524", hairHighlight: "#57534e", outfit: "#0f766e", accent: "#f59e0b" },
      { hairStyle: "bob", outfitStyle: "jacket", accessory: "beret" },
      createMockDeps("data:image/png;base64,BAKED-AVATAR"),
    );
    expect(baked.image).toBe("data:image/png;base64,BAKED-AVATAR");
    expect(baked.directionCount).toBe(8);
    expect(baked.framesPerDirection).toBe(10);
  });

  it("프리셋 이미지를 런타임에 생성하고 캐시한다", () => {
    const deps = createMockDeps();
    const config = studioSpriteSheetPresetConfig(studioSpriteSheetPreset("pixel-warrior")!);
    const first = resolveCustomSpriteSheetImage(config, deps);
    const second = resolveCustomSpriteSheetImage(config, deps);
    expect(first).toBe("data:image/png;base64,MOCK-PRESET");
    expect(second).toBe(first);
  });

  it("알 수 없는 프리셋 키는 오류를 낸다", () => {
    expect(() => resolveCustomSpriteSheetImage({ image: "preset:no-such" }, createMockDeps())).toThrow();
  });

  it("업로드 data URL은 그대로 반환한다", () => {
    expect(resolveCustomSpriteSheetImage({ image: IMAGE }, createMockDeps())).toBe(IMAGE);
  });
});

describe("Office2D 8방향 속도 판별 & 커스텀 스프라이트 드로우 플랜", () => {
  it("2D 속도 벡터에서 8방향 대각선 및 정지 폴백을 계산한다", () => {
    expect(resolveSpriteDirectionFromVelocity(0, 0, "left")).toBe("left");
    expect(resolveSpriteDirectionFromVelocity(120, 0, "down")).toBe("right");
    expect(resolveSpriteDirectionFromVelocity(100, 100, "down")).toBe("down-right");
    expect(resolveSpriteDirectionFromVelocity(-100, 100, "down")).toBe("down-left");
    expect(resolveSpriteDirectionFromVelocity(-100, -100, "down")).toBe("up-left");
    expect(resolveSpriteDirectionFromVelocity(100, -100, "down")).toBe("up-right");
  });

  it("보폭 거리 동기화·8방향 행 선택·착석 하단 크롭을 반영한 드로우 플랜을 생성한다", () => {
    const cfg = baseConfig({ directionCount: 8, framesPerDirection: 6, walkFrames: 4, frameWidth: 64, frameHeight: 96 });
    const walking = planOffice2dCustomSpriteDraw(cfg, {
      direction: "down-right",
      facing: "right",
      moving: true,
      seated: false,
      stridePx: 42,
      baseActorHeight: 92,
    });
    expect(walking.row).toBe(7);
    expect(walking.column).toBeGreaterThanOrEqual(0);
    expect(walking.column).toBeLessThan(4);
    expect(walking.sourceHeight).toBe(96);

    const seated = planOffice2dCustomSpriteDraw(cfg, {
      direction: "up",
      facing: "up",
      moving: false,
      seated: true,
      stridePx: 42,
      baseActorHeight: 92,
    });
    expect(seated.column).toBe(4);
    expect(seated.sourceHeight).toBe(Math.round(96 * 0.88));
  });
});

describe("spriteSheetStrideDistance & customSpriteSheetSkin", () => {
  it("기준 높이 131px에서 표준 보폭 84가 되고 표시 높이에 비례한다", () => {
    expect(spriteSheetStrideDistance({ displayHeight: 131 })).toBe(84);
    expect(spriteSheetStrideDistance({ displayHeight: 262 })).toBe(160);
    expect(spriteSheetStrideDistance({ displayHeight: 65.5 })).toBe(48);
  });

  it("4방향 걷기 클립이 행 단위 프레임 범위를 가진다", () => {
    const skin = customSpriteSheetSkin(baseConfig({ walkFrames: 3 }));
    expect(skin.sharedAtlas).toBe(true);
    const down = skin.clips?.["walk-down"];
    const left = skin.clips?.["walk-left"];
    const up = skin.clips?.["walk-up"];
    expect(down).toMatchObject({ start: 0, end: 2, frameWidth: 48, frameHeight: 48, frameRate: 8, repeat: -1 });
    expect(left).toMatchObject({ start: 4, end: 6 });
    expect(up).toMatchObject({ start: 12, end: 14 });
    expect(skin.idleFrames).toEqual({ down: 3, left: 7, right: 11, up: 15 });
  });

  it("설정이 바뀌면 스킨 키(텍스처 키)가 바뀐다", () => {
    const first = studioCustomSpriteSheetSkinKey(baseConfig());
    const second = studioCustomSpriteSheetSkinKey(baseConfig({ frameRate: 12 }));
    expect(first).not.toBe(second);
    expect(studioCustomSpriteSheetSkinKey(baseConfig())).toBe(first);
  });

  it("프리셋 스킨은 8방향 10열 격자를 쓴다", () => {
    const preset = studioSpriteSheetPreset("chibi-mage")!;
    const skin = customSpriteSheetSkin(studioSpriteSheetPresetConfig(preset), createMockDeps());
    const down = skin.clips?.["walk-down"];
    expect(down).toMatchObject({ start: 0, end: 5, frameWidth: 192, frameHeight: 224 });
    expect(skin.idleFrames?.down).toBe(6);
  });
});
