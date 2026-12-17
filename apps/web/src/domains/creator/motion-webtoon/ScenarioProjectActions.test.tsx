// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ScenarioProjectActions } from "./ScenarioProjectActions";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);

function props(): ComponentProps<typeof ScenarioProjectActions> {
  return {
    actorId: "author", fileBusy: false,
    project: { busy: false, dirty: false, revision: 0, projects: [{ projectId: "saved", title: "저장한 이야기", revision: 2, updatedAtIso: "2026-12-08T00:00:00Z" }],
      listing: false, refresh: vi.fn(async () => undefined), cancel: vi.fn(), error: null, localWarning: null, localSaving: false, localSaved: false },
    onSave: vi.fn(), onDownload: vi.fn(), onImport: vi.fn(), onCopy: vi.fn(), onOpenProject: vi.fn(),
  };
}

describe("scenario file and save actions", () => {
  it("retains save, JSON download/import, copy, saved project selection and refresh behind explicit menus", () => {
    const input = props();
    const view = render(<ScenarioProjectActions {...input} />);
    expect(screen.getByRole("status").textContent).toBe("새 원고");
    fireEvent.click(screen.getByRole("button", { name: "서버 저장" }));
    fireEvent.click(screen.getByText("파일·사본"));
    fireEvent.click(screen.getByRole("button", { name: "원고 JSON 다운로드" }));
    fireEvent.click(screen.getByRole("button", { name: "새 사본 만들기" }));
    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!fileInput) throw new Error("원고 불러오기 입력이 없어요.");
    const chooseFile = vi.spyOn(fileInput, "click");
    fireEvent.click(screen.getByRole("button", { name: "원고 JSON 복원" }));
    expect(chooseFile).toHaveBeenCalledTimes(1);
    const file = new File(["{}"], "draft.json", { type: "application/json" });
    fireEvent.change(fileInput, { target: { files: [file] } });
    fireEvent.click(screen.getByText("저장한 작품"));
    fireEvent.change(screen.getByRole("combobox", { name: "저장한 작품 불러오기" }), { target: { value: "saved" } });
    fireEvent.click(screen.getByRole("button", { name: "목록 새로고침" }));
    expect(input.onSave).toHaveBeenCalledTimes(1);
    expect(input.onDownload).toHaveBeenCalledTimes(1);
    expect(input.onCopy).toHaveBeenCalledTimes(1);
    expect(input.onImport).toHaveBeenCalledWith(file);
    expect(input.onOpenProject).toHaveBeenCalledWith("saved");
    expect(input.project.refresh).toHaveBeenCalledTimes(1);
  });

  it("keeps errors and cancellation visible while menus are folded and never labels an unsaved draft as saved", () => {
    const input = props();
    const view = render(<ScenarioProjectActions {...input} project={{ ...input.project, busy: true, error: "서버 저장 실패", localWarning: "기기 복구본 확인 필요" }} />);
    expect(screen.getAllByRole("alert").map((el) => el.textContent)).toEqual(["기기 복구본 확인 필요", "서버 저장 실패"]);
    fireEvent.click(screen.getByRole("button", { name: "요청 취소" }));
    expect(input.project.cancel).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: "서버 저장" }) as HTMLButtonElement).disabled).toBe(true);
    view.rerender(<ScenarioProjectActions {...input} actorId={null} />);
    expect(screen.queryByRole("button", { name: "서버 저장" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("게스트 작업 · 다운로드로 보관");
    fireEvent.click(screen.getByRole("button", { name: "원고 다운로드" }));
    expect(input.onDownload).toHaveBeenCalledTimes(1);
  });
});
