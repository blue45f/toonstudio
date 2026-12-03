// @vitest-environment jsdom
/**
 * 프리셋 탭 UI(G12): 파츠 체크리스트 · 「펜선 포함」 토글 · 이름 · 공유 범위 저장과, 펜선 프리셋의 적용 팝오버(키보드).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHARACTER_PRESET_INK_CHOICE_STORAGE_KEY } from "./character-preset-ink-choice-memory";
import { CharacterPresetListSection, CharacterPresetSaveSection } from "./CharacterPresetLibraryPanel";

import type { CharacterPartPreset } from "../presets/character-part-preset";
import type { CharacterSurfaceInkPartScope, CharacterSurfaceInkStroke } from "../surface-ink/character-surface-ink";
import type { CharacterShaperBinding } from "../../character-shaper/character-shaper-ui-contract";
import type { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

type Workbench = ReturnType<typeof useCharacterPlatformWorkbench>;

const style = {
  color: "#111111", widthMode: "surface" as const, baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
  pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round" as const, join: "round" as const, frontFacesOnly: true,
};
function stroke(id: string, partScope?: CharacterSurfaceInkPartScope): CharacterSurfaceInkStroke {
  const anchor = { meshAssetId: "Head/Face", topologyRevision: "rev", primitiveIndex: 0, triangleIndex: 0, barycentric: [1, 0, 0] as const,
    localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const, skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1 };
  return { strokeId: id, meshAssetId: "Head/Face", topologyRevision: "rev", status: "valid", style, anchors: [anchor, anchor], ...(partScope ? { partScope } : {}) };
}

function preset(id: string, extra: Partial<CharacterPartPreset> & { readonly payload: CharacterPartPreset["payload"] }): CharacterPartPreset {
  return {
    schemaVersion: 2, presetId: id, version: 1, kind: "bundle", name: `프리셋 ${id}`, description: "",
    sourceModel: { assetId: "m", assetVersion: "1", topologyFamily: null }, compatibility: { topologyFamilies: [], requiredCapabilities: [], allowPartial: true },
    tags: [], scope: "team", createdAt: "2026-12-03T00:00:00.000Z", updatedAt: "2026-12-03T00:00:00.000Z", ...extra,
  };
}
const ink = { parts: ["face:eyes", "face:eye-creases"], strokes: [{ partScope: { kind: "face" as const, region: "eye-creases" as const }, style, mesh: { path: "Head/Face", topology: "conn:1:3:a" }, anchors: [[0, 0.2, 0.3, 0.5, 1], [0, 0.4, 0.3, 0.5, 1]] as const }] };
const withInk = preset("ink", { thumbnail: `data:image/webp;base64,${"A".repeat(40)}`, payload: { parts: ["eyes", "eye-creases"], slots: [{ slot: "eyes", selections: [{ entryId: "eyes:cat", entryVersion: "1", providerId: "p", catalogRevision: "c" }] }], ink } });
const inkOnly = preset("ink-only", { payload: { parts: ["brows"], ink } });
const plain = preset("plain", { kind: "slot", scope: "personal", payload: { slot: "eyes", selections: [{ entryId: "eyes:cat", entryVersion: "1", providerId: "p", catalogRevision: "c" }] } });

function workbench(overrides: Partial<Workbench> = {}): Workbench {
  const document = { version: 1 as const, layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal" as const, strokes: [
    stroke("a", { kind: "face", region: "eye-creases", side: "left" }), stroke("b", { kind: "face", region: "eye-creases", side: "right" }),
    stroke("c", { kind: "face", region: "brows" }), stroke("d"),
  ] }] };
  return {
    surfaceInk: { document },
    presets: [withInk, inkOnly, plain],
    presetStoreMessage: null,
    saveBundlePreset: vi.fn(async () => true),
    applyPreset: vi.fn(() => true),
    removePreset: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as Workbench;
}
const binding = { recipe: { slots: { eyes: "eyes:cat", nose: null, accessory: [] } } } as unknown as CharacterShaperBinding;

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("파츠 묶음 저장", () => {
  it("체크리스트에 파츠별 선택 · 펜선 수를 보여 주고, 고른 파츠 · 펜선 포함 · 이름 · 공유 범위로 저장한다", async () => {
    const bench = workbench();
    render(<CharacterPresetSaveSection workbench={bench} binding={binding} />);
    const eyes = screen.getByRole("checkbox", { name: "눈" }) as HTMLInputElement;
    expect(eyes.checked).toBe(true);
    expect(document.getElementById(eyes.getAttribute("aria-describedby")!)?.textContent).toBe("선택 있음");
    const creases = screen.getByRole("checkbox", { name: "눈가 주름" }) as HTMLInputElement;
    expect(document.getElementById(creases.getAttribute("aria-describedby")!)?.textContent).toBe("펜선 2획");
    expect(screen.getByText("파츠 범위가 없는 예전 펜선 1획은 담지 않아요. 다시 그리면 파츠가 기록돼요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "눈썹" }));
    fireEvent.click(creases);
    const save = screen.getByRole("button", { name: "현재 파츠 저장" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "이름" }), { target: { value: "  눈 묶음 " } });
    fireEvent.change(screen.getByRole("combobox", { name: "공유 범위" }), { target: { value: "team" } });
    expect(save.disabled).toBe(false);
    await act(async () => { fireEvent.click(save); });
    expect(bench.saveBundlePreset).toHaveBeenCalledWith({ name: "눈 묶음", parts: ["eyes", "brows", "eye-creases"], includeInk: true, scope: "team" });
    await waitFor(() => expect((screen.getByRole("textbox", { name: "이름" }) as HTMLInputElement).value).toBe(""));
  });

  it("「펜선 포함」을 끄면 펜선 전용 파츠만으로는 저장할 수 없다", () => {
    render(<CharacterPresetSaveSection workbench={workbench()} binding={binding} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "눈" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "눈썹" }));
    fireEvent.change(screen.getByRole("textbox", { name: "이름" }), { target: { value: "눈썹" } });
    const toggle = screen.getByRole("switch", { name: /파츠에 그린 펜선 포함/u });
    const save = screen.getByRole("button", { name: "현재 파츠 저장" }) as HTMLButtonElement;
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(save.disabled).toBe(false);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(save.disabled).toBe(true);
  });
});

describe("펜선 프리셋 적용 팝오버", () => {
  it("펜선이 없는 프리셋은 바로 적용하고, 펜선 프리셋은 기억한 선택지로 팝오버를 연다", () => {
    window.localStorage.setItem(CHARACTER_PRESET_INK_CHOICE_STORAGE_KEY, "both");
    const bench = workbench();
    render(<CharacterPresetListSection workbench={bench} onImport={() => undefined} onExport={() => undefined} />);
    const plainItem = document.querySelector<HTMLElement>("[data-character-preset='plain']")!;
    fireEvent.click(within(plainItem).getByRole("button", { name: "적용" }));
    expect(bench.applyPreset).toHaveBeenCalledWith(plain);
    expect(screen.queryByRole("dialog")).toBeNull();
    const inkItem = document.querySelector<HTMLElement>("[data-character-preset='ink']")!;
    expect(inkItem.querySelector("[data-character-preset-thumbnail]")?.getAttribute("src")).toBe(withInk.thumbnail);
    expect(within(inkItem).getByText(/펜선 1획 · 팀/u)).toBeTruthy();
    const trigger = within(inkItem).getByRole("button", { name: "적용" });
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const dialog = screen.getByRole("dialog", { name: /펜선 처리/u });
    const both = within(dialog).getByRole("radio", { name: /둘 다/u }) as HTMLInputElement;
    expect(both.checked).toBe(true);
    expect(document.activeElement).toBe(both);
    expect(within(dialog).getAllByRole("radio")).toHaveLength(3);
  });

  it("Esc 로 닫으면 「적용」 버튼으로 포커스를 돌려주고, 고른 선택지로 적용하면 기억한다", async () => {
    const bench = workbench();
    render(<CharacterPresetListSection workbench={bench} onImport={() => undefined} onExport={() => undefined} />);
    const inkItem = document.querySelector<HTMLElement>("[data-character-preset='ink']")!;
    const trigger = within(inkItem).getByRole("button", { name: "적용" });
    fireEvent.click(trigger);
    // 기억이 없으면 「프리셋 펜선 사용(기존 교체)」가 기본이다.
    expect((screen.getByRole("radio", { name: /프리셋 펜선 사용/u }) as HTMLInputElement).checked).toBe(true);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(bench.applyPreset).not.toHaveBeenCalled();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("radio", { name: /내 펜선 유지/u }));
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(bench.applyPreset).toHaveBeenCalledWith(withInk, "keep");
    expect(window.localStorage.getItem(CHARACTER_PRESET_INK_CHOICE_STORAGE_KEY)).toBe("keep");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("펜선만 담은 프리셋에서는 「내 펜선 유지」를 고를 수 없고, 워크벤치 Esc 연결이 팝오버를 먼저 닫는다", () => {
    window.localStorage.setItem(CHARACTER_PRESET_INK_CHOICE_STORAGE_KEY, "keep");
    const escapeRef: { current: (() => boolean) | null } = { current: null };
    const registerEscape = (handler: (() => boolean) | null) => { escapeRef.current = handler; };
    render(<CharacterPresetListSection workbench={workbench()} registerEscape={registerEscape} onImport={() => undefined} onExport={() => undefined} />);
    const item = document.querySelector<HTMLElement>("[data-character-preset='ink-only']")!;
    fireEvent.click(within(item).getByRole("button", { name: "적용" }));
    const keep = screen.getByRole("radio", { name: /내 펜선 유지/u }) as HTMLInputElement;
    expect(keep.disabled).toBe(true);
    expect((screen.getByRole("radio", { name: /프리셋 펜선 사용/u }) as HTMLInputElement).checked).toBe(true);
    expect(typeof escapeRef.current).toBe("function");
    let handled = false;
    act(() => { handled = escapeRef.current?.() ?? false; });
    expect(handled).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(escapeRef.current).toBeNull();
  });
});
