// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { useManuscriptColorCheck } from "./use-manuscript-color-check";

it("연 단추를 기억하고, 캔버스만 보기나 휴대전화 시트에 가려지면 닫힌다", () => {
  const trigger = document.createElement("button");
  const { result, rerender } = renderHook(({ covered }) => useManuscriptColorCheck(covered), { initialProps: { covered: false } });
  expect(result.current.open).toBe(false);

  act(() => result.current.setOpen(true, trigger));
  expect(result.current.open).toBe(true);
  expect(result.current.triggerRef.current).toBe(trigger);

  rerender({ covered: true });
  expect(result.current.open).toBe(false);
  rerender({ covered: false });
  expect(result.current.open).toBe(false);

  const focused = document.body.appendChild(document.createElement("button"));
  focused.focus();
  act(() => result.current.setOpen(true));
  expect(result.current.triggerRef.current).toBe(focused);
  focused.remove();
});
