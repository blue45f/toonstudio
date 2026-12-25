import { describe, expect, it, vi } from "vitest";

import { STUDIO_CURATED_SPACE_THEME_KEYS, STUDIO_SPACE_THEMES } from "../studio-virtual-space-theme";
import { studioVirtualAvatarProfile } from "../studio-virtual-space-model";
import { studioVirtualToonHqManifest } from "./hq/toon-hq-manifest";
import { mapOffice2dCustomizationAccessory, paintOffice2dAvatarAccessory } from "./office2d-avatar-appearance";
import { office2dWindowSkyGradientColors, paintOffice2dNorthWallArtMural } from "./office2d-backdrop-art";
import { paintOffice2dFloor, paintOffice2dWallSign, type Office2dCanvas2D } from "./office2d-procedural-art";
import { office2dSceneFor } from "./office2d-scene";
import {
  OFFICE2D_THEME_WALL_MIX,
  office2dThemeFloorAccentColor,
  office2dThemeFloorColor,
  office2dThemeLightingProfile,
  office2dThemeLowWallPalette,
  office2dThemeRoomAccent,
  office2dThemeRunnerPalette,
  office2dThemeSignPalette,
  office2dThemeWallTone,
} from "./office2d-theme-tint";
import { paintOffice2dFloorDetails, paintOffice2dWallDecorLive } from "./office2d-world-details";

const FLOORS = ["oak", "walnut", "herringbone", "carpet-sage", "carpet-navy", "terrazzo", "concrete", "tile-cream", "cork", "generic"] as const;

