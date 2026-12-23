// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { StudioModalErrorNotice } from "./StudioModalErrorNotice";

afterEach(cleanup);

function Example({ open, mounted = true }: { open: boolean; mounted?: boolean }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(true);
  return <>
    <div data-testid="background" aria-hidden={open ? true : undefined} inert={open || undefined}>
      {error ? <StudioModalErrorNotice dialogRef={open ? dialogRef : null}><div role="alert">원고를 삭제하지 않았어요.<button onClick={() => setError(false)}>닫기</button></div></StudioModalErrorNotice> : null}
    </div>
    {mounted ? <div ref={dialogRef} role="dialog" aria-modal={open ? true : undefined} aria-label="작업 패널" hidden={!open} /> : null}
  </>;
}

describe("StudioModalErrorNotice", () => {
  it("moves the sole actionable alert inside an open modal, not the inert background", async () => {
    render(<Example open />);
    const dialog = screen.getByRole("dialog");
    const alert = await within(dialog).findByRole("alert");
    expect(alert.closest("[inert], [aria-hidden=true]")).toBeNull();
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
    fireEvent.click(within(alert).getByRole("button", { name: "닫기" }));
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });

  it("falls back to the normal rail when the sheet closes, and waits for a lazy dialog mount", async () => {
    const { rerender } = render(<Example open mounted={false} />);
    expect(screen.getByTestId("background").querySelector('[role="alert"]')).not.toBeNull();
    rerender(<Example open />);
    await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("alert")).toBeTruthy());
    rerender(<Example open={false} />);
    expect(within(screen.getByTestId("background")).getByRole("alert")).toBeTruthy();
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });
});
