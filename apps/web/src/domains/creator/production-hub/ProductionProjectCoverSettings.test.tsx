// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import type { ProductionCommandExecutor } from "./production-command-execution";
import type { PreparedProductionProjectCover } from "./production-project-cover-upload";
import { createProductionDemoProject } from "./production-demo";
import { ProductionProjectCoverSettings } from "./ProductionProjectCoverSettings";

type ExecuteCommand = ProductionCommandExecutor;

const upload = vi.hoisted(() => ({
  prepare: vi.fn<(projectId: string, file: File, signal: AbortSignal) => Promise<PreparedProductionProjectCover>>(),
}));
vi.mock("./production-project-cover-upload", async () => ({
  ...await vi.importActual<typeof import("./production-project-cover-upload")>("./production-project-cover-upload"),
  prepareProductionProjectCoverUpload: upload.prepare,
}));
const prepared: PreparedProductionProjectCover = {
  coverImageUrl: "data:image/png;base64,AA==", width: 16, height: 12, byteSize: 1, mimeType: "image/png",
};
beforeEach(() => upload.prepare.mockReset().mockResolvedValue(prepared));
afterEach(() => cleanup());

function aggregateWith(coverImageUrl: string | null): ProductionProjectAggregate {
  return { ...createProductionDemoProject(), coverImageUrl };
}

