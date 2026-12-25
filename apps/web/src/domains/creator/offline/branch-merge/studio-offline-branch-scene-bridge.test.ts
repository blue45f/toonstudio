import { describe, expect, it } from "vitest";

import { captureLayerComp } from "../../layer/studio-layer-comps";
import { STUDIO_CRDT_PAGE_PROPERTY_KEYS } from "../../live/studio-crdt-page-payload";

import {
  currentStudioOfflineBranchFingerprint,
  planStudioOfflineSceneTransition,
  projectStudioOfflineBranchOperation,
  revertStudioOfflineBranchOperation,
  type StudioOfflinePreparedMutation,
} from "./studio-offline-branch-scene-bridge";

import type { PageState } from "../../project/page-state";
import type { El } from "../../studio-element-model";
import type { StudioOfflineBranchOperation } from "./studio-offline-branch-contract";

const HASH_A = `sha256:${"a".repeat(64)}`;
const HASH_B = `sha256:${"b".repeat(64)}`;

function page(groupName = "선화"): PageState {
  return {
    id: "page-1",
    elements: [],
    bg: "#ffffff",
    bgGrad: null,
    canvasH: 1_200,
    groups: [{ id: "group-1", name: groupName, hidden: false, locked: false }],
  };
}

function operation(
  mutation: StudioOfflinePreparedMutation,
  id = "operation-1",
): StudioOfflineBranchOperation {
  return {
    version: 1,
    id,
    dedupeKey: mutation.dedupeKey,
    targetType: mutation.targetType,
    action: mutation.action,
    targetId: mutation.targetId,
    pageId: mutation.pageId,
    layerId: mutation.layerId,
    beforeId: mutation.beforeId,
    previousBeforeId: mutation.previousBeforeId,
    expectedFingerprint: mutation.expectedFingerprint,
    resultFingerprint: mutation.resultFingerprint,
    payloadHash: mutation.payload ? HASH_A : null,
    payloadBytes: mutation.payload?.byteLength ?? 0,
    previousPayloadHash: mutation.previousPayload ? HASH_B : null,
    previousPayloadBytes: mutation.previousPayload?.byteLength ?? 0,
    actorId: "user-1",
    createdAt: 1,
  };
}

