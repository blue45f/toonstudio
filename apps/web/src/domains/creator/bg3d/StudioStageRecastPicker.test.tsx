// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, collectStudioBg3dThreeMorphTargets } from "./studio-background-3d-rig";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageActor, loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { planStagePairedPalms } from "./studio-stage-paired-palm";
import { stageRecastFailure } from "./studio-stage-recast-target";
import { StudioStageRecastPicker } from "./StudioStageRecastPicker";
import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { resolveStageFaceSupport, type StageFaceHost } from "./studio-stage-character-controls";
import { STAGE_FACE_CHANNELS } from "./studio-stage-face-binding";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { loadStageDrawing } from "./studio-stage-recast.test-fixture";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

function target() {
  return {
    currentHash: "sha256:" + webtoonStageModel("seoyun", "desktop").sha256,
    instanceId: "lead-17", disabled: false,
    onSpawn: vi.fn<(actors: readonly StageSpawnSpec[]) => void>(),
  };
}

function openPicker() {
  const toggle = screen.getByRole("button", { name: "배역 바꾸기" });
  fireEvent.click(toggle);
  return {
    toggle,
    search: screen.getByRole<HTMLInputElement>("searchbox", { name: "새 배역 검색" }),
    grid: screen.getByRole("toolbar", { name: "새 배역 후보" }),
  };
}

async function heroSelection() {
  const entry = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-romance-female");
  if (!entry) throw new Error("서연을 찾지 못했습니다.");
  const props = { ...target(), currentHash: "sha256:" + entry.sha256 };
  const { root, byteLength } = await loadStageMesh(entry.assetUrl);
  const record = { id: entry.id, contentHash: props.currentHash, byteSize: byteLength };
  const targets = collectStudioBg3dThreeMorphTargets(root);
  const support = resolveStageFaceSupport(targets, props.currentHash);
  const selected = { id: props.instanceId, modelId: entry.id, name: "친구" };
  const h: StageFaceHost = {
    selectedIds: new Set([selected.id]), selectedModelCacheEntry: { root, record }, selectedModelMorphTargets: targets,
    selectedCustomModel: selected, genericModelClassifications: new Map([[entry.id, "character"]]),
    attachmentByStorageModelIdRef: { current: new Map([[entry.id, { hash: props.currentHash, byteSize: byteLength }]]) },
  };
  function preset(id: string) {
    const result = support.presets.find(item => item.preset.id === id);
    if (!result) throw new Error("표정이 없습니다. " + id);
    return { enabled: false, weight: 0, targets: result.weights.map(({ key, weight }) => ({ targetKey: key, weightOffset: weight })) };
  }
  return { props, h, selected, preset, targets };
}

