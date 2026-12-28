// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioStageDialoguePairPicker } from "./StudioStageDialoguePairPicker";
import { StudioStagePairGaze } from "./StudioStagePairGaze";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import type { StagePairGazeCommand } from "./studio-stage-pair-gaze";
import { WORKSHOP_CAST } from "./studio-stage-workshop";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { useStageDialoguePair } from "./useStageDialoguePair";

afterEach(cleanup);

function Controls({ h, disabled = false }: { h: Parameters<typeof StudioStagePairGaze>[0]["h"]; disabled?: boolean }) {
  const pair = useStageDialoguePair(h);
  return <>
    <StudioStageDialoguePairPicker dialoguePair={pair} busy={disabled} arrange />
    <StudioStagePairGaze h={h} pair={pair} disabled={disabled} />
  </>;
}

function fixture() {
  const entries = (["dojin", "seoyun", "taeoh"] as const).map(name => webtoonStageModel(name, "desktop"));
  const models = entries.map((entry, i) => ({ id: "actor-" + i, name: entry.labelKo, modelId: entry.id }));
  const live = [...models];
  const h = {
    customModels: models, getCustomModels: () => live,
    modelLibrary: entries.map(entry => ({ id: entry.id, contentHash: "sha256:" + entry.sha256 })),
    commitStagePairGaze: vi.fn<StagePairGazeCommand>(() => "applied"),
  };
  return { h, live, entries };
}

const button = () => screen.getByRole("button", { name: "두 사람 시선 맞추기" });

