// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { readStagePictureFaces, type StagePictureFace } from "../reverse-kit/stage-picture-faces";
import type { StudioBg3dMorphLayer } from "./studio-bg3d-scene-document";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import { StudioStageFaceControls } from "./StudioStageFaceControls";

vi.mock("../reverse-kit/stage-picture-faces", () => ({ readStagePictureFaces: vi.fn() }));
const read = vi.mocked(readStagePictureFaces);
const { authGeneration } = useApp.getState();
const face: StagePictureFace = { x: 0.2, y: 0.4, values: { mouth: 1, leftEye: 0.52, innerBrow: 0.52 } };
const target = { ...face, x: 0.8, values: { mouth: -0.52 } };
const initial: StudioBg3dMorphLayer = {
  enabled: true, weight: 1, targets: [
    { targetKey: "iris", weightOffset: 0.3 }, { targetKey: "coat", weightOffset: 0.4 },
    { targetKey: "brow", weightOffset: 0.5 }, { targetKey: "smile", weightOffset: 0.6 },
  ],
};
const fields = [
  { key: "smile", name: "mouthSmile" }, { key: "frown", name: "mouthFrown" },
  { key: "left", name: "eyeBlinkLeft" }, { key: "brow", name: "facs:browInnerUp" },
  { key: "iris", name: "eyeLookInLeft" }, { key: "coat", name: "coat" },
];
const actor = { id: "sol", modelId: "model-sol", name: "해솔", morph: initial };
const button = (name: string) => screen.getByRole("button", { name });
afterEach(() => { cleanup(); useApp.setState({ authGeneration }); read.mockReset(); });

async function setup() {
  const change = vi.fn();
  const updatePose = vi.fn();
  const commit = vi.fn<NonNullable<StudioUnifiedStageHostLike["updateCustomModelMorph"]>>(() => true);
  const host: StudioUnifiedStageHostLike = {
    cutDocumentKey: "panel", selectedCustomModel: actor, customModels: [actor], selectedIds: new Set([actor.id]),
    genericModelClassifications: new Map([[actor.modelId, "character"]]), selectedModelMorphTargets: fields,
    updateCustomModelMorph: commit, updateCustomModelPose: updatePose,
  };
  const view = (patch: StudioUnifiedStageHostLike) =>
    <StudioStageFaceControls h={{ ...host, ...patch }} targets={fields} busy={false} onChange={change} />;
  const { rerender } = render(view({}));
  const summary = screen.getByText("그림에서 표정만 가져오기");
  fireEvent.click(summary);
  const input = await screen.findByLabelText("표정 참고 그림", {}, { timeout: 8000 });
  const raw = atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");
  const file = new File([Uint8Array.from(raw, c => c.charCodeAt(0))], "portrait.png", { type: "image/png" });
  fireEvent.change(input, { target: { files: [file] } });
  const consent = await screen.findByRole("checkbox", { name: /직접 권리를 보유/ }, { timeout: 8000 });
  const submit = button("이 기기에서 표정 분석");
  expect(submit.hasAttribute("disabled")).toBe(true);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(consent);
  fireEvent.click(submit);
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  return { commit, updatePose, change, summary, refresh: (patch: StudioUnifiedStageHostLike) => rerender(view(patch)) };
}

it("동일 원화의 두 얼굴을 비교한 뒤 고른 입꼬리만 한 번 기록하고 손·시선과 다른 모프는 보존한다", async () => {
  read.mockResolvedValue([face, target]);
  const { commit, change, updatePose, summary } = await setup();
  expect(screen.queryByRole("button", { name: "이 표정 적용" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /1번.*왼쪽/ }));
  fireEvent.click(button("눈"));
  fireEvent.change(screen.getByRole("slider", { name: "표정 강도" }), { target: { value: "75" } });
  fireEvent.click(screen.getByRole("button", { name: /2번.*오른쪽/ }));
  const strength = screen.getByRole("slider", { name: "표정 강도" });
  expect(strength.getAttribute("aria-valuetext")).toBe("100%");
  fireEvent.change(strength, { target: { value: "50" } });
  expect(commit).not.toHaveBeenCalled();
  fireEvent.click(button("이 표정 적용"));
  expect(commit).toHaveBeenCalledExactlyOnceWith(actor.id, expect.any(Function), "expression");
  const patch = commit.mock.calls[0][1];
  expect(patch(initial)).toEqual({
    ...initial, targets: [...initial.targets.slice(0, 3), { targetKey: "frown", weightOffset: 0.25 }],
  });
  expect(change).toHaveBeenCalledOnce();
  expect(updatePose).not.toHaveBeenCalled();
  expect(summary.closest("details")?.open).toBe(false);
  expect(screen.queryByAltText("표정을 읽을 원본 그림")).toBeNull();
});

