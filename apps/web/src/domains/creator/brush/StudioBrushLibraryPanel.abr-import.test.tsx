// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { studioAbrBytes, type AbrBytesBrush } from "../__fixtures__/studio-abr-bytes.test-support";
import { parseStudioAbrBuffer } from "../studio-abr-import";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioSavedBrush } from "./studio-brush-library";
import { createStorageBrushLibraryRepository } from "./studio-brush-library-repository";
import { StudioBrushLibraryPanel } from "./StudioBrushLibraryPanel";

import type { StudioAbrWorkerRequest } from "./abr-import-worker-protocol";

import { useI18n } from "@/shared/lib/i18n";

/** 같은 자리에서 파일을 읽어 답하는 작업자. 메시지 형식은 실제 작업자와 같다. */
class InlineAbrWorker extends EventTarget {
  postMessage({ version, requestId, bytes }: StudioAbrWorkerRequest): void {
    void parseStudioAbrBuffer(bytes).then((result) => this.dispatchEvent(new MessageEvent("message", { data: { version, requestId, ok: true, result } })));
  }

  terminate(): void {}
}

const language = useI18n.getState().lang;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: language });
});

/** 브러시 파일을 고르고 나서 화면에 뜨는 안내. 저장소를 못 여는 브라우저에서는 이번 세션에만 담는다. */
async function noticeAfterImport(brushes: readonly AbrBytesBrush[], authority: "sqlite" | "memory-session" = "sqlite"): Promise<string> {
  vi.stubGlobal("Worker", InlineAbrWorker);
  const values = new Map<string, string>();
  const repository = createStorageBrushLibraryRepository({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) });
  function Harness() {
    const [items, setItems] = useState<StudioSavedBrush[]>([]);
    return (
      <StudioBrushLibraryPanel currentSnapshot={DEFAULT_STUDIO_BRUSH_SNAPSHOT} brushes={items} onBrushesChange={setItems} onApplyBrush={vi.fn()} onBrushDeleted={vi.fn()}
        repositoryFactory={async () => ({ authority, repository, migration: null })} />
    );
  }
  render(<Harness />);
  await waitFor(() => expect(screen.getByText(/· 0개 ·|· 0 brushes ·/u)).toBeTruthy());
  const bytes = studioAbrBytes({ samples: [{ id: "unused", width: 8, height: 8, alpha: new Uint8Array(64).fill(255) }], brushes });
  fireEvent.change(screen.getByLabelText(/가져오기$/u), { target: { files: [new File([bytes.slice().buffer], "brushes.abr")] } });
  return (await screen.findByRole("status")).textContent ?? "";
}

const flat = { roundness: 30 };
const approximated: readonly AbrBytesBrush[] = [
  { name: "처음 방향", tip: flat, shapeDynamics: { angleControl: 5 } },
  { name: "페이드", tip: flat, shapeDynamics: { angleControl: 1, sizeControl: 1 } },
  { name: "처음 방향 둘", tip: flat, shapeDynamics: { angleControl: 5 } },
  { name: "그대로", tip: flat, shapeDynamics: { angleControl: 6 } },
  { name: "없는 촉", sampleId: "missing" },
];

it("그대로 옮기지 못한 설정은 이름을 적어 알린다", async () => {
  expect(await noticeAfterImport(approximated)).toBe(
    "ABR에서 브러시 4개를 가져왔어요. 1개는 펜촉 누락 또는 중복 ID라 건너뛰었어요. "
    + "브러시 3개는 Photoshop과 다르게 그려질 수 있어요: 처음 획 방향에 맞추는 각도, 정해진 도장 수만큼 바뀌는 페이드.",
  );
});

it("영어 화면에서는 안내도 모두 영어다", async () => {
  useI18n.setState({ lang: "en" });
  expect(await noticeAfterImport(approximated, "memory-session")).toBe(
    "Brushes imported from the ABR file: 4. Added to the current session only. Everything in it disappears when you close the browser. "
    + "Skipped because the tip is missing or the ID is a duplicate: 1. "
    + "3 of the brushes may look different than in Photoshop: angle set by the first stroke direction, fade over a set number of marks.",
  );
});

it("모두 그대로 옮기면 아무 말도 더하지 않는다", async () => {
  expect(await noticeAfterImport([{ name: "그대로", shapeDynamics: { angleControl: 6, flipX: true } }])).toBe("ABR에서 브러시 1개를 가져왔어요.");
});
