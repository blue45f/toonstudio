// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";
import type { StudioBg3dGroundResult } from "./studio-bg3d-ground-command";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

afterEach(cleanup);

it("신장·배치의 바닥 맞춤은 먼저 Y를 0으로 덮지 않고 실제 접지 명령 결과만 알린다", () => {
  const actor = {
    id: "actor", modelId: "lead", name: "지원",
    position: [1, 0.8, -2], rotation: [0, 0, 0], scale: [1, 1, 1],
  } satisfies NonNullable<StudioUnifiedStageHostLike["selectedCustomModel"]>;
  const ground = vi.fn<() => StudioBg3dGroundResult>()
    .mockReturnValueOnce({ status: "moved", moved: 1, deltaY: 0.25, skipped: 0 })
    .mockReturnValueOnce({ status: "already", skipped: 0 })
    .mockReturnValueOnce({ status: "unavailable" });
  const transform = vi.fn();
  render(<StudioUnifiedStageInspector h={{
    customModels: [actor], selectedIds: new Set([actor.id]), selectedCustomModel: actor,
    genericModelClassifications: new Map([[actor.modelId, "character"]]),
    groundSelectedEntity: ground, updateCustomModelTransform: transform,
  }} activeStage="pose" onSelectStage={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "신장·배치" }));
  const snap = screen.getByTestId("unified-cast-ground-snap-btn");
  const message = () => screen.getByTestId("unified-stage-inspector-notice").textContent;
  fireEvent.click(snap);
  expect(message()).toContain("0.25 m 올렸어요");
  fireEvent.click(snap);
  expect(message()).toContain("이미");
  fireEvent.click(snap);
  expect(message()).toContain("맞추지 못했어요");
  expect(ground).toHaveBeenCalledTimes(3);
  expect(transform).not.toHaveBeenCalled();
});
