// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { StudioDetailSection } from "./StudioDetailSection";

afterEach(cleanup);

it("keeps an edited draft and its mounted input when settings are collapsed and reopened", () => {
  render(<StudioDetailSection title="설정" summary={0}><label>메모<input defaultValue="" /></label></StudioDetailSection>);
  const summary = screen.getByText("설정").closest("summary");
  const details = summary?.closest("details");
  if (!summary || !details) throw new Error("설정 펼침 요소가 없어요.");
  expect(details.open).toBe(false);
  expect(screen.getByText("0")).toBeTruthy();
  fireEvent.click(summary);
  expect(details.open).toBe(true);
  const input = screen.getByLabelText("메모") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "이어 쓰는 설정" } });
  fireEvent.click(summary);
  expect(details.open).toBe(false);
  fireEvent.click(summary);
  expect(details.open).toBe(true);
  expect(screen.getByLabelText("메모")).toBe(input);
  expect(input.value).toBe("이어 쓰는 설정");
  expect(document.getElementById(summary.getAttribute("aria-controls") ?? "")?.contains(input)).toBe(true);
});
