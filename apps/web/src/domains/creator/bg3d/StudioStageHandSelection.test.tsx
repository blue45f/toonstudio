// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StageHandSelectionBoundary } from "./StageHandSelectionBoundary";
import { SceneAssistantArrangeStep } from "./StudioBg3dSceneAssistantArrangeStep";
import { StudioStageAssistantPanel } from "./StudioStageAssistantPanel";
import type { AddStageFurniture } from "./StudioStageSeatTools";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { StageActorDetailView } from "./useStageActorDetailView";

vi.mock("./StudioBg3dEditorSidebar", () => ({ StudioBg3dEditorSidebar: () => null }));

afterEach(cleanup);

const lead = { id: "lead", modelId: "artist" };
const partner = { ...lead, id: "partner" };
const joints = ["Left", "Right"].flatMap(side =>
  ["Thumb", "Index", "Middle", "Ring", "Pinky"].flatMap(digit => [1, 2, 3].map(part => {
    const name = "mixamorig:" + side + "Hand" + digit + part;
    return { key: name, name };
  })));

const group = (name: string) => within(screen.getByRole("group", { name }));
const finger = (name: string) => group("조절할 손").getByRole("button", { name });
const prop = (name: string) => group("소품을 들 손").getByRole("button", { name: new RegExp("^" + name, "u") });
const zoom = (name: string) => group("선택 인물 확대").getByRole("button", { name: name + " 크게 보기" });
const shortcut = (name: string) => group("선택 인물 바로 가기").getByRole("button", { name: name + " 바로 가기" });
const pressed = (element: HTMLElement) => expect(element.getAttribute("aria-pressed")).toBe("true");

function tap(control: HTMLElement) {
  fireEvent.pointerDown(control, { pointerId: 1, pointerType: "touch" });
  fireEvent.pointerUp(control, { pointerId: 1, pointerType: "touch" });
  fireEvent.click(control, { detail: 1 });
}

function setup() {
  const phone = STUDIO_STAGE_MESHY_PROP_PACK.find(item => item.id === "meshy-prop-handheld-smartphone");
  if (!phone) throw new Error("휴대폰 정보가 빠졌어요.");
  const focus = vi.fn<StageActorDetailView["focus"]>(() => null);
  const add = vi.fn<AddStageFurniture>();
  const update = vi.fn<NonNullable<StudioBg3dSceneAssistantHost["updateCustomModelPose"]>>(() => true);
  const commit = vi.fn(() => true);
  const actorRow = (name: "sian" | "eunha") => ({
    id: lead.modelId, name: "인물", canUse: true, thumbnail: null,
    contentHash: "sha256:" + webtoonStageModel(name, "mobile").sha256,
  });
  const cast = {
    selectedIds: new Set([lead.id]), selectedCustomModel: lead, customModels: [lead, partner],
    genericModelClassifications: new Map([[lead.modelId, "character"], ["phone", "prop"]]),
    modelLibrary: [actorRow("sian"), { id: "phone", name: "전화기", canUse: true, thumbnail: null, contentHash: "sha256:" + phone.sha256 }],
    selectedModelJoints: joints, updateCustomModelPose: update, commitStageHandProp: commit,
  };
  const host = createHost({
    ...cast,
    importMarketplaceModelFiles: vi.fn(async () => true), viewportApiRef: { current: null }, updateCameraLens: vi.fn(),
  });
  function Tools({ h }: { h: StudioBg3dSceneAssistantHost }) {
    const [activeShot, setShot] = useState<StageActorDetailView["activeShot"]>(null);
    const detail: StageActorDetailView = {
      activeShot, disabled: false, restore: () => true, clear: () => setShot(null),
      focus: (...args) => {
        const error = focus(...args);
        if (!error) setShot(args[0]);
        return error;
      },
    };
    return <SceneAssistantArrangeStep h={h} selectedCount={1} objectCount={h.customModels?.length ?? 0}
      detail={detail} busy={false} placementActive={false} onAddFurniture={add} onReturnToChoose={vi.fn()} />;
  }
  type Mode = "simple" | "pro" | "closed";
  function view(overrides: Partial<StudioBg3dSceneAssistantHost> = {}, mode: Mode = "simple") {
    const h = { ...host, ...overrides };
    return <StrictMode><StageHandSelectionBoundary h={h}>
      {mode === "pro" && <StudioUnifiedStageInspector h={cast} activeStage="pose" onSelectStage={vi.fn()} />}
      {mode === "simple" && <StudioStageAssistantPanel handle={null} arrange detail="정밀 편집">
        {() => <div className="scene-assistant__panel-scroll">
          <Tools h={h} />
        </div>}
      </StudioStageAssistantPanel>}
    </StageHandSelectionBoundary></StrictMode>;
  }
  const { rerender } = render(view());
  const show = (overrides?: Partial<StudioBg3dSceneAssistantHost>, mode?: Mode) => rerender(view(overrides, mode));
  return { show, focus, update, add, actorRow, commit };
}

