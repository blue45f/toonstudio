// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "./__fixtures__/vrm-poser-host.test-fixture";
import { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import { createCharacterDocumentV2 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3 } from "../document/character-document-document";
import { startCharacterPrecisionGesture } from "../ui/character-precision-gesture";
import { executeCharacterAuthoringTask } from "./character-authoring-worker-runtime";
import { useCharacterRenderExtras } from "./use-character-render-extras";

import type { CharacterAuthoringWorkerTask } from "./character-authoring-worker-protocol";
import type { CharacterDocumentV3 } from "../document/character-document-document";

const worker = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("./character-authoring-worker-client", () => ({ executeCharacterAuthoringTaskInBrowser: (...args: unknown[]) => worker.execute(...args) }));
afterEach(() => { cleanup(); worker.execute.mockReset(); });

function fixture() {
  const root = new Group();
  const material = new MeshStandardMaterial({ color: "#123456" }); material.name = "skin";
  root.add(new Mesh(new BoxGeometry(), material));
  const h = { vrm: { scene: root }, status: "ready", texturePaintInvalidateRef: { current: vi.fn() }, captureOperationRef: { current: null } };
  const document = migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:extras", model: { assetId: "model:extras", assetVersion: "1", contentSha256: null, mode: "canonical" },
    compatibility: { grade: "canonical", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
    recipe: { version: 2, slots: {}, accessories: [], handPose: {} },
    colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null },
  }));
  return { root, material, h, document };
}

function withStroke(document: CharacterDocumentV3): CharacterDocumentV3 {
  return { ...document, geometryStrokes: { version: 1, strokes: [{
    strokeId: "stroke:free", name: "자유선", visible: true, locked: false, status: "valid",
    style: { color: "#222222", baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0, profile: "ribbon", fill: true, lineOnly: false },
    points: [
      { anchor: { kind: "free", position: [0, 0, 0] }, pressure: 0.5, width: 1, twist: 0 },
      { anchor: { kind: "free", position: [0, 1, 0] }, pressure: 0.5, width: 1, twist: 0 },
    ],
  }] } };
}

