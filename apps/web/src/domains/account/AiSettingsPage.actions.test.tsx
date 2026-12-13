// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AiSettingsPage } from "./AiSettingsPage";
import { buildAiSettingsChecklistCsv } from "./ai-settings-checklist-csv";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/ai/UnifiedAiSettings", () => ({
  UnifiedAiSettings: () => <div data-testid="unified-ai-settings" />,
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

    const assistBtn = screen.getByTestId("ai-settings-jump-assist");
    expect(assistBtn.className).toContain("min-h-11");
    fireEvent.click(assistBtn);
    expect(screen.getByTestId("ai-route").textContent).toBe("/settings/ai?source=studio&section=assist");
    expect(assistBtn.getAttribute("aria-pressed")).toBe("true");

    const copyBtn = screen.getByTestId("ai-settings-copy-link");
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/settings/ai?source=studio&section=assist");
    await waitFor(() => expect(copyBtn.textContent).toContain("주소 복사됨"));
  });

  it("어시스턴트 주소로 진입한 뒤 모델 관리로 돌아가고 별도 요금 안내를 찾을 수 있다", async () => {
    render(
      <MemoryRouter initialEntries={["/settings/ai?source=inference&section=assist"]}>
        <AiSettingsPage />
        <RouteProbe />
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.activeElement?.id).toBe("ai-assist-section"));
    const models = screen.getByTestId("ai-settings-jump-unified");
    fireEvent.click(models);
    expect(document.activeElement?.id).toBe("ai-unified-section");
    expect(models.getAttribute("aria-controls")).toBe("ai-unified-section");
    expect(screen.getByTestId("ai-route").textContent).toBe("/settings/ai?source=inference");
    expect(screen.getByRole("link", { name: "웹 구독과 API 요금 안내" }).getAttribute("href"))
      .toBe("/settings/integrations?view=guide");
    expect(screen.getByRole("link", { name: /AI 런타임/u }).getAttribute("href")).toBe("/studio/ai-runtime");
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

    const csvBtn = screen.getByTestId("ai-settings-export-csv");
    expect(csvBtn.className).toContain("min-h-11");
    fireEvent.click(csvBtn);

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
