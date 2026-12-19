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
