// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AiSettingsPage } from "./AiSettingsPage";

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

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

beforeEach(() => {
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
});

afterEach(cleanup);

it("renders the bilingual header, back link, and settings surface", () => {
  render(
    <MemoryRouter initialEntries={["/settings/ai"]}>
      <AiSettingsPage />
    </MemoryRouter>,
  );

  expect(screen.getByRole("heading", { name: "AI 설정" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "내 키 넣기" })).toBeTruthy();
  openMore();
  const backLink = screen.getByRole("menuitem", { name: "설정" });
  expect(backLink.getAttribute("href")).toBe("/settings");
  expect(screen.getByTestId("unified-ai-settings")).toBeTruthy();
  expect(screen.getByTestId("claude-connection-card")).toBeTruthy();
});

it("labels the back link from the source query param", () => {
  render(
    <MemoryRouter initialEntries={["/settings/ai?source=studio"]}>
      <AiSettingsPage />
    </MemoryRouter>,
  );

  openMore();
  const backLink = screen.getByRole("menuitem", { name: "스튜디오" });
  expect(backLink.getAttribute("href")).toBe("/studio");
});

it("shows real connection settings without disconnected policy or probe controls", () => {
  render(<MemoryRouter initialEntries={["/settings/ai"]}><AiSettingsPage /></MemoryRouter>);
  expect(screen.getByTestId("unified-ai-settings")).toBeTruthy();
  expect(screen.getByTestId("claude-connection-card")).toBeTruthy();
  expect(screen.queryByRole("group", { name: "라우팅 정책 선택" })).toBeNull();
  expect(screen.queryByRole("group", { name: "페일오버 프로브 모드" })).toBeNull();
  expect(screen.queryByText(/페일오버 활성|무중단 우회|Zero-Retention|Cursor/)).toBeNull();
});

it("returns to the runtime when opened from inference settings", () => {
  render(<MemoryRouter initialEntries={["/settings/ai?source=inference"]}><AiSettingsPage /></MemoryRouter>);
  openMore();
  expect(screen.getByRole("menuitem", { name: "영상·3D 만들기" }).getAttribute("href")).toBe("/studio/ai-runtime");
});
