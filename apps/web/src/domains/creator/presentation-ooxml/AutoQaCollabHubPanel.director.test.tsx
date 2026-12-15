// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AutoQaCollabHubPanel } from "./AutoQaCollabHubPanel";

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (select: (state: { readonly lang: string }) => unknown) => select({ lang: "ko" }),
}));

vi.mock("../auto-qa-pixel-engine/AutoQaPixelScannerPanel", () => ({
  AutoQaPixelScannerPanel: () => null,
}));

describe("AutoQaCollabHubPanel — 4대 원라인 연출 전달 미리보기", () => {
  afterEach(() => {
    cleanup();
  });

  it("4대 원라인 연출·적용 탭에서 일괄 적용 및 JSON 내보내기 시 전달 미리보기 상태를 갱신한다", async () => {
    await import("./auto-qa-collab-panels-pack");
    await act(async () => {
      render(<AutoQaCollabHubPanel />);
    });

    for (const drawer of document.querySelectorAll('details[data-testid="studio-hub-calm-drawer"]')) {
      (drawer as HTMLDetailsElement).open = true;
    }

    fireEvent.click(screen.getByRole("button", { name: "4대 원라인 연출·적용" }));
    const orchestrator = await screen.findByTestId("studio-oneline-orchestrator-panel", undefined, { timeout: 15_000 });

    fireEvent.click(within(orchestrator).getByRole("button", { name: "4대 연출 일괄 적용" }));
    const handoffPreview = await screen.findByTestId("auto-qa-director-handoff-preview");
    expect(handoffPreview.textContent).toContain("전달용 4대 연출 번들 확정 (4/4 적용");
    expect(handoffPreview.textContent).toContain("카메라·조명:");

    fireEvent.click(within(orchestrator).getByRole("button", { name: "JSON 복사" }));
    const jsonPreview = await screen.findByTestId("auto-qa-director-handoff-json");
    expect(jsonPreview.textContent).toContain("toonstudio.oneline-multi-advisor-bundle.v1");

    fireEvent.click(within(handoffPreview).getByRole("button", { name: "전달 미리보기 비우기" }));
    expect(screen.queryByTestId("auto-qa-director-handoff-preview")).toBeNull();
  });
});
