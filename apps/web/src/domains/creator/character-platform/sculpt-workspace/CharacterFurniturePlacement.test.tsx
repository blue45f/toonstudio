// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BoxGeometry, Mesh, MeshStandardMaterial } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { hangulTexts, setTestLanguage } from "../../vrm/studio-vrm-language.test-fixture";
import { createPropInstance, propDefById, type PropInstance } from "../../vrm/studio-vrm-props";
import { createDefaultDuoSceneState } from "./character-sculpt-duo-scene";
import { CharacterFurnitureSection } from "./CharacterSculptPoseSection";

import type { StudioVrmPropAssetLease } from "../../vrm/studio-vrm-prop-asset-runtime";
import { useI18n } from "@/shared/lib/i18n";

const preview = vi.hoisted(() => ({
  acquire: vi.fn<typeof import("../../vrm/studio-vrm-prop-asset-runtime").acquireStudioVrmPropAsset>(),
  renderer: vi.fn(), draw: vi.fn(), encode: vi.fn(), release: vi.fn(), retry: vi.fn(),
}));
vi.mock("../../vrm/studio-vrm-prop-asset-runtime", async original => ({
  ...await original<typeof import("../../vrm/studio-vrm-prop-asset-runtime")>(),
  acquireStudioVrmPropAsset: preview.acquire,
}));
vi.mock("./character-sculpt-offscreen-renderer", async original => ({
  ...await original<typeof import("./character-sculpt-offscreen-renderer")>(),
  acquireCharacterShaperOffscreenRenderer: preview.renderer,
  encodeCharacterShaperCanvas: preview.encode,
  allowCharacterShaperOffscreenRetry: preview.retry,
}));

const choices = [
  ["학교 책상", "blender_school_desk", "stage-prop-school-desk"],
  ["편의점 자판기", "blender_vending_machine", "stage-prop-vending-machine"],
  ["네온 벤치", "blender_neon_bench", "stage-prop-neon-bench"],
  ["마법 보물상자", "blender_magic_chest", "stage-prop-rune-chest"],
] as const;
const originalLang = useI18n.getState().lang;
const place = vi.fn<(id: string) => void>();
const owner = {};
const button = (name: string) => screen.getByRole("button", { name });
const title = "가구와 함께 배치";
const submit = "저장하고 장면에 놓기";

function lease(id: string): StudioVrmPropAssetLease {
  const source = propDefById(id)?.geometrySource;
  if (source?.kind !== "gltf") throw new Error("가구 원본 누락");
  const object = new Mesh(new BoxGeometry(2, 1, 0.5), new MeshStandardMaterial());
  return { object, source, released: false, release() {
    object.removeFromParent();
    object.geometry.dispose();
    object.material.dispose();
    preview.release(id);
  } };
}

beforeEach(() => {
  setTestLanguage("ko");
  preview.acquire.mockImplementation(async id => lease(id));
  preview.renderer.mockReturnValue({ render: preview.draw, getContext: () => ({ isContextLost: () => false }) });
  preview.encode.mockResolvedValue("data:image/webp;base64,AA==");
});
afterEach(() => {
  cleanup();
  setTestLanguage(originalLang);
  vi.clearAllMocks();
});

function section(options: {
  readonly model?: string; readonly owner?: object; readonly count?: 2 | 3; readonly file?: boolean;
  readonly unavailable?: boolean; readonly returning?: boolean; readonly locked?: boolean;
  readonly comparing?: boolean; readonly audition?: boolean; readonly capturing?: boolean;
  readonly readOnly?: boolean; readonly busy?: boolean; readonly items?: PropInstance[];
} = {}) {
  const model = options.model ?? "lead";
  const state = createDefaultDuoSceneState(model);
  const h = vrmPoserHostFixture({
    activeModelId: model, status: "ready", vrm: { scene: {} }, vrmPropItems: options.items ?? [],
    castSetup: options.file ? undefined : { owner: options.owner ?? owner, update: vi.fn(),
      state: options.count ? { ...state, enabled: true, actorCount: options.count } : state },
    returningToStage: options.returning, vrmCreativeReadOnly: options.readOnly, isCapturing: options.capturing,
    onPlaceWithProp: options.unavailable ? undefined : place,
  });
  return <CharacterFurnitureSection h={h} locked={Boolean(options.locked)}
    binding={{ busyReason: options.busy ? "저장 중" : null, compareActive: Boolean(options.comparing),
      previewEntryId: options.audition ? "pose" : null }} />;
}

async function expand() {
  fireEvent.click(button(title));
  return screen.findByRole("group", { name: "장면에 놓을 가구" });
}

