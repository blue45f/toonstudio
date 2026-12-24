// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioOnnxAnimeStylePanel } from "./StudioOnnxAnimeStylePanel";

const { animeStyleOnDeviceMock } = vi.hoisted(() => ({ animeStyleOnDeviceMock: vi.fn() }));

vi.mock("../wasm64/onnx-anime-style", () => ({
  convertToAnimeStyleOnDevice: animeStyleOnDeviceMock,
}));

afterEach(() => {
  cleanup();
  animeStyleOnDeviceMock.mockReset();
});

describe("애니풍 변환 기본 화풍", () => {
  it("기본 번들에 가중치가 남은 인물 화풍(face-paint)을 기본으로 골라 기기 변환에 넘긴다", async () => {
    animeStyleOnDeviceMock.mockResolvedValueOnce({ dataUrl: "data:image/png;base64,RESULT" });
    const onResult = vi.fn();
    render(<StudioOnnxAnimeStylePanel src="data:image/png;base64,IMAGE" cloudConfigured={false} onResult={onResult} />);

    // 풍경 화풍의 모델은 앱에 없어 늘 실패하므로 고르게 하지 않는다. 남은 화풍이 하나라 고르는 줄도 없다.
    expect(screen.queryByRole("button", { name: "풍경·컷 전반" })).toBeNull();
    expect(screen.getByText(/기기 변환은 인물에 맞는 화풍이에요/u)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "기기에서 애니풍으로 변환" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith("data:image/png;base64,RESULT"));
    expect(animeStyleOnDeviceMock).toHaveBeenCalledWith("data:image/png;base64,IMAGE", expect.objectContaining({ kind: "face-paint" }));
  });
});
