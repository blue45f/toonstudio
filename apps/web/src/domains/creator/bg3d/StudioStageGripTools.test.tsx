// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageGripTools } from "./StudioStageGripTools";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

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
  it("한 곳에서 손을 바꾸고 사진을 읽지 못해도 소품 이름과 들 손을 확인한다", () => {
    const { props, entry } = setup();
    const { container } = render(<StudioStageGripTools {...props} />);
    const panel = screen.getByRole("region", { name: "손에 소품 들기" });
    expect(Array.from(container.querySelectorAll('[data-stage-target="props"]'))).toEqual([panel]);
    expect(screen.getByTestId("stage-grip-tools")).toBe(panel);
    const hands = within(panel).getByRole("group", { name: "소품을 들 손" });
    expect(within(hands).getByRole("button", { name: "오른손" }).getAttribute("aria-pressed")).toBe("true");
    const phone = screen.getByTestId("stage-grip-" + entry.id);
    const coffee = screen.getByTestId("stage-grip-meshy-prop-iced-coffee-cup");
    expect(screen.getByRole("button", { name: "휴대폰 추가 · 오른손에 들기" })).toBe(phone);
    expect(screen.getByRole("button", { name: "아이스 커피 추가 · 오른손에 들기" })).toBe(coffee);
    const bouquet = screen.getByTestId("stage-grip-webtoon-peony-bouquet");
    expect(screen.getByRole("button", { name: "작약 꽃다발 추가 · 오른손에 들기" })).toBe(bouquet);
    expect(panel.querySelectorAll("img")).toHaveLength(5);
    const photo = phone.querySelector("img");
    if (!photo) throw new Error("휴대폰 사진이 빠졌어요.");
    expect(photo.getAttribute("src")).toBe("/assets/3d/webtoon-scenes/catalog/" + entry.id + ".webp");
    fireEvent.click(within(hands).getByRole("button", { name: "왼손" }));
    expect(screen.getByRole("button", { name: "휴대폰 추가 · 왼손에 들기" })).toBe(phone);
    expect(phone.querySelector("img")).toBe(photo);
    fireEvent.error(photo);
    expect(phone.querySelector("img")).toBeNull();
    expect(phone.textContent).toContain("휴대폰");
    expect(phone.textContent).toContain("왼손에 들기");
    expect(coffee.querySelectorAll("img")).toHaveLength(1);
    fireEvent.click(phone);
    expect(props.onAdd.mock.calls[0][1]).toMatchObject([{ gripTarget: { hand: "left", assetId: entry.id } }]);
  });

  it.each([["왼손", "left"], ["오른손", "right"]] as const)("%s으로 토끼 젤라토의 와플 콘을 쥐도록 요청한다", (label, hand) => {
    const { props, actor } = setup();
    render(<StudioStageGripTools {...props} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    const card = screen.getByRole("button", { name: `토끼 젤라토 추가 · ${label}에 들기` });
    expect(card.querySelector("img")?.getAttribute("src")).toContain("/catalog/webtoon-strawberry-gelato.webp");
    fireEvent.click(card);
    expect(props.onAdd.mock.calls[0][1]).toMatchObject([{
      entry: { id: "webtoon-strawberry-gelato", socketBinding: { localOffsetMeters: [0, -0.082, 0] } },
      gripTarget: { actorId: actor.id, actorModelId: actor.modelId, hand, assetId: "webtoon-strawberry-gelato" },
    }]);
  });

  it.each([["왼손", "left"], ["오른손", "right"]] as const)("%s으로 가방을 들고 사진이 없어도 이름과 동작이 남는다", (label, hand) => {
    const { props, actor } = setup();
    render(<StudioStageGripTools {...props} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    const card = screen.getByRole("button", { name: `가죽 공구 가방 추가 · ${label}에 들기` });
    const photo = card.querySelector("img");
    if (!photo) throw new Error("가방 사진이 빠졌어요.");
    expect(photo.getAttribute("src")).toBe("/assets/3d/toonstudio-props/workshop/ceramic-courier.png");
    fireEvent.error(photo);
    expect(card.textContent).toContain("가방");
    fireEvent.click(card);
    expect(props.onAdd.mock.calls[0][1]).toMatchObject([{
      entry: { id: "ceramic-courier", rightsLicenseTier: "CC BY 4.0" },
      gripTarget: { actorId: actor.id, actorModelId: actor.modelId, hand, assetId: "ceramic-courier" },
    }]);
  });

  it("왼손에 꽃다발을 추가하고 실제 손잡이 위치를 전달한다", () => {
    const { props, actor } = setup();
    render(<StudioStageGripTools {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "왼손" }));
    fireEvent.click(screen.getByRole("button", { name: "작약 꽃다발 추가 · 왼손에 들기" }));
    expect(props.onAdd).toHaveBeenCalledTimes(1);
    const [label, request, current] = props.onAdd.mock.calls[0];
    expect(label).toBe("작약 꽃다발");
    expect(request).toMatchObject([{
      entry: { id: "webtoon-peony-bouquet", socketBinding: { localOffsetMeters: [0, -0.085, 0] } },
      gripTarget: { actorId: actor.id, actorModelId: actor.modelId, hand: "left", assetId: "webtoon-peony-bouquet" },
    }]);
    expect(current?.()).toBe(true);
    props.h.selectedIdsRef.current.clear();
    expect(current?.()).toBe(false);
  });

  it("포즈 강도가 낮으면 새 소품과 장면 소품을 모두 막고 적용 강도 100%에서 다시 허용한다", () => {
    const { props, actor, models, prop, h } = setup();
    const pose = { enabled: true, weight: 0.5, joints: [] };
    const posed = { ...actor, pose };
    models[0] = posed;
    models.push(prop);
    const panel = render(<StudioStageGripTools {...props} />);
    const hint = screen.getByRole("status");
    expect(hint.textContent).toMatch(/정밀 편집.*세부.*레이어 적용.*100%/u);
    const left = screen.getByRole("button", { name: "왼손" });
    expect(left.getAttribute("aria-describedby")).toBe(hint.id);
    fireEvent.click(left);
    const card = screen.getByRole("button", { name: "휴대폰 추가 · 왼손에 들기" });
    fireEvent.click(screen.getByText("장면에 있는 소품 들기"));
    const existing = screen.getByRole("button", { name: "기존 전화기" });
    for (const button of [card, existing]) {
      expect(button.hasAttribute("disabled")).toBe(true);
      fireEvent.click(button);
    }
    expect(props.onAdd).not.toHaveBeenCalled();
    expect(h.commitStageHandProp).not.toHaveBeenCalled();
    expect(pose.weight).toBe(0.5);
    pose.enabled = false;
    pose.weight = 1;
    panel.rerender(<StudioStageGripTools {...props} />);
    expect(card.hasAttribute("disabled")).toBe(true);
    expect(existing.hasAttribute("disabled")).toBe(true);
    pose.enabled = true;
    panel.rerender(<StudioStageGripTools {...props} />);
    expect(screen.queryByText(/100%/u)).toBeNull();
    expect(left.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.click(existing);
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({ hand: "left", propId: prop.id }));
    fireEvent.click(card);
    expect(props.onAdd).toHaveBeenCalledOnce();
    const current = props.onAdd.mock.calls[0][2];
    expect(current()).toBe(true);
    pose.weight = 0.5;
    expect(current()).toBe(false);
    fireEvent.click(card);
    fireEvent.click(existing);
    expect(props.onAdd).toHaveBeenCalledOnce();
    expect(h.commitStageHandProp).toHaveBeenCalledOnce();
  });

  it("포즈 강도가 낮아도 반대쪽 손을 선택해 쥔 소품을 분리할 수 있다", () => {
    useI18n.getState().setLang("en");
    const { props, actor, models, prop, h } = setup();
    const posed = { ...actor, pose: { enabled: true, weight: 0.5, joints: [] } };
    models[0] = posed;
    models.push({ ...prop, parentId: actor.id, handGrip: { side: "left" } });
    render(<StudioStageGripTools {...props} />);
    expect(screen.getByRole("status").textContent).toMatch(/Tools.*Apply layer.*100%/u);
    fireEvent.click(screen.getByRole("button", { name: /^Left hand/u }));
    expect(screen.getByRole("button", { name: "Refit" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Move to right" }).hasAttribute("disabled")).toBe(true);
    const detach = screen.getByRole("button", { name: "Detach from hand" });
    expect(detach.hasAttribute("aria-describedby")).toBe(false);
    fireEvent.click(detach);
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({ hand: "left", propId: prop.id, release: true }));
  });

  it("양손에 든 물건을 영어로 구별하고 선택한 손의 소품만 다시 맞추거나 분리한다", () => {
    useI18n.getState().setLang("en");
    const { props, models, h, actor, prop } = setup();
    const cup = STUDIO_STAGE_MESHY_PROP_PACK.find(item => item.id === "meshy-prop-iced-coffee-cup");
    if (!cup) throw new Error("아이스 커피 정보가 빠졌어요.");
    h.modelLibrary.push({ id: "cup-file", contentHash: "sha256:" + cup.sha256 });
    h.genericModelClassifications.set("cup-file", "prop");
    models.push(
      { ...prop, parentId: actor.id, handGrip: { side: "right" } },
      { id: "cup", modelId: "cup-file", parentId: actor.id, handGrip: { side: "left" } },
    );
    const { rerender } = render(<StudioStageGripTools {...props} />);
    const hands = within(screen.getByRole("group", { name: "Holding hand" }));
    const left = hands.getByRole("button", { name: /^Left hand/u });
    expect(left.textContent).toContain("Iced coffee");
    expect(hands.getByRole("button", { name: /^Right hand/u }).textContent).toContain("Phone");
    fireEvent.click(left);
    expect(left.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Move to right" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: /^Add /u })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refit" }));
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({ hand: "left", propId: "cup" }));
    rerender(<StudioStageGripTools {...props} busy />);
    for (const control of screen.getAllByRole("button")) expect(control.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Detach from hand" }));
    expect(h.commitStageHandProp).toHaveBeenCalledOnce();
    rerender(<StudioStageGripTools {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Detach from hand" }));
    expect(h.commitStageHandProp).toHaveBeenLastCalledWith(expect.objectContaining({ hand: "left", propId: "cup", release: true }));
    expect(props.onAdd).not.toHaveBeenCalled();
  });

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