describe("포즈 다듬기 옆의 가구 배치", () => {
  it("펼칠 때는 다운로드하지 않고 고른 한 개만 그린 뒤 저장을 확인할 때 한 번씩 보낸다", async () => {
    render(section());
    expect(button(title).getAttribute("aria-expanded")).toBe("false");
    for (const [name, id, entry] of choices) {
      const group = await expand();
      const buttons = within(group).getAllByRole("button");
      expect(buttons).toHaveLength(4);
      expect(buttons.every(item => item.classList.contains("min-h-11") && item.classList.contains("min-w-11"))).toBe(true);
      expect(preview.acquire).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: submit })).toBeNull();
      fireEvent.click(button(name));
      expect(button(name).getAttribute("aria-pressed")).toBe("true");
      expect(await screen.findByRole("img", { name: name + " 원본 미리보기" })).toBeTruthy();
      expect(preview.acquire).toHaveBeenCalledExactlyOnceWith(id, propDefById(id)?.geometrySource, { signal: expect.any(AbortSignal) });
      expect(preview.draw).toHaveBeenCalledTimes(1);
      expect(preview.release).toHaveBeenCalledExactlyOnceWith(id);
      expect(place).not.toHaveBeenCalled();
      const confirm = button(submit);
      const description = document.getElementById(confirm.getAttribute("aria-describedby") ?? "");
      expect(description?.textContent).toContain(name);
      expect(description?.textContent).toContain("인물을 원고에 저장해요. 이 탭에 같은 인물과 가구의 초안이 있으면 이어서 열어요. 가구는 장면을 원고에 적용해야 저장돼요.");
      fireEvent.click(confirm);
      fireEvent.click(confirm);
      expect(place).toHaveBeenCalledExactlyOnceWith(entry);
      expect(document.activeElement).toBe(button(title));
      expect(button(title).getAttribute("aria-expanded")).toBe("false");
      vi.clearAllMocks();
    }
  });

  it("선택을 바꾸거나 Escape로 접으면 이전 요청을 취소하고 늦게 도착한 가구를 반환한다", async () => {
    const loading = Promise.withResolvers<StudioVrmPropAssetLease>();
    const other = Promise.withResolvers<StudioVrmPropAssetLease>();
    preview.acquire.mockReturnValueOnce(loading.promise).mockReturnValueOnce(other.promise);
    render(section());
    await expand();
    fireEvent.click(button("네온 벤치"));
    fireEvent.click(button("학교 책상"));
    const [first, next] = preview.acquire.mock.calls;
    expect(first[2]?.signal?.aborted).toBe(true);
    expect(next[2]?.signal?.aborted).toBe(false);
    fireEvent.keyDown(button(submit), { key: "Escape" });
    expect(next[2]?.signal?.aborted).toBe(true);
    expect(document.activeElement).toBe(button(title));
    await act(async () => {
      loading.resolve(lease(first[0]));
      other.resolve(lease(next[0]));
    });
    await waitFor(() => expect(preview.release).toHaveBeenCalledTimes(2));
    expect(preview.draw).not.toHaveBeenCalled();
    await expand();
    expect(screen.queryByRole("button", { name: submit })).toBeNull();
    expect(place).not.toHaveBeenCalled();
  });

  it("이미 장착한 가구를 다시 배치하지 않고 원고·인물이나 편집 권한이 바뀌면 선택을 지운다", async () => {
    const desk = createPropInstance("blender_school_desk", "saved");
    if (!desk) throw new Error("학교 책상 누락");
    const view = render(section());
    await expand();
    fireEvent.click(button("학교 책상"));
    view.rerender(section({ items: [desk] }));
    expect(screen.getByRole("button", { name: /학교 책상\s*이미 장착됨/u })).toHaveProperty("disabled", true);
    expect(screen.getByText(/고급 편집 > 소품/u)).toBeTruthy();
    expect(screen.queryByRole("button", { name: submit })).toBeNull();
    view.rerender(section());
    expect(button("학교 책상").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button("네온 벤치"));
    view.rerender(section({ owner: {} }));
    expect(button(title).getAttribute("aria-expanded")).toBe("false");
    await expand();
    view.rerender(section({ model: "partner" }));
    expect(button(title).getAttribute("aria-expanded")).toBe("false");
    for (const blocked of [
      { count: 2 }, { count: 3 }, { file: true }, { unavailable: true }, { comparing: true }, { audition: true },
      { returning: true }, { locked: true }, { readOnly: true }, { capturing: true }, { busy: true },
    ] as const) {
      view.rerender(section(blocked));
      expect(screen.queryByRole("button", { name: title })).toBeNull();
    }
    expect(place).not.toHaveBeenCalled();
  });

  it("WebGL을 사용할 수 없어도 배치할 수 있고 언어를 전환한 뒤 미리보기를 다시 시도한다", async () => {
    preview.renderer.mockReturnValueOnce(null);
    render(section());
    await expand();
    fireEvent.click(button("편의점 자판기"));
    expect(await screen.findByText("미리보기 없이도 배치할 수 있어요.")).toBeTruthy();
    expect(button(submit)).toHaveProperty("disabled", false);
    setTestLanguage("en");
    expect(hangulTexts(screen.getByRole("region", { name: "Place with furniture" }))).toEqual([]);
    fireEvent.click(button("Retry preview"));
    expect(await screen.findByRole("img", { name: "Vending machine preview" })).toBeTruthy();
    expect(preview.retry).toHaveBeenCalledTimes(1);
    fireEvent.click(button("Save and place in scene"));
    expect(place).toHaveBeenCalledExactlyOnceWith("stage-prop-vending-machine");
  });
});