describe("ProductionProjectCoverSettings", () => {
  it("표지가 있으면 미리보기를 보여주고 지우면 set-project-cover(null)를 보낸다", async () => {
    const execute = vi.fn<ExecuteCommand>(async () => {});
    render(
      <ProductionProjectCoverSettings
        aggregate={aggregateWith("https://example.test/cover.png")}
        execute={execute}
        canEdit
      />,
    );
    const preview = document.querySelector("img");
    expect(preview?.getAttribute("src")).toBe("https://example.test/cover.png");
    fireEvent.click(screen.getByRole("button", { name: "표지 지우기" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    expect(execute.mock.calls[0]?.[0]).toEqual({ type: "set-project-cover", coverImageUrl: null });
  });

  it("표지가 없을 때 입력한 주소를 저장하면 set-project-cover 명령을 보낸다", async () => {
    const execute = vi.fn<ExecuteCommand>(async () => {});
    render(
      <ProductionProjectCoverSettings aggregate={aggregateWith(null)} execute={execute} canEdit />,
    );
    const input = screen.getByLabelText("표지 이미지 주소");
    fireEvent.change(input, { target: { value: "https://example.test/new-cover.png" } });
    fireEvent.click(screen.getByRole("button", { name: "표지 저장" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    expect(execute.mock.calls[0]?.[0]).toEqual({
      type: "set-project-cover",
      coverImageUrl: "https://example.test/new-cover.png",
    });
  });

  it("https도 data:image도 아닌 주소는 명령 없이 검증 오류를 보인다", () => {
    const execute = vi.fn<ExecuteCommand>(async () => {});
    render(
      <ProductionProjectCoverSettings aggregate={aggregateWith(null)} execute={execute} canEdit />,
    );
    fireEvent.change(screen.getByLabelText("표지 이미지 주소"), {
      target: { value: "http://example.test/cover.png" },
    });
    fireEvent.click(screen.getByRole("button", { name: "표지 저장" }));
    expect(screen.getByRole("alert").textContent).toContain("https://");
    expect(execute).not.toHaveBeenCalled();
  });

  it("편집 권한이 없으면 입력과 저장 버튼을 보이지 않는다", () => {
    render(
      <ProductionProjectCoverSettings
        aggregate={aggregateWith("https://example.test/cover.png")}
        execute={vi.fn(async () => {})}
        canEdit={false}
      />,
    );
    expect(screen.queryByLabelText("표지 이미지 주소")).toBeNull();
    expect(screen.queryByRole("button", { name: "표지 저장" })).toBeNull();
    expect(screen.queryByRole("button", { name: "표지 지우기" })).toBeNull();
  });
});

describe("대표 표지 파일 업로드와 명시 저장", () => {
  it("서버 준비 뒤 미리보기만 보여 주고 저장을 눌러야 정본 명령을 보낸다", async () => {
    const aggregate = aggregateWith(null);
    const execute = vi.fn<ExecuteCommand>(async () => {});
    render(<ProductionProjectCoverSettings aggregate={aggregate} execute={execute} canEdit />);
    const file = new File(["png"], "my-cover.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("표지 이미지 파일"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByAltText("저장 전 표지 미리보기").getAttribute("src")).toBe(prepared.coverImageUrl));
    expect(upload.prepare).toHaveBeenCalledWith(aggregate.projectId, file, expect.any(AbortSignal));
    expect(execute).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "표지 저장" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    expect(execute.mock.calls[0]?.[0]).toEqual({ type: "set-project-cover", coverImageUrl: prepared.coverImageUrl });
    expect(execute.mock.calls[0]?.[2]).toEqual({ expectedRevision: aggregate.revision });
  });
  it("5MiB 초과 파일과 미지원 형식은 업로드하지 않는다", () => {
    const execute = vi.fn<ExecuteCommand>(async () => {});
    render(<ProductionProjectCoverSettings aggregate={aggregateWith(null)} execute={execute} canEdit />);
    fireEvent.change(screen.getByLabelText("표지 이미지 파일"), { target: { files: [new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" })] } });
    expect(screen.getByRole("alert").textContent).toContain("5MiB");
    fireEvent.change(screen.getByLabelText("표지 이미지 파일"), { target: { files: [new File(["gif"], "a.gif", { type: "image/gif" })] } });
    expect(screen.getByRole("alert").textContent).toContain("GIF");
    expect(upload.prepare).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
  it("취소한 업로드의 늦은 응답을 미리보기나 정본에 적용하지 않는다", async () => {
    let finish: ((value: PreparedProductionProjectCover) => void) | undefined;
    const pending = new Promise<PreparedProductionProjectCover>((resolve) => { finish = resolve; });
    upload.prepare.mockReturnValue(pending);
    const execute = vi.fn<ExecuteCommand>(async () => {});
    render(<ProductionProjectCoverSettings aggregate={aggregateWith(null)} execute={execute} canEdit />);
    fireEvent.change(screen.getByLabelText("표지 이미지 파일"), { target: { files: [new File(["png"], "a.png", { type: "image/png" })] } });
    fireEvent.click(screen.getByRole("button", { name: "파일 준비 취소" }));
    expect(upload.prepare.mock.calls[0]?.[2].aborted).toBe(true);
    if (!finish) throw new Error("upload resolver missing");
    const resolve = finish;
    await act(async () => { resolve(prepared); await pending; });
    expect(screen.queryByAltText("저장 전 표지 미리보기")).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  });
  it("프로젝트를 바꾸면 이전 프로젝트의 준비 응답을 버린다", async () => {
    let finish: ((value: PreparedProductionProjectCover) => void) | undefined;
    const pending = new Promise<PreparedProductionProjectCover>((resolve) => { finish = resolve; });
    upload.prepare.mockReturnValue(pending);
    const execute = vi.fn<ExecuteCommand>(async () => {});
    const view = render(<ProductionProjectCoverSettings aggregate={aggregateWith(null)} execute={execute} canEdit />);
    fireEvent.change(screen.getByLabelText("표지 이미지 파일"), { target: { files: [new File(["png"], "a.png", { type: "image/png" })] } });
    view.rerender(<ProductionProjectCoverSettings aggregate={{ ...aggregateWith(null), projectId: "other-project" }} execute={execute} canEdit />);
    expect(upload.prepare.mock.calls[0]?.[2].aborted).toBe(true);
    if (!finish) throw new Error("upload resolver missing");
    const resolve = finish;
    await act(async () => { resolve(prepared); await pending; });
    expect(screen.queryByAltText("저장 전 표지 미리보기")).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  });
  it("파일 준비·정본 저장 오류를 성공으로 표시하지 않는다", async () => {
    const execute = vi.fn<ExecuteCommand>().mockRejectedValue(new Error("revision conflict"));
    render(<ProductionProjectCoverSettings aggregate={aggregateWith(null)} execute={execute} canEdit />);
    upload.prepare.mockRejectedValueOnce(new Error("corrupt image"));
    const input = screen.getByLabelText("표지 이미지 파일");
    fireEvent.change(input, { target: { files: [new File(["bad"], "bad.png", { type: "image/png" })] } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("준비하지 못"));
    expect(execute).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { files: [new File(["png"], "a.png", { type: "image/png" })] } });
    await waitFor(() => expect(screen.getByAltText("저장 전 표지 미리보기")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "표지 저장" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("저장하지 못"));
    expect(screen.getByAltText("저장 전 표지 미리보기")).toBeTruthy();
  });
  it("보기 전용 및 샘플 화면은 서버 파일 업로드 입력을 노출하지 않는다", () => {
    const execute = vi.fn<ExecuteCommand>(async () => {});
    const view = render(<ProductionProjectCoverSettings aggregate={aggregateWith(null)} execute={execute} canEdit={false} />);
    expect(screen.queryByLabelText("표지 이미지 파일")).toBeNull();
    view.rerender(<ProductionProjectCoverSettings aggregate={aggregateWith(null)} execute={execute} canEdit isDemo />);
    expect(screen.queryByLabelText("표지 이미지 파일")).toBeNull();
    expect(upload.prepare).not.toHaveBeenCalled();
  });
});
