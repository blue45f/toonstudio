// @vitest-environment jsdom

import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createWardrobeEquip, type WardrobeState } from "../../vrm/studio-vrm-wardrobe";
import { collectStudioVrmCostumeMeshes } from "../../vrm/studio-vrm-costume-runtime";
import { armGarmentRegionPick, getGarmentRegionPickSnapshot, publishGarmentRegionPick } from "../../vrm/studio-vrm-garment-region-pick";

import * as garmentRegions from "./character-garment-regions";
import { CharacterGarmentRegionEditor } from "./CharacterGarmentRegionEditor";
import { garmentContrastRatio, garmentSwatchRingColor, koreanObjectParticle } from "./character-garment-regions";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { VRM } from "@pixiv/three-vrm";

afterEach(() => { vi.restoreAllMocks(); cleanup(); armGarmentRegionPick(false); });

function host(wardrobe: WardrobeState, extra: Partial<StudioVrmPoserHost> = {}): StudioVrmPoserHost {
  return poserTestHost({
    vrm: { scene: new THREE.Group() },
    wardrobeState: wardrobe,
    costumeState: { hidden: [], recolor: {} },
    costumeMeshes: [],
    updateWardrobeEquip: vi.fn(),
    updateCostume: vi.fn(),
    ...extra,
  });
}

const PATTERN_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
function chooseImage(name: string) {
  fireEvent.click(screen.getByRole("radio", { name: /깃/u }));
  fireEvent.change(screen.getByLabelText(/이미지 고르기/u), { target: { files: [new File(["x"], name, { type: "image/png" })] } });
}

function shirt(): WardrobeState {
  return { top: { ...createWardrobeEquip("shirt")!, color: "#2b3a5e" } };
}

