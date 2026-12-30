// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageSavedFraming } from "./StudioStageSavedFraming";
import { createFramingCastCheck } from "./studio-stage-dialogue-pair";
import { actingFixture } from "./studio-stage-framing-acting.test-fixture";
import { useStageDialoguePair } from "./useStageDialoguePair";
import { useStageFramingSelection } from "./useStageFramingNavigation";
import { stageFramingPreviewKey } from "./useStudioStageFramingPreviews";

function setup() {
  const cast = actingFixture();
  const h = {
    customModels: cast.current, readyCloneIds: new Set(cast.current.map(actor => actor.id)),
    attachmentByStorageModelIdRef: { current: cast.attachments },
    savedShots: [cast.shot], open: true, cutWorkId: "work", cutDocumentKey: "cut",
    captureCurrentFraming: vi.fn(), updateCameraLens: vi.fn(() => true),
    saveActingFraming: vi.fn(() => true), recallActingFraming: vi.fn(() => true),
    framingPreviews: { images: [], remove: vi.fn(), request: vi.fn(), makePhotos: vi.fn(async () => 1) },
  };
  const onApplied = vi.fn();
  function Panel() {
    const selection = useStageFramingSelection(h);
    const dialoguePair = useStageDialoguePair(h);
    return <StudioStageSavedFraming h={h} busy={false} selection={selection} dialoguePair={dialoguePair} onApplied={onApplied} />;
  }
  const { rerender } = render(<Panel />);
  return { h, cast, onApplied, refresh: () => rerender(<Panel />) };
}

const option = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "표정·시선 함께 저장" });
const save = () => screen.getByRole("button", { name: "현재 구도 저장" });
const recall = () => screen.getByRole("button", { name: "두 사람 구도와 표정·시선 불러오기" });
const photos = () => screen.getByTestId("stage-framing-photos");
afterEach(cleanup);

describe("두 배역의 연기를 함께 기억할 구도 선택", () => {
  it("기본은 구도만 저장하고 직접 선택한 경우에만 두 배역을 함께 저장한다", () => {
    const { h, cast, refresh } = setup();
    expect(option().checked).toBe(false);
    expect(option().closest("label")?.classList.contains("min-h-11")).toBe(true);
    fireEvent.click(save());
    expect(h.captureCurrentFraming).toHaveBeenCalledOnce();
    expect(h.saveActingFraming).not.toHaveBeenCalled();
    fireEvent.click(option());
    fireEvent.click(save());
    expect(h.saveActingFraming).toHaveBeenCalledExactlyOnceWith(cast.keys);
    h.readyCloneIds.delete("second");
    refresh();
    expect(save().hasAttribute("disabled")).toBe(true);
    fireEvent.click(save());
    expect(h.captureCurrentFraming).toHaveBeenCalledOnce();
    h.cutDocumentKey = "other";
    refresh();
    expect(option().checked).toBe(false);
  });

  it("원본이 맞지 않으면 구도만 불러오지 않고 두 배역을 확인하도록 안내한다", () => {
    const { h, onApplied, cast } = setup();
    h.recallActingFraming.mockReturnValueOnce(false);
    fireEvent.click(recall());
    expect(h.recallActingFraming).toHaveBeenCalledWith(cast.shot.id);
    expect(screen.getByText(/현재 구도와 자세를 유지했어요/u)).toBeTruthy();
    expect(onApplied).not.toHaveBeenCalled();
    expect(h.updateCameraLens).not.toHaveBeenCalled();
    expect(h.framingPreviews.request).not.toHaveBeenCalled();
    fireEvent.click(recall());
    expect(onApplied).toHaveBeenCalledOnce();
    expect(h.framingPreviews.request).toHaveBeenCalledWith(cast.shot.id);
  });

  it("현재 모습만 촬영하는 사진과 저장된 연기로 출력하는 PNG의 조건을 구별한다", () => {
    const { h, cast, refresh } = setup();
    const { acting, ...camera } = cast.shot;
    expect(stageFramingPreviewKey(camera)).not.toEqual(stageFramingPreviewKey(cast.shot));
    expect(createFramingCastCheck(h)(cast.shot)).toBe(true);
    expect(photos().hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/먼저 불러온 뒤 찍어 주세요/u)).toBeTruthy();
    fireEvent.click(photos());
    expect(h.framingPreviews.makePhotos).not.toHaveBeenCalled();
    h.customModels = cast.saved;
    refresh();
    expect(photos().hasAttribute("disabled")).toBe(false);
    h.customModels = cast.saved.map(model => model.id === acting[0].nodeId ? { ...model, locked: true } : model);
    refresh();
    expect(photos().hasAttribute("disabled")).toBe(true);
    expect(createFramingCastCheck(h)(cast.shot)).toBe(false);
    expect(option().hasAttribute("disabled")).toBe(true);
  });
});
