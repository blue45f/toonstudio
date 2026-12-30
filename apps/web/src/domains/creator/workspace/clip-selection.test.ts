import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../contracts/studio-bg3d-scene-document";
import { runStudioInsertClip } from "../cuttoon-edit/studio-host-content-insert-helpers";
import { inspectStudioClipMembers, planStudioClipSelection } from "./clip-selection";
import { prepareStudioSavedClipElements } from "./clips";
import { translateStudioElement } from "./element-translate";

import type { El } from "../studio-element-model";

const panel: El = { type: "frame", id: "cut", x: 20, y: 10, width: 80, height: 100 };
const pen: El = { type: "draw", id: "ink", points: [32, 23, 80, 54], stroke: "#102345", strokeWidth: 3, frameClipId: "cut" };
const vase: El = { type: "image", id: "vase", x: 45, y: 30, width: 12, height: 48, rotation: 0, src: "data:image/png;base64,AA==" };
const speech: El = {
  type: "bubble", id: "speech", variant: "speech", text: "꽃병", x: 24, y: 12,
  width: 55, height: 28, fill: "#fff", textFill: "#333", rotation: 0,
  tailAnchorId: "vase", extraTailAnchorIds: ["ink", "cut"],
};
const groups = [{ id: "set", name: "소품" }];
const grouped = [{ ...pen, groupId: "set" }, { ...vase, groupId: "set" }];

function insert(els: readonly unknown[], accepts = true, masterEditMode = false) {
  const commit = vi.fn<Parameters<typeof runStudioInsertClip>[0]["commit"]>(() => accepts);
  const setError = vi.fn(), setMenu = vi.fn(), setTool = vi.fn();
  runStudioInsertClip({
    clip: { id: "clip", name: "꽃병과 대사", createdAt: 5, els: prepareStudioSavedClipElements(els) },
    setError, setMenu, setTool, masterEditMode, groups: [], elements: [panel],
    spawnCenter: () => [200, 300], shiftEl: translateStudioElement, commit,
  });
  return { commit, setError, setMenu, setTool, pasted: commit.mock.calls[0]?.[0].slice(1) ?? [] };
}

