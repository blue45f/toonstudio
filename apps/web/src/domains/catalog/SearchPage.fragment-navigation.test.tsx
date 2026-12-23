// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SearchPage } from "./SearchPage";

vi.mock("@/shared/components/search-explorer", async () => {
  const { useSearchQueryDraft } = await import("@/shared/components/use-search-query-draft");
  return {
    SearchExplorer: function Explorer({ initialQuery, initialFree }: { initialQuery: string; initialFree: boolean }) {
      const { q: query, setQ: setQuery } = useSearchQueryDraft(initialQuery);
      return <><input aria-label="explorer query" value={query} onChange={(event) => setQuery(event.target.value)} /><output aria-label="free filter">{String(initialFree)}</output></>;
    },
  };
});
vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "en" }),
  useT: () => (key: string) => key,
  // SearchPage가 side-effect로 평가하는 search-i18n.ts가 모듈 스코프에서 호출한다.
  registerI18nLocaleEntries: (_locale: string, _entries: Readonly<Record<string, string>>) => undefined,
  registerI18nEnglishSourceEntries: (_entries: Readonly<Record<string, string>>) => undefined,
}));

afterEach(cleanup);

function Navigation({ destination }: { destination: string }) {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(destination)}>Navigate</button>;
}

function mount(destination: string) {
  render(<MemoryRouter initialEntries={["/search?q=first"]}><SearchPage /><Navigation destination={destination} /></MemoryRouter>);
}

describe("search URL transitions", () => {
  it("replaces the explorer state when a new query arrives on the same route", () => {
    mount("/search?q=second&free=1");
    fireEvent.change(screen.getByLabelText("explorer query"), { target: { value: "locally typed" } });
    fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
    expect((screen.getByLabelText("explorer query") as HTMLInputElement).value).toBe("second");
    expect(screen.getByLabelText("free filter").textContent).toBe("true");
  });

  it("does not discard local edits for an unrelated tracking parameter", () => {
    mount("/search?q=first&utm_source=test");
    fireEvent.change(screen.getByLabelText("explorer query"), { target: { value: "locally typed" } });
    fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
    expect((screen.getByLabelText("explorer query") as HTMLInputElement).value).toBe("locally typed");
  });

  it("keeps a native fragment link and a focusable filter destination", () => {
    mount("/search?q=first");
    fireEvent.keyDown(screen.getByRole("button", { name: /^(더보기|More)$/ }), { key: "Enter" });
    const link = screen.getByRole("menuitem", { name: /검색·조건으로 이동|Jump to search and filters/ });
    expect(link.getAttribute("href")).toBe("#toonstudio-search-explorer-top");
    expect(document.getElementById("toonstudio-search-explorer-top")?.getAttribute("tabindex")).toBe("-1");
  });
});