describe("useCharacterRenderExtras", () => {
  it("입체선 계산 중 색을 여러 번 바꿔도 계산은 한 번만 하고 마지막 색과 취소를 이미 만든 메시에 반영한다", async () => {
    const f = fixture();
    const pending: (() => void)[] = [];
    worker.execute.mockImplementation((task: CharacterAuthoringWorkerTask) => new Promise((resolve) =>
      pending.push(() => resolve(executeCharacterAuthoringTask(task)))));
    const authority = new CharacterAuthoringAuthority(withStroke(f.document));
    const current = () => authority.getSnapshot().previewDocument ?? authority.getSnapshot().document;
    const hook = renderHook(({ document }) => useCharacterRenderExtras({ h: vrmPoserHostFixture(f.h), document }),
      { initialProps: { document: current() } });
    const edit = startCharacterPrecisionGesture<string>(authority, "shaper.precision/1", "피부색",
      (base, baseColor) => ({ ...base, look: { ...base.look, materialOverrides: [{ materialId: "skin", baseColor }] } }));
    if (!edit) throw new Error("피부색 조절을 시작할 수 없습니다.");
    for (const color of ["#ff0000", "#00ff00", "#0000ff"]) {
      expect(edit.preview(color)).toBe(true);
      hook.rerender({ document: current() });
      expect(hook.result.current.status).toBe("building");
    }
    expect(worker.execute).toHaveBeenCalledTimes(1);
    await act(async () => { pending[0](); });
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    const mesh = f.root.getObjectByName("character-geometry-stroke:stroke:free");
    expect(mesh).toBeInstanceOf(Mesh);
    expect(f.material.color.getHexString()).toBe("0000ff");
    expect(edit.preview("#abc123")).toBe(true);
    hook.rerender({ document: current() });
    expect(f.material.color.getHexString()).toBe("abc123");
    edit.cancel();
    hook.rerender({ document: current() });
    expect(f.material.color.getHexString()).toBe("123456");
    expect(f.root.getObjectByName("character-geometry-stroke:stroke:free")).toBe(mesh);
    expect(worker.execute).toHaveBeenCalledTimes(1);
    hook.rerender({ document: f.document });
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(0));
    expect(f.root.getObjectByName("character-geometry-stroke:stroke:free")).toBeUndefined();
  });

  it("입체선 실패가 색 변경으로 가려지지 않고 재시도할 때만 다시 계산한다", async () => {
    const f = fixture();
    worker.execute.mockRejectedValueOnce(new Error("입체선 실패"))
      .mockImplementation(async (task: CharacterAuthoringWorkerTask) => executeCharacterAuthoringTask(task));
    const document = withStroke(f.document);
    const hook = renderHook(({ document }) => useCharacterRenderExtras({ h: vrmPoserHostFixture(f.h), document }),
      { initialProps: { document } });
    await waitFor(() => expect(hook.result.current.error).toBe("입체선 실패"));
    hook.rerender({ document: { ...document, look: { ...document.look, materialOverrides: [{ materialId: "skin", baseColor: "#654321" }] } } });
    expect(hook.result.current.status).toBe("error");
    expect(worker.execute).toHaveBeenCalledTimes(1);
    act(() => hook.result.current.retry());
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    expect(hook.result.current.strokeCount).toBe(1);
    expect(f.material.color.getHexString()).toBe("654321");
    expect(worker.execute).toHaveBeenCalledTimes(2);
  });

  it("hydrate 전에는 실행하지 않고 활성화 후 preview·cancel을 실제 재질에 반영한다", async () => {
    const f = fixture();
    const changed: CharacterDocumentV3 = { ...f.document, look: { ...f.document.look, materialOverrides: [{ materialId: "skin", baseColor: "#ff0000" }] } };
    const hook = renderHook(({ document, enabled }) => useCharacterRenderExtras({ h: vrmPoserHostFixture(f.h), document, enabled }),
      { initialProps: { document: changed, enabled: false } });
    expect(hook.result.current.status).toBe("idle");
    expect(f.material.color.getHexString()).toBe("123456");
    hook.rerender({ document: changed, enabled: true });
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    expect(f.material.color.getHexString()).toBe("ff0000");
    hook.rerender({ document: f.document, enabled: true });
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    expect(f.material.color.getHexString()).toBe("123456");
    hook.unmount();
    expect(f.root.children).toHaveLength(1);
  });

  it("문서 변경 첫 render에서 building을 반환하며 모델 교체 후 늦은 Worker를 무시한다", async () => {
    const f = fixture();
    const pending: (() => void)[] = [];
    worker.execute.mockImplementation((task: CharacterAuthoringWorkerTask) => new Promise((resolve) => pending.push(() => resolve(executeCharacterAuthoringTask(task)))));
    const strokeDocument = withStroke(f.document);
    const seen: string[] = [];
    const hook = renderHook(({ document, h }) => {
      const state = useCharacterRenderExtras({ h: vrmPoserHostFixture(h), document }); seen.push(state.status); return state;
    }, { initialProps: { document: f.document, h: f.h } });
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    seen.length = 0;
    hook.rerender({ document: strokeDocument, h: f.h });
    expect(seen[0]).toBe("building");
    const nextRoot = new Group();
    hook.rerender({ document: f.document, h: { ...f.h, vrm: { scene: nextRoot } } });
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    await act(async () => { pending[0]?.(); });
    expect(f.root.children).toHaveLength(1);
    expect(nextRoot.children[0]?.children).toHaveLength(0);
    expect(hook.result.current.strokeCount).toBe(0);
    hook.unmount();
    expect(nextRoot.children).toHaveLength(0);
  });
});