describe("선택한 그림을 독립 클립으로 재사용", () => {
  it("대표 선택 없이도 선택한 항목만 원래 쌓인 순서로 보관한다", () => {
    const elements = [panel, pen, vase, speech];
    const plan = planStudioClipSelection({ elements, selected: null, marqueeIds: ["speech", "ink", "vase"], groups });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.members.map((item) => item.id)).toEqual(["ink", "vase", "speech"]);
    expect(plan.detached).toBe(true);
    expect(plan.members[0]).not.toHaveProperty("frameClipId");
    expect(plan.members[2]).toMatchObject({ tailAnchorId: "vase", extraTailAnchorIds: ["ink"] });
    expect(pen.frameClipId).toBe("cut");
    expect(speech.extraTailAnchorIds).toEqual(["ink", "cut"]);
    const result = insert(plan.members);
    const [ink, image, bubble] = result.pasted;
    expect(ink).not.toHaveProperty("frameClipId");
    expect(bubble).toMatchObject({ tailAnchorId: image?.id, extraTailAnchorIds: [ink?.id] });
    expect(result.commit).toHaveBeenCalledTimes(1);
    expect(result.setMenu).toHaveBeenCalledWith(null);
  });

  it("그룹 단일 선택은 전체를, 다중 선택은 완전한 그룹만 허용한다", () => {
    const elements = [panel, ...grouped, speech];
    const single = planStudioClipSelection({ elements, selected: pen, marqueeIds: [], groups });
    expect(single).toMatchObject({ ok: true, members: [{ id: "ink" }, { id: "vase" }] });
    const plan = (ids: string[]) => planStudioClipSelection({ elements, selected: pen, marqueeIds: ids, groups });
    expect(plan(["vase", "speech"]).ok).toBe(false);
    expect(plan(["ink", "ink"]).ok).toBe(false);
    expect(plan(["ink", "vase", "missing"]).ok).toBe(false);
    const all = plan(["speech", "cut", "vase", "ink"]);
    if (!all.ok) throw new Error(all.reason);
    expect(all.detached).toBe(false);
    const result = insert(all.members);
    const [frame, line, picture, bubble] = result.pasted;
    expect(frame?.id).not.toBe(panel.id);
    expect(line?.frameClipId).toBe(frame?.id);
    expect(line?.groupId).toBeTruthy();
    expect(line?.groupId).toBe(picture?.groupId);
    expect(line?.groupId).not.toBe("set");
    expect(result.commit.mock.calls[0]?.[1]?.groups).toMatchObject([{ id: line?.groupId }]);
    expect(bubble).toMatchObject({ tailAnchorId: picture?.id, extraTailAnchorIds: [line?.id, frame?.id] });
    expect(insert(all.members, true, true).commit).not.toHaveBeenCalled();
  });

  it("아래 그림이 빠진 클리핑과 잘못된 요소를 다른 레이어에 붙이지 않는다", () => {
    const clipped = { ...vase, clipBelow: true };
    const elements = [panel, pen, clipped];
    expect(planStudioClipSelection({ elements, selected: null, marqueeIds: ["cut", "vase"], groups }).ok).toBe(false);
    expect(inspectStudioClipMembers([pen, clipped])).toMatchObject({ ok: true });
    expect(insert([clipped]).commit).not.toHaveBeenCalled();
    expect(insert([vase, { ...pen, type: "unknown" }]).commit).not.toHaveBeenCalled();
    expect(insert([vase, vase]).commit).not.toHaveBeenCalled();
    expect(inspectStudioClipMembers([{ ...speech, tailAnchorId: undefined, extraTailAnchorIds: [] }]))
      .toMatchObject({ ok: true, detached: false });
  });

  it.each(["work-asset://image/vase", "studio-opfs-cas:paint", "bg3d-lt-artifact:paint", "blob:temporary"])(
    "다른 원고에서 쓸 수 없는 %s 참조가 한 장이라도 있으면 저장과 삽입 모두 보류한다", (src) => {
      const elements = [pen, { ...vase, src }];
      expect(planStudioClipSelection({ elements, selected: null, marqueeIds: ["ink", "vase"], groups }).ok).toBe(false);
      const result = insert(elements);
      expect(result.setError).toHaveBeenCalledTimes(1);
      expect(result.commit).not.toHaveBeenCalled();
      expect(result.setMenu).not.toHaveBeenCalled();
    },
  );

  it("편집 가능한 3D 원본과 라이선스 표시는 유지하고 삽입본에서는 별도 객체로 편집한다", () => {
    const source = { ...vase, bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, bg3dLtLicensedModelHashes: ["b".repeat(64)] };
    const plan = inspectStudioClipMembers([source]);
    if (!plan.ok) throw new Error(plan.reason);
    const clip = plan.members[0];
    const copy = insert(plan.members).pasted[0];
    if (clip?.type !== "image" || copy?.type !== "image") throw new Error("3D 원본이 빠졌어요.");
    expect(copy.bg3dScene).toEqual(clip.bg3dScene);
    expect(copy.bg3dScene).not.toBe(clip.bg3dScene);
    expect(copy.bg3dLtLicensedModelHashes).toEqual(source.bg3dLtLicensedModelHashes);
    expect(copy.bg3dLtLicensedModelHashes).not.toBe(source.bg3dLtLicensedModelHashes);
  });

  it("삽입이 거절되면 메뉴와 현재 도구를 유지하고 재시도할 수 있다", () => {
    const result = insert([panel, pen], false);
    expect(result.commit).toHaveBeenCalledTimes(1);
    expect(result.setError).toHaveBeenCalledTimes(1);
    expect(result.setMenu).not.toHaveBeenCalled();
    expect(result.setTool).not.toHaveBeenCalled();
  });
});
