// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StoryCutSketchImport } from "./StoryCutSketchImport";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { validateStoryDocument } from "./story-document-validation";
import { readStoryImageFileDetails } from "./story-image-raster";

import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

vi.mock("./story-image-raster", () => ({ readStoryImageFileDetails: vi.fn() }));

const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const decoded = { dataUrl, width: 1, height: 1 };

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

function sketchFixture() {
  const document = createPlotrDocumentFromTemplate("sketch-test", "rofan");
  const cut = document.cuts[0];
  if (!cut) throw new Error("스케치를 붙일 합성 컷이 필요합니다");
  return { document, cut };
}
function chooseSketchFile() {
  fireEvent.change(screen.getByLabelText("빈 컷에 스케치 원본 첨부"), {
    target: { files: [new File(["synthetic"], "sketch.png", { type: "image/png" })] },
  });
}

it("빈 컷에 손그림 바이트와 치수를 넣고 기존 컷과 대사를 그대로 유지한다", async () => {
  const { document, cut } = sketchFixture();
  vi.mocked(readStoryImageFileDetails).mockResolvedValueOnce(decoded);
  let next: PlotrDocumentState | undefined;
  const update = vi.fn((apply: (previous: PlotrDocumentState) => PlotrDocumentState) => { next = apply(document); return true; });
  render(<StoryCutSketchImport cut={cut} projectId={document.projectId} disabled={false} onUpdateDocument={update} />);

  chooseSketchFile();
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));

  const saved = validateStoryDocument(next, document.projectId);
  expect(saved.cuts[0]?.generatedImage).toMatchObject({ ...decoded, origin: "imported" });
  expect(saved.cuts[0]?.dialogues).toEqual(cut.dialogues);
  expect(saved.cuts[0]?.id).toBe(cut.id);
  expect(saved.cuts[1]).toEqual(document.cuts[1]);
});

it("원본 확인 중 컷 내용이 바뀌면 결과를 붙이지 않는다", async () => {
  const { document, cut } = sketchFixture();
  let resolve: ((result: typeof decoded) => void) | undefined;
  vi.mocked(readStoryImageFileDetails).mockReturnValueOnce(new Promise((done) => { resolve = done; }));
  const update = vi.fn();
  const view = (current: PlotrCutCard) => <StoryCutSketchImport cut={current} projectId={document.projectId} disabled={false} onUpdateDocument={update} />;
  const rendered = render(view(cut));
  chooseSketchFile();
  rendered.rerender(view({ ...cut, cameraShot: "바뀐 카메라" }));
  await act(async () => { resolve?.(decoded); });

  expect(update).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("컷이 바뀌어");
});
