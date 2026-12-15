// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { StudioStageHighFive } from "./StudioStageHighFive";
import type { StageHighFiveRequest } from "./studio-stage-high-five";
import { useStageDialoguePair } from "./useStageDialoguePair";

afterEach(cleanup);

function Controls({ h, disabled = false }: { h: Parameters<typeof StudioStageHighFive>[0]["h"]; disabled?: boolean }) {
  return <StudioStageHighFive h={h} pair={useStageDialoguePair(h)} disabled={disabled} />;
}

function host() {
  const a = { id: "a", name: "도진", modelId: "webtoon-dojin", position: [3, 0, -1] as const };
  const b = { id: "b", name: "서윤", modelId: "webtoon-seoyun", position: [3, 0, 1] as const };
  const live = [a, b];
  const h = {
    sceneBaseDocument: {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
      camera: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position: [6, 2, 0] as const, target: [3, 1, 0] as const },
    },
    customModels: [a, b], getCustomModels: () => live,
    genericModelClassifications: new Map([[a.modelId, "character"], [b.modelId, "character"]]),
    commitStageHighFive: vi.fn<(request: StageHighFiveRequest) => boolean>(() => true),
  };
  return { h, live };
}

describe("하이파이브 손 선택", () => {
  it("카메라 쪽 손을 자동으로 선택하고, 두 사람의 손을 따로 고를 수 있다", () => {
    const { h } = host();
    render(<Controls h={h} />);
    const apply = screen.getByRole("button", { name: "하이파이브" });
    fireEvent.click(apply);
    expect(h.commitStageHighFive).toHaveBeenCalledWith({
      actors: [{ id: "a", modelId: "webtoon-dojin", hand: "left" }, { id: "b", modelId: "webtoon-seoyun", hand: "right" }],
      center: [3, 0], yaw: expect.closeTo(0),
    });
    fireEvent.click(screen.getByText("인물별 손 선택"));
    fireEvent.click(within(screen.getByRole("group", { name: "도진" })).getByRole("button", { name: "오른손" }));
    fireEvent.click(within(screen.getByRole("group", { name: "서윤" })).getByRole("button", { name: "왼손" }));
    expect(h.commitStageHighFive).toHaveBeenCalledOnce();
    fireEvent.click(apply);
    expect(h.commitStageHighFive.mock.lastCall?.[0].actors.map(item => item.hand)).toEqual(["right", "left"]);
  });

  it("같은 이름의 인물을 구분하고 모델을 읽지 못했을 때 원인을 표시한다", () => {
    const { h } = host();
    const named = { ...h, customModels: h.customModels.map(actor => ({ ...actor, name: "조연" })) };
    const view = render(<Controls h={named} />);
    fireEvent.click(screen.getByText("인물별 손 선택"));
    expect(screen.getByRole("group", { name: "조연 · 1" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "조연 · 2" })).toBeTruthy();
    h.commitStageHighFive.mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "하이파이브" }));
    expect(screen.getByRole("alert").textContent).toContain("손바닥이 닿지 않아요");
    view.rerender(<Controls h={{ ...h, readyCloneIds: new Set(["a"]) }} />);
    expect(screen.getByRole("button", { name: "하이파이브" })).toHaveProperty("disabled", true);
    expect(screen.getByText("인물을 불러오는 중이에요.")).toBeTruthy();
  });

  it("대상이 사라지거나 장면이 잠기면 적용하지 않는다", () => {
    const { h, live } = host();
    const view = render(<Controls h={h} disabled />);
    const apply = screen.getByRole("button", { name: "하이파이브" });
    expect(apply).toHaveProperty("disabled", true);
    view.rerender(<Controls h={h} />);
    live.pop();
    fireEvent.click(apply);
    expect(h.commitStageHighFive).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("두 인물을 다시 골라 주세요");
  });
});
