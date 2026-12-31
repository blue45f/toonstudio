// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCuttoonEditorSessionDialogs } from "./StudioCuttoonEditorSessionDialogs";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { StudioEditorErrorFeedback } from "./StudioModalErrorNotice";

vi.mock("../studio-page-lazy-ui", async () => ({
  StudioFilterDialog: (await import("../filter/StudioFilterDialog")).StudioFilterDialog,
  StudioLayerLiftDialog: () => null,
}));

const SAVE_ERROR = "원고 서버에 연결하지 못했어요.";
const FILTER_ERROR = "필터 대상 이미지가 현재 페이지에 없어요. 다시 선택해 주세요.";

function Harness({ patchResult = true, referenceDenied = false }: { patchResult?: boolean; referenceDenied?: boolean }) {
  const [error, setError] = useState<string | null>(SAVE_ERROR);
  const [session, setSession] = useState<StudioCuttoonEditorViewSession["studioFilterSession"]>(null);
  const idRef = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = () => { idRef.current += 1; setSession(null); };
  const open = () => {
    idRef.current += 1;
    setSession({
      id: idRef.current, target: "image", elementId: "image-1", kind: "motion-blur",
      initialDraft: { kind: "motion-blur", distance: 12, angle: -45 },
      selection: { featherPx: 0, invert: false, subpaths: [{ mode: "add", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }] },
    });
  };
  const s = {
    error, setError, studioFilterSession: session, setStudioFilterSession: setSession,
    studioFilterSessionIdRef: idRef, closeStudioFilterDialog: close, studioRootRef: rootRef,
    studioFilterDialogImage: { id: "image-1", type: "image", src: "" },
    studioFilterApplyBusyRef: { current: false }, studioFilterApplying: false,
    studioFilterPreparationBusy: false, studioFilterDialogMutationLocked: false,
    studioLayerLiftUi: { open: false }, setStudioFilterPreview: vi.fn(),
    elementById: new Map(), modalMobileSheet: null, projectArchiveStatus: null,
    patchEl: (_id: string, _patch: unknown, report?: import("../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter) => {
      if (referenceDenied) { setError("private-image-id: 소재 참조 요소는 서버 정본 연결 후 수정해 주세요."); report?.("offline-reference-requires-online"); return false; }
      return patchResult;
    }, setLastStudioFilterDraft: vi.fn(), setStudioFilterApplying: vi.fn(),
  } as unknown as StudioCuttoonEditorViewSession;
  return <div ref={rootRef}>
    <button onClick={open}>필터 열기</button>
    <StudioEditorErrorFeedback session={s} />
    <StudioCuttoonEditorSessionDialogs {...s} />
  </div>;
}

afterEach(cleanup);

describe("filter session error ownership", () => {
  it("keeps an unrelated editor error visible without copying it into the filter session", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "필터 열기" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByText(SAVE_ERROR)).toBeNull();
    expect(screen.getByText(SAVE_ERROR)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "선택 안에 적용" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(FILTER_ERROR);
    expect(screen.getByText(SAVE_ERROR)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    fireEvent.click(screen.getByRole("button", { name: "필터 열기" }));
    const next = await screen.findByRole("dialog");
    expect(within(next).queryByText(FILTER_ERROR)).toBeNull();
    expect(within(next).queryByText(SAVE_ERROR)).toBeNull();
    expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
  });

  it("shows only the scoped safe reference denial in the retryable modal", async () => {
    const { rerender } = render(<Harness referenceDenied />);
    fireEvent.click(screen.getByRole("button", { name: "필터 열기" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "전체 이미지" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "적용" }));
    expect(within(dialog).getByRole("alert").textContent).toContain("소재 참조 요소는 서버 정본 연결 후 수정해 주세요.");
    expect(within(dialog).getByRole("alert").textContent).not.toContain("private-image-id");
    expect(within(dialog).getByRole("button", { name: "적용" })).not.toHaveProperty("disabled", true);
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    rerender(<Harness patchResult={false} />);
    fireEvent.click(screen.getByRole("button", { name: "필터 열기" }));
    const next = await screen.findByRole("dialog");
    expect(within(next).queryByRole("alert")).toBeNull();
    expect(screen.getByText("private-image-id: 소재 참조 요소는 서버 정본 연결 후 수정해 주세요.")).toBeTruthy();
    fireEvent.click(within(next).getByRole("radio", { name: "전체 이미지" }));
    fireEvent.click(within(next).getByRole("button", { name: "적용" }));
    expect(within(next).getByRole("alert").textContent).toContain("필터를 적용하지 못했어요.");
  });

  it.each([true, false])("preserves the editor error on a whole-image mutation (accepted=%s)", async (patchResult) => {
    render(<Harness patchResult={patchResult} />);
    fireEvent.click(screen.getByRole("button", { name: "필터 열기" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "전체 이미지" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "적용" }));
    expect(screen.getByText(SAVE_ERROR)).toBeTruthy();
    if (patchResult) expect(screen.queryByRole("dialog")).toBeNull();
    else expect(within(dialog).getByRole("alert").textContent).toContain("필터를 적용하지 못했어요.");
  });
});
