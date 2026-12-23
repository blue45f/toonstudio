/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioImportProgressNotice, type StudioImportProgressNoticeProps } from "./StudioImportProgressNotice";

const props = (overrides: Partial<StudioImportProgressNoticeProps> = {}): StudioImportProgressNoticeProps => ({
  pendingInterchangeImport: null,
  interchangeImportBusy: false,
  interchangeImportStatus: null,
  psdImportBusy: false,
  psdImportStatus: null,
  dismissPendingInterchangeImport: vi.fn(),
  ...overrides,
});
const converting = { tone: "warn", text: "CLIP 원고 2/24페이지를 바꾸는 중…" } as const;
const reading = { tone: "warn", text: "PSD를 읽는 중…" } as const;

describe("StudioImportProgressNotice", () => {
  afterEach(cleanup);

  it("바꾸는 동안 지금 하는 일을 알리고, 누르면 취소한다", () => {
    const input = props({ interchangeImportBusy: true, interchangeImportStatus: converting, psdImportStatus: reading });
    render(<StudioImportProgressNotice {...input} />);
    expect(screen.getByRole("status").textContent).toBe(converting.text);
    fireEvent.click(screen.getByRole("button", { name: "가져오기 취소" }));
    expect(input.dismissPendingInterchangeImport).toHaveBeenCalledOnce();
  });

  it("PSD를 읽는 동안에도 보인다", () => {
    render(<StudioImportProgressNotice {...props({ psdImportBusy: true, psdImportStatus: reading, interchangeImportStatus: converting })} />);
    expect(screen.getByRole("status").textContent).toBe(reading.text);
  });

  it("끝난 뒤에 남은 결과나, 손실을 확인하는 창이 열려 있을 때는 보이지 않는다", () => {
    const view = render(<StudioImportProgressNotice {...props({ interchangeImportStatus: converting, psdImportStatus: reading })} />);
    expect(view.container.childElementCount).toBe(0);
    const pendingInterchangeImport = { kind: "clip-work" } as unknown as NonNullable<StudioImportProgressNoticeProps["pendingInterchangeImport"]>;
    view.rerender(<StudioImportProgressNotice {...props({ interchangeImportBusy: true, interchangeImportStatus: converting, pendingInterchangeImport })} />);
    expect(view.container.childElementCount).toBe(0);
  });
});
