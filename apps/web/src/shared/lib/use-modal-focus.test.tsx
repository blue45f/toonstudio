// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { useModalFocus } from "./use-modal-focus";

function Harness({ onEscape }: { readonly onEscape: () => void }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, open, { onEscape });
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>열기</button>
      {open ? (
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="시험 대화상자">
          <button type="button">첫째</button>
          <button type="button" onClick={() => setOpen(false)}>닫기</button>
        </div>
      ) : null}
    </div>
  );
}

describe("useModalFocus", () => {
  it("처음 포커스를 안으로 옮기고 Tab을 가두며 닫으면 트리거로 돌려준다", () => {
    render(<Harness onEscape={() => undefined} />);
    const opener = screen.getByRole("button", { name: "열기" });
    opener.focus();
    fireEvent.click(opener);
    const first = screen.getByRole("button", { name: "첫째" });
    const close = screen.getByRole("button", { name: "닫기" });
    expect(document.activeElement).toBe(first);
    close.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.click(close);
    expect(document.activeElement).toBe(opener);
  });

  it("모달을 연 메뉴 항목이 사라져도 지정한 트리거로 돌아간다", () => {
    function MenuHarness() {
      const [open, setOpen] = useState(false);
      const dialogRef = useRef<HTMLDivElement>(null);
      const triggerRef = useRef<HTMLButtonElement>(null);
      useModalFocus(dialogRef, open, { restoreFocusRef: triggerRef });
      return (
        <div>
          <button ref={triggerRef} type="button">메뉴 열기</button>
          {open ? (
            <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="메뉴 대화상자">
              <button type="button" onClick={() => setOpen(false)}>취소</button>
            </div>
          ) : (
            <button type="button" onClick={() => setOpen(true)}>항목 선택</button>
          )}
        </div>
      );
    }

    render(<MenuHarness />);
    const item = screen.getByRole("button", { name: "항목 선택" });
    item.focus();
    fireEvent.click(item);
    expect(item.isConnected).toBe(false);
    const cancel = screen.getByRole("button", { name: "취소" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.click(cancel);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "메뉴 열기" }));
  });

  it("Escape를 onEscape로 넘긴다", () => {
    const onEscape = vi.fn();
    render(<Harness onEscape={onEscape} />);
    fireEvent.click(screen.getByRole("button", { name: "열기" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});
