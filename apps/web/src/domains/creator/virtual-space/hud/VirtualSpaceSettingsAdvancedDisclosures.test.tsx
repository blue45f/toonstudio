// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_VIRTUAL_EXPERIENCE } from "../studio-virtual-space-experience-preference";
import { createStudioLightFixture, studioAmbientLightFor } from "../studio-virtual-space-lighting";
import { VirtualSpaceSettingsAdvancedDisclosures } from "./VirtualSpaceSettingsAdvancedDisclosures";

afterEach(cleanup);

describe("VirtualSpaceSettingsAdvancedDisclosures", () => {
  it("세부 조명·화질 스냅샷·아틀리에 스테이션을 닫힌 점진적 공개 서랍으로 정리하고 켜진 조명 수를 표시한다", () => {
    const fixtures = [
      createStudioLightFixture({ id: "l1", kind: "desk-lamp", position: { x: 0, y: 0 }, on: true }),
      createStudioLightFixture({ id: "l2", kind: "floor-lamp", position: { x: 80, y: 80 }, on: false }),
    ];

    render(
      <VirtualSpaceSettingsAdvancedDisclosures
        lighting={{
          lightFixtures: fixtures,
          lightAmbient: studioAmbientLightFor(12, "clear"),
          lightHour: 12,
          lightHourOverride: null,
          toggleLightFixture: vi.fn(),
          changeLightDimmer: vi.fn(),
          setLightHourOverride: vi.fn(),
          applyLightPreset: vi.fn(),
          dayNightEnabled: false,
          lightAutoMode: false,
          setLightAutoMode: vi.fn(),
          cycleTimeOfDay: 0.5,
          dayNightSpeedMs: 600_000,
          toggleDayNight: vi.fn(),
          scrubDayNight: vi.fn(),
          changeDayNightSpeed: vi.fn(),
        } as unknown as Parameters<typeof VirtualSpaceSettingsAdvancedDisclosures>[0]["lighting"]}
        experiencePreference={DEFAULT_STUDIO_VIRTUAL_EXPERIENCE}
        onSelectExperiencePreference={vi.fn()}
        runtimeMetrics={{
          fps: 60,
          frameMs: 16.6,
          droppedFrames: 0,
          tier: "high",
          peerCount: 1,
          drawCalls: 12,
        } as unknown as Parameters<typeof VirtualSpaceSettingsAdvancedDisclosures>[0]["runtimeMetrics"]}
        captureVirtualPhoto={vi.fn()}
        currentZoneId="lobby"
      />,
    );

    const lightingDetails = screen.getByTestId("space-settings-lighting-disclosure") as HTMLDetailsElement;
    const experienceDetails = screen.getByTestId("space-settings-experience-disclosure") as HTMLDetailsElement;
    expect(lightingDetails.open).toBe(false);
    expect(experienceDetails.open).toBe(false);
    expect(screen.getByText("켜짐 1/2")).toBeTruthy();
    expect(screen.getByText("화면 품질 · 작업실 스냅샷")).toBeTruthy();
  });

  it("office2d 스테이지에서는 중복 조명 기구와 분리된 아틀리에 스테이션 서랍을 숨기고 경험·스냅샷 서랍만 남긴다", () => {
    const fixtures = [
      createStudioLightFixture({ id: "l1", kind: "desk-lamp", position: { x: 0, y: 0 }, on: true }),
    ];

    const { container } = render(
      <VirtualSpaceSettingsAdvancedDisclosures
        stageKind="office2d"
        lighting={{
          lightFixtures: fixtures,
          lightAmbient: studioAmbientLightFor(12, "clear"),
          lightHour: 12,
          lightHourOverride: null,
          toggleLightFixture: vi.fn(),
          changeLightDimmer: vi.fn(),
          setLightHourOverride: vi.fn(),
          applyLightPreset: vi.fn(),
          dayNightEnabled: false,
          lightAutoMode: false,
          setLightAutoMode: vi.fn(),
          cycleTimeOfDay: 0.5,
          dayNightSpeedMs: 600_000,
          toggleDayNight: vi.fn(),
          scrubDayNight: vi.fn(),
          changeDayNightSpeed: vi.fn(),
        } as unknown as Parameters<typeof VirtualSpaceSettingsAdvancedDisclosures>[0]["lighting"]}
        experiencePreference={DEFAULT_STUDIO_VIRTUAL_EXPERIENCE}
        onSelectExperiencePreference={vi.fn()}
        runtimeMetrics={{
          fps: 60,
          frameMs: 16.6,
          droppedFrames: 0,
          tier: "high",
          peerCount: 1,
          drawCalls: 12,
        } as unknown as Parameters<typeof VirtualSpaceSettingsAdvancedDisclosures>[0]["runtimeMetrics"]}
        captureVirtualPhoto={vi.fn()}
        currentZoneId="hq-lobby"
      />,
    );

    expect(screen.queryByTestId("space-settings-lighting-disclosure")).toBeNull();
    expect(container.querySelector('[data-studio-atelier-stations="true"]')).toBeNull();
    expect(screen.getByTestId("space-settings-experience-disclosure")).toBeTruthy();
  });
});
