// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioBackground3D } from "./StudioBackground3D";
import type { StudioBackground3DProps } from "./StudioBackground3DTypes";

const record = vi.hoisted(() => vi.fn<(event: string) => void>());

vi.mock("./StudioStageCharacterEdit", () => ({ StageCharacterEditProvider: () => null }));
vi.mock("./StudioStageCastArrival", () => ({ StudioStageCastArrival: () => null }));
vi.mock("./StudioBg3dEditorModal", () => ({ StudioBg3dEditorModal: () => null }));
vi.mock("./studio-bg3d-draft-session", () => ({ isStudioBg3dUnappliedDraftEligible: () => false }));
vi.mock("./useStudioBg3dEditor", async () => {
  const { useEffect, useState } = await import("react");
  return {
    useStudioBg3dEditor(props: StudioBackground3DProps) {
      useState(() => { record("장면 읽기"); return null; });
      useEffect(() => () => record("인스턴스 해제"), []);
      record(props.open ? props.sharedStageSessionScopeKey : "닫기 요청");
      return null;
    },
  };
});

afterEach(() => { cleanup(); record.mockClear(); });

it("호스트를 먼저 연결하고 한 번만 장면을 읽으며 닫는 동안에도 편집기 수명을 유지한다", () => {
  function Route({ open, page }: { open: boolean; page: string }) {
    useLayoutEffect(() => { record("호스트 연결"); }, []);
    return <StudioBackground3D open={open} sharedStageSessionScopeKey={page} recoveryScope={null}
      validateRecoveryAccess={async () => true} onInsert={vi.fn()} onClose={vi.fn()} />;
  }
  const view = render(<Route open page="첫 장" />);
  view.rerender(<Route open page="다음 장" />);
  view.rerender(<Route open={false} page="다음 장" />);
  expect(record.mock.calls.flat()).toEqual(["호스트 연결", "장면 읽기", "첫 장", "다음 장", "닫기 요청"]);
  view.unmount();
  expect(record).toHaveBeenLastCalledWith("인스턴스 해제");
});
