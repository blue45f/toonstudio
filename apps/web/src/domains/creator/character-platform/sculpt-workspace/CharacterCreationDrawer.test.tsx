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
    const context = createContext();
    render(<Fixture context={context} />);
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 만들기" }));
    const style = screen.getByRole("combobox", { name: "기본 스타일" });
    expect(style.querySelectorAll("option")).toHaveLength(AVATAR_FORGE_PRESETS.length);
    fireEvent.change(style, { target: { value: "mint-bob" } });
    fireEvent.click(await screen.findByRole("button", { name: "VRM 생성" }, { timeout: 12000 }));
    await waitFor(() => expect(context.installVrm).toHaveBeenCalledOnce(), { timeout: 5000 });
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

  it("읽기 전용 작업에서는 새 모델 작성을 열지 않는다", () => {
    render(<Fixture context={createContext()} readOnly />);
    expect(screen.getByRole("button", { name: "캐릭터 만들기" }).hasAttribute("disabled")).toBe(true);
  });
});
