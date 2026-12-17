// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { handleRadioGroupKeyDown, handleTabListKeyDown } from "./production-roving-selection";

afterEach(() => cleanup());

function TabHarness() {
  const [selected, setSelected] = useState("a");
  return (
    <div role="tablist" aria-label="보기">
      {["a", "b", "c"].map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={selected === id}
          tabIndex={selected === id ? 0 : -1}
          onKeyDown={handleTabListKeyDown}
          onClick={() => setSelected(id)}
        >
          탭 {id}
        </button>
      ))}
    </div>
  );
}

function RadioHarness() {
  const [selected, setSelected] = useState("x");
  return (
    <div role="radiogroup" aria-label="역할">
      {["x", "y"].map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={selected === id}
          tabIndex={selected === id ? 0 : -1}
          onKeyDown={handleRadioGroupKeyDown}
          onClick={() => setSelected(id)}
        >
          역할 {id}
        </button>
      ))}
    </div>
  );
}

describe("production-roving-selection", () => {
  it("탭에서 화살표·Home·End로 선택과 포커스가 함께 이동한다", () => {
    render(<TabHarness />);
    const tabA = screen.getByRole("tab", { name: "탭 a" });
    tabA.focus();
    fireEvent.keyDown(tabA, { key: "ArrowRight" });
    const tabB = screen.getByRole("tab", { name: "탭 b" });
    expect(tabB.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabB);

    fireEvent.keyDown(tabB, { key: "End" });
    expect(screen.getByRole("tab", { name: "탭 c" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "탭 c" }));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "탭 a" }).getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "탭 c" }).getAttribute("aria-selected")).toBe("true");
  });

  it("라디오에서 화살표로 선택과 포커스가 함께 이동한다", () => {
    render(<RadioHarness />);
    const radioX = screen.getByRole("radio", { name: "역할 x" });
    radioX.focus();
    fireEvent.keyDown(radioX, { key: "ArrowDown" });
    const radioY = screen.getByRole("radio", { name: "역할 y" });
    expect(radioY.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(radioY);
  });
});
