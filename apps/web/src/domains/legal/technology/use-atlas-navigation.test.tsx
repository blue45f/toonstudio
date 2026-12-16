// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

import { FIXTURE_ATLAS_OPFS } from "./engineering-atlas.fixtures";
import { resetTechnologyLoaderCache } from "./engineering-technology-loader";
import { ATLAS_PAGE_SIZE, useAtlasNavigation } from "./use-atlas-navigation";

vi.mock("./engineering-atlas-content", () => ({ ENGINEERING_ATLAS_ENTRIES: [] }));

afterEach(() => {
  cleanup();
  resetTechnologyLoaderCache();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("비동기 도감이 도착한 뒤에도 첫 URL의 카드 해시로 페이지를 복원한다", async () => {
  vi.stubEnv("PROD", true);
  const entries = Array.from({ length: ATLAS_PAGE_SIZE + 1 }, (_, index) => ({
    ...FIXTURE_ATLAS_OPFS,
    id: `entry-${index}`,
  }));
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ entries }));
  const { result } = renderHook(useAtlasNavigation, {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={[`/about/technology/atlas#entry-${ATLAS_PAGE_SIZE}`]}>
        {children}
      </MemoryRouter>
    ),
  });
  expect(result.current.page).toBe(1);
  await waitFor(() => expect(result.current.page).toBe(2));
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});
