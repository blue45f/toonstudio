// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { StudioStageGripTools } from "./StudioStageGripTools";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import { isStageCastProp } from "./StudioUnifiedStageCastSection";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import type { StageHandPropRequest } from "./studio-stage-hand-prop";
import type { StagePairGazeCommand } from "./studio-stage-pair-gaze";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { buildUnifiedSceneGraphTree } from "./studio-unified-scene-graph-controller";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

const hash = "sha256:" + "b".repeat(64);
const assetId = "artwork:" + hash;
const actor = { id: "lead", modelId: "hajun-file", name: "하준" };
const prop = { id: "prop", modelId: "drawing-file", name: "은빛 종이별" };
const receiver = { id: "partner", modelId: "seoyun-file", name: "서윤" };
const senderHash = "sha256:" + webtoonStageModel("hajun", "desktop").sha256;
const recipientHash = "sha256:" + webtoonStageModel("seoyun", "mobile").sha256;

// 원화 출처와 메시 판독을 대체하고 실제 양쪽 UI와 장면 그래프에서 손 명령을 확인한다.
vi.mock("./studio-stage-artwork-grip", async importOriginal => ({
  ...await importOriginal<typeof import("./studio-stage-artwork-grip")>(),
  readStageArtworkGrip: (host: StudioUnifiedStageHostLike, model: StudioStageModel) => {
    const record = host.modelLibrary?.find(entry => entry.id === model.modelId);
    if (model.modelId !== prop.modelId || record?.contentHash !== hash || record.canUse === false
      || host.attachmentByStorageModelIdRef?.current.get(model.modelId)?.hash !== hash) return null;
    return { id: assetId, hash, label: "원화 소품 쥐기", normalizationScale: 1 };
  },
  readStageArtworkRelease: (host: StudioUnifiedStageHostLike, model: StudioStageModel) => {
    if (model.modelId !== "reopened" || !model.handGrip || model.parentId !== actor.id
      || host.attachmentByStorageModelIdRef?.current.get(model.modelId)?.hash !== hash) return null;
    return { id: "detach:" + hash, hash, label: "손에서 소품 분리" };
  },
}));

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

