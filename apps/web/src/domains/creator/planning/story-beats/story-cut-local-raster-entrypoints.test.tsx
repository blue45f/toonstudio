// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlotrCutStripAndAssetsPane } from "./StoryBeatCutStripAndAssetsPane";
import { StoryCutQuickEditModal } from "./StoryCutQuickEditModal";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState } from "./story-beat-types";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";

const decode = vi.hoisted(() => vi.fn());
vi.mock("./story-cut-local-raster-preparation", async importOriginal => {
  const actual = await importOriginal<typeof import("./story-cut-local-raster-preparation")>();
  return { ...actual, applyPreparedStoryCutEdit: (options: Parameters<typeof actual.applyPreparedStoryCutEdit>[0]) =>
    actual.applyPreparedStoryCutEdit({ ...options, decode }) };
});

function sourceDocument() {
  const base = createPlotrDocumentFromTemplate("test-edit-entrypoints", "rofan");
  const original = base.cuts[0]!;
  const dataUrl = "data:image/webp;base64,UklGRiAAAABXRUJQ";
  return { ...base, cuts: [{ ...original, contiSketchDataUrl: undefined, generatedImage: {
    dataUrl, width: 2, height: 1, origin: "imported" as const, model: "fixture", provider: "local-device",
    prompt: "", inputFingerprint: "fixture", createdAtIso: "2026-01-01T00:00:00Z",
  } }] };
}

afterEach(() => { cleanup(); decode.mockReset(); });

describe("브라우저 원본 준비가 컷별·전체 편집의 기존 저장 경로를 사용한다", () => {
  it.each(["modal", "card", "batch"] as const)("prepares %s without changing archive authority", async (entry) => {
    decode.mockResolvedValue({ width: 2, height: 1, pixels: Uint8Array.of(31, 32, 33, 57, 91, 92, 93, 76) });
    const original = sourceDocument();
    const id = original.cuts[0]!.id;
    const write = vi.fn();
    function Harness() {
      const [doc, setDoc] = useState<PlotrDocumentState>(original);
      const update = (apply: (current: PlotrDocumentState) => PlotrDocumentState, notice?: string, guard?: () => boolean) => {
        if (guard?.() === false) return false;
        const next = apply(doc);
        write(next, notice);
        setDoc(next);
        return true;
      };
      return entry === "modal" ? <StoryCutQuickEditModal document={doc} cut={doc.cuts[0]!} onClose={() => {}} onUpdateDocument={update} />
        : <MemoryRouter><PlotrCutStripAndAssetsPane document={doc} expertMode onUpdateDocument={update} /></MemoryRouter>;
    }
    render(<Harness />);
    const selector = entry === "modal" ? `story-cut-flip-h-btn-${id}` :
      entry === "card" ? `story-quick-autocolor-cut-${id}` : "story-batch-autocolor-btn";
    fireEvent.click(screen.getByTestId(selector));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(decode).toHaveBeenCalledTimes(1);
    const next = write.mock.calls[0]![0] as PlotrDocumentState;
    const result = next.cuts[0]!;
    expect(result.sourceImages?.at(-1)?.dataUrl).toBe(original.cuts[0]!.generatedImage.dataUrl);
    const raster = decodePngDataUrlToRgba(result.generatedImage?.dataUrl);
    expect([raster?.width, raster?.height]).toEqual([2, 1]);
    if (entry === "modal") expect(raster?.pixels).toEqual(Uint8Array.of(91, 92, 93, 76, 31, 32, 33, 57));
  });
});

describe("컷을 고쳤다는 안내는 작가가 지은 컷 제목에 맞는 조사를 쓴다", () => {
  function editing(sceneTitle: string) {
    const original = sourceDocument();
    const notices: (string | undefined)[] = [];
    const cut = { ...original.cuts[0]!, sceneTitle };
    const document = { ...original, cuts: [cut, { ...cut, id: `${cut.id}-next`, orderIndex: 1 }] };
    const update = (_apply: (current: PlotrDocumentState) => PlotrDocumentState, notice?: string) => { notices.push(notice); return true; };
    return { document, cut, notices, update };
  }

  it.each([["불러온 장면 2", "불러온 장면 2를"], ["바다", "바다를"], ["1컷", "1컷을"]])("좌우 반전: %s", async (title, object) => {
    decode.mockResolvedValue({ width: 2, height: 1, pixels: Uint8Array.of(31, 32, 33, 57, 91, 92, 93, 76) });
    const { document, cut, notices, update } = editing(title);
    render(<StoryCutQuickEditModal document={document} cut={cut} onClose={() => {}} onUpdateDocument={update} />);
    fireEvent.click(screen.getByTestId(`story-cut-flip-h-btn-${cut.id}`));
    await waitFor(() => expect(notices).toEqual([`${object} 좌우 반전했어요.`]));
  });

  it("나누기와 합치기", () => {
    const { document, notices, update } = editing("바다");
    render(<MemoryRouter><PlotrCutStripAndAssetsPane document={document} expertMode onUpdateDocument={update} /></MemoryRouter>);
    fireEvent.click(screen.getAllByRole("button", { name: "나누기" })[0]!);
    fireEvent.click(screen.getAllByRole("button", { name: "합치기" })[0]!);
    expect(notices).toEqual(["바다를 두 컷으로 나눴어요.", "바다와 다음 컷을 하나로 합쳤어요."]);
  });
});
