import { describe, expect, it, vi } from "vitest";

import { STUDIO_CURATED_SPACE_THEME_KEYS, STUDIO_SPACE_THEMES, studioSpaceTheme } from "../studio-virtual-space-theme";
import { studioOfficeEnvironmentManifest } from "../studio-virtual-space-office-environments";
import { studioVirtualCampusManifest } from "../studio-virtual-space-campus-world";
import { studioVirtualAvatarProfile } from "../studio-virtual-space-model";
import { TOON_HQ_ROOMS } from "./hq/toon-hq-blueprint";
import { studioVirtualToonHqManifest } from "./hq/toon-hq-manifest";
import { createOffice2dActor } from "./office2d-actors";
import { mapOffice2dCustomizationAccessory, paintOffice2dAvatarAccessory } from "./office2d-avatar-appearance";
import {
  office2dWindowSkyGradientColors,
  paintOffice2dDoorwayAndSeatPreview,
  paintOffice2dNorthWallArtMural,
} from "./office2d-backdrop-art";
import { paintOffice2dLighting } from "./office2d-lighting-and-portals";
import { paintOffice2dFloor, paintOffice2dWallSign, type Office2dCanvas2D } from "./office2d-procedural-art";
import { Office2dCamera } from "./office2d-camera";
import { Office2dParticles } from "./office2d-particles";
import { Office2dRenderer, type Office2dDrawable } from "./office2d-renderer";
import { office2dSceneFor, type Office2dScene } from "./office2d-scene";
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
import { paintOffice2dActorSpatialAura, paintOffice2dFloorDetails, paintOffice2dWallDecorLive } from "./office2d-world-details";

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

    // 6) dawn 시간대 창문 유리 틴트
    fills.length = 0;
    paintOffice2dWallDecorLive(ctx, windowDecor, 180, 60, 86, 42, {
      time: 1.2, now: 1200, selfId: "s", language: "ko", reducedMotion: false, daylight: 0.64, dayPhase: "dawn",
    });
    expect(fills).toContain("rgba(255, 194, 142, 0.22)");
  });

  it("본사 북쪽 벽 뮤럴은 창문·시계·포스터와 겹치지 않고 비기본 테마에서도 방별 원화를 유지하며 야간에 감광한다", () => {
    const scene = office2dSceneFor(studioVirtualToonHqManifest(false));
    // 로비 북쪽 벽에 2개의 창문이 서로 및 포스터·TV·명판과 겹치지 않게 배치되어 있다.
    const lobbyWalls = scene.walls.filter((w) => w.side === "north" && w.roomId === "hq-lobby");
    const lobbyDecor = lobbyWalls.flatMap((w) => w.decor);
    const lobbyWindows = lobbyDecor.filter((d) => d.sprite === "window");
    expect(lobbyWindows).toHaveLength(2);
    for (const wall of lobbyWalls) {
      const sorted = [...wall.decor].sort((a, b) => a.x - b.x);
      for (let i = 1; i < sorted.length; i += 1) {
        const prev = sorted[i - 1]!;
        const curr = sorted[i]!;
        expect(prev.x + prev.width / 2).toBeLessThanOrEqual(curr.x - curr.width / 2);
      }
    }

    // 모든 본사 북쪽 벽 뮤럴이 wall.decor 가로 범위와 겹치지 않고 방별 원화를 먼저 그린다.
    const drawnImages = new Map<string, unknown>();
    const mockImages = new Map<string, Office2dDrawable>();
    const getMockImage = (url: string): Office2dDrawable => {
      let entry = mockImages.get(url);
      if (!entry) {
        entry = { width: 256, height: 128, tag: url } as unknown as Office2dDrawable;
        mockImages.set(url, entry);
      }
      return entry;
    };
    const nightFills: { fill: string; alpha: number }[] = [];
    for (const wall of scene.walls) {
      if (wall.side !== "north") continue;
      let fillStyle = "";
      let globalAlpha = 1;
      const drawnBoxes: { x: number; w: number; img: unknown }[] = [];
      const ctx = {
        get fillStyle() { return fillStyle; },
        set fillStyle(v: string | CanvasGradient | CanvasPattern) { if (typeof v === "string") fillStyle = v; },
        strokeStyle: "", lineWidth: 1,
        get globalAlpha() { return globalAlpha; },
        set globalAlpha(v: number) { globalAlpha = v; },
        globalCompositeOperation: "source-over", font: "", textAlign: "left", textBaseline: "alphabetic",
        imageSmoothingEnabled: true, lineJoin: "miter", lineCap: "butt",
        save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(), setTransform: vi.fn(),
        fillRect: vi.fn(() => { if (fillStyle === "#0c1328") nightFills.push({ fill: fillStyle, alpha: globalAlpha }); }),
        strokeRect: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
        arc: vi.fn(), ellipse: vi.fn(), quadraticCurveTo: vi.fn(), rect: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
        drawImage: vi.fn((img: unknown, x: number, _y: number, w: number) => { drawnBoxes.push({ x, w, img }); }),
        fillText: vi.fn(), measureText: (t: string) => ({ width: t.length * 7 } as TextMetrics),
        createLinearGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
        createRadialGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
        clip: vi.fn(), setLineDash: vi.fn(),
      } as unknown as Office2dCanvas2D;
      paintOffice2dNorthWallArtMural(ctx, wall, getMockImage, 1, false, "celestial-observatory", 0.16);
      for (const box of drawnBoxes) {
        drawnImages.set(wall.roomId, (box.img as { tag?: string }).tag);
        for (const d of wall.decor) {
          const dLeft = d.x - d.width / 2;
          const dRight = d.x + d.width / 2;
          expect(box.x + box.w <= dLeft || box.x >= dRight, `${wall.roomId} vs ${d.id}`).toBe(true);
        }
      }
    }
    expect(new Set(drawnImages.values()).size).toBeGreaterThanOrEqual(5);
    expect([...drawnImages.values()].every((url) => !String(url).includes("scifi-orbital-command"))).toBe(true);
    expect(nightFills.length).toBeGreaterThan(0);
    expect(nightFills.every((entry) => entry.alpha > 0.4 && entry.alpha <= 0.62)).toBe(true);
  });

  it("조명 패스는 새벽·노을 이중 겹침 워시를 제거하고 야간 알파를 0.22 이하로 유지하며 낮(day) 천문 공방에 어두운 막을 강제하지 않는다", () => {
    const captureFullscreenFills = (
      daylight: number,
      spaceTheme: "modern-office" | "celestial-observatory" | "webtoon-atelier",
      dayPhase: "dawn" | "day" | "dusk" | "night",
    ) => {
      const fills: string[] = [];
      let currentFill = "";
      const ctx = {
        get fillStyle() { return currentFill; },
        set fillStyle(v: string | CanvasGradient | CanvasPattern) { if (typeof v === "string") currentFill = v; },
        globalCompositeOperation: "source-over",
        fillRect: vi.fn(() => { fills.push(currentFill); }),
        createLinearGradient: () => ({ addColorStop: vi.fn() }),
        createRadialGradient: () => ({ addColorStop: vi.fn() }),
        beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), arc: vi.fn(), fill: vi.fn(),
      } as unknown as Office2dCanvas2D;
      const emptyScene = { lights: [] } as unknown as Office2dScene;
      paintOffice2dLighting(ctx, emptyScene, daylight, 1, true, { minX: 0, maxX: 800, minY: 0, maxY: 600 }, spaceTheme, dayPhase);
      return fills;
    };

    expect(captureFullscreenFills(0.64, "webtoon-atelier", "dawn")).toHaveLength(1);
    expect(captureFullscreenFills(0.46, "celestial-observatory", "dusk")).toHaveLength(1);
    expect(captureFullscreenFills(1, "celestial-observatory", "day")).toHaveLength(0);
    const nightFills = captureFullscreenFills(0.16, "celestial-observatory", "night");
    expect(nightFills).toHaveLength(1);
    const alphaMatch = /,\s*([0-9.]+)\)$/u.exec(nightFills[0] ?? "");
    expect(Number(alphaMatch?.[1] ?? 1)).toBeLessThanOrEqual(0.22);
  });

  it("캠퍼스·독립 사무실에는 본사 유령 노크 배지·정숙 실드가 뜨지 않고, webtoon-atelier 바닥은 따뜻한 크림 톤이며 독립 배경 틴트는 y=300 이음매 없이 전면 적용된다", () => {
    // 1) webtoon-atelier 바닥 색은 차가운 청회색(#e1e9f6) 대신 따뜻한 캔손 크림·샌드스톤(R > G > B)이다.
    const atelier = studioSpaceTheme("webtoon-atelier");
    for (const tone of ["marble", "wood", "oak", "stone", "mosaic"] as const) {
      const color = atelier.floors[tone].base;
      const r = (color >> 16) & 0xff;
      const g = (color >> 8) & 0xff;
      const b = color & 0xff;
      expect(r, `webtoon-atelier ${tone} R>G`).toBeGreaterThan(g);
      expect(g, `webtoon-atelier ${tone} G>B`).toBeGreaterThan(b);
    }

    // 2) 캠퍼스 장면에서는 본사 비공개/정숙 방 좌표에 서 있어도 유령 배지·실드가 그려지지 않는다.
    const campusScene = office2dSceneFor(studioVirtualCampusManifest(false));
    const quietRoom = TOON_HQ_ROOMS.find((r) => r.privacy === "silent")!;
    const privateRoom = TOON_HQ_ROOMS.find((r) => r.privacy === "private")!;
    const texts: string[] = [];
    const dashedCalls: number[][] = [];
    const ctx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, globalCompositeOperation: "source-over",
      font: "", textAlign: "left", textBaseline: "alphabetic",
      save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), closePath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(), ellipse: vi.fn(), arc: vi.fn(), rect: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
      fillRect: vi.fn(), fillText: vi.fn((text: string) => { texts.push(text); }),
      setLineDash: vi.fn((dash: number[]) => { if (dash.length > 0) dashedCalls.push(dash); }),
      measureText: (t: string) => ({ width: t.length * 7 } as TextMetrics),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
    } as unknown as Office2dCanvas2D;
    const doorActor = createOffice2dActor({ id: "self", kind: "self", character: "artist", accent: "#fff", name: "작가", x: privateRoom.doors.north!, y: privateRoom.y + 8, now: 0 });
    paintOffice2dDoorwayAndSeatPreview(ctx, campusScene, doorActor, new Set(), 1, "ko", null);
    expect(texts.some((t) => t.includes("노크") || t.includes("정숙"))).toBe(false);

    const silentActor = createOffice2dActor({ id: "self", kind: "self", character: "artist", accent: "#fff", name: "작가", x: quietRoom.x + 80, y: quietRoom.y + 120, now: 0 });
    paintOffice2dActorSpatialAura(ctx, silentActor, { time: 1, now: 1000, selfId: "self", language: "ko", reducedMotion: false, daylight: 1 }, [silentActor], campusScene);
    expect(dashedCalls).toHaveLength(0);

    // 3) 독립 일러스트 사무실(forest-atelier)은 y=300 바닥 사각형 클립 대신 전체 씬 그라데이션 틴트를 적용한다.
    const forestManifest = studioOfficeEnvironmentManifest("forest-atelier")!;
    const forestScene = office2dSceneFor(forestManifest);
    const clipRects: { x: number; y: number; w: number; h: number }[] = [];
    const bgImg = { width: 1536, height: 1024 } as unknown as Office2dDrawable;
    const bgCtx = {
      fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, globalCompositeOperation: "source-over",
      font: "10px sans-serif", textAlign: "left", textBaseline: "alphabetic", imageSmoothingEnabled: true,
      lineJoin: "miter", lineCap: "butt",
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(), setTransform: vi.fn(),
      fillRect: vi.fn(), strokeRect: vi.fn(), clearRect: vi.fn(), beginPath: vi.fn(), closePath: vi.fn(),
      moveTo: vi.fn(), lineTo: vi.fn(), arc: vi.fn(), ellipse: vi.fn(), quadraticCurveTo: vi.fn(),
      rect: vi.fn((x: number, y: number, w: number, h: number) => { clipRects.push({ x, y, w, h }); }),
      fill: vi.fn(), stroke: vi.fn(), drawImage: vi.fn(), fillText: vi.fn(),
      measureText: (t: string) => ({ width: t.length * 7 } as TextMetrics),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient),
      clip: vi.fn(), setLineDash: vi.fn(),
    } as unknown as Office2dCanvas2D;
    const renderer = new Office2dRenderer(forestScene, { createSurface: () => null, image: (url) => (url === forestScene.backgroundUrl ? bgImg : null) });
    const cam = new Office2dCamera(forestScene.width, forestScene.height, { x: 760, y: 500 });
    cam.setViewport({ width: 800, height: 600 });
    renderer.render(bgCtx, {
      camera: cam, pixelRatio: 1, time: 0, now: 1000, actors: [], selfId: "self", props: [],
      nearbyInteractionId: null, destination: null, locateTarget: null, daylight: 1, reducedMotion: true,
      language: "ko", particles: new Office2dParticles(), ghost: false, spaceTheme: "cozy-wood",
    });
    expect(clipRects.some((r) => r.y === 300 && r.h === 700)).toBe(false);
    expect(bgCtx.createLinearGradient).toHaveBeenCalledWith(0, 0, 0, forestScene.height);
  });
});