function setup() {
  const models: StudioStageModel[] = [actor, prop, receiver];
  const drawing = { id: prop.modelId, contentHash: hash, canUse: true };
  const commit = vi.fn<(input: StageHandPropRequest) => boolean>(request => {
    const index = models.findIndex(model => model.id === request.propId);
    if (index < 0) return false;
    const model = models[index];
    models[index] = request.release ? { id: model.id, modelId: model.modelId, name: model.name } : {
      ...model, parentId: request.passTo?.actorId ?? request.actorId, handGrip: { side: request.passTo?.hand ?? request.hand },
    };
    return true;
  });
  const h = {
    selectedCustomModel: actor, selectedIds: new Set([actor.id]), selectedIdsRef: { current: new Set([actor.id]) },
    customModels: models, getCustomModels: () => models,
    selectedModelJoints: ["Hips", "Spine", "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand"]
      .map((name, index) => ({ name, key: "joint-" + index })),
    genericModelClassifications: new Map([[actor.modelId, "character"], [prop.modelId, "prop"], [receiver.modelId, "character"]]),
    attachmentByStorageModelIdRef: { current: new Map([[prop.modelId, { id: "origin", hash }]]) },
    modelLibrary: [{ id: actor.modelId, contentHash: senderHash }, drawing, { id: receiver.modelId, contentHash: recipientHash }],
    commitStageHandProp: commit, updateCustomModelPose: vi.fn(), updateCustomModelTransform: vi.fn(),
    commitStagePairGaze: vi.fn<StagePairGazeCommand>(() => "applied"),
    importMarketplaceModelFiles: vi.fn(async () => true),
  } satisfies StudioUnifiedStageHostLike;
  const onAdd = vi.fn<AddStageFurniture>();
  const quick = () => <StudioStageGripTools h={h} actorId={actor.id} onAdd={onAdd} busy={false} />;
  const precision = () => <StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />;
  return { h, models, commit, onAdd, quick, precision, drawing };
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const artworkGroup = "원화로 만든 소품";
const openPrecisionProps = () => {
  const summary = screen.getByTestId("unified-multi-hand-sync-details").querySelector("summary");
  if (!summary) throw new Error("손 소품 목록이 없습니다.");
  fireEvent.click(summary);
};

describe("원화로 만든 장면 소품을 손에 들기", () => {
  it.each(["간편", "정밀"])("%s 화면에서 원고만 복원한 소품은 다시 쥐거나 건네지 않고 분리할 수 있다", mode => {
    const { h, models, quick, precision, commit, onAdd } = setup();
    models[1] = { ...prop, modelId: "reopened", parentId: actor.id, handGrip: { side: "right" } };
    const attachment = { id: "restored", hash };
    h.attachmentByStorageModelIdRef.current.set("reopened", attachment);
    const ui = mode === "간편" ? quick : precision;
    const { rerender } = render(ui());
    const node = buildUnifiedSceneGraphTree(h).nodes[prop.id];
    expect(node.propAssetId).toBeUndefined();
    expect(node.releaseAssetId).toBe("detach:" + hash);
    expect(isStageCastProp(node)).toBe(true);
    expect(isStageCastProp({ ...node, contentHash: senderHash })).toBe(false);
    expect(screen.queryByTestId("unified-bind-prop-socket-btn")).toBeNull();
    expect(screen.queryByRole("button", { name: /다시 맞추기|왼손으로 옮기기|건네기/u })).toBeNull();
    const detach = screen.getByRole("button", { name: mode === "간편" ? "손에서 분리" : /오른손 소품 분리/u });
    h.attachmentByStorageModelIdRef.current.delete("reopened");
    fireEvent.click(detach);
    expect(commit).not.toHaveBeenCalled();
    h.attachmentByStorageModelIdRef.current.set("reopened", attachment);
    rerender(ui());
    fireEvent.click(screen.getByRole("button", { name: mode === "간편" ? "손에서 분리" : /오른손 소품 분리/u }));
    expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      propId: prop.id, propModelId: "reopened", assetId: "detach:" + hash, release: true,
    }));
    rerender(ui());
    expect(screen.queryByRole("group", { name: artworkGroup })).toBeNull();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("검증된 장면 개체를 직접 쥐고 다시 맞춘 뒤 반대 손으로 옮기거나 분리하며 파일을 다시 가져오지 않는다", () => {
    const { h, models, commit, onAdd, quick } = setup();
    const { rerender } = render(quick());
    const group = screen.getByRole("group", { name: artworkGroup });
    const hold = within(group).getByRole("button", { name: "은빛 종이별 오른손에 들기" });
    expect(hold.className).toContain("min-h-11");
    expect(hold.className).toContain("min-w-11");
    expect(button("휴대폰 추가 · 오른손에 들기").disabled).toBe(false);
    expect(STAGE_GRIP_CATALOG.some(item => item.id === assetId)).toBe(false);
    fireEvent.click(hold);
    expect(commit).toHaveBeenCalledExactlyOnceWith({
      actorId: actor.id, actorModelId: actor.modelId, propId: prop.id, propModelId: prop.modelId, hand: "right", assetId,
    });
    rerender(quick());
    expect(document.activeElement).toBe(button("오른손 은빛 종이별"));
    expect(screen.queryByRole("button", { name: /고개 돌리기/u })).toBeNull();
    fireEvent.click(button("다시 맞추기"));
    expect(commit).toHaveBeenCalledTimes(2);
    fireEvent.click(button("왼손으로 옮기기"));
    rerender(quick());
    expect(button("왼손 은빛 종이별").getAttribute("aria-pressed")).toBe("true");
    expect(commit).toHaveBeenLastCalledWith(expect.objectContaining({ assetId, hand: "left", propId: prop.id }));
    fireEvent.click(button("손에서 분리"));
    rerender(quick());
    expect(commit).toHaveBeenLastCalledWith(expect.objectContaining({ assetId, hand: "left", release: true }));
    expect(models[1]).toEqual(prop);
    expect(button("은빛 종이별 왼손에 들기")).toBeTruthy();
    expect(onAdd).not.toHaveBeenCalled();
    expect(h.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("같은 원화 복제본은 구분하고 이름이나 해시만 같은 외부 파일은 제외한다", () => {
    const { models, h, quick, commit } = setup();
    models.push({ ...prop, id: "copy" }, { ...prop, id: "other", modelId: "unverified" });
    h.modelLibrary.push({ id: "unverified", contentHash: hash });
    render(quick());
    const choices = within(screen.getByRole("group", { name: artworkGroup })).getAllByRole("button");
    expect(choices).toHaveLength(2);
    fireEvent.click(button("은빛 종이별 (2) 오른손에 들기"));
    expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ assetId, propId: "copy" }));
  });

  it("크기가 손에 맞지 않으면 원화를 교체하거나 다시 반입하지 않고 재시도할 수 있다", () => {
    const { models, h, quick, commit, onAdd } = setup();
    commit.mockReturnValueOnce(false);
    render(quick());
    const hold = button("은빛 종이별 오른손에 들기");
    fireEvent.click(hold);
    expect(screen.getByRole("alert").textContent).toContain("소품 크기와 인물의 자세");
    expect(models[1]).toBe(prop);
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.click(hold);
    expect(commit).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("건네기에서 받는 인물의 빈손만 열고 배역과 소품의 원본을 함께 넘긴다", () => {
    const { models, quick, commit } = setup();
    models[1] = { ...prop, parentId: actor.id, handGrip: { side: "right" } };
    models.push({ ...prop, id: "other", parentId: receiver.id, handGrip: { side: "right" } });
    const { rerender } = render(quick());
    expect(button("서윤의 오른손에 건네기").disabled).toBe(true);
    fireEvent.click(button("서윤의 왼손에 건네기"));
    expect(commit).toHaveBeenCalledExactlyOnceWith({
      actorId: actor.id, actorModelId: actor.modelId, propId: prop.id, propModelId: prop.modelId, assetId, hand: "right",
      passTo: { actorId: receiver.id, actorModelId: receiver.modelId, senderHash, contentHash: recipientHash, hand: "left" },
    });
    rerender(quick());
    expect(screen.getByText("서윤의 왼손에 건넸어요.")).toBeTruthy();
    expect(screen.queryByRole("group", { name: artworkGroup })).toBeNull();
  });

  it.each(["원본", "장면 첨부", "권한", "선택", "잠금", "숨김", "다른 손"])("화면을 그린 뒤 %s 변경이 생기면 이전 단추로 소품을 쥐지 않는다", reason => {
    const { h, models, quick, drawing, commit } = setup();
    const { rerender } = render(quick());
    const hold = button("은빛 종이별 오른손에 들기");
    if (reason === "원본") drawing.contentHash = "sha256:" + "f".repeat(64);
    if (reason === "장면 첨부") h.attachmentByStorageModelIdRef.current.clear();
    if (reason === "권한") drawing.canUse = false;
    if (reason === "선택") h.selectedIdsRef.current = new Set([receiver.id]);
    if (reason === "잠금") models[1] = { ...prop, locked: true };
    if (reason === "숨김") models[1] = { ...prop, visible: false };
    if (reason === "다른 손") models[1] = { ...prop, parentId: receiver.id, handGrip: { side: "left" } };
    fireEvent.click(hold);
    expect(commit).not.toHaveBeenCalled();
    rerender(quick());
    expect(screen.queryByRole("group", { name: artworkGroup })).toBeNull();
  });

  it("장면에 없는 원화는 목록에 넣지 않고 손에 쥔 원화의 출처가 바뀌면 건네기도 거절한다", () => {
    const { models, quick, drawing, commit } = setup();
    models.splice(1, 1);
    const { rerender } = render(quick());
    expect(screen.queryByRole("group", { name: artworkGroup })).toBeNull();
    models.push({ ...prop, parentId: actor.id, handGrip: { side: "right" } });
    rerender(quick());
    const pass = button("서윤의 왼손에 건네기");
    drawing.canUse = false;
    fireEvent.click(pass);
    expect(commit).not.toHaveBeenCalled();
  });

  it("정밀 편집의 손 소품 목록에서 원화를 쥐고 맞추고 상대의 빈손으로 건넨다", () => {
    const { h, commit, precision } = setup();
    const { rerender } = render(precision());
    openPrecisionProps();
    expect(screen.queryByTestId("unified-bind-prop-socket-btn")).toBeNull();
    const drawing = () => within(screen.getByRole("group", { name: "원화 소품 · 은빛 종이별" }));
    fireEvent.click(drawing().getByRole("button", { name: "왼손에 들기" }));
    expect(commit).toHaveBeenLastCalledWith(expect.objectContaining({ assetId, propId: prop.id, hand: "left" }));
    rerender(precision());
    fireEvent.click(drawing().getByRole("button", { name: "왼손 다시 맞추기" }));
    expect(commit).toHaveBeenCalledTimes(2);
    fireEvent.click(drawing().getByRole("button", { name: "서윤의 오른손에 건네기" }));
    expect(commit).toHaveBeenLastCalledWith(expect.objectContaining({
      assetId, hand: "left", passTo: expect.objectContaining({ actorId: receiver.id, hand: "right" }),
    }));
    rerender(precision());
    expect(screen.queryByRole("group", { name: "원화 소품 · 은빛 종이별" })).toBeNull();
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(h.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("정밀 편집의 손목 잠금을 해제할 때 쥔 원화 소품을 분리한다", () => {
    const { models, precision, commit } = setup();
    models[1] = { ...prop, parentId: actor.id, handGrip: { side: "right" } };
    const { rerender } = render(precision());
    expect(button("오른손목").disabled).toBe(true);
    fireEvent.click(button("오른손 소품 분리"));
    expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      actorId: actor.id, propId: prop.id, assetId, hand: "right", release: true,
    }));
    rerender(precision());
    expect(button("오른손목").disabled).toBe(false);
  });

  it("원화 ID와 그래프 원본이 다르거나 감춰진 소품을 정밀 편집에 노출하지 않는다", () => {
    const { h } = setup();
    const node = buildUnifiedSceneGraphTree(h).nodes[prop.id];
    expect(node.propAssetId).toBe(assetId);
    expect(node.contentHash).toBe(hash);
    expect(isStageCastProp(node)).toBe(true);
    for (const change of [{ contentHash: null }, { contentHash: recipientHash }, { locked: true }, { visible: false }]) {
      expect(isStageCastProp({ ...node, ...change })).toBe(false);
    }
  });

  it("손 쥐기를 지원하지 않는 인물에게 원화를 임시 소켓으로 붙이지 않는다", () => {
    const { h, precision } = setup();
    h.modelLibrary[0].contentHash = "sha256:" + "d".repeat(64);
    render(precision());
    openPrecisionProps();
    expect(screen.queryByRole("group", { name: "원화 소품 · 은빛 종이별" })).toBeNull();
    expect(screen.queryByTestId("unified-bind-prop-socket-btn")).toBeNull();
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("영어 화면에서도 새 파일을 가져오지 않고 선택한 손과 원화 이름을 알려 준다", () => {
    useI18n.getState().setLang("en");
    const { quick, commit, onAdd } = setup();
    render(quick());
    fireEvent.click(button("Left hand"));
    const artwork = screen.getByRole("group", { name: "Props from your artwork" });
    fireEvent.click(within(artwork).getByRole("button", { name: "은빛 종이별 Hold in left hand" }));
    expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ assetId, propId: prop.id, hand: "left" }));
    expect(onAdd).not.toHaveBeenCalled();
  });
});
