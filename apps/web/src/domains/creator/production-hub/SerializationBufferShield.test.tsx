// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AggregateBufferShield } from "./SerializationBufferShield";
import { createProductionDemoProject } from "./production-demo";

afterEach(() => cleanup());

describe("AggregateBufferShield cadence resolution", () => {
  it("uses seasonPlans.releaseCadenceDays instead of defaulting to 7 days when fewer than two dated releases exist", () => {
    const base = createProductionDemoProject();
    const aggregate = {
      ...base,
      episodes: [
        { ...base.episodes[0]!, state: "publish-ready" as const, plannedReleaseAt: null },
      ],
      releasePlans: [],
      seasonPlans: [
        { ...base.seasonPlans[0]!, revision: 2, releaseCadenceDays: 14 },
      ],
    };

    render(<AggregateBufferShield aggregate={aggregate} />);
    const container = document.querySelector("[data-buffer-level]");
    expect(container?.textContent).toContain("연재 버퍼 1회");
    expect(screen.getByText(/약 14일분/u)).toBeTruthy();
  });
});
