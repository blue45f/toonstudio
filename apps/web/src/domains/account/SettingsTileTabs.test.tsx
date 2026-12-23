// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SettingsTileTabs } from "./SettingsTileTabs";

const TABS = [
  { id: "display", label: "화면", art: "theme" },
  { id: "data", label: "데이터", art: "drawer" },
] as const;

afterEach(cleanup);

describe("설정 타일의 초점", () => {
  it("옮긴 직후 뒤로 가서 고른 칸이 그대로여도 초점은 고른 칸으로 돌아온다", () => {
    const onChange = vi.fn();
    render(<SettingsTileTabs tabs={TABS} value="data" onChange={onChange} label="설정 영역" idPrefix="settings" />);
    const data = screen.getByRole("tab", { name: "데이터" });
    data.focus();
    fireEvent.keyDown(data, { key: "Home" });
    expect(onChange).toHaveBeenCalledWith("display");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "화면" }));
    fireEvent.popState(window);
    expect(document.activeElement).toBe(data);
  });

  it("초점이 타일 밖에 있으면 뒤로 가도 빼앗지 않는다", () => {
    render(<><button type="button">다른 단추</button><SettingsTileTabs tabs={TABS} value="data" onChange={() => undefined} label="설정 영역" idPrefix="settings" /></>);
    const other = screen.getByRole("button", { name: "다른 단추" });
    other.focus();
    fireEvent.popState(window);
    expect(document.activeElement).toBe(other);
  });
});