describe("office2d 공간 테마 색 입히기", () => {
  it("기본 테마와 테마 없음은 바닥·벽을 바꾸지 않는다", () => {
    for (const floor of FLOORS) {
      expect(office2dThemeFloorColor(null, floor)).toBeNull();
      expect(office2dThemeFloorColor(undefined, floor)).toBeNull();
      expect(office2dThemeFloorColor("modern-office", floor)).toBeNull();
      expect(office2dThemeFloorAccentColor("modern-office", floor)).toBeNull();
    }
    expect(office2dThemeWallTone("modern-office", "#e9dfcf")).toBe("#e9dfcf");
    expect(office2dThemeWallTone(null, "#e9dfcf")).toBe("#e9dfcf");
    expect(office2dThemeLowWallPalette("modern-office")).toEqual({ cap: "#5f4c3d", capLight: "#7a6352" });
    expect(office2dThemeRoomAccent("modern-office", "#10b981")).toBe("#10b981");
  });

  it("다른 테마는 모든 바닥 재질에서 실제 색과 보조 결색을 돌려준다", () => {
    for (const theme of STUDIO_SPACE_THEMES.filter((item) => item.key !== "modern-office")) {
      for (const floor of FLOORS) {
        expect(office2dThemeFloorColor(theme.key, floor), `${theme.key}/${floor}`).toMatch(/^#[0-9a-f]{6}$/u);
        expect(office2dThemeFloorAccentColor(theme.key, floor), `${theme.key}/${floor}`).toMatch(/^#[0-9a-f]{6}$/u);
      }
    }
  });

  it("열두 개 비기본 테마는 같은 재질 바닥에서도 서로 구별되는 색을 낸다(거의 같은 화면으로 보이지 않는다)", () => {
    const themes = STUDIO_SPACE_THEMES.filter((item) => item.key !== "modern-office");
    for (const floor of FLOORS) {
      const colors = new Set(themes.map((theme) => office2dThemeFloorColor(theme.key, floor)));
      expect(colors.size, floor).toBeGreaterThanOrEqual(6);
    }
  });

  it("벽색·낮은 벽 캡·방 악센트·조명 프로필이 선택한 테마와 한 세트로 조화된다", () => {
    const night = office2dThemeWallTone("neon-night", "#ffffff");
    expect(night).not.toBe("#ffffff");
    expect(office2dThemeWallTone("neon-night", "#fff")).toBe(night);
    expect(office2dThemeWallTone("neon-night", "rgb(1,2,3)")).toBe("rgb(1,2,3)");
    expect(OFFICE2D_THEME_WALL_MIX).toBeGreaterThan(0);
    expect(OFFICE2D_THEME_WALL_MIX).toBeLessThan(1);

    const celestialCaps = office2dThemeLowWallPalette("celestial-observatory");
    expect(celestialCaps.cap).not.toBe("#5f4c3d");
    expect(celestialCaps.capLight).not.toBe("#7a6352");
    expect(office2dThemeRoomAccent("garden-terrace", "#10b981")).not.toBe("#10b981");

    const celestialLighting = office2dThemeLightingProfile("celestial-observatory");
    expect(celestialLighting.minNightFactor).toBeGreaterThan(0.2);
    expect(celestialLighting.lampBoost).toBeGreaterThan(1.2);
    const gardenLighting = office2dThemeLightingProfile("garden-terrace");
    expect(gardenLighting.minNightFactor).toBe(0);
  });

  it("5대 핵심 테마별 복도 러너·문턱 매트와 벽 명판 팔레트를 고유하게 제공하고 기본값을 보존한다", () => {
    expect(office2dThemeRunnerPalette(undefined)).toEqual(office2dThemeRunnerPalette("modern-office"));
    expect(office2dThemeRunnerPalette(null)).toEqual(office2dThemeRunnerPalette("modern-office"));
    expect(office2dThemeSignPalette(undefined)).toEqual({ bg: "#3b2f27", border: "#d9b98c", text: "#f8ecd6" });
    expect(office2dThemeSignPalette("modern-office")).toEqual({ bg: "#3b2f27", border: "#d9b98c", text: "#f8ecd6" });

    const runnerSets = new Set(STUDIO_CURATED_SPACE_THEME_KEYS.map((key) => JSON.stringify(office2dThemeRunnerPalette(key))));
    const signSets = new Set(STUDIO_CURATED_SPACE_THEME_KEYS.map((key) => JSON.stringify(office2dThemeSignPalette(key))));
    expect(runnerSets.size).toBe(STUDIO_CURATED_SPACE_THEME_KEYS.length);
    expect(signSets.size).toBe(STUDIO_CURATED_SPACE_THEME_KEYS.length);

    const celestialRunner = office2dThemeRunnerPalette("celestial-observatory");
    expect(celestialRunner.doormatOuter).toBe("#1d2542");
    expect(celestialRunner.doormatInner).toBe("#2a355c");
    expect(office2dThemeSignPalette("celestial-observatory").bg).toBe("#1b2442");

    for (const theme of STUDIO_SPACE_THEMES) {
      const runner = office2dThemeRunnerPalette(theme.key);
      expect(runner.fill).toBeTruthy();
      expect(runner.border).toBeTruthy();
      expect(runner.doormatOuter).toMatch(/^#[0-9a-f]{6}$/u);
      expect(runner.doormatInner).toMatch(/^#[0-9a-f]{6}$/u);
      const sign = office2dThemeSignPalette(theme.key);
      expect(sign.bg).toMatch(/^#[0-9a-f]{6}$/u);
      expect(sign.border).toMatch(/^#[0-9a-f]{6}$/u);
      expect(sign.text).toMatch(/^#[0-9a-f]{6}$/u);
    }
  });

  it("창문 폴백 하늘 그라데이션은 선택된 공간 테마 색을 쓰고 주광(daylight)에 따라 어두워진다", () => {
    const dayModern = office2dWindowSkyGradientColors("modern-office", 1);
    const dayCelestial = office2dWindowSkyGradientColors("celestial-observatory", 1);
    const nightModern = office2dWindowSkyGradientColors("modern-office", 0.2);
    expect(dayModern).not.toEqual(dayCelestial);
    expect(nightModern).not.toEqual(dayModern);
    for (const color of [...dayModern, ...dayCelestial, ...nightModern]) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/u);
    }
  });

  it("북쪽 벽 뮤럴·명판·복도 러너·창문 빗줄기·2D 액세서리가 테마와 날씨에 정직하게 연동된다", () => {
    const fills: string[] = [];
    const strokes: string[] = [];
    const stops: string[] = [];
    const strokeSpy = vi.fn();
    const ctx: Office2dCanvas2D = {
      set fillStyle(v: string | CanvasGradient | CanvasPattern) { if (typeof v === "string") fills.push(v); },
      get fillStyle() { return fills.at(-1) ?? ""; },
      set strokeStyle(v: string | CanvasGradient | CanvasPattern) { if (typeof v === "string") strokes.push(v); },
      get strokeStyle() { return strokes.at(-1) ?? ""; },
      lineWidth: 1,
      globalAlpha: 1,
      globalCompositeOperation: "source-over",
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
      imageSmoothingEnabled: true,
      lineJoin: "miter",
      lineCap: "butt",
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
      setTransform: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      ellipse: vi.fn(),
      quadraticCurveTo: vi.fn(),
      rect: vi.fn(),
      fill: vi.fn(),
      stroke: strokeSpy,
      drawImage: vi.fn(),
      fillText: vi.fn(),
      measureText: (text: string) => ({ width: text.length * 7 } as TextMetrics),
      createLinearGradient: () => ({ addColorStop: (_offset: number, color: string) => { stops.push(color); } } as unknown as CanvasGradient),
      createRadialGradient: () => ({ addColorStop: vi.fn() } as unknown as CanvasGradient),
      clip: vi.fn(),
      setLineDash: vi.fn(),
    };

    // 1) 벽 명판 테마 적용
    paintOffice2dWallSign(ctx, 100, 20, "콘티룸", "celestial-observatory");
    expect(fills).toContain("#1b2442");
    expect(strokes).toContain("#e0bd66");
    expect(fills).toContain("#eef3ff");

    // 2) 복도 러너·도어매트 테마 적용
    const scene = office2dSceneFor(studioVirtualToonHqManifest(false));
    paintOffice2dFloorDetails(ctx, scene, 0, 0, scene.width, "ko", "celestial-observatory");
    expect(fills).toContain("#1d2542");
    expect(fills).toContain("#2a355c");

    // 3) 모든 북쪽 창문 HQ 방에서 테마 아트워크를 요청하고 이미지 없을 때 테마 하늘 폴백을 그린다
    const requestedUrls: string[] = [];
    for (const roomId of ["hq-story-room", "hq-ink-bay", "hq-color-lab", "hq-bg3d-lab"]) {
      const wall = scene.walls.find((w) => w.side === "north" && w.roomId === roomId)!;
      paintOffice2dNorthWallArtMural(ctx, wall, (url) => { requestedUrls.push(url); return null; }, 1, false, "celestial-observatory", 0.35);
    }
    expect(requestedUrls.filter((u) => u.includes("scifi-orbital-command")).length).toBe(4);
    expect(stops).toContain(office2dWindowSkyGradientColors("celestial-observatory", 0.35)[0]);

    // 4) 창문 빗줄기는 weather === "rain" && !reducedMotion일 때만 그린다
    strokeSpy.mockClear();
    const windowDecor = { id: "decor-window-1", sprite: "window" as const, x: 180, width: 86 };
    paintOffice2dWallDecorLive(ctx, windowDecor, 180, 60, 86, 42, {
      time: 1.2, now: 1200, selfId: "s", language: "ko", reducedMotion: false, daylight: 0.8, atmosphere: "rain",
    });
    expect(strokeSpy).not.toHaveBeenCalled();

    paintOffice2dWallDecorLive(ctx, windowDecor, 180, 60, 86, 42, {
      time: 1.2, now: 1200, selfId: "s", language: "ko", reducedMotion: false, daylight: 0.8, weather: "rain",
    });
    expect(strokeSpy).toHaveBeenCalledTimes(3);

    strokeSpy.mockClear();
    paintOffice2dWallDecorLive(ctx, windowDecor, 180, 60, 86, 42, {
      time: 1.2, now: 1200, selfId: "s", language: "ko", reducedMotion: true, daylight: 0.8, weather: "rain",
    });
    expect(strokeSpy).not.toHaveBeenCalled();

    // 4-b) 창문 야간·노을 유리 틴트, 별점 및 눈·꽃잎 입자는 strokeSpy를 건드리지 않고 fill로 그린다
    fills.length = 0;
    paintOffice2dWallDecorLive(ctx, windowDecor, 180, 60, 86, 42, {
      time: 1.2, now: 1200, selfId: "s", language: "ko", reducedMotion: false, daylight: 0.16, dayPhase: "night", weather: "snow",
    });
    expect(strokeSpy).not.toHaveBeenCalled();
    expect(fills).toContain("rgba(18, 28, 58, 0.36)");
    expect(fills).toContain("rgba(226, 240, 255, 0.82)");
    expect(fills).toContain("rgba(248, 250, 252, 0.85)");

    fills.length = 0;
    paintOffice2dWallDecorLive(ctx, windowDecor, 180, 60, 86, 42, {
      time: 1.2, now: 1200, selfId: "s", language: "ko", reducedMotion: false, daylight: 0.46, dayPhase: "dusk", weather: "petals",
    });
    expect(strokeSpy).not.toHaveBeenCalled();
    expect(fills).toContain("rgba(218, 132, 82, 0.2)");
    expect(fills).toContain("rgba(251, 207, 232, 0.82)");

    // 4-c) 콘크리트 점묘는 고정 베이지색 대신 표면 상대 반투명 점묘를 사용한다
    fills.length = 0;
    paintOffice2dFloor(ctx, { id: "test-concrete", x: 0, y: 0, width: 120, height: 120, floor: "concrete", seed: 7 }, "#e9e1d2", "#1e2747", "#364572");
    expect(fills).not.toContain("#dedad3");
    expect(fills).not.toContain("#b9b4ab");
    expect(fills.some((c) => c === "rgba(255, 255, 255, 0.06)" || c === "rgba(15, 23, 42, 0.08)")).toBe(true);

    // 5) 2D 액세서리 정직한 매핑 및 렌더링 검증 (coffee-cup != beanie)
    expect(mapOffice2dCustomizationAccessory("coffee-cup")).toBe("coffee-cup");
    expect(mapOffice2dCustomizationAccessory("pen-wing")).toBe("pen-wing");
    expect(mapOffice2dCustomizationAccessory("deadline-fire")).toBe("deadline-fire");
    expect(mapOffice2dCustomizationAccessory("angel-wings")).toBe("angel-wings");
    const baseProfile = studioVirtualAvatarProfile("local");
    for (const acc of ["coffee-cup", "pen-wing", "deadline-fire", "angel-wings"] as const) {
      strokeSpy.mockClear();
      paintOffice2dAvatarAccessory(ctx, { ...baseProfile, accessory: acc }, {
        facing: "down", footX: 100, footY: 160, width: 50, height: 76, tiltRad: 0,
      });
      expect(strokeSpy.mock.calls.length).toBeGreaterThan(0);
    }
  });
});
