// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { exportWithStudioDraftChoice, setStudioDraftExportChoice } from "../export/studio-draft-export";
import { StudioDestructiveConfirmHost } from "../workspace/StudioDestructiveConfirmHost";
import { useStudioMenuPopoverDismiss } from "./runtime/useStudioMenuPopoverDismiss";
import { StudioDrawingClarityExport } from "./StudioDrawingClarityExport";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

vi.mock("../export/StudioExportMenuPanel", () => ({
  StudioExportMenuPanel: ({ onRequestCloseAndReturn, setExportFormat }: {
    onRequestCloseAndReturn: () => void;
    setExportFormat: (format: string) => void;
  }) => (
    <div data-studio-export-menu-panel="true">
      <button type="button" onClick={onRequestCloseAndReturn}>창 닫기</button>
      <button type="button" onClick={() => setExportFormat("webp")}>WebP</button>
    </div>
  ),
}));
vi.mock("../export/StudioImageLayerExportSection", () => ({ StudioImageLayerExportSection: () => null }));
vi.mock("../export/StudioPromoHandoffSection", () => ({ StudioPromoHandoffSection: () => null }));

/** 편집기처럼 여는 단추 셋과 캔버스를 두고, 편집기가 늘 달아 두는 Esc 처리기까지 함께 단다. */
function ExportHost({ menuButtonHidden = false }: { readonly menuButtonHidden?: boolean }) {
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(true);
  const [format, setFormat] = useState("png");
  const triggerRef = useRef<HTMLElement | null>(null);
  const editorExportMenuRef = useRef<HTMLDivElement>(null);
  useStudioMenuPopoverDismiss({
    open, triggerRef: editorExportMenuRef, panelSelector: "[data-studio-export-menu-panel]", onDismiss: () => setOpen(false),
  });
  const openFrom = (trigger: HTMLElement) => { triggerRef.current = trigger; setOpen(true); };
  const page = { id: "page-1", elements: [] };
  const session = {
    activePage: page, pages: [page], studioMenubarPageLabels: ["1페이지"], studioMenubarContentHandlers: {},
    // 편집기처럼 그릴 때마다 새 함수를 넘긴다.
    setExportMenuOpen: (next: boolean) => setOpen(next), exportFormat: format, setExportFormat: setFormat,
  } as unknown as StudioCuttoonEditorViewSession;
  return (
    <>
      <span hidden={menuButtonHidden}><button type="button" data-studio-clarity-menu-trigger="true">메뉴</button></span>
      {menuOpen ? (
        <button type="button" onClick={(event) => { openFrom(event.currentTarget); setMenuOpen(false); }}>메뉴 속 내보내기</button>
      ) : null}
      <button type="button" data-studio-clarity-export-btn="true" onClick={(event) => openFrom(event.currentTarget)}>내보내기</button>
      <output aria-label="고른 형식">{format}</output>
      <canvas aria-label="원고" />
      {open ? <StudioDrawingClarityExport session={session} triggerRef={triggerRef} /> : null}
    </>
  );
}

async function openPanelFrom(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  const close = await screen.findByRole("button", { name: "창 닫기" });
  await waitFor(() => expect(document.activeElement).toBe(close));
  return close;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  // jsdom은 화면 배치를 계산하지 않는다. 숨긴 상자 안의 단추만 자리가 없는 것으로 친다.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this: HTMLElement) {
    return (this.closest("[hidden]") ? [] : [new DOMRect(0, 0, 44, 44)]) as unknown as DOMRectList;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("내보내기 창의 초점", () => {
  it("창 안에서 값을 바꿔도 누른 단추에 남는다", async () => {
    render(<ExportHost />);
    await openPanelFrom("내보내기");
    const webp = screen.getByRole("button", { name: "WebP" });
    webp.focus();
    fireEvent.click(webp);
    await waitFor(() => expect(screen.getByLabelText("고른 형식").textContent).toBe("webp"));
    expect(document.activeElement).toBe(webp);
  });
});

describe("내보내기 창 위에 뜬 물음", () => {
  it("마우스로 답해도 내보내기 창이 닫히지 않아 하던 내보내기가 끝까지 간다", async () => {
    render(<><ExportHost /><StudioDestructiveConfirmHost /></>);
    await openPanelFrom("내보내기");
    const exported = exportWithStudioDraftChoice(1, async () => "내보냄");
    const answer = await screen.findByRole("button", { name: "밑그림 빼고 내보내기" });
    fireEvent.pointerDown(answer);
    fireEvent.click(answer);
    await expect(exported).resolves.toBe("내보냄");
    expect(screen.getByRole("button", { name: "창 닫기" })).toBeTruthy();
    setStudioDraftExportChoice("ask");
    // 캔버스를 누르면 전처럼 닫힌다.
    fireEvent.pointerDown(screen.getByLabelText("원고"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "창 닫기" })).toBeNull());
  });
});

describe("내보내기 창을 닫은 뒤의 초점", () => {
  it.each([
    ["Esc", (close: HTMLElement) => fireEvent.keyDown(close, { key: "Escape" })],
    ["닫기 단추", (close: HTMLElement) => fireEvent.click(close)],
  ])("%s로 닫으면 연 단추로 돌아온다", async (_way, closeWith) => {
    render(<ExportHost />);
    closeWith(await openPanelFrom("내보내기"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "창 닫기" })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "내보내기" }));
  });

  it.each([
    ["메뉴 단추", false, "메뉴"],
    ["메뉴 단추가 안 보이면 내보내기 단추", true, "내보내기"],
  ])("메뉴 항목으로 연 창은 그 항목이 사라졌으므로 %s로 돌아온다", async (_target, menuButtonHidden, expected) => {
    render(<ExportHost menuButtonHidden={menuButtonHidden} />);
    fireEvent.keyDown(await openPanelFrom("메뉴 속 내보내기"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "창 닫기" })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: expected }));
  });

  it("캔버스를 눌러 닫으면 초점을 단추로 옮기지 않아 다음 단축키가 단추로 가지 않는다", async () => {
    render(<ExportHost />);
    await openPanelFrom("내보내기");
    fireEvent.pointerDown(screen.getByLabelText("원고"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "창 닫기" })).toBeNull());
    expect(document.activeElement).toBe(document.body);
  });
});