describe("G09 부위별 색 · 무늬 편집기", () => {
  it("뷰포트 없이 목록(라디오)만으로 부위를 고르고 HEX 로 색을 바꾼다", () => {
    const h = host(shirt());
    render(<CharacterGarmentRegionEditor h={h} wardrobeSlots={["top", "outer"]} costumeSlots={["tops"]} locked={false} />);
    const group = screen.getByRole("group", { name: "상의 · 셔츠" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((radio) => radio.closest("label")?.textContent)).toEqual([
      expect.stringContaining("몸판"), expect.stringContaining("소매"), expect.stringContaining("깃"), expect.stringContaining("장식선"),
    ]);
    fireEvent.click(within(group).getByRole("radio", { name: /깃/u }));
    const hex = screen.getByRole("textbox", { name: "깃 부위 HEX 값" });
    fireEvent.change(hex, { target: { value: "#C0FFEE" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(h.updateWardrobeEquip).toHaveBeenCalledWith("top", { regions: { collar: { color: "#c0ffee" } } });
  });

  it("셔츠 몸판과 소매의 색을 함께 바꿔도 배색한 깃과 단추는 유지한다", () => {
    const h = host(shirt());
    render(<CharacterGarmentRegionEditor h={h} wardrobeSlots={["top"]} costumeSlots={[]} locked={false} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "같은 색 영역 함께 바꾸기" }));
    const hex = screen.getByRole("textbox", { name: "몸판 부위 HEX 값" });
    fireEvent.change(hex, { target: { value: "#7a1f2b" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(h.updateWardrobeEquip).toHaveBeenLastCalledWith("top", {
      regions: { body: { color: "#7a1f2b" }, sleeve: { color: "#7a1f2b" } },
    });
  });

  it("같은 색 영역 함께 바꾸기 · 무늬 고르기", () => {
    const h = host({ top: { ...shirt().top!, regions: { collar: { color: "#2b3a5e" } } } });
    render(<CharacterGarmentRegionEditor h={h} wardrobeSlots={["top"]} costumeSlots={[]} locked={false} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "같은 색 영역 함께 바꾸기" }));
    const hex = screen.getByRole("textbox", { name: "몸판 부위 HEX 값" });
    fireEvent.change(hex, { target: { value: "#7a1f2b" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(h.updateWardrobeEquip).toHaveBeenLastCalledWith("top", {
      regions: { body: { color: "#7a1f2b" }, sleeve: { color: "#7a1f2b" }, collar: { color: "#7a1f2b" } },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "무늬" }), { target: { value: "tartan" } });
    const call = vi.mocked(h.updateWardrobeEquip).mock.lastCall;
    expect(call?.[1].regions?.body?.pattern?.kind).toBe("tartan");
    expect(call?.[1].regions?.body?.pattern?.colors).toHaveLength(2);
  });

  it("뷰포트에서 고르기: 켜면 고르기 상태가 되고, 판정이 오면 그 부위를 고른다", () => {
    const h = host(shirt());
    render(<CharacterGarmentRegionEditor h={h} wardrobeSlots={["top"]} costumeSlots={[]} locked={false} />);
    const toggle = screen.getByRole("button", { name: /뷰포트에서 고르기/u });
    fireEvent.click(toggle);
    expect(getGarmentRegionPickSnapshot().armed).toBe(true);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    act(() => publishGarmentRegionPick(h.vrm, { kind: "wardrobe", slot: "top", region: "collar" }));
    expect((screen.getByRole("radio", { name: /깃/u }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("깃");
    act(() => publishGarmentRegionPick(h.vrm, null));
    expect(screen.getByRole("status").textContent).toContain("의상이 아닌 곳");
  });

  it("원본 의상 영역은 이름을 바꿀 수 있다", () => {
    const material = new THREE.MeshStandardMaterial({ color: "#2b3a5e", name: "Tops_Outer" });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), [material, new THREE.MeshStandardMaterial({ name: "Tops_Inner" })]);
    mesh.name = "Cloth_Top";
    const scene = new THREE.Group();
    scene.add(mesh);
    const h = host({}, { costumeMeshes: collectStudioVrmCostumeMeshes({ scene } as unknown as VRM) });
    // 재질 이름 "Tops_Outer" 는 겉옷으로 분류된다.
    render(<CharacterGarmentRegionEditor h={h} wardrobeSlots={["top"]} costumeSlots={["tops", "outer"]} locked={false} />);
    const name = screen.getByRole("textbox", { name: "영역 이름" });
    fireEvent.change(name, { target: { value: "겉감" } });
    fireEvent.blur(name);
    expect(h.updateCostume).toHaveBeenCalledWith({ hidden: [], recolor: {}, regions: { "Cloth_Top#m0": { label: "겉감" } } });
  });

  it("문서 권한 모드: 바인딩이 있으면 호스트 대신 저작 문서 명령으로 확정하고, 거절 이유를 알린다", () => {
    const h = host(shirt());
    const commitGarmentLook = vi.fn((): { ok: boolean; reason: string | null } => ({ ok: true, reason: null }));
    const binding = { commitGarmentLook };
    const view = render(<CharacterGarmentRegionEditor h={h} binding={binding} wardrobeSlots={["top"]} costumeSlots={[]} locked={false} />);
    fireEvent.click(screen.getByRole("radio", { name: /깃/u }));
    const hex = screen.getByRole("textbox", { name: "깃 부위 HEX 값" });
    fireEvent.change(hex, { target: { value: "#c0ffee" } });
    fireEvent.keyDown(hex, { key: "Enter" });
    expect(commitGarmentLook).toHaveBeenCalledWith(
      { slots: { top: { itemId: "shirt", regions: { collar: { color: "#c0ffee" } } } }, costume: {} }, "부위 색: 깃",
    );
    expect(h.updateWardrobeEquip).not.toHaveBeenCalled();
    commitGarmentLook.mockReturnValueOnce({ ok: false, reason: "미리보기를 적용하거나 취소해 주세요." });
    fireEvent.change(screen.getByRole("combobox", { name: "무늬" }), { target: { value: "dots" } });
    expect(view.getByRole("status").textContent).toBe("미리보기를 적용하거나 취소해 주세요.");
  });

  it("나중에 고른 무늬만 적용하고 읽는 동안 바뀐 소매 색을 유지한다", async () => {
    const first = Promise.withResolvers<string>(), second = Promise.withResolvers<string>();
    const reader = vi.spyOn(garmentRegions, "readGarmentPatternImageFile")
      .mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const h = host(shirt());
    const edit = (owner: StudioVrmPoserHost) => <CharacterGarmentRegionEditor h={owner} wardrobeSlots={["top"]} costumeSlots={[]} locked={false} />;
    const view = render(edit(h));
    chooseImage("줄무늬.png");
    chooseImage("꽃.png");
    const next = host({ top: { ...shirt().top!, regions: { sleeve: { color: "#123456" } } } }, { vrm: h.vrm });
    view.rerender(edit(next));
    expect(reader).toHaveBeenCalledTimes(2);
    await act(async () => second.resolve(PATTERN_IMAGE));
    await act(async () => first.reject(new Error("지난 요청")));
    expect(h.updateWardrobeEquip).not.toHaveBeenCalled();
    expect(next.updateWardrobeEquip).toHaveBeenCalledTimes(1);
    expect(next.updateWardrobeEquip).toHaveBeenCalledWith("top", { regions: {
      sleeve: { color: "#123456" },
      collar: { pattern: expect.objectContaining({ image: { dataUrl: PATTERN_IMAGE, mode: "tile" } }) },
    } });
    expect(screen.getByRole("status").textContent).toContain("이미지 무늬를 입혔어요.");
  });

  it.each(["모델 교체", "같은 층의 옷 교체", "다른 무늬 선택", "잠금", "닫기"])("%s 후에는 늦은 이미지를 버린다", async action => {
    const pending = Promise.withResolvers<string>();
    vi.spyOn(garmentRegions, "readGarmentPatternImageFile").mockReturnValueOnce(pending.promise);
    const h = host(shirt());
    const view = render(<CharacterGarmentRegionEditor h={h} wardrobeSlots={["top"]} costumeSlots={[]} locked={false} />);
    chooseImage("꽃.png");
    const next = action === "모델 교체" ? host(shirt())
      : action === "같은 층의 옷 교체" ? host({ top: createWardrobeEquip("tshirt")! }, { vrm: h.vrm })
      : action === "다른 무늬 선택" ? host({ top: { ...shirt().top!, regions: { collar: { pattern: {
          kind: "dots", colors: ["#123456"], scale: 1, density: 0.5, rotation: 0, offset: [0, 0], projection: "auto",
        } } } } }, { vrm: h.vrm }) : h;
    if (action === "닫기") view.unmount();
    else view.rerender(<CharacterGarmentRegionEditor h={next} wardrobeSlots={["top"]} costumeSlots={[]} locked={action === "잠금"} />);
    await act(async () => pending.resolve(PATTERN_IMAGE));
    expect(h.updateWardrobeEquip).not.toHaveBeenCalled();
    expect(next.updateWardrobeEquip).not.toHaveBeenCalled();
  });

  it("원고가 무늬 적용을 거절하면 성공으로 안내하지 않는다", async () => {
    vi.spyOn(garmentRegions, "readGarmentPatternImageFile").mockResolvedValueOnce(PATTERN_IMAGE);
    const commitGarmentLook = vi.fn(() => ({ ok: false, reason: "다시 연 원고입니다." }));
    const binding = { commitGarmentLook };
    render(<CharacterGarmentRegionEditor h={host(shirt())} binding={binding} wardrobeSlots={["top"]} costumeSlots={[]} locked={false} />);
    await act(async () => { chooseImage("꽃.png"); });
    expect(commitGarmentLook).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toBe("다시 연 원고입니다.");
  });

  it("잠기면 모든 조작이 막힌다", () => {
    render(<CharacterGarmentRegionEditor h={host(shirt())} wardrobeSlots={["top"]} costumeSlots={[]} locked />);
    for (const radio of screen.getAllByRole("radio")) expect((radio as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /뷰포트에서 고르기/u }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("G09 안내 문구", () => {
  it("받침에 맞는 목적격 조사를 붙인다", () => {
    expect(koreanObjectParticle("깃")).toBe("을");
    expect(koreanObjectParticle("소매")).toBe("를");
    expect(koreanObjectParticle("소맷단·밑단")).toBe("을");
    expect(koreanObjectParticle("Tops_01_CLOTH")).toBe("를");
    expect(koreanObjectParticle("Hair_Back")).toBe("을(를)");
  });
});

describe("G09 견본 대비", () => {
  it("견본 테두리는 어떤 견본 색과도 3:1 이상 대비가 난다", () => {
    for (const hex of ["#ffffff", "#000000", "#2b3a5e", "#f8fafc", "#e8a6bd", "#777777", "#808080", "#d4af37"]) {
      expect(garmentContrastRatio(hex, garmentSwatchRingColor(hex)), hex).toBeGreaterThanOrEqual(3);
    }
  });
});
