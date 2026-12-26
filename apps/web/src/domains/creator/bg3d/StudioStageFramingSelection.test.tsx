// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StudioBg3dShot } from "./studio-bg3d-scene-document";

vi.mock("./StudioBg3dEditorViewport", () => ({ StudioBg3dEditorViewport: () => null }));
afterEach(cleanup);

const shots: StudioBg3dShot[] = [
  { id: "together", name: "두 사람", camera: { fovDegrees: 48 } },
  { id: "speaker", name: "대사", camera: { fovDegrees: 32 } },
  { id: "reaction", name: "반응", camera: { fovDegrees: 25 } },
];
const cards = () => within(screen.getByTestId("stage-framing-list")).getAllByRole("button");
const mark = () => fireEvent.click(screen.getByTestId("stage-framing-mark"));
const step = (name: string) => fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" }))
  .getByRole("button", { name }));

function setup() {
  const updateCameraLens = vi.fn(() => true);
  const exportMarkedFramingAsZip = vi.fn(async () => "requested" as const);
  const host = createHost({
    primitives: [{ id: "room" }], sharedStageSessionScopeKey: "scene", cutDocumentKey: "page",
    savedShots: shots, updateCameraLens, captureCurrentFraming: vi.fn(), exportMarkedFramingAsZip,
  });
  const view = () => <StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />;
  const result = render(view());
  step("3. 구도 잡기");
  mark();
  fireEvent.click(cards()[2]);
  fireEvent.click(cards()[0]);
  mark();
  fireEvent.click(cards()[2]);
  return {
    updateCameraLens, exportMarkedFramingAsZip,
    refresh(savedShots: StudioBg3dShot[], cutDocumentKey = "page") {
      Object.assign(host, { savedShots, cutDocumentKey });
      result.rerender(view());
    },
  };
}

describe("장면 도우미 단계 사이의 구도 선택", () => {
  it("배치와 작화 적용을 오가도 마지막 구도부터 넘기고 확정한 표시만 새 목록 순으로 저장한다", async () => {
    const { updateCameraLens, exportMarkedFramingAsZip, refresh } = setup();
    step("2. 배치·포즈");
    expect(screen.queryByTestId("stage-saved-framing")).toBeNull();
    step("3. 구도 잡기");
    expect(cards()[2]).toHaveProperty("tabIndex", 0);
    expect(cards()[2].getAttribute("aria-current")).toBe("true");
    expect(updateCameraLens).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId("stage-framing-next"));
    expect(cards()[0].getAttribute("aria-current")).toBe("true");
    mark();
    fireEvent.click(cards()[1]);
    step("4. 작화 적용");
    refresh([shots[2], shots[1], shots[0]]);
    step("3. 구도 잡기");
    expect(cards().map(card => card.dataset.framingNumber)).toEqual(["001", undefined, "002"]);
    expect(cards()[2].getAttribute("aria-current")).toBe("true");
    expect(updateCameraLens).toHaveBeenCalledTimes(2);
    await act(async () => { fireEvent.click(screen.getByTestId("stage-framing-export")); });
    expect(exportMarkedFramingAsZip).toHaveBeenCalledExactlyOnceWith(["reaction", "together"]);
  });

  it("다른 단계에서 삭제한 컷을 되살려도 표시가 되돌아오지 않고 원고를 바꾸면 모두 비운다", () => {
    const { refresh } = setup();
    step("2. 배치·포즈");
    refresh(shots.slice(0, 2));
    refresh(shots);
    step("3. 구도 잡기");
    expect(cards().map(card => card.dataset.framingNumber)).toEqual(["001", undefined, undefined]);
    expect(cards()[2].hasAttribute("aria-current")).toBe(false);
    step("4. 작화 적용");
    refresh(shots, "another-page");
    refresh(shots);
    step("3. 구도 잡기");
    expect(screen.queryByTestId("stage-framing-export")).toBeNull();
    expect(cards().every(card => !card.hasAttribute("data-marked"))).toBe(true);
  });
});
