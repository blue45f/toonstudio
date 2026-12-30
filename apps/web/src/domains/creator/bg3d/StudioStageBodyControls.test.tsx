// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { DEFAULT_STAGE_BODY_PROPORTIONS, type StageBodyProportions } from "../contracts/studio-stage-body-proportions";
import { StudioStageBodyControls } from "./StudioStageBodyControls";
import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { StudioUnifiedStageHostLike as Host } from "./studio-unified-stage-inspector-types";

type Commit = NonNullable<Host["commitStageBodyProportions"]>;
const original = DEFAULT_STAGE_BODY_PROPORTIONS;
const initialLanguage = useI18n.getState().lang;
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

function fixture(saved?: StageBodyProportions, name: "seoyun" | "dojin" = "seoyun") {
  const entry = webtoonStageModel(name, name === "seoyun" ? "desktop" : "mobile");
  const actor = {
    id: "actor", modelId: name + "-file", name: entry.labelKo, scale: [1, 1, 1] as const,
    ...(saved ? { bodyProportions: saved } : {}),
  };
  const commit = vi.fn<Commit>().mockReturnValue(true);
  const transform = vi.fn();
  const host = {
    selectedCustomModel: actor, customModels: [actor], selectedIds: new Set([actor.id]),
    modelLibrary: [{ id: actor.modelId, contentHash: "sha256:" + entry.sha256 }],
    genericModelClassifications: new Map([[actor.modelId, "character"]]),
    commitStageBodyProportions: commit, updateCustomModelTransform: transform,
  } satisfies Host;
  return { host, commit, transform, actor };
}

const slider = (name: string) => screen.getByRole<HTMLInputElement>("slider", { name });
const change = (name: string, value: number) => fireEvent.change(slider(name), { target: { value } });
const apply = () => fireEvent.click(screen.getByTestId("stage-body-apply"));
const preset = (id: string) => screen.getByTestId("unified-proportion-preset-" + id);

