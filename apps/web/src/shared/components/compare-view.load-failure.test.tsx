// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CompareView } from "./compare-view";

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/platform/api", () => ({ apiFetch: mocks.apiFetch, publicCatalogFetch: mocks.apiFetch }));

afterEach(cleanup);

describe("작품 비교 불러오기 실패", () => {
  it("고르는 칸 위에 오류 한 줄과 다시 시도 하나만 두고, 누르면 다시 받는다", async () => {
    mocks.apiFetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 503 })));
    const onReadyChange = vi.fn();
    render(<MemoryRouter><CompareView onReadyChange={onReadyChange} /></MemoryRouter>);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("작품 목록을 불러오지 못했어요.");
    const pickers = screen.getByRole("region", { name: "비교할 작품 선택" });
    expect(alert.compareDocumentPosition(pickers) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "두 작품을 골라 비교해요" })).toBeNull();
    expect(onReadyChange).toHaveBeenLastCalledWith(false);

    const before = mocks.apiFetch.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /다시 시도|재시도/ }));
    await waitFor(() => expect(mocks.apiFetch.mock.calls.length).toBeGreaterThan(before));
  });
});
