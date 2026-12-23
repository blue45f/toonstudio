// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RankingPage } from "./RankingPage";

const resource = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));
vi.mock("@/shared/components/ranking-board", () => ({ RankingBoard: () => <div data-testid="ranking-board" /> }));
vi.mock("@/shared/components/ranking-method", () => ({ RankingMethod: () => <p>산식 본문</p> }));

function renderWith(state: { data?: unknown; loading?: boolean; error?: string | null }) {
  resource.read.mockReturnValue({ data: null, loading: false, error: null, reload: vi.fn(), ...state });
  render(<MemoryRouter initialEntries={["/ranking"]}><RankingPage /></MemoryRouter>);
}

afterEach(cleanup);

describe("랭킹 머리 단추", () => {
  it("불러오는 동안에는 자리를 지키고 눌리지 않는다", () => {
    renderWith({ loading: true });
    expect((screen.getByRole("button", { name: "1위 읽기" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([["실패", { error: "연결 실패" }], ["빈 순위", { data: { items: [] } }]])("%s이면 흐린 단추를 남기지 않는다", (_name, state) => {
    renderWith(state);
    expect(screen.getByRole("heading", { level: 1, name: "인기" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "1위 읽기" })).toBeNull();
  });
});