it("결과를 닫고 같은 원화에서 범위를 좁혀 재분석해도 이전 얼굴은 적용하지 않는다", async () => {
  read.mockResolvedValueOnce([face]).mockResolvedValueOnce([target]);
  const { commit } = await setup();
  const img = screen.getByAltText("표정을 읽을 원본 그림");
  Object.defineProperties(img, { naturalWidth: { value: 800 }, naturalHeight: { value: 400 } });
  expect(button("이 표정 적용")).toBeTruthy();
  fireEvent.click(button("다른 범위 분석"));
  expect(screen.queryByRole("button", { name: "이 표정 적용" })).toBeNull();
  const area = button("분석 위치 이동");
  fireEvent.keyDown(area, { key: "ArrowRight" });
  fireEvent.change(screen.getByRole("slider", { name: "분석 범위 크기" }), { target: { value: "40" } });
  expect(read).toHaveBeenCalledOnce();
  fireEvent.click(button("이 기기에서 표정 분석"));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  const next = read.mock.calls[1][0];
  expect(next.dataUrl).toBe(read.mock.calls[0][0].dataUrl);
  expect(next.region).toMatchObject({ x: expect.closeTo(0.45), y: expect.closeTo(0.3), width: 0.2, height: 0.4 });
  expect(commit).not.toHaveBeenCalled();
  fireEvent.click(button("다른 범위 분석"));
  fireEvent.click(button("그림 전체 보기"));
  expect(screen.queryByRole("button", { name: "분석 위치 이동" })).toBeNull();
  expect(screen.queryByRole("button", { name: "이 표정 적용" })).toBeNull();
  fireEvent.click(button("그림 닫기"));
  expect(commit).not.toHaveBeenCalled();
});

it("부위를 모두 끄면 적용을 막고, 편집기에서 거절해도 미리보기를 유지한다", async () => {
  read.mockResolvedValue([target]);
  const { commit, change } = await setup();
  fireEvent.click(button("입"));
  expect(button("이 표정 적용").hasAttribute("disabled")).toBe(true);
  fireEvent.click(button("입"));
  commit.mockReturnValue(false);
  fireEvent.click(button("이 표정 적용"));
  expect(commit).toHaveBeenCalledOnce();
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByAltText("표정을 읽을 원본 그림")).toBeTruthy();
  fireEvent.click(button("취소"));
  expect(screen.queryByAltText("표정을 읽을 원본 그림")).toBeNull();
});

it.each(["account", "cut", "actor", "morph", "cancel"])("%s 전환 뒤 늦게 도착한 얼굴을 적용하지 않는다", async reason => {
  const delayed = Promise.withResolvers<StagePictureFace[]>();
  read.mockReturnValue(delayed.promise);
  const { commit, refresh } = await setup();
  const signal = read.mock.calls[0][3];
  if (reason === "account") act(() => { useApp.setState({ authGeneration: authGeneration + 1 }); });
  else if (reason === "cut") refresh({ cutDocumentKey: "another" });
  else if (reason === "morph") refresh({ selectedCustomModel: { ...actor, morph: { ...initial, targets: [] } } });
  else if (reason === "actor") refresh({ selectedCustomModel: { ...actor, id: "someone" } });
  else fireEvent.click(button("분석 취소"));
  expect(signal.aborted).toBe(true);
  await act(async () => { delayed.resolve([face]); await delayed.promise; });
  expect(screen.queryByRole("button", { name: "이 표정 적용" })).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});

it("얼굴 검출 실패를 알리고 다시 시도해도 적용 전에는 표정 변경이 없다", async () => {
  read.mockResolvedValueOnce([]).mockResolvedValueOnce([face]);
  const { commit } = await setup();
  expect((await screen.findByRole("alert")).textContent).toContain("표정을 읽을 수 없어요");
  fireEvent.click(button("이 기기에서 표정 분석"));
  await screen.findByRole("button", { name: "이 표정 적용" });
  expect(commit).not.toHaveBeenCalled();
});

it("그림 속 얼굴 버튼의 방향키는 사용할 수 없는 후보를 건너뛰고 순환한다", async () => {
  read.mockResolvedValue([face, { ...face, values: {} }, target]);
  const { commit } = await setup();
  const first = await screen.findByRole("button", { name: /1번.*왼쪽/ });
  const unavailable = button("2번 · 얼굴 불분명");
  const last = screen.getByRole("button", { name: /3번.*오른쪽/ });
  expect(unavailable.hasAttribute("disabled")).toBe(true);
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowRight" });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: "ArrowRight" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "ArrowLeft" });
  expect(document.activeElement).toBe(last);
  expect(last.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(last);
  expect(last.getAttribute("aria-pressed")).toBe("true");
  expect(commit).not.toHaveBeenCalled();
});
