// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioImmersiveHubPage } from "./StudioImmersiveHubPage";
import { STUDIO_IMMERSIVE_STAGES } from "./studio-immersive-workflows";

vi.mock("@/domains/creator/xr-webtoon/XrWebtoonStudioHost", () => ({
  XrWebtoonStudioHost: () => <p>xr host</p>,
}));

vi.mock("./SpatialWebtoonReaderLauncher", () => ({
  SpatialWebtoonReaderLauncher: () => <p>reader launcher</p>,
}));

vi.mock("./studio-immersive-capabilities", async (importOriginal) => {
  const original = await importOriginal<typeof import("./studio-immersive-capabilities")>();
  return {
    ...original,
    inspectStudioImmersiveCapabilities: vi.fn().mockRejectedValue(new Error("no probe")),
  };
});

afterEach(cleanup);

describe("StudioImmersiveHubPage", () => {
  it("lays out the production flow as ordered stages with their next actions", async () => {
    render(
      <MemoryRouter initialEntries={["/studio/immersive"]}>
        <StudioImmersiveHubPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "공간에서 보기" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "만드는 순서" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "만드는 순서" }));
    const flow = screen.getByRole("region", { name: "만드는 순서" });
    const stages = within(flow).getAllByRole("heading", { level: 3 });
    expect(stages).toHaveLength(STUDIO_IMMERSIVE_STAGES.length);
    expect(within(flow).getAllByRole("link").length).toBeGreaterThanOrEqual(STUDIO_IMMERSIVE_STAGES.length);
    fireEvent.keyDown(screen.getByRole("button", { name: "만드는 순서, 공간 작업" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "기기 확인" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "새 작품" }).getAttribute("href")).toBe("/studio/new");
  });
});
