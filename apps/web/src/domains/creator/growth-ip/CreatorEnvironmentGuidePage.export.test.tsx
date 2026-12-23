// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CreatorEnvironmentGuidePage } from "./CreatorEnvironmentGuidePage";
import {
  buildEnvironmentDiagnosticsCsv,
  escapeEnvironmentCsvCell,
  filterEnvironmentCapabilities,
  parseEnvironmentFilterParam,
} from "./environment-guide-csv";

import type { EnvironmentCapability } from "./environment-capabilities";
import type { PropsWithChildren } from "react";

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/components/share-page-button", () => ({
  SharePageButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

vi.mock("./environment-capabilities", () => ({
  detectEnvironmentSupport: () => ({}),
  describeEnvironmentCapabilities: (): EnvironmentCapability[] => [
    {
      id: "secure",
      title: "보안 연결(HTTPS)",
      supported: true,
      purpose: "음성·공유 권한 보호",
      fix: "HTTPS 주소로 접속",
    },
    {
      id: "webgl2",
      title: "3D 그래픽(WebGL2)",
      supported: false,
      purpose: "3D 공간 렌더링",
      fix: "하드웨어 가속 켜기",
    },
  ],
}));

vi.mock("./pwa-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pwa-status")>()),
  usePwaInstallSnapshot: () => ({
    status: "available" as const,
    platform: "desktop" as const,
    serviceWorkerStatus: "active" as const,
    canPrompt: true,
    standalone: false,
    online: true,
  }),
  requestPwaInstallMessage: vi.fn().mockResolvedValue("설치 안내를 열었어요."),
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="loc-probe">{`${loc.pathname}${loc.search}`}</output>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("environment-guide-csv", () => {
  it("prepends UTF-8 BOM, guards formula cells, and filters capabilities", () => {
    expect(escapeEnvironmentCsvCell("=CMD()")).toBe("'=CMD()");
    expect(parseEnvironmentFilterParam("unsupported")).toBe("unsupported");
    expect(parseEnvironmentFilterParam("unknown")).toBe("all");

    const caps: EnvironmentCapability[] = [
      { id: "secure", title: "HTTPS", supported: true, purpose: "보안", fix: "=없음" },
      { id: "webgl2", title: "WebGL2", supported: false, purpose: "3D", fix: "가속 활성화" },
    ];
    expect(filterEnvironmentCapabilities(caps, "ready")).toHaveLength(1);
    expect(filterEnvironmentCapabilities(caps, "unsupported")).toHaveLength(1);

    const csv = buildEnvironmentDiagnosticsCsv(caps, "available");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("secure,HTTPS,사용가능,보안,'=없음,available");
  });
});

describe("CreatorEnvironmentGuidePage URL filter & CSV export", () => {
  it("filters diagnostic items via ?filter=unsupported and exports diagnostics CSV", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:env-diag");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/studio/environment?filter=unsupported"]}>
        <Routes>
          <Route
            path="/studio/environment"
            element={
              <>
                <CreatorEnvironmentGuidePage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole("button", { name: /^확인 필요 1$/u }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("3D 그래픽(WebGL2)")).toBeTruthy();
    expect(screen.queryByText("보안 연결(HTTPS)")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^사용 가능 1$/u }));
    expect(screen.getByTestId("loc-probe").textContent).toBe("/studio/environment?filter=ready");
    expect(screen.getByText("보안 연결(HTTPS)")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "진단 리포트 CSV" }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });

  it("되는 것과 안 되는 것을 한눈에 보여 주고, 눌러야 해결 방법이 펼쳐진다", () => {
    render(<MemoryRouter initialEntries={["/studio/environment"]}><CreatorEnvironmentGuidePage /></MemoryRouter>);
    const board = screen.getByRole("button", { name: /보안.*사용 가능.*3D.*확인 필요/u });
    const details = document.getElementById("environment-details");
    expect(board.getAttribute("aria-expanded")).toBe("false");
    expect(details?.hidden).toBe(true);
    fireEvent.click(board);
    expect(board.getAttribute("aria-expanded")).toBe("true");
    expect(details?.hidden).toBe(false);
    expect(details?.textContent).toContain("하드웨어 가속 켜기");
  });
});
