// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildPersonalInferenceStageCsv,
  escapePersonalInferenceCsvCell,
  parseAiStageCategoryParam,
} from "./personal-inference-csv";
import { PersonalInferencePage } from "./PersonalInferencePage";

import type { PropsWithChildren } from "react";

const copyTextMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

vi.mock("@/shared/ai/unified-ai-settings", () => ({
  useUnifiedAiAuxSettings: () => ({
    revision: 0,
    settings: { creatorRuntimeBaseUrl: "", creatorRuntimeToken: "" },
  }),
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

vi.mock("../workspace/server-ai-client", () => ({
  getStudioServerAiStatus: vi.fn().mockResolvedValue({ configured: false, providers: [] }),
  completeStudioServerText: vi.fn(),
  studioServerAiProviderLabel: (provider: string) => provider,
  studioTextKeyOrder: () => "none",
}));

vi.mock("./AiCreativeDirectorPanel", () => ({
  AiCreativeDirectorPanel: () => <div data-testid="director-panel-stub" />,
}));

vi.mock("./PersonalRuntimeWorkspace", () => ({
  PersonalRuntimeWorkspace: () => <div data-testid="runtime-workspace-stub" />,
}));

vi.mock("./AiStudioSurfaceNav", () => ({
  AiStudioSurfaceSwitch: () => <nav />,
  AiStudioSurfaceCards: () => <div data-testid="surface-cards-stub" />,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
});

afterEach(cleanup);

describe("personal-inference-csv", () => {
  it("prepends UTF-8 BOM and neutralizes spreadsheet formula injection", () => {
    expect(escapePersonalInferenceCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(escapePersonalInferenceCsvCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(parseAiStageCategoryParam("spatial")).toBe("spatial");
    expect(parseAiStageCategoryParam("unknown")).toBe("all");

    const csv = buildPersonalInferenceStageCsv(
      [
        {
          id: "spatial-2d",
          category: "spatial",
          badgeKo: "=STEP 4",
          titleKo: "3D 구도 변환, 테스트",
          href: "/studio/generate",
        },
      ],
      {
        serverConnected: true,
        userByokConnected: false,
        preferOfflineZeroCost: true,
      },
    );

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=STEP 4");
    expect(csv).toContain('"3D 구도 변환, 테스트"');
    expect(csv).toContain("연결됨,없음,활성");
  });
});

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}

describe("PersonalInferencePage stage URL sync & CSV export", () => {
  it("syncs ?stage= query parameter, copies deep link, and downloads stage CSV", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:ai-stage");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/ai-lab?stage=spatial"]}>
        <Routes>
          <Route
            path="/studio/ai-lab"
            element={
              <>
                <PersonalInferencePage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("button", { name: "3D · 구도 변환, 창작 공정 필터" })).toBeTruthy();
    expect(screen.getByTestId("loc-probe").textContent).toBe("/studio/ai-lab?stage=spatial");

    openMenu("3D · 구도 변환, 창작 공정 필터");
    expect(screen.getByRole("menuitemcheckbox", { name: "3D · 구도 변환" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "검수 · 예고편" }));
    expect(screen.getByTestId("loc-probe").textContent).toBe("/studio/ai-lab?stage=review");

    openMenu("공정 더보기");
    fireEvent.click(screen.getByRole("menuitem", { name: "공정 링크 복사" }));
    await waitFor(() => {
      expect(copyTextMock).toHaveBeenCalledWith(`${window.location.origin}/studio/ai-lab?stage=review`);
    });
    expect(await screen.findByText("공정 링크를 복사했어요.")).toBeTruthy();
    openMenu("공정 더보기");
    expect(screen.getByRole("menuitem", { name: "공정 링크 복사됨" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "AI 공정표 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
