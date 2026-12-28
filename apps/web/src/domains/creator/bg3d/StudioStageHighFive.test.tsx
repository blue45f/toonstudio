// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { STUDIO_STAGE_VRM_WEBTOON_CAST } from "./studio-stage-actor-catalog";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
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

function shortCast(name: "seoyun" | "dahye" = "seoyun") {
  const { h, live: [a, b] } = host();
  const adult = webtoonStageModel(name, "desktop");
  const mascot = STUDIO_STAGE_VRM_WEBTOON_CAST.find(actor => actor.id.endsWith("chibi-mascot"));
  if (!mascot) throw new Error("마스코트가 필요합니다.");
  const models = [
    { ...a, name: adult.labelKo, modelId: adult.id, scale: [0.825, 0.825, 0.825] as const },
    { ...b, name: "모찌", modelId: mascot.id, scale: [0.532, 0.532, 0.532] as const },
  ];
  return {
    ...h,
    modelLibrary: [adult, mascot].map(entry => ({ id: entry.id, contentHash: "sha256:" + entry.sha256 })),
    genericModelClassifications: new Map(models.map(model => [model.modelId, "character"])),
    customModels: models, getCustomModels: () => models,
  };
}

describe("키 차이가 큰 배역의 하이파이브", () => {
  it("가능한 두 자세를 보여 주고 손과 동작을 한 번에 적용한다", () => {
    const h = shortCast();
    render(<Controls h={h} />);
    const group = within(screen.getByRole("group", { name: "키 차이 맞추기" }));
    expect(group.getByRole("button", { name: "무릎 낮추기" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(group.getByRole("button", { name: "점프" }));
    expect(group.getByRole("button", { name: "점프" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByText("인물별 손 선택"));
    fireEvent.click(within(screen.getByRole("group", { name: "모찌" })).getByRole("button", { name: "왼손" }));
    expect(h.commitStageHighFive).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "하이파이브" }));
    expect(h.commitStageHighFive).toHaveBeenCalledOnce();
    expect(h.commitStageHighFive.mock.calls[0][0]).toMatchObject({
      motion: "jump", actors: expect.arrayContaining([expect.objectContaining({ id: "b", hand: "left" })]),
    });
  });

  it("긴 치마에는 점프를 안내하고 같은 이름의 미확인 원본에는 전신 동작을 표시하지 않는다", () => {
    const h = shortCast("dahye");
    const { rerender } = render(<Controls h={h} />);
    expect(screen.queryByRole("button", { name: "무릎 낮추기" })).toBeNull();
    expect(screen.getByText("작은 인물이 뛰어올라 손을 맞대요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "하이파이브" }));
    expect(h.commitStageHighFive.mock.calls[0][0].motion).toBe("jump");
    rerender(<Controls h={{ ...h, modelLibrary: [] }} />);
    expect(screen.queryByRole("group", { name: "키 차이 맞추기" })).toBeNull();
  });
});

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
