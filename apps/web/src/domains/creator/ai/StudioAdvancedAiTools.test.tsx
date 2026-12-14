// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import {
  DEFAULT_UNIFIED_AI_AUX_SETTINGS,
  lockUnifiedAiAuxSecrets,
  saveUnifiedAiAuxSettings,
} from "@/shared/ai/unified-ai-settings";

import { StudioAdvancedAiTools } from "./StudioAdvancedAiTools";

afterEach(() => { cleanup(); lockUnifiedAiAuxSecrets(); vi.unstubAllGlobals(); });

function renderTools(userId?: string) {
  const view = render(
    <MemoryRouter>
      <StudioAdvancedAiTools userId={userId} />
    </MemoryRouter>,
  );
  const details = view.container.querySelector<HTMLDetailsElement>(
    '[data-studio-advanced-ai-tools="true"]',
  );
  expect(details).not.toBeNull();
  expect(view.queryByRole("tabpanel")).toBeNull();
  details!.open = true;
  fireEvent(details!, new Event("toggle"));
  return view;
}

describe("StudioAdvancedAiTools", () => {
  it("starts with the non-destructive local stroke proposal workflow", () => {
    renderTools();

    expect(screen.getByRole("tab", { name: /획 제안/u }).getAttribute("aria-selected"))
      .toBe("true");
    expect(screen.getByRole("tabpanel", { name: /획 제안/u }).textContent)
      .toMatch(/원본 획은 자동으로 수정하지 않아요/u);
  });


  it("mounts advanced runtimes only after the disclosure opens", () => {
    const view = render(
      <MemoryRouter>
        <StudioAdvancedAiTools />
      </MemoryRouter>,
    );

    expect(view.queryByRole("tabpanel")).toBeNull();
    expect(view.container.querySelector('[data-studio-advanced-ai-tools="true"]')?.getAttribute("open"))
      .toBeNull();
  });

  it("supports keyboard tab navigation with instance-safe ids", () => {
    renderTools();
    const stroke = screen.getByRole("tab", { name: /획 제안/u });
    const threeD = screen.getByRole("tab", { name: /AI 3D/u });

    expect(stroke.id).not.toBe(threeD.id);

    const home = new KeyboardEvent("keydown", {
      key: "Home",
      bubbles: true,
      cancelable: true,
    });
    fireEvent(stroke, home);
    expect(home.defaultPrevented).toBe(true);
    expect(stroke.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(stroke, { key: "End" });
    expect(threeD.getAttribute("aria-selected")).toBe("true");
    expect(threeD.getAttribute("tabindex")).toBe("0");

    fireEvent.keyDown(threeD, { key: "ArrowRight" });
    expect(stroke.getAttribute("aria-selected")).toBe("true");
    expect(stroke.getAttribute("tabindex")).toBe("0");
  });

  it("explains login and personal-key requirements for in-app API generation", () => {
    renderTools();

    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));

    expect(screen.getByRole("tabpanel", { name: /AI 3D/u }).textContent)
      .toMatch(/개인 키|자동 전환하지 않습니다/u);
    expect(screen.getByRole("button", { name: "로그인하고 계속" })).not.toBeNull();
  });

  it("개인 API 키 없이 Agent 생성과 기존 GLB 가져오기를 새 탭으로 안내한다", () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    renderTools("agent-credit-user");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    for (const [name, href] of [["Meshy Agent 열기", "https://www.meshy.ai/discover"], ["GLB 가져오기", "/studio/bg3d"], ["Blender 연동", "/studio/engines"]]) {
      const link = screen.getByRole("link", { name });
      expect(link.getAttribute("href")).toBe(href);
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
    expect(screen.getByText(/크레딧 사용은 Meshy 사이트에서 진행해요/u)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "3D 생성 시작" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Meshy 키만 있어도 3D 생성 화면과 연결된 공급자를 표시한다", () => {
    saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS, meshyApiKey: "fixture-meshy-key" });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json([])));
    renderTools("meshy-user");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    expect(screen.getByRole("button", { name: "3D 생성 시작" })).not.toBeNull();
    expect(screen.getByRole<HTMLOptionElement>("option", { name: "Meshy" }).selected).toBe(true);
    expect(screen.queryByRole("option", { name: "Hyper3D / Rodin" })).toBeNull();
    expect(screen.getByRole("tabpanel", { name: /AI 3D/u }).textContent).toContain("Tripo Studio 구독 크레딧은 별도");
  });

  it("여러 개인 키가 연결되면 각 공급자를 선택할 수 있다", () => {
    saveUnifiedAiAuxSettings({ ...DEFAULT_UNIFIED_AI_AUX_SETTINGS,
      tripoApiKey: "fixture-tripo-key", meshyApiKey: "fixture-meshy-key", varcoApiKey: "fixture-varco-key" });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json([])));
    renderTools("many-provider-user");
    fireEvent.click(screen.getByRole("tab", { name: /AI 3D/u }));
    for (const name of ["Meshy", "Tripo Developer", "VARCO 3D"]) expect(screen.getByRole("option", { name })).not.toBeNull();
  });
});
