// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useMemo, useState } from "react";
import { Group, Mesh } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterHeadMixerPanel } from "../sculpt-workspace/CharacterHeadMixerPanel";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

const rows = vi.hoisted(() => new Map<string, string>());
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { rows.delete(`${namespace}/${key}`); },
  }) }),
}));

function useHeadWorkspace() {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [transparentBackground, setTransparentBackground] = useState(true);
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const vrm = useMemo(() => {
    const scene = new Group();
    scene.name = "head-mix";
    const face = new Mesh();
    face.name = "FaceSkin";
    // 눈 크기는 확대만 가능하고 눈꼬리는 양방향인 외부 모델.
    face.morphTargetDictionary = { eyeSizeBig: 0, eyeTiltUp: 1, eyeTiltDown: 2 };
    face.morphTargetInfluences = [0, 0, 0];
    scene.add(face);
    return { scene };
  }, []);
  const host = vrmPoserHostFixture({
    activeModelId: "head-mix", status: "ready", vrm, customColors, setCustomColors,
    transparentBackground, setTransparentBackground, avatarForgeState, handleAvatarForgeChange,
    wardrobeMetrics: {}, wardrobeState: {},
  });
  const runtime = useCharacterShaperBinding(host, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(host, runtime, { documentAuthority: true });
  return { workbench, binding: workbench.binding, avatarForgeState, runtime };
}

async function openWorkspace() {
  const { result, unmount } = renderHook(useHeadWorkspace);
  const current = () => result.current;
  const settle = async () => {
    await waitFor(() => expect(current().workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(current().workbench.hostRuntime.pending).toBe(false));
  };
  await settle();
  return { current, settle, unmount };
}

afterEach(() => {
  cleanup();
  rows.clear();
});

describe("원고에 두상 혼합 적용", () => {
  it("참고도와 초안은 저장하지 않고 확정한 비율과 이목구비는 한 단계로 복원하고 다시 연다", async () => {
    const { current, unmount, settle } = await openWorkspace();
    const stale = current().binding;
    const face = { headWidth: 1.1, headHeight: 1.04, headDepth: 0.98, cheekVolume: 0.62, chinLength: 1.03 };
    const morphs = { eyeSize: 0.32, eyeTilt: -0.12 };
    act(() => { current().binding.commitFaceParams(face, "비율"); });
    await settle();
    act(() => { current().binding.commitSemanticMorphs(morphs, "눈"); });
    await settle();
    const { authority } = current().workbench.authoring;
    const before = authority.getSnapshot().document;
    const count = current().binding.history.length;
    const inspector = () => <CharacterHeadMixerPanel binding={current().binding} disabled={false} />;
    const panel = render(inspector());
    const choose = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    const apply = screen.getByRole("button", { name: "혼합 적용" });
    expect(screen.getByRole("slider", { name: "눈 크기" }).getAttribute("min")).toBe("0");
    choose(/^오른쪽$/u);
    fireEvent.click(screen.getByRole("switch", { name: /루미스/u }));
    choose(/^액션 샤프/u);
    expect(screen.queryByText("-0.250")).toBeNull();
    choose(/^현대 드라마/u);
    expect(current().binding.history.length).toBe(count);
    expect(authority.getSnapshot().document).toBe(before);
    expect(stale.commitHeadMix?.([{ kind: "forge-face", face: { headWidth: 1 } }], "다른 원고")).toBe(false);
    fireEvent.click(apply);
    await settle();
    const mixed = { face: { ...face, headHeight: 1.006 }, semanticFaceMorphs: { ...morphs, eyeSize: 0.05 } };
    expect(current().avatarForgeState).toMatchObject(mixed);
    expect(current().binding.history.length).toBe(count + 1);
    expect(current().runtime.history.length).toBe(0);
    panel.rerender(inspector());
    choose(/^현대 드라마/u);
    expect(apply.hasAttribute("disabled")).toBe(true);
    act(() => { current().binding.undo(); });
    await settle();
    expect(current().avatarForgeState).toMatchObject({ face, semanticFaceMorphs: morphs });
    act(() => { current().binding.redo(); });
    await settle();
    expect(current().avatarForgeState).toMatchObject(mixed);
    expect(current().binding.history.length).toBe(count + 1);
    await act(async () => { expect(await current().workbench.authoring.saveNow()).toBe(true); });
    panel.unmount();
    unmount();
    const reopened = await openWorkspace();
    expect(reopened.current().avatarForgeState).toMatchObject(mixed);
  });
});
