// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BUILTIN_STUDIO_WORKFLOW_PACKS } from "../assistant/studio-workflow-pack";

import { StudioWave100MasterCockpitCard } from "./StudioWave100MasterCockpitCard";

describe("StudioWave100MasterCockpitCard", () => {
  it("warns that the simulation is not certification of a real export", () => {
    render(
      <StudioWave100MasterCockpitCard
        seriesTitle="황녀의 검"
        pack={BUILTIN_STUDIO_WORKFLOW_PACKS[0]}
      />,
    );

    expect(screen.getByRole("region", { name: "예시 출고 점검" })).toBeTruthy();
    expect(screen.getByTestId("wave100-master-status-badge").textContent).toContain("예시 기준 충족");
    expect(screen.getByText(/실제 원고나 내보낸 파일의 상태, 공개 승인 여부를 확인할 수 없어요/u)).toBeTruthy();
    expect(screen.getByRole("button", { name: "예시 출고 점검" })).toBeTruthy();
  });
});