describe("장면에서 선택한 인물의 배역 교체", () => {
  it("꺼 둔 분노는 눈썹을 지원하는 후보에게만 옮기고 슬픔은 입꼬리만 있는 배역에도 허용한다", async () => {
    const { props, h, selected, preset } = await heroSelection();
    const update = vi.fn(() => true);
    const show = (id: string) => <StudioStageRecastPicker {...props} profile="mobile"
      h={{ ...h, selectedCustomModel: { ...selected, morph: preset(id) }, updateCustomModelMorph: update }} />;
    const { rerender } = render(show("angry"));
    const { grid, search } = openPicker();
    expect(within(grid).getAllByRole("button")).toHaveLength(18);
    expect(screen.queryByRole("button", { name: "눈썹만 초기화" })).toBeNull();
    fireEvent.change(search, { target: { value: "민준" } });
    expect(screen.getByText(/민준.*분노·단호/u)).toBeTruthy();
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(update).not.toHaveBeenCalled();
    rerender(show("sorrow"));
    fireEvent.click(screen.getByRole("button", { name: /배역 교체 민준/u }));
    expect(props.onSpawn).toHaveBeenCalledExactlyOnceWith([{ entry: webtoonStageModel("minjun", "mobile"), replaceActorId: selected.id }]);
    expect(update).not.toHaveBeenCalled();
  });

  it("서연의 놀람은 임의로 지우지 않고 직접 초기화한 뒤 다시 검색한다", async () => {
    const { props, h, selected, preset } = await heroSelection();
    const morph = preset("surprised");
    const update = vi.fn<NonNullable<StageFaceHost["updateCustomModelMorph"]>>((id, patch, mode) => {
      expect(id).toBe(selected.id);
      expect(mode).toBe("expression");
      expect(patch(morph)).toBeNull();
      const changed = preset("joy");
      expect(patch(changed)).toBe(changed);
      return true;
    });
    const { rerender } = render(<StudioStageRecastPicker {...props}
      h={{ ...h, selectedCustomModel: { ...selected, morph }, updateCustomModelMorph: update }} />);
    fireEvent.click(screen.getByRole("button", { name: "배역 바꾸기" }));
    expect(screen.getByRole("status").textContent).toContain("놀란 표정");
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "평온·기본으로 변경" }));
    expect(update).toHaveBeenCalledOnce();
    expect(props.onSpawn).not.toHaveBeenCalled();
    rerender(<StudioStageRecastPicker {...props} h={h} />);
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    expect(within(screen.getByRole("toolbar")).getAllByRole("button")).toHaveLength(22);
  });

  it("기본 인물의 수동 눈썹만 지우고 입과 전체 강도를 남기며 모호한 개별 모프는 보호한다", async () => {
    const { props, h, selected, targets } = await heroSelection();
    const channel = (name: string) => targets.filter(item => item.name === name)
      .map(item => ({ targetKey: item.key, weightOffset: 0.73 }));
    const mouth = channel("facs:mouthSmile");
    const morph = { enabled: false, weight: 0.19, targets: [...mouth, ...channel("facs:browDown")] };
    const update = vi.fn<NonNullable<StageFaceHost["updateCustomModelMorph"]>>((_, patch) => {
      expect(patch(morph)).toEqual({ ...morph, targets: mouth });
      return true;
    });
    const show = (values: typeof morph.targets) => <StudioStageRecastPicker {...props}
      h={{ ...h, selectedCustomModel: { ...selected, morph: { ...morph, targets: values } }, updateCustomModelMorph: update }} />;
    const { rerender } = render(show(morph.targets));
    const { grid } = openPicker();
    expect(within(grid).getAllByRole("button")).toHaveLength(18);
    fireEvent.click(screen.getByRole("button", { name: "눈썹만 초기화" }));
    expect(update).toHaveBeenCalledOnce();
    rerender(show(mouth.slice(1)));
    expect(screen.getByRole("status").textContent).toContain("부위별");
    expect(screen.queryByRole("toolbar")).toBeNull();
    rerender(show(channel("facs:tongueOut")));
    expect(screen.getByRole("status").textContent).toContain("정밀 편집");
    expect(screen.queryByRole("button", { name: "평온·기본으로 변경" })).toBeNull();
    expect(update).toHaveBeenCalledOnce();
    expect(props.onSpawn).not.toHaveBeenCalled();
  });

  it("인물 원본과 선택한 얼굴의 캐시가 다르면 표정 초기화와 교체를 모두 막는다", async () => {
    const { props, h, selected, preset } = await heroSelection();
    const update = vi.fn(() => true);
    const actor = { ...selected, morph: preset("surprised") };
    const file = { hash: props.currentHash, byteSize: 1 };
    const { rerender } = render(<StudioStageRecastPicker {...props} h={{ ...h, selectedCustomModel: actor, updateCustomModelMorph: update,
      attachmentByStorageModelIdRef: { current: new Map([[selected.modelId, file]]) } }} />);
    fireEvent.click(screen.getByRole("button", { name: "배역 바꾸기" }));
    expect(screen.getByRole("status").textContent).toContain("확인할 수 없어요");
    expect(screen.queryByRole("button", { name: "평온·기본으로 변경" })).toBeNull();
    expect(screen.queryByRole("toolbar")).toBeNull();
    const live = { current: { customModels: [selected] } };
    rerender(<StudioStageRecastPicker {...props} h={{ ...h, selectedCustomModel: actor, updateCustomModelMorph: update,
      physicsRuntimeSourceRef: live }} />);
    fireEvent.click(screen.getByRole("button", { name: "평온·기본으로 변경" }));
    expect(screen.getByRole("status").textContent).toContain("표정을 바꾸지 못했어요");
    expect(update).not.toHaveBeenCalled();
    expect(props.onSpawn).not.toHaveBeenCalled();
  });

  it("저장한 하이파이브를 열면 두 사람의 조정을 먼저 알리고 상대가 잠긴 경우 교체를 막는다", async () => {
    const a = await loadStageActor("sian", "desktop"), b = await loadStageActor("hyeon", "desktop");
    const pair = planStagePairedPalms([
      { model: createBgCustomModelInstance(a.entry.id, 0), root: a.root, hand: "right" },
      { model: createBgCustomModelInstance(b.entry.id, 1), root: b.root, hand: "left" },
    ], [0, 0], 0.3);
    if (!pair) throw new Error("두 사람의 하이파이브가 필요합니다.");
    const models = reopenStageActors(pair, [a.entry, b.entry]);
    const [actor, partner] = models;
    const props = { ...target(), currentHash: "sha256:" + a.entry.sha256, instanceId: actor.id };
    const partnerHash = "sha256:" + b.entry.sha256;
    const h: StageFaceHost = {
      selectedCustomModel: actor, selectedModelJoints: collectStudioBg3dThreeJoints(a.root), customModels: models,
      genericModelClassifications: new Map(models.map(model => [model.modelId, "character"])),
      attachmentByStorageModelIdRef: { current: new Map([
        [actor.modelId, { hash: props.currentHash }], [partner.modelId, { hash: partnerHash }],
      ]) },
    };
    const { rerender } = render(<StudioStageRecastPicker {...props} h={h} profile="mobile" />);
    const { grid, search } = openPicker();
    const message = screen.getByText(/하이파이브에 맞춰 두 사람/u);
    const button = within(grid).getByRole("button", { name: /은하/u });
    expect(search.getAttribute("aria-describedby")?.split(" ")).toContain(message.id);
    expect(button.getAttribute("aria-describedby")).toBe(message.id);
    fireEvent.click(button);
    expect(props.onSpawn).toHaveBeenCalledExactlyOnceWith([{
      entry: webtoonStageModel("eunha", "mobile"), replaceActorId: actor.id,
      highFivePartner: { id: partner.id, modelId: partner.modelId, hash: partnerHash },
    }]);
    expect(stageRecastFailure(props.onSpawn.mock.calls[0][0][0], ko => ko)).toContain("하이파이브");
    const extras = models.map(model => ({ ...model, id: "other-" + model.id, visible: false }));
    const cast = (visible: boolean) => ({ ...h, customModels: [...models, ...extras.map(item => ({ ...item, visible }))] });
    rerender(<StudioStageRecastPicker {...props} h={cast(true)} profile="mobile" />);
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("맞댄 두 배역만");
    rerender(<StudioStageRecastPicker {...props} h={cast(false)} profile="mobile" />);
    expect(screen.getByRole("toolbar")).toBeTruthy();
    rerender(<StudioStageRecastPicker {...props} h={{ ...h, customModels: [actor, { ...partner, locked: true }] }} profile="mobile" />);
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/하이파이브.*잠금.*서기.*손가락 초기화/u);
    expect(props.onSpawn).toHaveBeenCalledOnce();
  });

  it.each(["mobile", "desktop"] as const)("%s에서 선택한 인형에만 모든 배역을 열고 키보드로 입힌 뒤 선택을 유지한다", async profile => {
    const { selection, model, cached } = await loadStageDrawing(profile === "mobile" ? "lead" : "partner");
    const props = { ...target(), currentHash: cached.record.contentHash, instanceId: model.id };
    const { rerender } = render(<aside><StudioStageRecastPicker {...props} h={selection} profile={profile} /></aside>);
    const toggle = screen.getByRole("button", { name: "배역 입히기" });
    expect(toggle.textContent).toContain(model.name);
    toggle.focus();
    fireEvent.click(toggle, { detail: 0 });
    const search = screen.getByRole("searchbox", { description: /인형의 키와 포즈/u });
    expect(search.getAttribute("placeholder")).toBe("이름·옷차림");
    expect(document.activeElement).toBe(search);
    const grid = screen.getByRole("toolbar", { name: "새 배역 후보" });
    const roster = WEBTOON_STAGE_CAST.map(id => webtoonStageModel(id, profile)).filter(canSelectStudioStageCatalogEntry);
    expect(within(grid).getAllByRole("button").map(card => card.querySelector("img")?.getAttribute("src")))
      .toEqual(roster.map(entry => entry.thumbnailUrl));
    fireEvent.change(search, { target: { value: "서윤" } });
    fireEvent.keyDown(search, { key: "Enter" });
    const card = within(grid).getByRole("button", { name: /배역 입히기 서윤/u });
    expect(document.activeElement).toBe(card);
    fireEvent.click(card, { detail: 0 });
    const entry = webtoonStageModel("seoyun", profile);
    expect(props.onSpawn).toHaveBeenCalledExactlyOnceWith([{ entry, replaceActorId: model.id }]);
    rerender(<aside><StudioStageRecastPicker {...props} currentHash={"sha256:" + entry.sha256} profile={profile} /></aside>);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "배역 바꾸기" }));
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("영어 화면에서도 지원하지 않는 표정은 입히기 전에 알리고 후보 이름으로 찾는다", async () => {
    useI18n.getState().setLang("en");
    const { selection, model, cached } = await loadStageDrawing("lead", "surprise");
    const props = { ...target(), currentHash: cached.record.contentHash, instanceId: model.id };
    render(<StudioStageRecastPicker {...props} h={selection} profile="mobile" />);
    fireEvent.click(screen.getByRole("button", { name: "Cast a character" }));
    const search = screen.getByRole("searchbox", { description: /Surprise will use a neutral expression/u });
    fireEvent.change(search, { target: { value: "unknown" } });
    expect(screen.getByRole("status").textContent).toContain("Try a different name or outfit.");
    fireEvent.change(search, { target: { value: "도진" } });
    fireEvent.click(screen.getByRole("button", { name: /Cast Dojin/u }));
    expect(props.onSpawn).toHaveBeenCalledExactlyOnceWith([{ entry: webtoonStageModel("dojin", "mobile"), replaceActorId: model.id }]);
  });

  it("이름이 맞아도 여러 인물, 잠금, 바뀐 원본과 포즈가 없는 일반 모델에는 입히기를 열지 않는다", async () => {
    const { selection, cached, model } = await loadStageDrawing("lead", "angry");
    const props = { ...target(), currentHash: cached.record.contentHash, instanceId: model.id };
    const { rerender, container } = render(<StudioStageRecastPicker {...props} h={selection} />);
    fireEvent.click(screen.getByRole("button", { name: "배역 입히기" }));
    expect(screen.getByRole("button", { name: /배역 입히기 민준 기본 표정/u })).toBeTruthy();
    for (const change of [
      { selectedIds: new Set([model.id, "other"]) }, { selectedCustomModel: { ...model, locked: true } },
      { getSelectedCustomModel: () => ({ ...model, modelId: "new-model" }) },
      { genericModelClassifications: new Map([[model.modelId, "prop"]]) },
      { selectedModelCacheEntry: { ...cached, record: { ...cached.record, byteSize: 1 } } },
      { selectedModelCacheEntry: { ...cached, record: { ...cached.record, contentHash: "sha256:" + "a".repeat(64) } } },
      { readyCloneIds: new Set<string>() }, { failedCloneIds: new Set([model.id]) },
    ]) {
      rerender(<StudioStageRecastPicker {...props} h={{ ...selection, ...change }} />);
      expect(container.childElementCount).toBe(0);
    }
    delete cached.root.children[0].userData.studioDrawingPose;
    rerender(<StudioStageRecastPicker {...props} h={selection} />);
    expect(container.childElementCount).toBe(0);
    expect(props.onSpawn).not.toHaveBeenCalled();
  });

  it.each(["mobile", "desktop"] as const)("%s에서 눈썹이 호환되는 배역을 먼저 보여주고 한 번의 수정으로 입 모양을 보존한다", profile => {
    const props = target();
    const mouth = { targetKey: "mesh-0:target-1", weightOffset: 0.32 };
    const morph = { enabled: true, weight: 0.7, targets: [mouth, { targetKey: "mesh-0:target-3", weightOffset: 1 }] };
    const actor = { id: props.instanceId, modelId: "webtoon-seoyun", name: "서윤", morph };
    const update = vi.fn<NonNullable<StageFaceHost["updateCustomModelMorph"]>>((id, patch, mode) => {
      expect(id).toBe(actor.id);
      expect(mode).toBe("expression");
      expect(patch(morph)).toEqual({ ...morph, targets: [mouth] });
      return true;
    });
    const h: StageFaceHost = {
      selectedCustomModel: actor, selectedIds: new Set([actor.id]), updateCustomModelMorph: update,
      selectedModelMorphTargets: STAGE_FACE_CHANNELS.map((name, i) => ({ key: "mesh-0:target-" + i, name })),
    };
    const onExpressionChange = vi.fn();
    const { rerender } = render(<StudioStageRecastPicker {...props} profile={profile} h={h} onExpressionChange={onExpressionChange} />);
    const { grid, search } = openPicker();
    expect(within(grid).getAllByRole("button")).toHaveLength(17);
    expect(within(grid).queryByRole("button", { name: /배역 교체 (교한|현 |태경|민준)/u })).toBeNull();
    fireEvent.change(search, { target: { value: "민준" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.getByText(/민준.*입 모양은 유지/u)).toBeTruthy();
    expect(props.onSpawn).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "눈썹만 초기화" }));
    expect(update).toHaveBeenCalledTimes(1);
    expect(onExpressionChange).toHaveBeenCalledOnce();
    const next = { ...actor, morph: { ...morph, targets: [mouth] } };
    rerender(<StudioStageRecastPicker {...props} profile={profile} h={{ ...h, selectedCustomModel: next }} />);
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe("민준");
    expect(screen.queryByRole("button", { name: "눈썹만 초기화" })).toBeNull();
    fireEvent.keyDown(search, { key: "ArrowDown" });
    const button = screen.getByRole("button", { name: /배역 교체 민준/u });
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(props.onSpawn).toHaveBeenCalledOnce();
  });

  it("꺼 둔 눈썹 값도 보호하며 뒤늦게 잠기거나 선택이 바뀐 인물을 수정하지 않는다", () => {
    const props = target();
    const actor = {
      id: props.instanceId, modelId: "webtoon-seoyun", name: "서윤",
      morph: { enabled: false, weight: 0, targets: [{ targetKey: "mesh-0:target-2", weightOffset: 0 }] },
    };
    const update = vi.fn(() => true);
    const h = { selectedCustomModel: actor, updateCustomModelMorph: update, getSelectedCustomModel: () => ({ ...actor, locked: true }) };
    const { rerender } = render(<StudioStageRecastPicker {...props} h={h} />);
    const { grid } = openPicker();
    expect(within(grid).queryByRole("button", { name: /민준/u })).toBeNull();
    const clear = screen.getByRole<HTMLButtonElement>("button", { name: "눈썹만 초기화" });
    fireEvent.click(clear);
    expect(screen.getByText(/눈썹을 바꾸지 못했어요/u)).toBeTruthy();
    rerender(<StudioStageRecastPicker {...props} disabled h={h} />);
    expect(clear.disabled).toBe(true);
    rerender(<StudioStageRecastPicker {...props} h={{ ...h, getSelectedCustomModel: () => ({ ...actor, id: "other" }) }} />);
    fireEvent.click(clear);
    expect(update).not.toHaveBeenCalled();
    expect(props.onSpawn).not.toHaveBeenCalled();
  });

  it.each(["mobile", "desktop"] as const)("다른 기기에서 저장한 현 배역을 제외하고 %s용 반입 항목과 선택한 개체만 보낸다", profile => {
    const props = target();
    const actor = webtoonStageModel("seoyun", profile === "desktop" ? "mobile" : "desktop");
    const { container } = render(<StudioStageRecastPicker {...props} profile={profile} currentHash={"sha256:" + actor.sha256} />);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    const { toggle, search, grid } = openPicker();
    expect(toggle.textContent).toContain("현재 · 서윤");
    expect(toggle.querySelector("img")?.getAttribute("src")).toBe(actor.thumbnailUrl);
    expect(toggle.querySelector("img")?.getAttribute("loading")).toBe("eager");
    const candidates = WEBTOON_STAGE_CAST.filter(id => id !== "seoyun")
      .map(id => webtoonStageModel(id, profile)).filter(canSelectStudioStageCatalogEntry);
    const cards = within(grid).getAllByRole("button");
    expect(cards.every(card => card.querySelector("img")?.getAttribute("loading") === "lazy")).toBe(true);
    expect(cards.map(card => card.querySelector("img")?.getAttribute("src"))).toEqual(candidates.map(entry => entry.thumbnailUrl));
    expect(within(grid).queryByRole("button", { name: /서윤/u })).toBeNull();
    fireEvent.change(search, { target: { value: "HÁJUN 184cm 제복" } });
    expect(within(grid).getAllByRole("button")).toHaveLength(1);
    const pick = within(grid).getByRole("button", { name: /배역 교체 하준 184 cm/u });
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    expect(document.activeElement).not.toBe(pick);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(document.activeElement).toBe(pick);
    expect(props.onSpawn).not.toHaveBeenCalled();
    fireEvent.click(pick);
    expect(props.onSpawn).toHaveBeenCalledTimes(1);
    expect(props.onSpawn).toHaveBeenCalledWith([{ entry: webtoonStageModel("hajun", profile), replaceActorId: "lead-17" }]);
  });

  it("현재 배역만 검색하면 다른 인물을 임의로 고르지 않고 검색을 지우거나 닫을 수 있다", () => {
    const props = target();
    render(<StudioStageRecastPicker {...props} />);
    const { search, toggle } = openPicker();
    fireEvent.change(search, { target: { value: "서 윤 cardigan" } });
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("다른 배역을 찾지 못했어요");
    fireEvent.keyDown(search, { key: "Enter" });
    fireEvent.keyDown(search, { key: "Escape", isComposing: true });
    expect(search.value).toBe("서 윤 cardigan");
    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe("");
    fireEvent.change(search, { target: { value: "모르는 이름" } });
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search.value).toBe("");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
    expect(props.onSpawn).not.toHaveBeenCalled();
  });

  it("카드 사이 키보드 이동과 삭제 키가 장면을 바꾸지 않는다", () => {
    const props = target();
    render(<StudioStageRecastPicker {...props} />);
    const { grid, search } = openPicker();
    const cards = within(grid).getAllByRole("button");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(cards[0]);
    fireEvent.keyDown(grid, { key: "End" });
    expect(document.activeElement).toBe(cards.at(-1));
    fireEvent.keyDown(grid, { key: "Home" });
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(document.activeElement).toBe(cards[1]);
    expect(cards.filter(card => card.tabIndex === 0)).toEqual([cards[1]]);
    const key = new KeyboardEvent("keydown", { key: "Delete", bubbles: true });
    fireEvent(cards[1], key);
    expect(isStudioBg3dReservedKeyEvent(key)).toBe(true);
    fireEvent.keyDown(grid, { key: "ArrowLeft" });
    fireEvent.keyDown(grid, { key: "ArrowUp" });
    expect(document.activeElement).toBe(search);
    expect(props.onSpawn).not.toHaveBeenCalled();
  });

  it("키보드로 열면 검색을 시작하고 한글 입력과 조합 키를 마친 뒤에만 후보로 이동한다", () => {
    const props = target();
    render(<StudioStageRecastPicker {...props} />);
    const toggle = screen.getByRole("button", { name: "배역 바꾸기" });
    toggle.focus();
    fireEvent.click(toggle, { detail: 0 });
    const search = screen.getByRole("searchbox", { description: /아래쪽 화살표/u });
    const cards = within(screen.getByRole("toolbar")).getAllByRole("button");
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(search, { key: "ArrowDown", isComposing: true });
    fireEvent.keyDown(search, { key: "ArrowUp", shiftKey: true });
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "ArrowUp" });
    expect(document.activeElement).toBe(cards.at(-1));
    fireEvent.keyDown(screen.getByRole("toolbar"), { key: "Home", ctrlKey: true });
    expect(document.activeElement).toBe(cards.at(-1));
    fireEvent.keyDown(screen.getByRole("toolbar"), { key: "Home" });
    fireEvent.keyDown(cards[0], { key: "ArrowUp" });
    expect(document.activeElement).toBe(search);
    expect(props.onSpawn).not.toHaveBeenCalled();
  });

  it("교체에 실패하면 검색어를 유지하고 다시 고를 수 있도록 선택한 후보에 포커스를 돌려준다", () => {
    const props = target();
    const { rerender } = render(<StudioStageRecastPicker {...props} />);
    const { search, grid } = openPicker();
    fireEvent.change(search, { target: { value: "도진" } });
    fireEvent.keyDown(search, { key: "Enter" });
    const card = within(grid).getByRole("button");
    fireEvent.click(card);
    card.blur();
    rerender(<StudioStageRecastPicker {...props} disabled />);
    expect(document.activeElement).toBe(document.body);
    rerender(<StudioStageRecastPicker {...props} />);
    expect(search.value).toBe("도진");
    expect(document.activeElement).toBe(card);
    expect(props.onSpawn).toHaveBeenCalledOnce();
  });

  it.each(["터치", "다른 인물", "다른 도구"])("%s 선택 후에는 교체가 끝나도 포커스를 가져오지 않는다", action => {
    const props = target();
    const picker = (instanceId: string, currentHash: string, disabled = false) => <aside>
      <button type="button">구도</button>
      <StudioStageRecastPicker {...props} instanceId={instanceId} currentHash={currentHash} disabled={disabled} />
    </aside>;
    const { rerender } = render(picker(props.instanceId, props.currentHash));
    const { search, grid } = openPicker();
    fireEvent.change(search, { target: { value: "도진" } });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.click(within(grid).getByRole("button"), { detail: action === "터치" ? 1 : 0 });
    rerender(picker(props.instanceId, props.currentHash, true));
    const camera = screen.getByRole("button", { name: "구도" });
    if (action === "다른 도구") camera.focus();
    rerender(picker(action === "다른 인물" ? "other" : props.instanceId, "sha256:" + webtoonStageModel("dojin", "mobile").sha256));
    expect(document.activeElement).toBe(action === "다른 도구" ? camera : document.body);
  });

  it("작업 중에는 교체를 막고 같은 배역의 복제본이나 새 배역으로 이동하면 후보와 검색을 초기화한다", () => {
    const props = target();
    const { rerender } = render(<StudioStageRecastPicker {...props} />);
    const { search, grid } = openPicker();
    fireEvent.change(search, { target: { value: "도진" } });
    const pick = within(grid).getByRole("button", { name: /도진/u });
    rerender(<StudioStageRecastPicker {...props} disabled />);
    for (const control of [...screen.getAllByRole("button"), search]) {
      expect(control.hasAttribute("disabled")).toBe(true);
    }
    fireEvent.click(pick);
    expect(props.onSpawn).not.toHaveBeenCalled();
    rerender(<StudioStageRecastPicker {...props} instanceId="lead-18" />);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(openPicker().search.value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: /배역 교체 도진/u }));
    const entry = webtoonStageModel("dojin", chooseStageAssetProfile({}));
    expect(props.onSpawn).toHaveBeenCalledWith([{ entry, replaceActorId: "lead-18" }]);
    rerender(<StudioStageRecastPicker {...props} instanceId="lead-18" currentHash={"sha256:" + entry.sha256} />);
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(openPicker().toggle.textContent).toContain("현재 · 도진");
    expect(screen.queryByRole("button", { name: /배역 교체 도진/u })).toBeNull();
  });

  it("영어 화면에서 한글로 찾고 사진 실패 후에도 이름과 키로 고른다", () => {
    useI18n.getState().setLang("en");
    const props = target();
    render(<StudioStageRecastPicker {...props} profile="desktop" />);
    fireEvent.click(screen.getByRole("button", { name: "Change character" }));
    const search = screen.getByRole("searchbox", { name: "Search replacement characters", description: /Press Down/u });
    fireEvent.change(search, { target: { value: "미려 승마복" } });
    expect(screen.getByRole("status").textContent).toContain("Miryeo");
    const card = screen.getByRole("button", { name: /Replace with Miryeo 169 cm/u });
    const image = card.querySelector("img");
    if (!image) throw new Error("배역 사진이 필요합니다.");
    fireEvent.error(image);
    expect(card.querySelector("img")).toBeNull();
    expect(card.textContent).toContain("Miryeo");
    fireEvent.click(card);
    expect(props.onSpawn).toHaveBeenCalledWith([{ entry: webtoonStageModel("miryeo", "desktop"), replaceActorId: props.instanceId }]);
  });

  it("이름이 같아도 출처를 알 수 없는 파일, 배경, 대상 개체가 없는 경우에는 교체를 열지 않는다", () => {
    const props = target();
    const { container, rerender } = render(<StudioStageRecastPicker {...props} currentHash="seoyun" />);
    expect(container.childElementCount).toBe(0);
    rerender(<StudioStageRecastPicker {...props} currentHash={"sha256:" + webtoonStageModel("station", "mobile").sha256} />);
    expect(container.childElementCount).toBe(0);
    rerender(<StudioStageRecastPicker {...props} instanceId=" " />);
    expect(container.childElementCount).toBe(0);
    expect(props.onSpawn).not.toHaveBeenCalled();
  });
});