describe("한 인물의 확대·손 모양·소품 대상", () => {
  it("손 모양에서 터치로 고른 한 손을 소품과 확대에 표시하고 양손 편집은 마지막 한 손을 유지한다", () => {
    const { update, add, focus, commit } = setup();
    tap(shortcut("손"));
    pressed(finger("양손"));
    pressed(prop("오른손"));
    tap(finger("왼손"));
    pressed(prop("왼손"));
    expect(zoom("왼손").getAttribute("aria-current")).toBe("true");
    tap(finger("양손"));
    pressed(prop("왼손"));
    pressed(finger("양손"));
    tap(shortcut("소품"));
    tap(screen.getByRole("button", { name: "휴대폰 추가 · 왼손에 들기" }));
    expect(add.mock.calls[0][1][0].gripTarget).toMatchObject({ actorId: lead.id, hand: "left" });
    const current = add.mock.calls[0][2];
    expect(current()).toBe(true);
    tap(prop("오른손"));
    expect(current()).toBe(false);
    pressed(finger("오른손"));
    expect(zoom("오른손").getAttribute("aria-current")).toBe("true");
    expect(zoom("왼손").hasAttribute("aria-current")).toBe(false);
    expect(focus).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it("실제로 확대한 손만 이어받고 다른 구도나 손등 맞춤은 직접 고른 손을 덮지 않는다", () => {
    const { focus, update } = setup();
    tap(shortcut("확대"));
    tap(zoom("왼손"));
    pressed(prop("왼손"));
    tap(shortcut("손"));
    pressed(finger("왼손"));
    tap(prop("오른손"));
    pressed(zoom("왼손"));
    expect(zoom("오른손").getAttribute("aria-pressed")).toBe("false");
    expect(zoom("오른손").getAttribute("aria-current")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "손등 맞춤" }), { detail: 0 });
    expect(focus).toHaveBeenLastCalledWith("leftHand", false);
    pressed(finger("오른손"));
    focus.mockReturnValueOnce("loading");
    tap(zoom("왼손"));
    expect(screen.getByText(/인물과 소품이 모두 보이면/u)).toBeTruthy();
    pressed(finger("오른손"));
    pressed(prop("오른손"));
    fireEvent.click(zoom("왼손"), { detail: 0 });
    fireEvent.click(zoom("얼굴"));
    pressed(zoom("얼굴"));
    expect(zoom("왼손").getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: "손등 맞춤" })).toBeNull();
    pressed(finger("왼손"));
    pressed(prop("왼손"));
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "주먹" }));
    const [id, patch] = update.mock.calls[0];
    expect(id).toBe(lead.id);
    const changed = patch({ joints: [] }).joints;
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every(item => item.jointKey.includes("LeftHand"))).toBe(true);
  });

  it("소품을 쥔 손은 확대와 소품 관리를 유지하고 손가락은 빈 손만 조절한다", () => {
    const { show, update, commit } = setup();
    const held = (side: "left" | "right"): StudioStageModel => ({
      id: "item-" + side, modelId: "phone", parentId: lead.id, handGrip: { side, before: [] },
    });
    show({ customModels: [lead, partner, held("left")] });
    tap(zoom("왼손"));
    tap(shortcut("손"));
    expect(screen.getByText("왼손에 소품을 들고 있어요")).toBeTruthy();
    pressed(finger("오른손"));
    pressed(prop("왼손"));
    tap(screen.getByRole("button", { name: "가리키기" }));
    const changed = update.mock.calls[0][1]({ joints: [] }).joints;
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every(item => item.jointKey.includes("RightHand"))).toBe(true);
    pressed(prop("왼손"));
    show();
    pressed(finger("왼손"));
    show({ customModels: [lead, partner, held("left")] });
    tap(finger("오른손"));
    pressed(prop("오른손"));
    tap(prop("왼손"));
    commit.mockReturnValueOnce(false);
    tap(screen.getByRole("button", { name: "오른손으로 옮기기" }));
    pressed(prop("왼손"));
    expect(screen.getByRole("alert").textContent).toContain("손을 바꾸지 못했어요");
    tap(finger("오른손"));
    expect(screen.queryByRole("alert")).toBeNull();
    tap(prop("왼손"));
    tap(screen.getByRole("button", { name: "오른손으로 옮기기" }));
    pressed(prop("오른손"));
    show({ customModels: [lead, partner, held("left"), held("right")] });
    expect(screen.queryByRole("button", { name: "손 바로 가기" })).toBeNull();
    tap(zoom("왼손"));
    pressed(prop("왼손"));
    show();
    pressed(finger("왼손"));
  });

  it("정밀 편집에 손을 넘겨주고 다시 돌아와도 양손 범위와 마지막 한 손을 따로 유지한다", () => {
    const { show } = setup();
    tap(zoom("왼손"));
    show({}, "pro");
    pressed(finger("왼손"));
    tap(finger("오른손"));
    tap(finger("양손"));
    show();
    pressed(prop("오른손"));
    expect(zoom("오른손").getAttribute("aria-current")).toBe("true");
    tap(shortcut("손"));
    pressed(finger("양손"));
  });

  it("같은 모델의 두 배역·바뀐 원본·다른 컷을 구분하고 같은 컷에서 도구를 다시 열면 손을 복원한다", () => {
    const { show, actorRow } = setup();
    tap(prop("왼손"));
    show({ selectedIds: new Set([partner.id]), selectedCustomModel: partner });
    pressed(prop("오른손"));
    tap(shortcut("손"));
    pressed(finger("양손"));
    tap(finger("오른손"));
    show();
    pressed(prop("왼손"));
    show({ modelLibrary: [actorRow("eunha")] });
    pressed(prop("오른손"));
    show({}, "closed");
    show();
    pressed(prop("왼손"));
    show({ selectedIds: new Set([partner.id]), selectedCustomModel: partner });
    tap(shortcut("손"));
    pressed(finger("오른손"));
    show({ cutDocumentKey: "other" });
    pressed(prop("오른손"));
    show();
    pressed(prop("오른손"));
    tap(prop("왼손"));
    show({ open: false }, "closed");
    show();
    pressed(prop("오른손"));
  });
});
