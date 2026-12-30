// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MToonMaterial, VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { decode } from "image-js";
import { useState } from "react";
import { DataTexture, Group, Material, Mesh, MeshStandardMaterial, SRGBColorSpace, Texture } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterShaperSessionSettingsProvider } from "../sculpt-workspace/CharacterSculptSessionSettingsProvider";
import { CharacterShaperHairInspector } from "../sculpt-workspace/CharacterSculptHairInspector";
import { createDefaultDuoSceneState } from "../sculpt-workspace/character-sculpt-duo-scene";
import { listCharacterSlotEntries } from "../sculpt-workspace/character-sculpt-catalog";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { StudioVrmAvatarForgePanel } from "../../vrm/StudioVrmAvatarForgePanel";
import { buildAvatarForgeHairParts, createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { applyVrmCustomColors, type PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";
import type { PropInstance } from "../../vrm/studio-vrm-props";
import { useI18n } from "@/shared/lib/i18n";

const rows = vi.hoisted(() => new Map<string, string>());
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (scope: string) => ({
    get: async (key: string) => rows.get(scope + key) ?? null,
    set: async (key: string, value: string) => { rows.set(scope + key, value); },
    delete: async (key: string) => { rows.delete(scope + key); },
  }) }),
}));

function deferThumbnails() {
  // 시점 선택을 지원하되 화면 밖의 카드는 WebGL 렌더를 요청하지 않도록 둔다.
  vi.stubGlobal("WebGL2RenderingContext", class {});
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
}
beforeEach(() => { rows.clear(); deferThumbnails(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const keep = () => screen.getByRole("switch", { name: "내 색 유지" });
const angle = (name: string) => within(screen.getByRole("group", { name: "헤어 카드 시점" })).getByRole("button", { name });

it("설정을 원고에 쓰지 않고 같은 작업실에서만 유지하며 다른 모델을 거치거나 재입장하면 초기화한다", () => {
  const base = createAvatarForgeState();
  const vrm = { scene: new Group() };
  function Workspace({ model, show }: { model: string; show: boolean }) {
    const h = vrmPoserHostFixture({ activeModelId: model, status: "ready", vrm, customColors: { hair: "#772233" },
      avatarForgeState: base });
    const binding = useCharacterShaperBinding(h, { runtimeOnly: true });
    return <CharacterShaperSessionSettingsProvider modelId={binding.profile.modelId}>
      {show && <CharacterShaperHairInspector h={h} binding={binding} locked={false} />}
    </CharacterShaperSessionSettingsProvider>;
  }
  const panel = render(<Workspace model="seo" show />);
  fireEvent.click(keep());
  fireEvent.click(angle("옆면"));
  panel.rerender(<Workspace model="seo" show={false} />);
  panel.rerender(<Workspace model="seo" show />);
  expect(keep().getAttribute("aria-checked")).toBe("true");
  expect(angle("옆면").getAttribute("aria-pressed")).toBe("true");
  panel.rerender(<Workspace model="seo" show={false} />);
  vi.stubGlobal("IntersectionObserver", undefined);
  vi.stubGlobal("WebGL2RenderingContext", undefined);
  panel.rerender(<Workspace model="seo" show />);
  expect(screen.getByText(/3D 미리보기를 사용할 수 없어/)).toBeTruthy();
  expect(screen.queryByRole("group", { name: "헤어 카드 시점" })).toBeNull();
  expect(keep().getAttribute("aria-checked")).toBe("true");
  panel.rerender(<Workspace model="seo" show={false} />);
  deferThumbnails();
  panel.rerender(<Workspace model="seo" show />);
  expect(angle("옆면").getAttribute("aria-pressed")).toBe("true");
  panel.rerender(<Workspace model="ji" show={false} />);
  panel.rerender(<Workspace model="seo" show />);
  expect(keep().getAttribute("aria-checked")).toBe("false");
  expect(angle("정면").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(keep());
  fireEvent.click(angle("뒷면"));
  panel.rerender(<Workspace model="ji" show />);
  expect(keep().getAttribute("aria-checked")).toBe("false");
  expect(angle("정면").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(keep());
  panel.unmount();
  render(<Workspace model="ji" show />);
  expect(keep().getAttribute("aria-checked")).toBe("false");
  expect(rows.size).toBe(0);
});

it.each([false, true])("원본과 민머리에서는 커트가 필요한 조절만 감춘다 (원본 숨김 %s)", replaceOriginal => {
  const forge = createAvatarForgeState();
  const h = vrmPoserHostFixture({
    activeModelId: "seo", status: "ready", vrm: { scene: new Group() }, detectedOriginalHairCount: 1,
    avatarForgeState: { ...forge, hair: { ...forge.hair, replaceOriginal } },
  });
  const { result } = renderHook(() => useCharacterShaperBinding(h, { runtimeOnly: true }));
  const { container } = render(<CharacterShaperHairInspector h={h} binding={result.current} locked={false} />);
  const sections = Array.from(container.querySelectorAll("summary"), summary => summary.textContent);
  expect(sections[0]).toBe("앞·옆·뒷머리 조합");
  expect(sections).toEqual(expect.arrayContaining(["추천 헤어 조합", "머리 장식", "머리카락 움직임"]));
  for (const title of ["앞머리 모양과 길이", "하이라이트·브릿지", "길이·볼륨·컬"]) {
    expect(sections).not.toContain(title);
  }
  expect(screen.queryByRole("button", { name: "앞머리만" })).toBeNull();
  expect(screen.queryByRole("button", { name: "앞머리 올리기" })).toBeNull();
  const toggle = screen.getByRole("switch", { name: /원본 헤어 감추기/u });
  expect(toggle.hasAttribute("disabled")).toBe(false);
  expect(toggle.getAttribute("aria-checked")).toBe(String(replaceOriginal));
  fireEvent.click(screen.getByText("앞·옆·뒷머리 조합", { selector: "summary" }));
  expect(screen.queryByRole("button", { name: /다듬기$/u })).toBeNull();
  expect(screen.queryByRole("slider", { name: /머리 (길이|가닥 폭)$/u })).toBeNull();
  fireEvent.click(screen.getByText("헤어 팔레트", { selector: "summary" }));
  expect(screen.getByRole("button", { name: "로즈 핑크" }).hasAttribute("disabled")).toBe(false);
  expect(screen.queryByRole("slider", { name: "끝 색 시작 위치" })).toBeNull();
  expect(screen.queryByRole("slider", { name: "경계 부드러움" })).toBeNull();
});

it("앞·옆 가닥이 없는 커트에는 뒷머리 조절만 보이고 영어 화면에서도 편집 잠금을 지킨다", () => {
  const forge = createAvatarForgeState();
  const h = vrmPoserHostFixture({
    activeModelId: "seo", status: "ready", vrm: { scene: new Group() },
    avatarForgeState: { ...forge, hair: {
      ...forge.hair, style: "bob", replaceOriginal: true, frontPart: "front-slick-back",
      sidePart: "side-none", backPart: "back-bob", backLength: 108,
    } },
  });
  const { result } = renderHook(() => useCharacterShaperBinding(h, { runtimeOnly: true }));
  render(<CharacterShaperHairInspector h={h} binding={result.current} locked />);
  fireEvent.click(screen.getByText("앞·옆·뒷머리 조합", { selector: "summary" }));
  const parts = within(screen.getByTestId("shaper-hair-three-part-strip"));
  expect(parts.getAllByRole("combobox")).toHaveLength(3);
  expect(parts.getAllByRole("button")).toHaveLength(1);
  expect(parts.getByRole("button", { name: "뒷머리 다듬기" }).getAttribute("aria-pressed")).toBe("true");
  const lang = useI18n.getState().lang;
  try {
    act(() => useI18n.setState({ lang: "en" }));
    const length = screen.getByRole("slider", { name: "Back hair length" });
    const width = screen.getByRole("slider", { name: "Back strand width" });
    expect(length.getAttribute("aria-valuetext")).toBe("108%");
    expect(width.getAttribute("aria-valuetext")).toBe("100%");
    expect([length, width, screen.getByRole("button", { name: "Reset back hair to 100%" })]
      .every(control => control.hasAttribute("disabled"))).toBe(true);
  } finally {
    act(() => useI18n.setState({ lang }));
  }
});

it("선택한 옆머리를 없애면 앞머리로 넘어가고 올백에서는 앞머리 형태만 바꿀 수 있다", () => {
  const state = createAvatarForgeState();
  const host = vrmPoserHostFixture({
    activeModelId: "seo", status: "ready", vrm: { scene: new Group() },
    avatarForgeState: { ...state, hair: { ...state.hair, style: "bob", bangStyle: "full", replaceOriginal: true } },
  });
  const { result } = renderHook(() => useCharacterShaperBinding(host, { runtimeOnly: true }));
  const renderCut = (hair: Partial<typeof state.hair>, compareActive = false, previewEntryId: string | null = null) => {
    const avatarForgeState = { ...host.avatarForgeState, hair: { ...host.avatarForgeState.hair, ...hair } };
    return <CharacterShaperHairInspector h={{ ...host, avatarForgeState }}
      binding={{ ...result.current, compareActive, previewEntryId }} locked={false} />;
  };
  const panel = render(renderCut({}));
  fireEvent.click(screen.getByText("앞·옆·뒷머리 조합", { selector: "summary" }));
  fireEvent.click(screen.getByText("앞머리 모양과 길이", { selector: "summary" }));
  fireEvent.click(screen.getByRole("button", { name: "옆머리 다듬기" }));
  expect(screen.getByRole("slider", { name: "옆머리 길이" })).toBeTruthy();
  panel.rerender(renderCut({ sidePart: "side-none" }));
  expect(screen.getByRole("button", { name: "앞머리 다듬기" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("slider", { name: "앞머리" })).toBeTruthy();
  const shapes = () => within(screen.getByRole("group", { name: "앞머리 형태" })).getAllByRole("button");
  for (const cut of [{ frontPart: "front-slick-back" }, { bangStyle: "none" }] as const) {
    panel.rerender(renderCut(cut));
    expect(screen.queryByRole("slider", { name: "앞머리" })).toBeNull();
    expect(shapes().every(button => !button.hasAttribute("disabled"))).toBe(true);
  }
  for (const binding of [renderCut({}, true), renderCut({}, false, "hair:bob")]) {
    panel.rerender(binding);
    expect(shapes().every(button => button.hasAttribute("disabled"))).toBe(true);
    expect(screen.getByRole("slider", { name: "앞머리" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("slider", { name: "옆머리 길이" }).hasAttribute("disabled")).toBe(true);
  }
});

it("같은 모델이라도 문서와 배역을 바꾸면 임시 기준을 지우고 잠금·한계값에서 편집을 막는다", () => {
  const forge = createAvatarForgeState();
  const host = vrmPoserHostFixture({
    activeModelId: "seo", status: "ready", vrm: { scene: new Group() },
    avatarForgeState: { ...forge, hair: { ...forge.hair, style: "bob", replaceOriginal: true } },
  });
  const { result } = renderHook(() => useCharacterShaperBinding(host, { runtimeOnly: true }));
  const commitHairParams = vi.fn();
  const doc = {};
  const cast = {};
  const inspector = (fringe: number, owner: object, role: object, readOnly = false) => (
    <CharacterShaperHairInspector locked={false} h={{
      ...host, vrmCreativeReadOnly: readOnly,
      avatarForgeState: { ...forge, hair: { ...host.avatarForgeState.hair, fringe } },
      castSetup: { owner: role, state: createDefaultDuoSceneState("seo"), update: vi.fn() },
    }} binding={{ ...result.current, commitHairParams, precisionEditor: { owner, canContinue: true, start: () => null } }} />
  );
  const panel = render(inspector(0.7, doc, cast));
  const button = (name: string) => screen.getByRole("button", { name });
  const compare = () => fireEvent.click(screen.getByText("조절 전과 비교", { selector: "summary" }));
  fireEvent.click(button("앞머리만"));
  compare();
  panel.rerender(inspector(0.2, doc, cast));
  expect(button("앞머리 올리기").hasAttribute("disabled")).toBe(true);
  expect(button("기준 앞머리 적용").hasAttribute("disabled")).toBe(false);
  fireEvent.click(button("현재 커트를 기준으로"));
  expect(button("기준 앞머리 적용").hasAttribute("disabled")).toBe(true);
  panel.rerender(inspector(1.35, doc, cast));
  expect(button("앞머리 내리기").hasAttribute("disabled")).toBe(true);
  expect(button("기준 앞머리 적용").hasAttribute("disabled")).toBe(false);
  const otherRole = {};
  panel.rerender(inspector(0.84, doc, otherRole));
  expect(button("전체 커트").getAttribute("aria-pressed")).toBe("true");
  compare();
  expect(button("기준 커트 적용").hasAttribute("disabled")).toBe(true);
  fireEvent.click(button("앞머리만"));
  const other = {};
  panel.rerender(inspector(0.57, other, otherRole));
  compare();
  expect(button("기준 커트 적용").hasAttribute("disabled")).toBe(true);
  const lang = useI18n.getState().lang;
  try {
    act(() => useI18n.setState({ lang: "en" }));
    panel.rerender(inspector(0.79, other, otherRole, true));
    for (const label of ["Bangs only", "Raise bangs", "Lower bangs", "Use reference cut", "Set current cut as reference"]) {
      expect(button(label).hasAttribute("disabled")).toBe(true);
      fireEvent.click(button(label));
    }
  } finally {
    act(() => useI18n.setState({ lang }));
  }
  expect(commitHairParams).not.toHaveBeenCalled();
  expect(rows.size).toBe(0);
});

async function loadHairModel() {
  const data = Uint8Array.from(readFileSync(join(process.cwd(), "apps/web/public/vrm/toonstudio-hero-v1/romance-female.vrm")));
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  loader.register(parser => ({
    name: "hair-palette-textures",
    loadTexture: async index => {
      const source = parser.json.images[parser.json.textures[index].source];
      if (source.name !== "tex_hair_romance-female") return new Texture();
      const bytes: ArrayBuffer = await parser.getDependency("bufferView", source.bufferView);
      const image = decode(new Uint8Array(bytes)).convertColor("RGBA").getRawImage();
      const texture = new DataTexture(Uint8Array.from(image.data), image.width, image.height);
      texture.colorSpace = SRGBColorSpace;
      return texture;
    },
  }));
  const gltf = await loader.parseAsync(data.buffer, "");
  const vrm: unknown = gltf.userData.vrm;
  if (!(vrm instanceof VRM) || !vrm.springBoneManager) throw new Error("서연 모델의 헤어 관절이 없습니다.");
  const materials: Material[] = [];
  vrm.scene.traverse(node => {
    if (node instanceof Mesh) materials.push(...(Array.isArray(node.material) ? node.material : [node.material]));
  });
  const material = materials.find(item => item.name === "ts_vrm_hair_romance-female");
  if (!(material instanceof MToonMaterial || material instanceof MeshStandardMaterial)) throw new Error("머리 재질이 없습니다.");
  return { vrm, material };
}

function useWorkbench(vrm: VRM, legacyEditing: boolean) {
  const [customBones, setCustomBones] = useState<PoseBoneMap>({});
  const [customYOffset, setCustomYOffset] = useState(0);
  const [bodyRotation, setBodyRotation] = useState(0);
  const [poseTranslations, setPoseTranslations] = useState(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [vrmPropItems, setVrmPropItems] = useState<PropInstance[]>([]);
  const [selectedVrmPropUid, setSelectedVrmPropUid] = useState<string | null>(null);
  const h = vrmPoserHostFixture({
    activeModelId: "romance-female", status: "ready", vrm, detectedOriginalHairCount: 1,
    customBones, setCustomBones, customYOffset, setCustomYOffset, bodyRotation, setBodyRotation, poseTranslations, setPoseTranslations,
    avatarForgeState, handleAvatarForgeChange, customColors, setCustomColors, transparentBackground: true,
    vrmPropItems, setVrmPropItems, selectedVrmPropUid, setSelectedVrmPropUid, addVrmProp: vi.fn(),
    removeVrmProp: (uid: string) => setVrmPropItems(items => items.filter(item => item.uid !== uid)),
  });
  const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true, legacyEditing });
  return { h, workbench, binding: workbench.binding };
}

function renderHairEditor(vrm: VRM) {
  const hook = renderHook((advanced: boolean) => useWorkbench(vrm, advanced), { initialProps: false });
  const current = () => hook.result.current;
  const settle = async () => {
    await waitFor(() => expect(current().workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(current().binding.busyReason).toBeNull());
    await waitFor(() => expect(current().workbench.hostRuntime.pending).toBe(false));
    expect(current().workbench.hostRuntime.error).toBeNull();
  };
  const inspector = (show: boolean) =>
    <CharacterShaperSessionSettingsProvider modelId={current().binding.profile.modelId}>
      {show && <CharacterShaperHairInspector h={current().h} binding={current().binding} locked={current().binding.busyReason !== null} />}
    </CharacterShaperSessionSettingsProvider>;
  return { hook, current, settle, inspector };
}

it("독립 작업실의 헤어 프리셋에도 원본과 함께 표시한 커트와 염색을 저장한다", async () => {
  const forge = createAvatarForgeState();
  const h = vrmPoserHostFixture({
    activeModelId: "overlay-preset", status: "ready", vrm: { scene: new Group() }, detectedOriginalHairCount: 1,
    avatarForgeState: { ...forge, hair: { ...forge.hair, style: "bob", replaceOriginal: false, frontTint: "#554433" } },
  });
  const { result } = renderHook(() => useCharacterPlatformWorkbench(h, useCharacterShaperBinding(h)));
  await waitFor(() => expect(result.current.authoring.hydrated).toBe(true));
  expect(result.current.binding.recipe.slots.hair).toBeNull();
  const name = "원본 위에 단발";
  await act(async () => { expect(await result.current.saveSlotPreset("hair", name)).toBe(true); });
  const preset = result.current.presets.find(item => item.name === name);
  expect(preset?.payload.selections).toMatchObject([{
    entryId: "hair:bob", overrides: { "hair.replaceOriginal": false, "hair.frontTint": "#554433" },
  }]);
});

it("고급 편집에서 원본과 함께 표시한 단발을 기본 편집에서 되돌리고 다시 적용한 뒤 원고를 다시 연다", async () => {
  const { vrm } = await loadHairModel();
  let editor = renderHairEditor(vrm);
  try {
    const { hook, current, settle } = editor;
    await settle();
    const cut = {
      style: "bob", replaceOriginal: true, baseColor: "#4a302b", tipColor: "#fbcfe8",
      frontPart: "front-see-through", sidePart: "side-wave", backPart: "back-bob",
      frontStrandWidth: 94, sideLength: 112, sideTint: "#9d174d", motionDrag: 0.6,
    } as const;
    act(() => current().binding.commitHairParams(cut, "시스루 단발"));
    await settle();
    hook.rerender(true);
    await settle();
    const before = current().h.avatarForgeState.hair;
    expect(before).toMatchObject(cut);
    const history = current().binding.history.length;
    const advanced = render(<StudioVrmAvatarForgePanel state={current().h.avatarForgeState}
      detectedOriginalHairCount={1} onChange={current().h.handleAvatarForgeChange} />);
    fireEvent.click(screen.getByRole("tab", { name: "헤어" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /선택한 헤어로 원본 교체/u }));
    await settle();
    advanced.unmount();
    const overlay = { ...before, replaceOriginal: false };
    expect(current().workbench.documentV3.recipe.slots.hair).toMatchObject({
      entryId: "hair:bob", overrides: { "hair.replaceOriginal": false, "hair.sideTint": cut.sideTint },
    });
    expect(current().binding.history.length).toBe(history + 1);
    await act(async () => { expect(await current().workbench.authoring.saveNow()).toBe(true); });
    hook.rerender(false);
    await settle();
    expect(current().binding.recipe.slots.hair).toBeNull();
    expect(current().h.avatarForgeState.hair).toEqual(overlay);
    act(() => current().binding.undo());
    await settle();
    expect(current().h.avatarForgeState.hair).toEqual(before);
    act(() => current().binding.redo());
    await settle();
    expect(current().h.avatarForgeState.hair).toEqual(overlay);
    await act(async () => { expect(await current().workbench.authoring.saveNow()).toBe(true); });
    hook.unmount();

    editor = renderHairEditor(vrm);
    await editor.settle();
    expect(editor.current().h.avatarForgeState.hair).toEqual(overlay);
    expect(editor.current().binding.history.length).toBe(0);
    expect(buildAvatarForgeHairParts(editor.current().h.avatarForgeState)).toContainEqual(
      expect.objectContaining({ role: "side", baseColor: cut.sideTint }));
    render(editor.inspector(true));
    expect(screen.getByRole("switch", { name: /원본 헤어 감추기/u }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByText("헤어 팔레트", { selector: "summary" }));
    expect(screen.getByRole("slider", { name: "끝 색 시작 위치" })).toBeTruthy();
  } finally {
    editor.hook.unmount();
    VRMUtils.deepDispose(vrm.scene);
  }
});

it("직접 바꾼 부위의 길이와 가닥 폭만 조절하고 드래그와 부위 초기화를 한 번씩 되돌린다", async () => {
  const { vrm } = await loadHairModel();
  const { hook, current, settle, inspector } = renderHairEditor(vrm);
  const hair = () => current().h.avatarForgeState.hair;
  const history = () => current().binding.history.length;
  try {
    await settle();
    act(() => current().binding.commitHairParams({
      style: "bob", replaceOriginal: true, frontPart: "front-see-through", backPart: "back-bob",
      frontStrandWidth: 94, backLength: 108, fringe: 0.63, sideTint: "#9d174d",
    }, "시스루 단발"));
    await settle();
    const panel = render(inspector(true));
    const refresh = async () => {
      await settle();
      panel.rerender(inspector(true));
    };
    fireEvent.click(screen.getByText("앞·옆·뒷머리 조합", { selector: "summary" }));
    expect(screen.getByRole("slider", { name: "앞머리 가닥 폭" }).getAttribute("aria-valuetext")).toBe("94%");
    expect(screen.queryByRole("slider", { name: "앞머리 길이" })).toBeNull();
    const side = screen.getByRole("combobox", { name: "3분할 옆머리 파츠" });
    fireEvent.change(side, { target: { value: "side-wave" } });
    await refresh();
    expect(screen.getByRole("button", { name: "옆머리 다듬기" }).getAttribute("aria-pressed")).toBe("true");
    const original = hair();
    const count = history();
    const length = screen.getByRole("slider", { name: "옆머리 길이" });
    expect([length.getAttribute("min"), length.getAttribute("max")]).toEqual(["80", "120"]);
    fireEvent.change(length, { target: { value: "105" } });
    await waitFor(() => expect(hair().sideLength).toBe(105));
    await refresh();
    expect(history()).toBe(count);
    expect(screen.getByRole("slider", { name: "옆머리 가닥 폭" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(length, { target: { value: "112" } });
    fireEvent.pointerUp(length);
    await refresh();
    expect(history()).toBe(count + 1);
    expect(hair()).toEqual({ ...original, sideLength: 112 });
    act(() => current().binding.undo());
    await refresh();
    expect(hair()).toEqual(original);
    act(() => current().binding.redo());
    await refresh();
    const input = screen.getByRole("textbox", { name: "옆머리 가닥 폭 값 입력" });
    fireEvent.change(input, { target: { value: "84.7" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await refresh();
    const adjusted = { ...original, sideLength: 112, sideStrandWidth: 85 };
    expect(hair()).toEqual(adjusted);
    fireEvent.click(screen.getByRole("button", { name: "뒷머리 다듬기" }));
    expect(screen.getByRole("slider", { name: "뒷머리 길이" }).getAttribute("aria-valuetext")).toBe("108%");
    fireEvent.click(screen.getByRole("button", { name: "옆머리 다듬기" }));
    expect(history()).toBe(count + 2);
    fireEvent.click(screen.getByRole("button", { name: "옆머리 치수를 100%로" }));
    await refresh();
    expect(history()).toBe(count + 3);
    expect(hair()).toEqual(original);
    act(() => current().binding.undo());
    await refresh();
    expect(hair()).toEqual(adjusted);
    act(() => current().binding.redo());
    await refresh();
    expect(hair()).toEqual(original);
  } finally {
    hook.unmount();
    VRMUtils.deepDispose(vrm.scene);
  }
});

it("추천 앞머리와 눈 가림 조절을 한 번씩 기록하고 조절 전 치수와 커트를 따로 복원한다", async () => {
  const { vrm } = await loadHairModel();
  const { hook, current, settle, inspector } = renderHairEditor(vrm);
  try {
    await settle();
    act(() => current().binding.commitHairParams({
      style: "bob", replaceOriginal: true, frontPart: "front-curtain", fringe: 0.76, frontStrandWidth: 88,
      sidePart: "side-wave", sideLength: 112, backPart: "back-bob", backStrandWidth: 92,
      baseColor: "#832334", tipColor: "#ee7788", frontTint: "#764335", sideTint: "#553377",
    }, "커튼 단발"));
    await settle();
    const pin = listCharacterSlotEntries("accessory").find(item => item.apply.kind === "prop" && item.apply.propId === "petalHairClip");
    if (!pin) throw new Error("동백 머리핀이 없습니다.");
    act(() => { expect(current().binding.commit(pin).ok).toBe(true); });
    await settle();
    const hair = () => current().h.avatarForgeState.hair;
    const original = hair();
    const history = () => current().binding.history.length;
    const start = history();
    const panel = render(inspector(true));
    const refresh = async () => { await settle(); panel.rerender(inspector(true)); };
    const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(angle("뒷면"));
    click("앞머리만");
    expect(angle("정면").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(angle("옆면"));
    fireEvent.click(screen.getByText("조절 전과 비교", { selector: "summary" }));
    expect(history()).toBe(start);
    click("시스루 뱅");
    await refresh();
    const selected = { ...original, frontPart: "front-see-through", fringe: 0.62 };
    expect(hair()).toEqual(selected);
    expect(history()).toBe(start + 1);
    click("시스루 뱅");
    click("앞머리 올리기");
    await refresh();
    expect(hair()).toEqual({ ...selected, fringe: 0.57 });
    expect(history()).toBe(start + 2);
    fireEvent.click(screen.getByText("앞·옆·뒷머리 조합", { selector: "summary" }));
    click("앞머리 치수 되돌리기");
    await refresh();
    expect(hair()).toEqual({ ...selected, fringe: original.fringe });
    expect(history()).toBe(start + 3);
    click("기준 앞머리 적용");
    await refresh();
    expect(hair()).toEqual(original);
    expect(history()).toBe(start + 4);
    act(() => current().binding.undo());
    await refresh();
    expect(hair()).toEqual({ ...selected, fringe: original.fringe });
    fireEvent.change(screen.getByRole("combobox", { name: "3분할 앞머리 파츠" }), { target: { value: "front-m-bang" } });
    await refresh();
    expect(hair()).toEqual({ ...original, frontPart: "front-m-bang" });
    fireEvent.click(screen.getByText("앞머리 모양과 길이", { selector: "summary" }));
    click("가르마");
    await refresh();
    expect(hair().frontStrandWidth).toBe(original.frontStrandWidth);
    expect(current().h.vrmPropItems.some(item => item.propId === "petalHairClip")).toBe(true);
  } finally {
    hook.unmount();
    VRMUtils.deepDispose(vrm.scene);
  }
});

it("서연 원본을 염색한 뒤 머리핀을 달아도 시점과 색을 유지하고 새 커트에 기본색과 끝 색을 적용한다", async () => {
  const { vrm, material } = await loadHairModel();
  const nativeMap = material.map;
  expect(nativeMap).toBeInstanceOf(DataTexture);
  const { hook, current, settle, inspector } = renderHairEditor(vrm);
  try {
    await settle();
    const panel = render(inspector(true));
    fireEvent.click(screen.getByText("헤어 팔레트", { selector: "summary" }));
    fireEvent.click(screen.getByRole("button", { name: "로즈 핑크" }));
    await settle();
    expect(current().binding.history.length).toBe(1);
    expect(current().workbench.authoring.authority.getSnapshot().document.look.colors).toMatchObject({ hairBase: "#9d174d", hairTip: "#fbcfe8" });
    expect(current().h.customColors.hair).toBe("#9d174d");
    expect(current().h.avatarForgeState.hair).toMatchObject({ style: "none", baseColor: "#9d174d", tipColor: "#fbcfe8" });
    applyVrmCustomColors(vrm, current().h.customColors);
    expect(material.userData.__vrmCustomColorApplied).toBe(true);
    expect(material.map).not.toBe(nativeMap);
    if (!(material.map instanceof DataTexture)) throw new Error("원본 머리의 채색 텍스처가 없습니다.");
    const pixels = material.map.image.data;
    if (!(pixels instanceof Uint8Array)) throw new Error("모발 텍스처의 픽셀을 읽을 수 없습니다.");
    let brightest = 0;
    for (let i = 4; i < pixels.length; i += 4) if (pixels[i] > pixels[brightest]) brightest = i;
    expect(Array.from(pixels.slice(brightest, brightest + 3))).toEqual([157, 23, 77]);
    act(() => current().binding.undo());
    await settle();
    expect(current().h.customColors.hair).toBeUndefined();
    applyVrmCustomColors(vrm, current().h.customColors);
    expect(material.map).toBe(nativeMap);
    act(() => current().binding.redo());
    await settle();
    expect(current().h.customColors.hair).toBe("#9d174d");
    panel.rerender(inspector(true));
    fireEvent.click(keep());
    fireEvent.click(angle("옆면"));
    panel.rerender(inspector(false));
    const pin = listCharacterSlotEntries("accessory").find(item => item.apply.kind === "prop" && item.apply.propId === "petalHairClip");
    if (!pin) throw new Error("동백 머리핀이 없습니다.");
    act(() => { expect(current().binding.commit(pin).ok).toBe(true); });
    await settle();
    expect(current().h.vrmPropItems.some(item => item.propId === "petalHairClip")).toBe(true);
    panel.rerender(inspector(true));
    expect(keep().getAttribute("aria-checked")).toBe("true");
    expect(angle("옆면").getAttribute("aria-pressed")).toBe("true");
    expect(current().binding.history.length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "시스루 단발" }));
    await settle();
    const state = current().h.avatarForgeState;
    expect(state.hair).toMatchObject({ style: "bob", replaceOriginal: true, baseColor: "#9d174d", tipColor: "#fbcfe8" });
    expect(buildAvatarForgeHairParts(state).some(part => part.baseColor === "#9d174d" && part.tipColor === "#fbcfe8")).toBe(true);
    act(() => current().binding.undo());
    await settle();
    expect(current().h.avatarForgeState.hair.style).toBe("none");
    expect(current().h.customColors.hair).toBe("#9d174d");

    // 추천 조합을 취소하고 같은 원본에서 옆머리만 바꿀 때도 두 색이 이어져야 한다.
    panel.rerender(inspector(true));
    fireEvent.click(screen.getByText("앞·옆·뒷머리 조합", { selector: "summary" }));
    const side = screen.getByRole("combobox", { name: "3분할 옆머리 파츠" });
    side.focus();
    fireEvent.change(side, { target: { value: "side-wave" } });
    await settle();
    panel.rerender(inspector(true));
    expect(document.activeElement).toBe(side);
    expect(side.closest("details")?.open).toBe(true);
    expect(current().binding.history.length).toBe(3);
    const dye = { baseColor: "#9d174d", tipColor: "#fbcfe8" };
    const cut = { ...dye, style: "bob", replaceOriginal: true, sidePart: "side-wave" };
    expect(current().h.avatarForgeState.hair).toMatchObject(cut);
    expect(buildAvatarForgeHairParts(current().h.avatarForgeState)).toContainEqual(expect.objectContaining({ role: "side", ...dye }));
    fireEvent.click(screen.getByText("헤어 팔레트", { selector: "summary" }));
    expect(screen.getByRole("slider", { name: "끝 색 시작 위치" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "경계 부드러움" })).toBeTruthy();
    act(() => current().binding.undo());
    await settle();
    expect(current().h.avatarForgeState.hair).toMatchObject({ ...dye, style: "none", replaceOriginal: false });
    act(() => current().binding.redo());
    await settle();
    expect(current().h.avatarForgeState.hair).toMatchObject(cut);
    expect(current().h.vrmPropItems.some(item => item.propId === "petalHairClip")).toBe(true);
  } finally {
    hook.unmount();
    VRMUtils.deepDispose(vrm.scene);
  }
});
