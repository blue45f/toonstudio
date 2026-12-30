// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { webcrypto } from "node:crypto";
import { URL as NodeURL } from "node:url";

import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useStudioVrmModelLoading, type StudioVrmModelLoadingContext } from "../../vrm/use-studio-vrm-model-loading";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "../../vrm/studio-vrm-generate-recipe";
import { AVATAR_FORGE_PRESETS } from "../../vrm/studio-vrm-avatar-forge";
import { CharacterCreationDrawer } from "./CharacterCreationDrawer";
import { CharacterShaperLibrary } from "./CharacterSculptLibrary";

import type { VrmLibraryEntry } from "../../vrm/vrm-library";

vi.mock("../../vrm/studio-vrm-generate-thumbnail", async (original) => ({
  ...await original<typeof import("../../vrm/studio-vrm-generate-thumbnail")>(),
  rasterizeStudioVrmSvgThumbnail: async () => null,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function createContext(): StudioVrmModelLoadingContext {
  return {
    activeModelId: "source", activeModelIdRef: { current: "source" }, broadcastPreviewActive: false,
    clearCurrentVrm: vi.fn(), installVrm: vi.fn(), libraryEntries: [], loadRequestRef: { current: 0 },
    memoryVrmModelsRef: { current: new Map() }, modelLoadTargetIdRef: { current: null }, thumbnailRequestRef: { current: 0 },
    rememberCharacterSelection: vi.fn(), resetFullStateHistory: vi.fn(), setActiveModelId: vi.fn(), setDeletingModelId: vi.fn(),
    setError: vi.fn(), setIsUploading: vi.fn(), setLibraryEntries: vi.fn(), setLibraryError: vi.fn(), setLibraryNextCursor: vi.fn(),
    setLibraryStatus: vi.fn(), setStatus: vi.fn(),
  };
}

function Fixture({ context, readOnly = false }: { context: StudioVrmModelLoadingContext; readOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<VrmLibraryEntry[]>([]);
  const [activeModelId, setActiveModelId] = useState(context.activeModelId);
  const [libraryError, setLibraryError] = useState("");
  const actions = useStudioVrmModelLoading({ ...context, activeModelId, libraryEntries: entries, setLibraryEntries: setEntries, setActiveModelId, setLibraryError });
  const h = vrmPoserHostFixture({ ...actions, activeModelId, libraryEntries: entries, libraryError, status: "ready", vrmCreativeReadOnly: readOnly });
  const binding = { busyReason: null, compareActive: false, previewEntryId: null };
  return <>
    <CharacterShaperLibrary h={h} binding={binding} onCreate={() => setOpen(true)} />
    {open && <CharacterCreationDrawer h={h} binding={binding} onClose={() => setOpen(false)} />}
  </>;
}

describe("셰이퍼 라이브러리에서 새 캐릭터 만들기", () => {
  it("스타일을 고르고 생성하면 실제 VRM이 라이브러리에서 선택되어 기존 로더에 설치된다", async () => {
    vi.stubGlobal("Blob", NodeBlob);
    vi.stubGlobal("File", NodeFile);
    vi.stubGlobal("crypto", webcrypto);
    vi.stubGlobal("URL", NodeURL);
    // jsdom has no native PNG decoder. Exercise the real loader and check each embedded PNG header.
    const bitmaps = vi.fn(async (blob: Blob) => {
      const header = new DataView(await blob.arrayBuffer());
      expect(header.getUint32(0)).toBe(0x89504e47);
      expect(header.getUint32(12)).toBe(0x49484452);
      return { width: header.getUint32(16), height: header.getUint32(20), close() {} };
    });
    vi.stubGlobal("createImageBitmap", bitmaps);
    const context = createContext();
    render(<Fixture context={context} />);
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 만들기" }));
    const style = screen.getByRole("combobox", { name: "기본 스타일" });
    expect(style.querySelectorAll("option")).toHaveLength(AVATAR_FORGE_PRESETS.length);
    const previews = () => Array.from(document.querySelectorAll<HTMLButtonElement>("[data-character-style]"));
    const visited = new Set<string>();
    const next = screen.getByRole("button", { name: "다음 스타일 보기" });
    for (let i = 0; i < Math.ceil(AVATAR_FORGE_PRESETS.length / 3); i++) {
      for (const button of previews()) {
        const preset = AVATAR_FORGE_PRESETS.find(item => item.id === button.dataset.characterStyle);
        if (!preset) throw new Error("미리보기에 연결된 스타일이 없습니다.");
        visited.add(preset.id);
        const portrait = button.querySelector("img");
        expect(portrait?.getAttribute("src")).toBe(`/brand/ink-tide/characters/${preset.id}.webp`);
        expect(portrait?.getAttribute("alt")).toBe("");
        expect(button.querySelector("[data-forge-preview]")).toBeNull();
      }
      fireEvent.click(next);
    }
    expect(visited.size).toBe(AVATAR_FORGE_PRESETS.length);
    expect(screen.getByRole("button", { name: "내추럴 숏" }).getAttribute("aria-pressed")).toBe("true");
    expect(context.installVrm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "로맨스 롱" }));
    expect(style.querySelector("option:checked")?.getAttribute("value")).toBe("romance-long");
    fireEvent.change(style, { target: { value: "mint-bob" } });
    const mint = screen.getByRole("button", { name: "민트 보브" });
    expect(mint.getAttribute("aria-pressed")).toBe("true");
    const portrait = mint.querySelector("img");
    if (!portrait) throw new Error("민트 보브 원화가 없습니다.");
    fireEvent.error(portrait);
    expect(mint.querySelector("[data-forge-preview]")?.getAttribute("data-hair-style")).toBe("bob");
    expect(screen.getByRole("button", { name: "골드 포니" }).querySelector("img")).not.toBeNull();
    expect(style.querySelector("option:checked")?.getAttribute("value")).toBe("mint-bob");
    const create = await screen.findByRole("button", { name: "이 캐릭터 만들기" }, { timeout: 12000 });
    expect(screen.queryByRole("button", { name: /VRM 내보내기/ })).toBeNull();
    fireEvent.click(create);
    expect(style.hasAttribute("disabled")).toBe(true);
    await waitFor(() => expect(context.installVrm).toHaveBeenCalledOnce(), { timeout: 5000 });
    expect(bitmaps).toHaveBeenCalledTimes(5);
    const [installed] = vi.mocked(context.installVrm).mock.calls[0];
    for (const name of ["blink", "happy", "strained", "aching", "deadpan", "fuming"]) {
      expect(installed.expressionManager?.getExpression(name)).toBeTruthy();
    }
    const selected = screen.getByRole("button", { name: /캐릭터 선택/ });
    expect(selected.getAttribute("aria-pressed")).toBe("true");
    expect(context.rememberCharacterSelection).toHaveBeenCalledWith(selected.getAttribute("data-character-library-entry"));
    expect(screen.queryByRole("button", { name: "캐릭터 만들기 닫기" })).toBeNull();
  }, 20000);

  it("파일을 읽는 중 창을 닫으면 기존 모델 선택과 편집 히스토리를 보존한다", async () => {
    vi.stubGlobal("Blob", NodeBlob);
    vi.stubGlobal("File", NodeFile);
    vi.stubGlobal("crypto", webcrypto);
    const context = createContext();
    const { result } = renderHook(() => useStudioVrmModelLoading(context));
    const bytes = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "mint-bob" }));
    const controller = new AbortController();
    const saving = result.current.handleGeneratedVrmFile(new File([bytes], "mint-bob.vrm"), controller.signal);
    controller.abort();
    expect(await saving).toBe(false);
    expect(context.setActiveModelId).not.toHaveBeenCalled();
    expect(context.resetFullStateHistory).not.toHaveBeenCalled();
  });

  it("헤어를 바꿔도 화풍, 등신, 얼굴과 눈동자, 직접 만든 표정과 머리 움직임을 유지한다", async () => {
    const context = createContext();
    render(<Fixture context={context} />);
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 만들기" }));
    const summary = await screen.findByText("3D 미리보기와 캐릭터 설정");
    const details = summary.closest("details");
    expect(details?.open).toBe(false);
    fireEvent.click(summary);
    expect(details?.open).toBe(true);
    const field = (id: string) => details?.querySelector<HTMLSelectElement>(`[data-webtoon-${id}]`);
    const choices = { style: "kr-webtoon-action", scale: "cartoon-5", face: "oval", eyes: "downturned", iris: "#5f9e89" };
    for (const [key, value] of Object.entries(choices)) {
      fireEvent.change(field(key)!, { target: { value } });
    }
    fireEvent.change(field("style")!, { target: { value: "classic" } });
    expect(field("iris")).toBeNull();
    expect(field("eyes")).toBeNull();
    fireEvent.change(field("style")!, { target: { value: choices.style } });
    fireEvent.click(await screen.findByRole("button", { name: /표정 편집/ }));
    fireEvent.click(screen.getByRole("button", { name: /윙크 커스텀 표정 추가/ }));
    fireEvent.click(screen.getByRole("button", { name: /헤어 흔들림/ }));
    fireEvent.change(screen.getByRole("slider", { name: "전체 충돌 반경" }), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "로맨스 롱" }));
    fireEvent.click(summary);
    expect(details?.open).toBe(false);
    fireEvent.click(summary);
    for (const [key, value] of Object.entries(choices)) expect(field(key)?.value).toBe(value);
    fireEvent.click(screen.getByRole("button", { name: "추천값으로" }));
    for (const key of Object.keys(choices)) expect(field(key)?.value).toBe("");
    expect(screen.getByRole("button", { name: /표정 편집/ }).textContent).toContain("편집 1개");
    expect(screen.getByRole("button", { name: /헤어 흔들림/ }).textContent).toContain("충돌 반경 1.50×");
    expect(context.installVrm).not.toHaveBeenCalled();
  });

  it("읽기 전용 작업에서는 새 모델 작성을 열지 않는다", () => {
    render(<Fixture context={createContext()} readOnly />);
    expect(screen.getByRole("button", { name: "캐릭터 만들기" }).hasAttribute("disabled")).toBe(true);
  });
});
