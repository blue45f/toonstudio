// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Picker } from "./compare-view-picker";

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/platform/api", () => ({ apiFetch: mocks.apiFetch }));
vi.mock("../rest-status-i18n", () => ({
  restStatusText: (_key: string, fallback: string) => fallback,
}));
vi.mock("./rank-row", () => ({ MiniPoster: () => null }));
vi.mock("./title-poster", () => ({ TitlePoster: () => null }));
vi.mock("@/shared/lib/taxonomy", () => ({ TYPE_LABEL: { webtoon: "웹툰" } }));
vi.mock("@/shared/lib/estimate", () => ({ statsAreEstimated: () => false }));

const item = { id: "t1", title: "비교 대상작", type: "webtoon", stats: { ratingAvg: 9.1 } };

function okResponse(items: unknown[]): Response {
  return new Response(JSON.stringify({ items }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => {
  cleanup();
});

describe("비교 작품 검색 Picker", () => {
  it("검색 실패는 결과 없음이 아니라 오류와 재시도로 표시하고, 재시도하면 다시 검색한다", async () => {
    mocks.apiFetch
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(okResponse([item]));
    render(<Picker value={null} onPick={vi.fn()} onClear={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("작품 검색"), { target: { value: "비교" } });

    expect((await screen.findByRole("alert")).textContent).toContain("검색하지 못했어요");
    expect(screen.queryByText("결과 없음")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(await screen.findByText("비교 대상작")).toBeTruthy();
    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("빈 성공 응답은 결과 없음으로 표시하고 재시도 버튼을 보여주지 않는다", async () => {
    mocks.apiFetch.mockResolvedValueOnce(okResponse([]));
    render(<Picker value={null} onPick={vi.fn()} onClear={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("작품 검색"), { target: { value: "없는작품" } });

    expect(await screen.findByText("결과 없음")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  });
});