describe("studio offline branch scene bridge", () => {
  it("오프라인으로 재생할 수 없는 레이어 보기 추가·이름 변경·삭제를 성공으로 돌려주지 않는다", () => {
    const empty = page();
    const captured = { ...empty, layerComps: [captureLayerComp("선화", [], "comp-1", 1)] };
    const renamed = { ...captured, layerComps: [{ ...captured.layerComps[0], name: "선화 검토" }] };
    const deleted = { ...empty, layerComps: [] };
    for (const [previous, next] of [[empty, captured], [captured, renamed], [renamed, deleted]]) {
      expect(planStudioOfflineSceneTransition([previous], [next])).toEqual({
        mutations: [],
        unsupported: ["page-1: 레이어 보기 변경은 온라인 정본 연결이 필요해요."],
      });
    }
    expect(planStudioOfflineSceneTransition([captured], [structuredClone(captured)])).toEqual({
      mutations: [],
      unsupported: [],
    });
  });
  describe("오프라인 변경으로 저장할 수 없는 페이지 설정", () => {
    const refusal = (previous: PageState, next: PageState) => planStudioOfflineSceneTransition([previous], [next]).unsupported;

    it.each([...STUDIO_CRDT_PAGE_PROPERTY_KEYS])("처음 넣거나, 바꾸거나, 지운 %s을(를) 조용히 받지 않는다", (key) => {
      const empty = page(), filled = { ...empty, [key]: ["넣은 값"] } as PageState, changed = { ...empty, [key]: ["바꾼 값"] } as PageState;
      for (const [previous, next] of [[empty, filled], [filled, changed], [filled, empty]] as const) {
        expect(refusal(previous, next)).toEqual([expect.stringContaining("연결")]);
      }
    });

    it("여러 페이지의 설정을 한꺼번에 바꾸면 까닭을 한 번만 알린다", () => {
      const pages = [page(), { ...page(), id: "page-2" }];
      const { mutations, unsupported } = planStudioOfflineSceneTransition(pages, pages.map((one, index) => ({ ...one, name: `${index + 1}쪽` })));
      expect([mutations, unsupported]).toEqual([[], [expect.stringMatching(/페이지 설정.*바꿀 수 없어요/u)]]);
    });

    it("설정이 그대로면 요소 편집을 막지 않고, 함께 편집하지 않는 칸은 묻지 않는다", () => {
      const filled = { ...page(), note: "메모", grade: { brightness: 1.2, contrast: 1, saturation: 1, hue: 0, sepia: 0, grayscale: 0, vignette: 0 } } satisfies PageState;
      const caption: El = { id: "caption", type: "text", text: "대사", x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0 };
      expect(refusal(filled, { ...structuredClone(filled), elements: [caption], animTimeline: { fps: 12, tracks: [] } as never })).toEqual([]);
      expect(refusal({ ...filled, layerComps: undefined }, { ...filled, layerComps: [] })).toEqual([]);
    });
  });
  it("projects and reverses an update using its previous CAS payload", () => {
    const previous = [page("선화")];
    const next = [page("채색")];
    const plan = planStudioOfflineSceneTransition(previous, next);
    expect(plan.unsupported).toEqual([]);
    expect(plan.mutations).toHaveLength(1);

    const mutation = plan.mutations[0]!;
    const candidate = operation(mutation);
    expect(currentStudioOfflineBranchFingerprint(previous, candidate)).toBe(
      candidate.expectedFingerprint,
    );

    const projected = projectStudioOfflineBranchOperation(
      previous,
      candidate,
      mutation.payload,
    );
    expect(projected[0]?.groups?.[0]?.name).toBe("채색");
    expect(currentStudioOfflineBranchFingerprint(projected, candidate)).toBe(
      candidate.resultFingerprint,
    );

    const restored = revertStudioOfflineBranchOperation(
      projected,
      candidate,
      mutation.previousPayload,
    );
    expect(restored).toEqual(previous);
  });

  it("reverses an offline deletion after an application restart", () => {
    const previous = [page("선화")];
    const next = [{ ...page("선화"), groups: [] }];
    const mutation = planStudioOfflineSceneTransition(previous, next).mutations[0]!;
    const candidate = operation(mutation);
    const projected = projectStudioOfflineBranchOperation(previous, candidate, null);
    expect(projected[0]?.groups).toEqual([]);
    expect(revertStudioOfflineBranchOperation(
      projected,
      candidate,
      mutation.previousPayload,
    )).toEqual(previous);
  });

  it("reverses a newly-created offline group by removing it", () => {
    const previous = [{ ...page(), groups: [] }];
    const next = [page("신규")];
    const mutation = planStudioOfflineSceneTransition(previous, next).mutations[0]!;
    const candidate = operation(mutation);
    expect(candidate.expectedFingerprint).toBeNull();
    const projected = projectStudioOfflineBranchOperation(previous, candidate, mutation.payload);
    expect(projected[0]?.groups?.[0]?.name).toBe("신규");
    expect(revertStudioOfflineBranchOperation(projected, candidate, null)).toEqual(previous);
  });

  describe("보낼 수 없는 것이 든 원고", () => {
    const stuck: El = { id: "stuck", type: "draw", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 3, brushDynamics: { minimumDiameterRatio: 9 } as never };
    const caption: El = { id: "caption", type: "text", text: "대사", x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0 };
    const base = { ...page(), elements: [stuck, caption] };
    const targets = (previous: PageState, next: PageState) => {
      const plan = planStudioOfflineSceneTransition([previous], [next]);
      return { sent: plan.mutations.map(({ action, targetId }) => `${action} ${targetId}`), refused: plan.unsupported.map((reason) => reason.split(":")[0]) };
    };

    it("건드리지 않은 요소는 다른 요소를 고치거나 더하는 편집을 막지 않는다", () => {
      expect(targets(base, { ...base, elements: [stuck, { ...caption, x: 5 }] })).toEqual({ sent: ["upsert caption"], refused: [] });
      expect(targets(base, { ...base, elements: [structuredClone(stuck), caption, { ...caption, id: "added" }] })).toEqual({ sent: ["upsert added"], refused: [] });
    });

    it("다른 페이지에 있으면 손상된 참조도 막지 않는다", () => {
      const damaged = { ...page(), id: "page-2", elements: [{ id: "art", type: "image", src: "data:,", x: 0, y: 0, width: 9, height: 9, rotation: 0, frameClipId: "bad\nclip" } satisfies El] };
      const plan = planStudioOfflineSceneTransition([{ ...page(), elements: [caption] }, damaged], [{ ...page(), elements: [{ ...caption, x: 5 }] }, damaged]);
      expect([plan.unsupported, plan.mutations.map(({ targetId }) => targetId)]).toEqual([[], ["caption"]]);
    });

    it("그 요소를 고치거나 옮기거나 지우면 까닭을 알린다", () => {
      for (const elements of [[{ ...stuck, opacity: 0.5 }, caption], [caption, stuck], [caption]]) expect(targets(base, { ...base, elements }).refused).toContain("stuck");
    });

    it("이름을 보낼 수 없는 폴더도 건드리지 않으면 막지 않고, 접기만 한 것은 보내지 않는다", () => {
      const folder = { id: "folder", name: "폴더\u0007" }, saved = { ...base, elements: [caption], groups: [folder] };
      expect(targets(saved, { ...saved, elements: [{ ...caption, x: 5 }] })).toEqual({ sent: ["upsert caption"], refused: [] });
      expect(targets(saved, { ...saved, groups: [{ ...folder, collapsed: true }] })).toEqual({ sent: [], refused: [] });
      expect(targets(saved, { ...saved, groups: [{ ...folder, hidden: true }] })).toEqual({ sent: [], refused: ["folder"] });
      expect(targets(saved, { ...saved, groups: [] })).toEqual({ sent: [], refused: ["folder"] });
    });
  });
});
