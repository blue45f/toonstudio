import { describe, expect, it, vi } from "vitest";

import { paintOffice2dLighting, resolveOffice2dDaylightForPreference } from "./office2d-lighting-and-portals";
import { Office2dParticles } from "./office2d-particles";
import type { Office2dCanvas2D } from "./office2d-procedural-art";
import type { Office2dScene } from "./office2d-scene";

describe("office2d 환경 설정(시간대·날씨) 실연동", () => {
  it("dayPhase 선택값을 2D 주광 계수로 변환하고 auto는 기존 주기 값을 유지한다", () => {
    expect(resolveOffice2dDaylightForPreference("auto", 0.77)).toBeCloseTo(0.77);
    expect(resolveOffice2dDaylightForPreference(undefined, 0.35)).toBeCloseTo(0.35);
    expect(resolveOffice2dDaylightForPreference("dawn", 1)).toBeCloseTo(0.64);
    expect(resolveOffice2dDaylightForPreference("day", 0.2)).toBeCloseTo(1);
    expect(resolveOffice2dDaylightForPreference("dusk", 1)).toBeCloseTo(0.46);
    expect(resolveOffice2dDaylightForPreference("night", 1)).toBeCloseTo(0.16);
  });

  it("날씨(rain·petals·snow)에 따라 가시 영역 대기 파티클을 생성하고 수명 업데이트로 정리한다", () => {
    const visible = { minX: 0, maxX: 640, minY: 0, maxY: 480 };
    for (const weather of ["rain", "petals", "snow"] as const) {
      const particles = new Office2dParticles(11);
      particles.emitWeather(weather, visible);
      expect(particles.count).toBeGreaterThan(0);
      particles.update(5);
      expect(particles.count).toBe(0);
    }
  });

  it("노을·새벽·밤 시간대에 맞춰 조명 오버레이와 창문 빛줄기를 안전하게 그린다", () => {
    const fillRect = vi.fn();
    const gradient = { addColorStop: vi.fn() };
    const ctx = {
      fillStyle: "",
      globalCompositeOperation: "source-over",
      fillRect,
      createLinearGradient: vi.fn(() => gradient),
      createRadialGradient: vi.fn(() => gradient),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
    } as unknown as Office2dCanvas2D;
    const scene = {
      lights: [
        { id: "win-1", x: 120, y: 80, radius: 140, color: "#fff4d6", kind: "window" as const },
        { id: "lamp-1", x: 240, y: 180, radius: 120, color: "#ffd27a", kind: "lamp" as const },
      ],
    } as unknown as Office2dScene;
    const visible = { minX: 0, maxX: 600, minY: 0, maxY: 400 };

    paintOffice2dLighting(ctx, scene, 0.46, 1, false, visible, "garden-terrace", "dusk");
    paintOffice2dLighting(ctx, scene, 0.64, 1, false, visible, "webtoon-atelier", "dawn");
    paintOffice2dLighting(ctx, scene, 0.16, 1, false, visible, "celestial-observatory", "night");

    expect(fillRect).toHaveBeenCalled();
    expect(ctx.globalCompositeOperation).toBe("source-over");
  });
});
