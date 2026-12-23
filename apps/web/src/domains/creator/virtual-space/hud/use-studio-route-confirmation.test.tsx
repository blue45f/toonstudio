// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioRouteConfirmation } from "./use-studio-route-confirmation";

afterEach(cleanup);

function Harness({
  href,
  onNavigate,
  onBeforeConfirm,
  onAfterRequest,
}: {
  readonly href: string;
  readonly onNavigate: (to: string) => void;
  readonly onBeforeConfirm: () => void;
  readonly onAfterRequest: () => void;
}) {
  const confirmation = useStudioRouteConfirmation({
    language: "ko",
    onNavigate,
    onBeforeConfirm,
    onAfterRequest,
  });
  return (
    <div>
      <button type="button" onClick={() => confirmation.request({ href, source: "work-launcher" })}>
        이동
      </button>
      {confirmation.element}
    </div>
  );
}

describe("useStudioRouteConfirmation", () => {
  it("스튜디오·프로덕션 내부 작업 경로는 확인 팝업 없이 좌표를 저장하고 즉시 이동한다", () => {
    const onNavigate = vi.fn();
    const onBeforeConfirm = vi.fn();
    const onAfterRequest = vi.fn();
    render(
      <Harness
        href="/studio/p/w1/assets"
        onNavigate={onNavigate}
        onBeforeConfirm={onBeforeConfirm}
        onAfterRequest={onAfterRequest}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "이동" }));
    expect(onAfterRequest).toHaveBeenCalledOnce();
    expect(onBeforeConfirm).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("/studio/p/w1/assets");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("스튜디오 밖 경로로 나갈 때는 기존 확인 대화상자를 열어 실수 이탈을 막는다", () => {
    const onNavigate = vi.fn();
    const onBeforeConfirm = vi.fn();
    const onAfterRequest = vi.fn();
    render(
      <Harness
        href="/discover"
        onNavigate={onNavigate}
        onBeforeConfirm={onBeforeConfirm}
        onAfterRequest={onAfterRequest}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "이동" }));
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
