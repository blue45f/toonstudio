// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { studioSaveSizeNotice } from "../workspace/save-size-limit";
import { StudioEditorErrorFeedback, StudioModalErrorNotice } from "./StudioModalErrorNotice";

afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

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

describe("StudioEditorErrorFeedback", () => {
  function feedback(error: string, failureDuring?: "open" | "export") {
    const calls: string[] = [];
    const session = {
      error, setError: vi.fn(), modalMobileSheet: null, projectArchiveBusy: false,
      projectArchiveStatus: failureDuring && { tone: "bad", text: error, failureDuring },
      setExportMenuOpen: (open: boolean) => { calls.push(`export:${open}`); },
      setMobileSheet: (sheet: string | null) => { calls.push(`sheet:${sheet}`); },
      studioMenubarContentHandlers: { handleExportProjectArchive: async () => { calls.push("archive"); } },
    } as unknown as Parameters<typeof StudioEditorErrorFeedback>[0]["session"];
    render(<StudioEditorErrorFeedback session={session} />);
    return calls;
  }

  it.each([["ko", "아카이브 백업", "내보내기 열기"], ["en", "Archive backup", "Open Export"]] as const)("opens the ways that work when the manuscript is too big to save online (%s)", async (language, archive, open) => {
    useI18n.getState().setLang(language);
    const calls = feedback(studioSaveSizeNotice(20 * 1024 * 1024) ?? "");
    fireEvent.click(await screen.findByRole("button", { name: archive }));
    fireEvent.click(screen.getByRole("button", { name: open }));
    expect(calls).toEqual(["archive", "sheet:null", "export:true"]);
  });

  it("같은 오류 문구라도 내보내기 실패 때는 다른 프로젝트를 열도록 안내하지 않는다", async () => {
    const notice = "프로젝트에서 필요한 모델을 확인할 수 없어요.";
    feedback(notice, "open");
    await waitFor(() => expect(document.querySelector("[data-studio-project-open-recovery]")).toBeTruthy());
    cleanup();
    feedback(notice, "export");
    expect(screen.getByRole("alert").textContent).toContain(notice);
    expect(document.querySelector("[data-studio-project-open-recovery]")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("offers nothing extra for other errors", async () => {
    feedback("서버 초안 저장에 실패했어요.");
    await Promise.resolve();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});
