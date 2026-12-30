// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageGripTools } from "./StudioStageGripTools";
import { StudioStageHandProp } from "./StudioStageHandProp";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import type { StagePairGazeCommand } from "./studio-stage-pair-gaze";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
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
    commitStagePairGaze: vi.fn<StagePairGazeCommand>(() => "applied"),
  };
  const props = { h, actorId: actor.id, onAdd: vi.fn<AddStageFurniture>(), busy: false };
  return { props, models, h, actor, entry, prop };
}

function passScene() {
  const base = setup();
  const receiver = { id: "other", modelId: "other-file", name: "서윤" };
  const contentHash = "sha256:" + webtoonStageModel("seoyun", "mobile").sha256;
  base.h.modelLibrary.push({ id: receiver.modelId, contentHash });
  base.h.genericModelClassifications.set(receiver.modelId, "character");
  base.models.push({ ...base.prop, parentId: base.actor.id, handGrip: { side: "right" } }, receiver);
  return { ...base, receiver, contentHash };
}

describe("소품을 받을 배역과 손 선택", () => {
  it("간편 편집에서 상대의 빈손을 한 번 눌러 건네고 보내는 배역의 손으로 초점을 돌린다", () => {
    const { actor, prop, props, h, models, entry, receiver, contentHash } = passScene();
    models.push({ ...prop, id: "other-phone", parentId: receiver.id, handGrip: { side: "right" } });
    h.commitStageHandProp.mockImplementation(command => {
      if (!command.passTo) return false;
      models[1] = { ...models[1], parentId: command.passTo.actorId, handGrip: { side: command.passTo.hand } };
      return true;
    });
    const view = render(<StudioStageGripTools {...props} />);
    expect(screen.queryByRole("combobox")).toBeNull();
    const pass = within(screen.getByRole("group", { name: "소품 건네기" }));
    const used = pass.getByRole("button", { name: "서윤의 오른손에 건네기" });
    expect(used.hasAttribute("disabled")).toBe(true);
    fireEvent.click(used);
    const free = pass.getByRole("button", { name: "서윤의 왼손에 건네기" });
    expect(free.className).toContain("min-h-11");
    expect(free.className).toContain("min-w-11");
    free.focus();
    fireEvent.click(free);
    expect(h.commitStageHandProp).toHaveBeenCalledOnce();
    expect(h.commitStageHandProp).toHaveBeenCalledWith({
      actorId: actor.id, actorModelId: actor.modelId, propId: prop.id, propModelId: prop.modelId, assetId: entry.id, hand: "right",
      passTo: { actorId: receiver.id, actorModelId: receiver.modelId, contentHash, senderHash: h.modelLibrary[0].contentHash, hand: "left" },
    });
    expect(document.activeElement).toBe(within(screen.getByRole("group", { name: "소품을 들 손" })).getByRole("button", { name: "오른손" }));
    expect(screen.getByText("서윤의 왼손에 건넸어요.")).toBeTruthy();
    expect(props.onAdd).not.toHaveBeenCalled();
    expect(h.selectedIdsRef.current).toEqual(new Set([actor.id]));
    models[1] = { ...prop, parentId: actor.id, handGrip: { side: "right" } };
    view.rerender(<StudioStageGripTools {...props} />);
    expect(screen.queryByText("서윤의 왼손에 건넸어요.")).toBeNull();
  });

  it.each(["손 점유", "잠금", "선택 전환", "원본 교체", "쥔 손 변경"])("입력 직전 %s 상태가 되면 다른 손에 건네지 않는다", change => {
    const { actor, prop, props, h, models, receiver } = passScene();
    render(<StudioStageGripTools {...props} />);
    const hand = screen.getByRole("button", { name: "서윤의 왼손에 건네기" });
    expect(hand.hasAttribute("disabled")).toBe(false);
    if (change === "선택 전환") h.selectedIdsRef.current = new Set([receiver.id]);
    if (change === "잠금") models[2] = { ...receiver, locked: true };
    if (change === "원본 교체") models[2] = { ...receiver, modelId: actor.modelId };
    if (change === "쥔 손 변경") models[1] = { ...models[1], handGrip: { side: "left" } };
    if (change === "손 점유") models.push({ ...prop, id: "left", parentId: receiver.id, handGrip: { side: "left" } });
    fireEvent.click(hand);
    expect(h.commitStageHandProp).not.toHaveBeenCalled();
  });

  it("빈손이 없거나 숨긴 상대에게 건네지 않고 기존 분리는 그대로 허용한다", () => {
    const { prop, props, models, receiver } = passScene();
    models.push({ ...prop, id: "left", parentId: receiver.id, handGrip: { side: "left" } });
    models.push({ ...prop, id: "right", parentId: receiver.id, handGrip: { side: "right" } });
    const view = render(<StudioStageGripTools {...props} />);
    const pass = within(screen.getByTestId("stage-pass-prop"));
    expect(pass.getByText("받는 배역의 한 손을 먼저 비워 주세요.")).toBeTruthy();
    expect(pass.getAllByRole("button").every(control => control.hasAttribute("disabled"))).toBe(true);
    models[2] = { ...receiver, visible: false };
    view.rerender(<StudioStageGripTools {...props} />);
    expect(screen.queryByTestId("stage-pass-prop")).toBeNull();
    expect(screen.getByRole("button", { name: "손에서 분리" }).hasAttribute("disabled")).toBe(false);
  });

  it("기존 상대가 사라지면 남은 한 사람을 받을 배역으로 다시 골라야 한다", () => {
    const { props, h, models, receiver } = passScene();
    models.push({ ...receiver, id: "third", name: "연우" });
    const view = render(<StudioStageGripTools {...props} />);
    models.splice(2, 1);
    view.rerender(<StudioStageGripTools {...props} />);
    expect(screen.queryByRole("button", { name: "연우의 왼손에 건네기" })).toBeNull();
    const select = screen.getByRole("combobox", { name: "받는 배역" });
    const option = within(select).getByRole("option", { name: "연우" });
    fireEvent.change(select, { target: { value: option.getAttribute("value") } });
    fireEvent.click(screen.getByRole("button", { name: "연우의 왼손에 건네기" }));
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({
      passTo: expect.objectContaining({ actorId: "third", hand: "left" }),
    }));
  });

  it("정밀 편집에서는 같은 이름의 배역을 구분하고 실패 후 재시도와 초점 복귀를 지원한다", () => {
    useI18n.getState().setLang("en");
    const { actor, prop, h, models, entry, receiver } = passScene();
    models.push({ ...receiver, id: "second" });
    const notice = vi.fn();
    const editor = (busy: boolean) => <details open>
      <summary>Props</summary>
      <StudioStageHandProp h={h} actorId={actor.id} propId={prop.id} assetId={entry.id}
        label="Phone" busy={busy} gripSide="right" onNotice={notice} />
    </details>;
    const view = render(editor(true));
    const select = screen.getByRole("combobox", { name: "Recipient" });
    expect(select.hasAttribute("disabled")).toBe(true);
    view.rerender(editor(false));
    const second = within(select).getByRole("option", { name: "서윤 (2)" });
    fireEvent.change(select, { target: { value: second.getAttribute("value") } });
    const pass = screen.getByRole("button", { name: "Pass to 서윤 (2)’s right hand" });
    h.commitStageHandProp.mockReturnValueOnce(false);
    fireEvent.click(pass);
    expect(screen.getByRole("alert").textContent).toContain("Couldn’t pass");
    expect(notice).not.toHaveBeenCalled();
    pass.focus();
    fireEvent.click(pass);
    expect(h.commitStageHandProp).toHaveBeenLastCalledWith(expect.objectContaining({
      passTo: expect.objectContaining({ actorId: "second", hand: "right" }),
    }));
    expect(document.activeElement).toBe(screen.getByText("Props"));
    expect(notice).toHaveBeenCalledWith("Passed to 서윤 (2)’s right hand.");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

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
    fireEvent.click(screen.getByRole("button", { name: "Turn head toward the phone" }));
    expect(screen.getByRole("status").textContent).toContain("Turned toward the phone");
    fireEvent.click(left);
    expect(screen.queryByRole("button", { name: /Turn head/u })).toBeNull();
    expect(screen.getByRole("status").textContent).not.toContain("phone");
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

  it("선택한 손의 휴대폰이나 작약 꽃다발 쪽으로 한 번만 고개를 돌리고 손과 배역이 바뀌면 결과를 지운다", () => {
    const { props, models, h, actor, prop } = setup();
    const bouquet = STAGE_GRIP_CATALOG.find(item => item.kind === "bouquet");
    if (!bouquet) throw new Error("작약 꽃다발 정보가 빠졌어요.");
    h.modelLibrary.push({ id: "flowers", contentHash: bouquet.hash });
    h.genericModelClassifications.set("flowers", "prop");
    models.push(
      { ...prop, parentId: actor.id, handGrip: { side: "right" } },
      { id: "held-flowers", modelId: "flowers", parentId: actor.id, handGrip: { side: "left" } },
    );
    const view = render(<StudioStageGripTools {...props} />);
    const phone = screen.getByRole("button", { name: "휴대폰 쪽으로 고개 돌리기" });
    expect(phone.hasAttribute("aria-pressed")).toBe(false);
    expect(h.commitStagePairGaze).not.toHaveBeenCalled();
    const actors = [{ ...actor, contentHash: h.modelLibrary[0].contentHash }];
    h.commitStagePairGaze.mockImplementationOnce(() => {
      models[0] = { ...actor, pose: { enabled: true, weight: 1, joints: [] } };
      return "applied";
    });
    phone.focus();
    fireEvent.click(phone);
    expect(document.activeElement).toBe(phone);
    expect(h.commitStagePairGaze).toHaveBeenCalledExactlyOnceWith({
      mode: "held", actors, target: { id: prop.id, modelId: prop.modelId, contentHash: h.modelLibrary[1].contentHash, side: "right" },
    });
    expect(screen.getByRole("status").textContent).toContain("휴대폰 쪽으로 고개를 돌렸어요");
    expect(phone.getAttribute("aria-describedby")).toBe(screen.getByRole("status").id);
    const choose = (name: RegExp) => fireEvent.click(within(screen.getByRole("group", { name: "소품을 들 손" })).getByRole("button", { name }));
    choose(/^왼손/u);
    expect(screen.getByRole("status").textContent).not.toContain("휴대폰");
    choose(/^오른손/u);
    expect(screen.getByRole("status").textContent).not.toContain("돌렸어요");
    choose(/^왼손/u);
    expect(h.commitStagePairGaze).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "작약 꽃다발 쪽으로 고개 돌리기" }));
    expect(h.commitStagePairGaze).toHaveBeenLastCalledWith({
      mode: "held", actors, target: { id: "held-flowers", modelId: "flowers", contentHash: bouquet.hash, side: "left" },
    });
    expect(screen.getByRole("status").textContent).toContain("꽃다발 쪽으로 고개를 돌렸어요");
    h.modelLibrary[0].contentHash = "sha256:" + webtoonStageModel("dojin", "mobile").sha256;
    view.rerender(<StudioStageGripTools {...props} />);
    expect(screen.getByRole("status").textContent).not.toContain("돌렸어요");
    expect(h.commitStagePairGaze).toHaveBeenCalledTimes(2);
    expect(h.commitStageHandProp).not.toHaveBeenCalled();
    expect(props.onAdd).not.toHaveBeenCalled();
  });

  it("그린 뒤 바뀐 배역·소품과 잠긴 소품에는 시선을 보내지 않고 거절 이유를 알린다", () => {
    const { props, models, h, actor, prop } = setup();
    const held: StudioStageModel = { ...prop, parentId: actor.id, handGrip: { side: "right" } };
    models.push(held);
    const view = render(<StudioStageGripTools {...props} />);
    const turn = () => screen.getByRole("button", { name: "휴대폰 쪽으로 고개 돌리기" });
    const initial = h.modelLibrary[0].contentHash;
    h.modelLibrary[0].contentHash = "sha256:" + webtoonStageModel("dojin", "desktop").sha256;
    fireEvent.click(turn());
    h.modelLibrary[0].contentHash = initial;
    models[1] = { ...held, id: "replacement" };
    fireEvent.click(turn());
    models[1] = { ...held, locked: true };
    view.rerender(<StudioStageGripTools {...props} />);
    expect(turn()).toHaveProperty("disabled", true);
    models[1] = held;
    view.rerender(<StudioStageGripTools {...props} h={{ ...h, frozenCut: true }} />);
    expect(turn()).toHaveProperty("disabled", true);
    expect(h.commitStagePairGaze).not.toHaveBeenCalled();
    view.rerender(<StudioStageGripTools {...props} />);
    for (const [result, message] of [["turn", "자세"], ["distance", "가까워요"], ["pose", "100%"], ["blocked", "잠금"], ["unchanged", "이미"]] as const) {
      h.commitStagePairGaze.mockReturnValueOnce(result);
      fireEvent.click(turn());
      expect(screen.getByRole("status").textContent).toContain(message);
    }
    models[1] = prop;
    view.rerender(<StudioStageGripTools {...props} />);
    expect(screen.queryByRole("button", { name: /고개 돌리기/u })).toBeNull();
    expect(screen.queryByText(/이미 소품/u)).toBeNull();
  });

  it("소품을 옮기거나 분리한 뒤에는 선택한 손에 초점을 두고 가려진 조작 줄만 다시 보인다", () => {
    const { props, models, h, actor, prop } = setup();
    models.push({ ...prop, parentId: actor.id, handGrip: { side: "right" } });
    h.commitStageHandProp.mockImplementation(({ hand, release }) => {
      models[1] = release ? prop : { ...prop, parentId: actor.id, handGrip: { side: hand } };
      return true;
    });
    const editor = () => <div className="scene-assistant__panel-scroll" data-testid="scroll">
      <StudioStageGripTools {...props} />
    </div>;
    const view = render(editor());
    const scroll = screen.getByTestId("scroll");
    const hands = screen.getByRole("group", { name: "소품을 들 손" });
    const left = within(hands).getByRole("button", { name: "왼손" });
    const section = screen.getByTestId("stage-grip-tools");
    vi.spyOn(scroll, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 331, 212));
    vi.spyOn(section, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 60, 331, 150));
    const handRow = vi.spyOn(hands, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 84, 331, 44));
    scroll.scrollTop = 100;
    fireEvent.click(screen.getByRole("button", { name: "왼손으로 옮기기" }));
    expect(left.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(left);
    expect(scroll.scrollTop).toBeLessThan(100);
    const aligned = scroll.scrollTop;
    handRow.mockReturnValue(new DOMRect(0, 126, 331, 44));
    const detach = screen.getByRole("button", { name: "손에서 분리" });
    detach.focus();
    fireEvent.click(detach);
    view.rerender(editor());
    expect(document.activeElement).toBe(left);
    expect(left.textContent).not.toContain("휴대폰");
    expect(scroll.scrollTop).toBe(aligned);
    expect(h.commitStagePairGaze).not.toHaveBeenCalled();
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
