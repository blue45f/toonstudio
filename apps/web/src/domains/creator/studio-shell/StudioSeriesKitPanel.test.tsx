// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { readStudioSeriesKit } from "../planning/series-kit-store";

import { StudioSeriesKitPanel } from "./StudioSeriesKitPanel";

vi.mock("../design-platform/StudioDesignPlatformWorkbench", () => ({
  StudioDesignPlatformWorkbench: () => null,
}));

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

describe("작품 스타일을 적어 두는 칸", () => {
  it("편집기에 저절로 적용되거나 예전 버전이 남는다고 하지 않는다", () => {
    // 이 값을 읽는 곳은 이 화면뿐이고, 저장하면 앞서 적은 값을 덮어쓴다.
    const { container } = render(<StudioSeriesKitPanel projectId="series-alpha" locale="ko" />);

    expect(screen.getByRole("heading", { name: "작품 스타일을 적어 두는 곳" })).toBeTruthy();
    expect(container.textContent).toContain("편집기에 저절로 적용되지는 않");
    expect(container.textContent).not.toMatch(/새 버전|저장된 버전/u);
  });

  it("저장하면 이 기기에만 남는다고 알린다", () => {
    render(<StudioSeriesKitPanel projectId="series-alpha" locale="ko" />);

    fireEvent.change(screen.getByRole("textbox", { name: "스타일 이름" }), { target: { value: "달빛 골목 스타일" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(screen.getByRole("status").textContent).toBe("저장했어요. 이 기기에만 남아요.");
    expect(readStudioSeriesKit(window.localStorage, "series-alpha")?.name).toBe("달빛 골목 스타일");
  });

  it("영어 화면에서도 같은 뜻으로 말한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<StudioSeriesKitPanel projectId="series-alpha" locale="en" />);

    expect(screen.getByRole("heading", { name: "Write down this project's style" })).toBeTruthy();
    expect(container.textContent).toContain("They are not applied in the editor");
  });
});
