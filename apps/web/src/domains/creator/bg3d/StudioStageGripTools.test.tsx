// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageGripTools } from "./StudioStageGripTools";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

afterEach(cleanup);

function setup() {
  const actor = { id: "person", modelId: "artist" };
  const entry = STUDIO_STAGE_MESHY_PROP_PACK.find(item => item.id === "meshy-prop-handheld-smartphone");
  if (!entry) throw new Error("휴대폰 정보가 빠졌어요.");
  const prop = { id: "prop", modelId: "item", name: "기존 전화기" };
  const models: StudioStageModel[] = [actor];
  const h = {
    customModels: models, selectedCustomModel: actor, getCustomModels: () => models,
    modelLibrary: [
      { id: actor.modelId, contentHash: "sha256:" + webtoonStageModel("hajun", "desktop").sha256 },
      { id: prop.modelId, contentHash: "sha256:" + entry.sha256 },
    ],
    selectedIdsRef: { current: new Set([actor.id]) },
    genericModelClassifications: new Map([[actor.modelId, "character"], [prop.modelId, "prop"]]),
    importMarketplaceModelFiles: vi.fn(async () => true),
    commitStageHandProp: vi.fn<(command: StageHandPropRequest) => boolean>(() => true),
  };
  const props = { h, actorId: actor.id, onAdd: vi.fn<AddStageFurniture>(), busy: false };
  return { props, models, h, actor, entry, prop };
}

describe("장면 도우미에서 소품을 쥐고 다른 손으로 옮기기", () => {
  it("잠긴 배역이나 이름만 비슷한 외부 모델에는 정밀 쥐기를 제안하지 않는다", () => {
    const { props, h, models } = setup();
    const panel = render(<StudioStageGripTools {...props} />);
    expect(screen.getByText("손에 소품 들기")).toBeTruthy();
    models[0] = { ...models[0], locked: true };
    panel.rerender(<StudioStageGripTools {...props} />);
    expect(screen.queryByText("손에 소품 들기")).toBeNull();
    models[0] = { ...models[0], locked: false, name: "하준" };
    h.modelLibrary[0].contentHash = "sha256:" + "d".repeat(64);
    panel.rerender(<StudioStageGripTools {...props} />);
    expect(screen.queryByText("손에 소품 들기")).toBeNull();
  });

  it("왼손에 커피를 추가하고 읽기 중 선택을 바꾸거나 닫으면 원고를 건드리지 않는다", () => {
    const { props, h } = setup();
    const panel = render(<StudioStageGripTools {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "왼손" }));
    expect(screen.getByRole("button", { name: "왼손" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "아이스 커피 추가 · 왼손에 들기" }));
    expect(props.onAdd).toHaveBeenCalledOnce();
    const [, specs, current] = props.onAdd.mock.calls[0];
    expect(specs).toMatchObject([{
      entry: { id: "meshy-prop-iced-coffee-cup" },
      gripTarget: { actorId: "person", actorModelId: "artist", hand: "left", assetId: "meshy-prop-iced-coffee-cup" },
    }]);
    expect(current()).toBe(true);
    h.selectedIdsRef.current = new Set(["someone"]);
    expect(current()).toBe(false);
    h.selectedIdsRef.current = new Set(["person"]);
    panel.unmount();
    expect(current()).toBe(false);
    expect(h.commitStageHandProp).not.toHaveBeenCalled();
  });

  it("장면의 복제본 중 고른 소품만 들고 반대 손으로 옮기거나 분리한다", () => {
    const { props, models, h, prop } = setup();
    models.push(prop, { ...prop, id: "extra", name: "전화기 두 번째" });
    const panel = render(<StudioStageGripTools {...props} />);
    fireEvent.click(screen.getByText("장면에 있는 소품 들기"));
    fireEvent.click(screen.getByRole("button", { name: "전화기 두 번째" }));
    expect(props.onAdd).not.toHaveBeenCalled();
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({ propId: "extra", hand: "right" }));
    models[2] = { ...models[2], handGrip: { side: "right" }, parentId: "person" };
    panel.rerender(<StudioStageGripTools {...props} />);
    expect(screen.queryByRole("button", { name: /추가/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "왼손으로 옮기기" }));
    expect(h.commitStageHandProp).toHaveBeenLastCalledWith(expect.objectContaining({ propId: "extra", hand: "left" }));
    models[2] = { ...models[2], handGrip: { side: "left" } };
    models[1] = { ...models[1], parentId: "person", handGrip: { side: "right" } };
    panel.rerender(<StudioStageGripTools {...props} />);
    expect(screen.getByRole("button", { name: "오른손으로 옮기기" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "손에서 분리" }));
    expect(h.commitStageHandProp).toHaveBeenLastCalledWith(expect.objectContaining({ propId: "extra", hand: "left", release: true }));
  });
});