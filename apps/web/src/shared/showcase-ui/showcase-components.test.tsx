// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SpectacleCountUp } from "./ShowcaseCountUp";
import { writeAmbientIntensity } from "../ambient/ambient-engine";

// jsdom은 hardwareConcurrency=2로 보고되어 저전력으로 감지된다.
// heavy 연출(full 수준) 테스트를 위해 고성능 환경으로 고정한다.
vi.mock("../ambient/ambient-engine", async (importOriginal) => {
  const original = await importOriginal<typeof import("../ambient/ambient-engine")>();
  return { ...original, isLowPowerEnvironment: () => false };
});

beforeEach(() => {
  localStorage.clear();
  // jsdom: matchMedia 미구현 → reducedMotion false, 모바일 UA 아님 → vivid면 full
  writeAmbientIntensity("vivid");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("SpectacleCountUp", () => {
  it("off면 최종값을 즉시 표시한다", () => {
    writeAmbientIntensity("off");
    render(<SpectacleCountUp value={1234} />);
    expect(screen.getByLabelText("1,234")).toBeTruthy();
    expect(screen.getByText("1,234")).toBeTruthy();
  });

  it("tabular-nums 클래스를 가진다", () => {
    render(<SpectacleCountUp value={99} />);
    expect(screen.getByLabelText("99").className).toContain("spectacle-count-up");
  });
});
