// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AiSettingsPage } from "./AiSettingsPage";
import { buildAiSettingsChecklistCsv } from "./ai-settings-checklist-csv";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/ai/UnifiedAiSettings", () => ({
  UnifiedAiSettings: ({ view }: { view?: string }) => <div data-testid="unified-ai-settings" data-view={view} />,
}));

vi.mock("@/shared/ai/assist/AssistConnectionCard", () => ({
  AssistConnectionCard: () => <div data-testid="claude-connection-card" />,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children, ...rest }: { children?: React.ReactNode }) => <div {...rest}>{children}</div>,
}));

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="ai-route">{`${location.pathname}${location.search}`}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

function showScreen(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /, AI 설정 화면$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}

describe("AiSettingsPage 섹션 딥링크·주소 복사·CSV 내보내기", () => {
  it("buildAiSettingsChecklistCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildAiSettingsChecklistCsv({
      exportedAt: "2026-12-05T00:00:00.000Z",
      entrySource: "=studio",
      returnHref: "@evil",
      activeSection: "assist",
    });

    expect(csv.startsWith("\uFEFFcategory,key,value,note\r\n")).toBe(true);
    expect(csv).toContain("context,entrySource,'=studio,URL source parameter");
    expect(csv).toContain("context,returnHref,'@evil,Back navigation target");
    expect(csv).toContain("context,activeSection,assist,Selected section");
  });

  it("source 파라미터를 보존한 채 section 딥링크를 전환하고 주소를 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(
      <MemoryRouter initialEntries={["/settings/ai?source=studio"]}>
        <AiSettingsPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    showScreen("어시스턴트 연결");
    expect(screen.getByTestId("ai-route").textContent).toBe("/settings/ai?source=studio&section=assist");
    expect(screen.getByRole("button", { name: "어시스턴트 연결, AI 설정 화면" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "어시스턴트 연결 관리" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "모델과 API 키 관리" })).toBeNull();

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "화면 주소 복사" }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/settings/ai?source=studio&section=assist");
    expect(await screen.findByText("주소 복사됨")).toBeTruthy();
  });

  it("어시스턴트 주소로 진입한 뒤 모델 관리로 돌아가고 별도 요금 안내를 찾을 수 있다", async () => {
    render(
      <MemoryRouter initialEntries={["/settings/ai?source=inference&section=assist"]}>
        <AiSettingsPage />
        <RouteProbe />
      </MemoryRouter>,
    );
    expect(screen.getByRole("region", { name: "어시스턴트 연결 관리" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "모델과 API 키 관리" })).toBeNull();
    showScreen("한눈에");
    expect(screen.getByRole("region", { name: "모델과 API 키 관리" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "어시스턴트 연결 관리" })).toBeNull();
    expect(screen.getByTestId("ai-route").textContent).toBe("/settings/ai?source=inference");
    openMore();
    expect(screen.getByRole("menuitem", { name: "구독과 요금 안내" }).getAttribute("href"))
      .toBe("/settings/integrations?view=guide");
    expect(screen.getByRole("menuitem", { name: "영상·3D 만들기" }).getAttribute("href")).toBe("/studio/ai-runtime");
  });

  it("내 키 넣기를 누르면 키 화면 주소로 바뀌고 본문에 그 화면이 전달된다", () => {
    render(
      <MemoryRouter initialEntries={["/settings/ai"]}>
        <AiSettingsPage />
        <RouteProbe />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("unified-ai-settings").dataset.view).toBe("home");
    fireEvent.click(screen.getByRole("button", { name: "내 키 넣기" }));
    expect(screen.getByTestId("ai-route").textContent).toBe("/settings/ai?section=keys");
    expect(screen.getByTestId("unified-ai-settings").dataset.view).toBe("keys");
    expect(screen.queryByRole("button", { name: "내 키 넣기" })).toBeNull();
  });

  it("연결 점검표 CSV 버튼을 누르면 UTF-8 CSV 다운로드를 실행한다", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:ai-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/settings/ai?source=inference&section=assist"]}>
        <AiSettingsPage />
      </MemoryRouter>,
    );

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "연결 점검표 CSV" }));

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
