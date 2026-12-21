// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import type { IntegrationProviderStatus } from "./integration-platform-types";
import { IntegrationProviderVisualHud } from "./IntegrationProviderVisualHud";

const SAMPLE_PROVIDERS: readonly IntegrationProviderStatus[] = [
  {
    id: "p-1",
    name: "Drive",
    category: "storage",
    summary: "",
    capabilities: [],
    connectionMode: "OAuth",
    activation: "manual",
    configured: true,
    executable: true,
    status: "ready",
    statusReason: "",
  },
  {
    id: "p-2",
    name: "RSS",
    category: "publishing",
    summary: "",
    capabilities: [],
    connectionMode: "API",
    activation: "manual",
    configured: true,
    executable: false,
    status: "manual",
    statusReason: "",
  },
  {
    id: "p-3",
    name: "Webhook",
    category: "storage",
    summary: "",
    capabilities: [],
    connectionMode: "API",
    activation: "manual",
    configured: false,
    executable: false,
    status: "configuration-required",
    statusReason: "",
  },
  {
    id: "p-4",
    name: "Partner",
    category: "publishing",
    summary: "",
    capabilities: [],
    connectionMode: "OAuth",
    activation: "manual",
    configured: false,
    executable: false,
    status: "approval-required",
    statusReason: "",
  },
];

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("IntegrationProviderVisualHud", () => {
  it("준비됨·수동·설정 대기·승인 대기 4단 막대와 연동 오디오 브리핑을 표시한다", () => {
    const { container } = render(<IntegrationProviderVisualHud providers={SAMPLE_PROVIDERS} />);

    expect(screen.getByTestId("integration-provider-visual-hud")).toBeTruthy();
    expect(screen.getByText("즉시 실행 1/4개")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 12'] rect")).toHaveLength(4);

    const btn = screen.getByTestId("integration-provider-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 공급자 지표를 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<IntegrationProviderVisualHud providers={SAMPLE_PROVIDERS} />);

    expect(screen.getByText("1/4 executable")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
