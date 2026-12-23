// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import {
  buildGenerativeJobsAndModesCsv,
  escapeGenerativeCsvCell,
  parseGenerativeAspectParam,
  parseGenerativeKindParam,
} from "./studio-generative-csv";
import { StudioGenerativePage } from "./StudioGenerativePage";

import type { PropsWithChildren } from "react";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  copyText: vi.fn(async () => true),
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: mocks.copyText,
}));

vi.mock("./media-inference-client", () => ({
  inferenceStatus: mocks.status,
  createInferenceJob: vi.fn(),
  getInferenceJob: vi.fn(),
  listInferenceJobs: vi.fn().mockResolvedValue([]),
  cancelInferenceJob: vi.fn(),
  inferenceArtifact: vi.fn(),
  isInferenceTerminal: (state: string) => ["succeeded", "failed", "cancelled"].includes(state),
}));

vi.mock("../spatial-reader/spatial-book", () => ({
  localSpatialImage: vi.fn(),
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/components/site-experience/SiteArtSurfaceSpotlight", () => ({
  SiteArtSurfaceSpotlight: () => <div data-testid="spotlight-stub" />,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.status.mockResolvedValue({
    configured: true,
    capabilities: [{ kind: "image-to-video", ready: true, missing: [] }],
  });
});

afterEach(cleanup);

describe("studio-generative-csv", () => {
  it("prepends UTF-8 BOM, guards formula cells, and parses mode/aspect params", () => {
    expect(escapeGenerativeCsvCell("-HYPERLINK()")).toBe("'-HYPERLINK()");
    expect(parseGenerativeKindParam("render-to-2d")).toBe("render-to-2d");
    expect(parseGenerativeKindParam("bad")).toBe("image-to-video");
    expect(parseGenerativeAspectParam("portrait")).toBe("portrait");
    expect(parseGenerativeAspectParam("invalid")).toBe("landscape");

    const csv = buildGenerativeJobsAndModesCsv(
      {
        "image-to-video": "ready",
        "image-to-3d": "unconfigured",
        "render-to-2d": "checking",
      },
      [
        {
          id: "job-12345678",
          kind: "image-to-video",
          state: "failed",
          error: "=GPU timeout, retry",
          createdAt: "2026-10-01T00:00:00.000Z",
          updatedAt: "2026-10-01T00:01:00.000Z",
          artifacts: [],
        },
      ],
    );

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("변환모드,image-to-video");
    expect(csv).toContain("\"'=GPU timeout, retry\"");
  });
});

describe("StudioGenerativePage URL sync & CSV export", () => {
  it("hydrates ?mode=image-to-3d, updates URL on mode switch, copies link, and downloads CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:gen-lab");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/generate?mode=image-to-3d"]}>
        <Routes>
          <Route
            path="/studio/generate"
            element={
              <>
                <StudioGenerativePage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const modes = screen.getByRole("group", { name: "변환 방식" });
    expect(within(modes).getByRole("button", { name: /2D → 3D 모델/u }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(modes).getByRole("button", { name: /3D → 웹툰/u }));
    expect(screen.getByTestId("loc-probe").textContent).toBe("/studio/generate?mode=render-to-2d");

    const openMore = () => fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    openMore();
    expect(screen.getByRole("menuitem", { name: "대본으로 영상 만들기" }).getAttribute("href")).toBe("/studio/motion-webtoon#scenario-node-studio");
    fireEvent.click(screen.getByRole("menuitem", { name: "모드 링크 복사" }));
    await waitFor(() => {
      expect(mocks.copyText).toHaveBeenCalledWith(
        `${window.location.origin}/studio/generate?mode=render-to-2d`,
      );
    });
    openMore();
    expect(await screen.findByRole("menuitem", { name: "모드 링크 복사됨" })).toBeTruthy();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사했어요", tone: "success" });
    // 막힌 클립보드도 조용히 끝나지 않는다.
    mocks.copyText.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("menuitem", { name: /링크 복사/u }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사하지 못했어요", tone: "error" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });

    fireEvent.click(screen.getByRole("menuitem", { name: "작업·모드 현황 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