describe("두 사람의 시선 편집", () => {
  it.each([
    [WORKSHOP_CAST[0], WORKSHOP_CAST[1]],
    [WORKSHOP_CAST[2], webtoonStageModel("dojin", "mobile")],
  ])("공방 인물과 상대역은 시선만 맞추고 말하기를 제안하지 않는다", (a, b) => {
    const entries = [a, b];
    const customModels = entries.map((entry, i) => ({ id: "actor-" + i, modelId: entry.id, name: entry.labelKo }));
    const modelLibrary = entries.map(entry => ({ id: entry.id, contentHash: "sha256:" + entry.sha256 }));
    const commitStagePairGaze = vi.fn<StagePairGazeCommand>(() => "applied");
    render(<Controls h={{ customModels, modelLibrary, commitStagePairGaze }} />);
    expect(screen.queryByRole("button", { name: /말하기/u })).toBeNull();
    fireEvent.click(button());
    expect(commitStagePairGaze).toHaveBeenCalledExactlyOnceWith({
      mode: "gaze",
      actors: customModels.map(({ id, modelId }, i) => ({ id, modelId, contentHash: modelLibrary[i].contentHash })),
    });
  });

  it("세 명 중 직접 선택한 두 명만 적용한다", () => {
    const { h, entries } = fixture();
    render(<Controls h={h} />);
    const picker = screen.getByRole("combobox", { name: "두 번째 대화 인물" });
    const option = screen.getAllByRole("option", { name: entries[2].labelKo })[1];
    fireEvent.change(picker, { target: { value: option.getAttribute("value") } });
    fireEvent.click(button());
    expect(h.commitStagePairGaze).toHaveBeenCalledExactlyOnceWith({
      actors: [0, 2].map(i => ({
        id: h.customModels[i].id, modelId: entries[i].id, contentHash: h.modelLibrary[i].contentHash,
      })),
    });
    expect(screen.getByText("두 사람의 고개를 서로에게 돌렸어요.")).toBeTruthy();
  });

  it("두 명은 자동 선택하고 각도·거리·강도 제한을 버튼과 연결해 안내한다", () => {
    const { h } = fixture();
    const pair = { ...h, customModels: h.customModels.slice(0, 2) };
    const view = render(<Controls h={pair} disabled />);
    expect(button()).toHaveProperty("disabled", true);
    view.rerender(<Controls h={pair} />);
    expect(screen.queryByRole("combobox")).toBeNull();
    for (const [state, text] of [["turn", "제자리에서 마주 보기"], ["distance", "띄워"], ["pose", "강도"], ["unchanged", "이미"]] as const) {
      h.commitStagePairGaze.mockReturnValue(state);
      fireEvent.click(button());
      const hint = screen.getByRole("status");
      expect(hint.textContent).toContain(text);
      expect(button().getAttribute("aria-describedby")).toBe(hint.id);
    }
    view.rerender(<Controls h={{ ...pair, frozenCut: true }} />);
    expect(button()).toHaveProperty("disabled", true);
  });

  it("지후와 카시안은 시선만 맞추거나 말할 사람을 선택할 수 있다", () => {
    const entries = ["academy-male", "rofan-duke"].map(name => {
      const entry = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-" + name);
      if (!entry) throw new Error(name);
      return entry;
    });
    const customModels = entries.map((entry, i) => ({ id: "actor-" + i, name: entry.labelKo, modelId: entry.id }));
    const modelLibrary = entries.map(entry => ({ id: entry.id, contentHash: "sha256:" + entry.sha256 }));
    const commitStagePairGaze = vi.fn<StagePairGazeCommand>(() => "applied");
    render(<Controls h={{ customModels, modelLibrary, commitStagePairGaze }} />);
    const actors = customModels.map(({ id, modelId }, i) => ({ id, modelId, contentHash: modelLibrary[i].contentHash }));
    const gaze = button(), speak = screen.getByRole("button", { name: /카시안.*말하기/u });
    fireEvent.click(gaze);
    expect(commitStagePairGaze).toHaveBeenLastCalledWith({ mode: "gaze", actors });
    expect(screen.getByRole("status").textContent).toContain("고개를 서로에게");
    expect(gaze.getAttribute("aria-describedby")).toBe(screen.getByRole("status").id);
    fireEvent.click(speak);
    expect(commitStagePairGaze).toHaveBeenLastCalledWith({ mode: "dialogue", actors: [actors[1], actors[0]] });
    expect(screen.getByRole("status").textContent).toContain("손짓과 시선");
    expect(speak.getAttribute("aria-describedby")).toBe(screen.getByRole("status").id);
  });

  it("명령 후 다른 사람의 편집은 안내를 유지하고 당사자의 실행 취소와 관절 편집은 지운다", () => {
    const { h, live } = fixture();
    const original = live[0];
    const turn = { ...original, pose: { joints: [{ jointKey: "head" }] } };
    h.commitStagePairGaze.mockImplementation(() => {
      live[0] = turn;
      return "applied";
    });
    const view = render(<Controls h={h} />);
    const message = () => screen.queryByText("두 사람의 고개를 서로에게 돌렸어요.");
    fireEvent.click(button());
    expect(message()).toBeTruthy();
    live[2] = { ...live[2] };
    view.rerender(<Controls h={h} />);
    expect(message()).toBeTruthy();
    live[0] = original;
    view.rerender(<Controls h={h} />);
    expect(message()).toBeNull();
    fireEvent.click(button());
    expect(message()).toBeTruthy();
    const hand = { ...live[1], pose: { joints: [{ jointKey: "leftHand" }] } };
    live[1] = hand;
    view.rerender(<Controls h={h} />);
    expect(message()).toBeNull();
  });

  it("클릭하기 전에 모델이 바뀌거나 잠기면 다른 인물을 대신 쓰지 않는다", () => {
    const { h, live } = fixture();
    const view = render(<Controls h={h} />);
    live.splice(0, 1);
    fireEvent.click(button());
    expect(h.commitStagePairGaze).not.toHaveBeenCalled();
    expect(screen.getByText(/두 사람의 상태/)).toBeTruthy();
    view.rerender(<Controls h={{ ...h, readyCloneIds: new Set(["actor-0"]) }} />);
    expect(button()).toHaveProperty("disabled", true);
  });

  it("동명 외부 모델 또는 원고에서 온 인물은 서로의 시선 편집 대상이 아니다", () => {
    const { h } = fixture();
    const models = h.customModels.slice(0, 2);
    const view = render(<Controls h={{ ...h, customModels: models, modelLibrary: h.modelLibrary.slice(1) }} />);
    expect(screen.queryByTestId("stage-pair-gaze")).toBeNull();
    view.rerender(<Controls h={{ ...h, customModels: [models[0]], sharedCharacters: [{
      elementId: "shared", label: "서윤", placementHash: "sha256:abc", runtimeKey: "source",
      stageTransform: { position: [0, 0, 1], rotationY: 0 }, locked: false,
    }] }} />);
    expect(screen.queryByTestId("stage-pair-gaze")).toBeNull();
  });
});
