// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { validatePlanningRevision, validateProjectBrief, type ProjectBrief } from "@toonstudio/contracts/production";
import { ProductionBriefAudienceSettings } from "./ProductionBriefAudienceSettings";
import type { ProductionCommandExecutor } from "./production-command-execution";
import { createProductionDemoProject } from "./production-demo";

afterEach(cleanup);
function brief(status: ProjectBrief["status"] = "draft"): ProjectBrief {
  const value = createProductionDemoProject().projectBriefs[0];
  if (!value) throw new Error("sample brief missing");
  return { ...value, status, revision: 3 };
}
function mount(value: ProjectBrief, execute = vi.fn<ProductionCommandExecutor>(async () => {}), canEdit = true) {
  return { execute, ...render(<ProductionBriefAudienceSettings brief={value} projectId={value.projectId} revision={9} execute={execute} canEdit={canEdit} />) };
}
function changeFields() {
  fireEvent.click(screen.getByRole("button", { name: "장르·독자 편집" }));
  fireEvent.change(screen.getByLabelText("장르"), { target: { value: " 판타지\n미스터리\n판타지\n" } });
  fireEvent.change(screen.getByLabelText("대상 독자"), { target: { value: "성인 독자\n\n장편 판타지 독자" } });
}

describe("작품 개요 장르·대상 독자 편집", () => {
  it("실제 project-brief 명령과 기대 프로젝트 revision을 보내고 나머지 개요를 유지한다", async () => {
    const source = brief();
    const { execute } = mount(source);
    changeFields();
    expect(execute).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "장르·독자 저장" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    const call = execute.mock.calls[0];
    const command = call?.[0];
    if (!command || command.type !== "upsert-planning-record" || command.record.kind !== "project-brief") throw new Error("brief command missing");
    expect(command.record.value).toMatchObject({
      ...source, revision: 4, genreKeys: ["판타지", "미스터리"], audience: ["성인 독자", "장편 판타지 독자"], createdAt: expect.any(String),
    });
    expect(call?.[2]).toEqual({ expectedRevision: 9 });
    expect(validatePlanningRevision(source, command.record.value)).toEqual([]);
    expect(validateProjectBrief(command.record.value)).toEqual([]);
  });
  it.each(["approved", "locked"] as const)("%s 개요는 승인 증빙 없이 새 초안으로 포크하며 기존 내용을 바꾸지 않는다", async (status) => {
    const source = brief(status);
    const original = JSON.stringify(source);
    const { execute } = mount(source);
    changeFields();
    fireEvent.click(screen.getByRole("button", { name: "장르·독자 저장" }));
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    const command = execute.mock.calls[0]?.[0];
    if (!command || command.type !== "upsert-planning-record" || command.record.kind !== "project-brief") throw new Error("brief command missing");
    expect(command.record.value.id).not.toBe(source.id);
    expect(command.record.value).toMatchObject({ revision: 4, status: "draft", approvedByAssignmentIds: [], title: source.title, synopsis: source.synopsis });
    expect(validatePlanningRevision(null, command.record.value)).toEqual([]);
    expect(JSON.stringify(source)).toBe(original);
  });
  it("보기 전용·보관된 개요는 편집할 수 없다", () => {
    const view = mount(brief(), vi.fn<ProductionCommandExecutor>(async () => {}), false);
    expect(screen.queryByRole("button", { name: "장르·독자 편집" })).toBeNull();
    view.unmount();
    mount(brief("archived"));
    expect(screen.queryByRole("button", { name: "장르·독자 편집" })).toBeNull();
  });
  it("항목 길이 제한을 넘어가면 서버 명령을 보내지 않는다", () => {
    const { execute } = mount(brief());
    changeFields();
    fireEvent.change(screen.getByLabelText("장르"), { target: { value: "가".repeat(121) } });
    fireEvent.click(screen.getByRole("button", { name: "장르·독자 저장" }));
    expect(screen.getByRole("alert").textContent).toContain("120자");
    expect(execute).not.toHaveBeenCalled();
  });
  it("저장 거절 후 입력을 보존하고 취소는 추가 명령 없이 닫는다", async () => {
    const execute = vi.fn<ProductionCommandExecutor>().mockRejectedValue(new Error("revision conflict"));
    mount(brief(), execute);
    changeFields();
    fireEvent.click(screen.getByRole("button", { name: "장르·독자 저장" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("저장하지 못"));
    expect(screen.getByLabelText("대상 독자").getAttribute("disabled")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByLabelText("대상 독자")).toBeNull();
    expect(execute).toHaveBeenCalledTimes(1);
  });
  it("편집 중 새 기획서가 들어오면 오래된 초안을 저장하지 않는다", () => {
    const source = brief();
    const { execute, rerender } = mount(source);
    changeFields();
    rerender(<ProductionBriefAudienceSettings brief={{ ...source, revision: 4 }} projectId={source.projectId} revision={10} execute={execute} canEdit />);
    expect(screen.getByRole("alert").textContent).toContain("기획서가 변경");
    expect(screen.getByRole("button", { name: "장르·독자 저장" }).getAttribute("disabled")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "장르·독자 저장" }));
    expect(execute).not.toHaveBeenCalled();
  });
});
