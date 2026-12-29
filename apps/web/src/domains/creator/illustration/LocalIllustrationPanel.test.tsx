// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInitialWorkbenchState } from "../generative/layered-stage-canvas-engine";
import LocalIllustrationPanel from "./LocalIllustrationPanel";

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  run: vi.fn(),
  prepare: vi.fn(),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("./illustration-workbench-bridge", () => ({
  captureIllustrationSource: mocks.capture,
  prepareIllustrationLayers: mocks.prepare,
}));
vi.mock("./illustration-local-operations", () => ({
  runLocalIllustrationOperation: mocks.run,
}));
vi.mock("./IllustrationReceiptPanel", () => ({
  IllustrationReceiptPanel: () => null,
}));

const samplePng = "data:image/png;base64,AAAA";
const region = { kind: "rect", x: 0, y: 0, width: 16, height: 16 } as const;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.capture.mockReturnValue({ dataUrl: samplePng, width: 16, height: 16 });
  mocks.run.mockResolvedValue({
    model: "blue-pencil sketch",
    previewDataUrl: samplePng,
    layers: [{ name: "청색 스케치", dataUrl: samplePng, width: 16, height: 16, blendMode: "multiply" }],
  });
});

afterEach(cleanup);

describe("LocalIllustrationPanel 빠른 스케치·선화 정리 버튼", () => {
  it("청색 스케치 변환과 청색 제거 선화 정리 버튼을 누르면 각 로컬 연산을 즉시 실행한다", async () => {
    render(
      <LocalIllustrationPanel
        artwork={createInitialWorkbenchState(16, 16)}
        region={region}
        locked={false}
        onApply={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "청색 스케치 변환" }));
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(1));
    expect(mocks.run.mock.calls[0]?.[0]).toMatchObject({ tool: "blue-sketch", sourceDataUrl: samplePng });

    mocks.run.mockResolvedValueOnce({
      model: "blue-suppression lineart",
      previewDataUrl: samplePng,
      layers: [{ name: "정리 선화", dataUrl: samplePng, width: 16, height: 16, blendMode: "normal" }],
    });

    fireEvent.click(screen.getByRole("button", { name: "청색 제거 선화 정리" }));
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(2));
    expect(mocks.run.mock.calls[1]?.[0]).toMatchObject({ tool: "clean-lineart", sourceDataUrl: samplePng });
  });
});