describe("선택 인물의 체형 조절", () => {
  it.each([
    ["deformed-chibi", 1.45, 1.28, 0.9, 0.92, 0.9, 0.88],
    ["youth-academy", 1.66, 1.103, 0.98, 0.98, 0.99, 1.02],
    ["standard-webtoon", 1.72, 1, 1, 1, 1, 1.04],
    ["rofan-tall-lead", 1.86, 0.893, 1.12, 1.02, 1.06, 1.14],
  ] as const)("%s의 키와 다섯 부위 비율을 한 번에만 반영한다", (id, heightMeters, headScale, shoulderRatio, torsoRatio, armRatio, legRatio) => {
    const { host, commit, transform } = fixture();
    render(<StudioStageBodyControls h={host} busy={false} />);
    expect(screen.queryByText(/등신|Heads/)).toBeNull();
    fireEvent.click(preset(id));
    expect(preset(id).getAttribute("aria-pressed")).toBe("true");
    expect(slider("머리 크기").valueAsNumber).toBeCloseTo(headScale * 100);
    expect(commit).not.toHaveBeenCalled();
    apply();
    expect(commit.mock.calls).toStrictEqual([[{
      actorId: "actor", actorModelId: "seoyun-file", heightMeters,
      proportions: { headScale, shoulderRatio, torsoRatio, armRatio, legRatio },
    }]]);
    expect(transform).not.toHaveBeenCalled();
  });

  it("드래그·취소는 원고를 건드리지 않고 직접 수정은 현재 키와 다른 부위의 정밀한 값을 보존한다", () => {
    const saved = { ...original, armRatio: 1.03657, headScale: 1.07 };
    const { host, commit } = fixture(saved, "dojin");
    render(<StudioStageBodyControls h={host} busy={false} />);
    expect(screen.getAllByRole("slider")).toHaveLength(5);
    expect(slider("머리 크기").value).toBe("107");
    for (const value of [101, 104, 108, 111]) change("다리 길이", value);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(slider("다리 길이").value).toBe("100");
    expect(commit).not.toHaveBeenCalled();
    change("상체 길이", 98);
    change("어깨 너비", 105);
    apply();
    expect(commit.mock.calls).toStrictEqual([[{
      actorId: "actor", actorModelId: "dojin-file", proportions: { ...saved, torsoRatio: 0.98, shoulderRatio: 1.05 },
    }]]);
    fireEvent.click(preset("rofan-tall-lead"));
    change("팔 길이", 95);
    expect(preset("rofan-tall-lead").getAttribute("aria-pressed")).toBe("false");
    apply();
    expect(commit.mock.calls[1]?.[0]).not.toHaveProperty("heightMeters");
    expect(commit.mock.calls[1]?.[0].proportions?.armRatio).toBe(0.95);
  });

  it("같은 모델 파일일 때만 실제 윤곽을 그리고 취소한 체형을 뒤늦게 표시하지 않는다", async () => {
    const { root, entry } = await loadStageActor("seoyun", "desktop");
    const { actor, host, commit } = fixture();
    const record = { id: actor.modelId, contentHash: "sha256:" + entry.sha256, byteSize: entry.byteLength };
    const view = render(<StudioStageBodyControls h={{ ...host, selectedModelCacheEntry: { root, record } }} busy={false} />);
    const preview = screen.getByRole("group", { name: "같은 자세로 체형 비교" });
    const paths = () => [...preview.querySelectorAll("path")].map(item => item.getAttribute("d"));
    await waitFor(() => expect(paths()).toHaveLength(1));
    const current = paths()[0];
    fireEvent.click(preset("deformed-chibi"));
    await waitFor(() => expect(preview.getAttribute("aria-busy")).toBe("false"));
    expect(paths()).toHaveLength(2);
    expect(paths()[0]).toBe(current);
    expect(paths()[1]).not.toBe(current);
    expect(preview.textContent).toContain("145 cm");
    change("다리 길이", 109);
    expect(preview.getAttribute("aria-busy")).toBe("true");
    expect(paths()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(paths()).toEqual([current]);
    expect(preview.getAttribute("aria-busy")).toBe("false");
    expect(commit).not.toHaveBeenCalled();
    for (const other of [{ ...record, id: "different" }, { ...record, contentHash: "other" }]) {
      view.rerender(<StudioStageBodyControls h={{ ...host, selectedModelCacheEntry: { root, record: other } }} busy={false} />);
      expect(screen.queryByTestId("stage-body-preview")).toBeNull();
      expect(screen.getAllByRole("slider")).toHaveLength(5);
    }
  });

  it("실패한 요청은 재시도할 수 있고 기본 체형 복구도 적용 전까지 취소할 수 있다", () => {
    const { host, commit } = fixture({ ...original, shoulderRatio: 0.96 });
    commit.mockReturnValueOnce(false);
    const notice = vi.fn();
    render(<StudioStageBodyControls h={host} busy={false} onNotice={notice} />);
    fireEvent.click(screen.getByRole("button", { name: "기본 체형" }));
    expect(slider("어깨 너비").value).toBe("100");
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(slider("어깨 너비").value).toBe("96");
    expect(commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "기본 체형" }));
    apply();
    expect(screen.getByRole("alert").textContent).toContain("적용하지 못했어요");
    expect(notice).not.toHaveBeenCalled();
    expect(slider("어깨 너비").value).toBe("100");
    apply();
    const request = { actorId: "actor", actorModelId: "seoyun-file", proportions: null };
    expect(commit.mock.calls).toStrictEqual([[request], [request]]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(notice).toHaveBeenCalledOnce();
  });

  it("같은 배치에서 배역이 교체되거나 실행 취소로 저장값이 바뀌면 이전 입력을 남기지 않는다", () => {
    const a = fixture(), b = fixture({ ...original, headScale: 0.91 }, "dojin");
    const view = render(<StudioStageBodyControls h={a.host} busy={false} />);
    change("머리 크기", 128);
    view.rerender(<StudioStageBodyControls h={b.host} busy={false} />);
    expect(slider("머리 크기").value).toBe("91");
    apply();
    change("팔 길이", 104);
    const undone = fixture({ ...original, headScale: 1.08 }, "dojin");
    view.rerender(<StudioStageBodyControls h={undone.host} busy={false} />);
    expect(slider("머리 크기").value).toBe("108");
    expect(slider("팔 길이").value).toBe("100");
    apply();
    for (const { commit } of [a, b, undone]) expect(commit).not.toHaveBeenCalled();
  });

  it("선택이 바뀐 직후와 촬영 중에는 적용할 수 없으며 잠금·숨김·다중 선택에서는 편집기를 닫는다", () => {
    const { host, commit, actor } = fixture();
    const selectedIdsRef = { current: new Set([actor.id]) };
    const view = render(<StudioStageBodyControls h={{ ...host, selectedIdsRef }} busy={false} />);
    change("팔 길이", 108);
    selectedIdsRef.current = new Set(["other"]);
    apply();
    expect(commit).not.toHaveBeenCalled();
    for (const h of [{ ...host, isCapturing: true }, { ...host, frozenCut: true }, { ...host, physicsInteractionLocked: true }]) {
      view.rerender(<StudioStageBodyControls h={h} busy={false} />);
      expect(slider("팔 길이").matches(":disabled")).toBe(true);
    }
    for (const h of [
      { ...host, selectedCustomModel: { ...actor, locked: true } }, { ...host, effectivelyVisibleLayerIds: new Set<string>() },
      { ...host, selectedIds: new Set([actor.id, "other"]) }, { ...host, failedCloneIds: new Set([actor.id]) },
      { ...host, readyCloneIds: new Set<string>(), failedCloneIds: new Set([actor.id]) },
      { ...host, readyCloneIds: new Set<string>(), selectedCustomModel: { ...actor, locked: true } },
    ]) {
      view.rerender(<StudioStageBodyControls h={h} busy={false} />);
      expect(screen.queryByTestId("stage-body-controls")).toBeNull();
    }
  });

  it("적용 후 배율이 바뀌거나 취소 버튼이 꺼져도 삭제 키는 체형 패널 안에 남긴다", () => {
    const { host, actor } = fixture();
    const view = render(<StudioStageBodyControls h={host} busy={false} />);
    const panel = screen.getByTestId("stage-body-controls");
    for (const action of ["취소", "기본 체형", "체형 적용"]) {
      change("어깨 너비", 109);
      const button = screen.getByRole("button", { name: action });
      button.focus();
      fireEvent.click(button);
      if (action === "체형 적용") {
        const updated = { ...actor, bodyProportions: { ...original, shoulderRatio: 1.09 } };
        const current = { ...host, selectedCustomModel: updated, customModels: [updated] };
        view.rerender(<StudioStageBodyControls h={{ ...current, readyCloneIds: new Set<string>() }} busy />);
        expect(screen.getByRole("status").textContent).toContain("체형");
        expect(screen.queryByRole("slider")).toBeNull();
        expect(document.activeElement).toBe(panel);
        expect(panel.getAttribute("aria-busy")).toBe("true");
        view.rerender(<StudioStageBodyControls h={{ ...current, readyCloneIds: new Set([actor.id]) }} busy={false} />);
        expect(panel.getAttribute("aria-busy")).toBe("false");
        expect(slider("어깨 너비").value).toBe("109");
      }
      expect(document.activeElement).toBe(panel);
      const reserved = vi.fn();
      panel.addEventListener("keydown", event => reserved(isStudioBg3dReservedKeyEvent(event)), { once: true });
      fireEvent.keyDown(panel, { key: "Delete" });
      expect(reserved).toHaveBeenCalledWith(true);
    }
  });

  it("적용할 수 없는 변환은 먼저 이유를 알리고 수평 회전은 허용한다", () => {
    const { host, actor } = fixture();
    const view = render(<StudioStageBodyControls h={host} busy={false} />);
    for (const [patch, message] of [
      [{ parentId: "room" }, "그룹에서"],
      [{ linkedSourceId: "source" }, "원본 인물"],
      [{ rotation: [Math.PI / 36, 0, 0] }, "기울기"],
      [{ rotation: [0, 0, 1] }, "기울기"],
      [{ scale: [1, 1.0000001, 1] }, "배율"],
    ] as const) {
      const selected = { ...actor, ...patch };
      view.rerender(<StudioStageBodyControls h={{ ...host, selectedCustomModel: selected, customModels: [selected] }} busy={false} />);
      expect(screen.queryByRole("slider")).toBeNull();
      expect(view.container.textContent).toContain(message);
    }
    const rotated = { ...actor, rotation: [0, Math.PI / 2, 0] as const };
    view.rerender(<StudioStageBodyControls h={{ ...host, selectedCustomModel: rotated, customModels: [rotated] }} busy={false} />);
    expect(screen.getAllByRole("slider")).toHaveLength(5);
  });

  it("체형 버튼에 초점이 있는 동안에는 장면 삭제 단축키가 실행되지 않는다", () => {
    const { host } = fixture();
    render(<StudioStageBodyControls h={host} busy={false} />);
    const button = preset("standard-webtoon");
    const reserved = vi.fn();
    button.addEventListener("keydown", event => reserved(isStudioBg3dReservedKeyEvent(event)), { once: true });
    button.focus();
    fireEvent.keyDown(button, { key: "Delete" });
    expect(reserved).toHaveBeenCalledWith(true);
  });

  it("한영 레이블과 실제 허용 범위를 제공하고 같은 이름의 외부 인물에는 키 조절 경로만 안내한다", () => {
    useI18n.setState({ lang: "en" });
    const { actor, host, commit, transform } = fixture();
    const view = render(<StudioStageBodyControls h={host} busy={false} />);
    for (const [name, min, max] of [
      ["Head size", "84", "128"], ["Shoulder width", "90", "112"], ["Torso length", "92", "110"],
      ["Arm length", "90", "112"], ["Leg length", "86", "116"],
    ] as const) {
      const input = slider(name);
      expect([input.min, input.max, input.getAttribute("aria-valuetext")]).toEqual([min, max, "100%"]);
    }
    const generic = { ...host, modelLibrary: [{ id: actor.modelId, contentHash: "sha256:" + "b".repeat(64) }] };
    view.rerender(<StudioStageBodyControls h={generic} busy={false} />);
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.getByText(/Height & Place/)).toBeTruthy();
    view.rerender(<StudioStageBodyControls h={{ ...host, commitStageBodyProportions: undefined }} busy={false} />);
    expect(screen.queryByRole("slider")).toBeNull();
    expect(commit).not.toHaveBeenCalled();
    expect(transform).not.toHaveBeenCalled();
  });
});
