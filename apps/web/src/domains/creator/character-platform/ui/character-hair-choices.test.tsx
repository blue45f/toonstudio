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
import { listCharacterSlotEntries } from "../sculpt-workspace/character-sculpt-catalog";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { buildAvatarForgeHairParts, createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { applyVrmCustomColors } from "../../vrm/studio-vrm-poser-utils";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";
import type { PropInstance } from "../../vrm/studio-vrm-props";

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
  const toggle = screen.getByRole("switch", { name: /원본 헤어 감추기/u });
  expect(toggle.hasAttribute("disabled")).toBe(false);
  expect(toggle.getAttribute("aria-checked")).toBe(String(replaceOriginal));
  fireEvent.click(screen.getByText("헤어 팔레트", { selector: "summary" }));
  expect(screen.getByRole("button", { name: "로즈 핑크" }).hasAttribute("disabled")).toBe(false);
  expect(screen.queryByRole("slider", { name: "끝 색 시작 위치" })).toBeNull();
  expect(screen.queryByRole("slider", { name: "경계 부드러움" })).toBeNull();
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

function useWorkbench(vrm: VRM) {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [vrmPropItems, setVrmPropItems] = useState<PropInstance[]>([]);
  const [selectedVrmPropUid, setSelectedVrmPropUid] = useState<string | null>(null);
  const h = vrmPoserHostFixture({
    activeModelId: "romance-female", status: "ready", vrm, detectedOriginalHairCount: 1,
    avatarForgeState, handleAvatarForgeChange, customColors, setCustomColors, transparentBackground: true,
    vrmPropItems, setVrmPropItems, selectedVrmPropUid, setSelectedVrmPropUid, addVrmProp: vi.fn(),
    removeVrmProp: (uid: string) => setVrmPropItems(items => items.filter(item => item.uid !== uid)),
  });
  const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
  return { h, workbench, binding: workbench.binding };
}

it("서연 원본을 염색한 뒤 머리핀을 달아도 시점과 색을 유지하고 새 커트에 기본색과 끝 색을 적용한다", async () => {
  const { vrm, material } = await loadHairModel();
  const nativeMap = material.map;
  expect(nativeMap).toBeInstanceOf(DataTexture);
  const hook = renderHook(() => useWorkbench(vrm));
  const current = () => hook.result.current;
  const settle = async () => {
    await waitFor(() => expect(current().workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(current().workbench.hostRuntime.pending).toBe(false));
    expect(current().workbench.hostRuntime.error).toBeNull();
  };
  const inspector = (show: boolean) =>
    <CharacterShaperSessionSettingsProvider modelId={current().binding.profile.modelId}>
      {show && <CharacterShaperHairInspector h={current().h} binding={current().binding} locked={false} />}
    </CharacterShaperSessionSettingsProvider>;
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
