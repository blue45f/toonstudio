// @vitest-environment jsdom

import { createProductionWorkflowProfile } from "@toonstudio/contracts/production-workflow";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createProductionDemoProject } from "./production-demo";
import { ProductionOperationsControlWorkspace } from "./ProductionOperationsControlWorkspace";

import type { ExternalReviewAccess } from "@toonstudio/contracts/production";
import type { ProductionClientCommand } from "./production-api";

afterEach(() => cleanup());

function renderWorkspace() {
  const execute = vi.fn(async (_command: ProductionClientCommand, _message: string) => undefined);
  render(
    <ProductionOperationsControlWorkspace
      aggregate={createProductionDemoProject()}
      execute={execute}
      canEdit
      canManage
    />,
  );
  return execute;
}

/** 운영 화면은 한 줄씩 놓이고, 누르면 판으로 열린다. 열려 있던 판은 먼저 닫는다. */
function openView(label: string) {
  const opened = screen.queryByRole("dialog");
  if (opened) fireEvent.click(within(opened).getByRole("button", { name: "닫기" }));
  const more = screen.queryByRole("button", { name: "더 보기" });
  if (more) fireEvent.click(more);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}`, "u") }));
  return screen.getByRole("dialog", { name: label });
}

describe("ProductionOperationsControlWorkspace", () => {
  it("lists 5 core views first, reveals 4 more on demand and opens each view with Korean labels", () => {
    renderWorkspace();
    expect(screen.getByRole("region", { name: "운영 센터" })).toBeTruthy();
    expect(screen.queryByText("Production OS")).toBeNull();

    for (const label of ["일정 회복", "개인 작업함", "근무 캘린더", "컷 분배", "연재 계획"]) {
      expect(screen.getByRole("button", { name: new RegExp(label, "u") })).toBeTruthy();
    }
    const more = screen.getByRole("button", { name: "더 보기" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /분석·예산/u })).toBeNull();

    fireEvent.click(more);
    for (const label of ["외부 검수", "자동화·알림", "분석·예산", "저장된 보기"]) {
      expect(screen.getByRole("button", { name: new RegExp(label, "u") })).toBeTruthy();
    }
    openView("일정 회복");
    expect(screen.getByRole("heading", { name: "일정 회복 계획" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "핵심 일정과 여유 시간" })).toBeTruthy();
    openView("분석·예산");
    expect(screen.getByRole("heading", { name: "공정 병목 분석" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "예산·정산 전망" })).toBeTruthy();
  });

  it("persists calendar, automation and saved-view records through guarded commands", async () => {
    const execute = renderWorkspace();

    openView("근무 캘린더");
    fireEvent.change(screen.getByLabelText("주간 가용 시간"), { target: { value: "32" } });
    fireEvent.click(screen.getByRole("button", { name: "근무 캘린더 저장" }));
    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "upsert-operations-record",
        record: expect.objectContaining({ kind: "resource-calendar" }),
      }),
      expect.any(String),
    ));

    openView("자동화·알림");
    fireEvent.click(screen.getByRole("button", { name: "규칙 저장" }));
    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "upsert-operations-record",
        record: expect.objectContaining({ kind: "automation-rule" }),
      }),
      expect.any(String),
    ));

    openView("저장된 보기");
    fireEvent.click(screen.getByRole("button", { name: "현재 보기 저장" }));
    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "upsert-operations-record",
        record: expect.objectContaining({ kind: "saved-view" }),
      }),
      expect.any(String),
    ));
  });

  it("keeps all management mutations disabled for read-only users", () => {
    render(
      <ProductionOperationsControlWorkspace
        aggregate={createProductionDemoProject()}
        execute={vi.fn(async () => undefined)}
        canEdit={false}
        canManage={false}
      />,
    );
    openView("근무 캘린더");
    expect((screen.getByRole("button", { name: "근무 캘린더 저장" }) as HTMLButtonElement).disabled).toBe(true);
    openView("자동화·알림");
    expect((screen.getByRole("button", { name: "규칙 저장" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("submits automation outputs as one atomic production command", async () => {
    const base = createProductionDemoProject();
    const assignmentId = base.assignments[0]!.id;
    const aggregate = {
      ...base,
      automationRules: [{
        id: "automation-rule-atomic-ui",
        projectId: base.projectId,
        name: "마감 경과 알림",
        trigger: "due-passed" as const,
        conditions: [],
        actions: [{
          type: "notify" as const,
          assignmentIds: [assignmentId],
          urgency: "critical" as const,
          message: "마감이 지났습니다.",
        }],
        failurePolicy: "require-review" as const,
        enabled: true,
        revision: 1,
        lastEvaluatedAt: null,
        createdByAssignmentId: assignmentId,
        updatedAt: "2026-09-17T00:00:00.000Z",
      }],
    };
    const execute = vi.fn(async (_command: ProductionClientCommand, _message: string) => undefined);
    render(
      <ProductionOperationsControlWorkspace
        aggregate={aggregate}
        execute={execute}
        canEdit
        canManage
      />,
    );

    openView("자동화·알림");
    fireEvent.click(screen.getByRole("button", { name: "활성 규칙 실행" }));
    expect(execute).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "표시된 업무와 알림만 저장하는 것을 확인했어요." }));
    fireEvent.click(screen.getByRole("button", { name: "미리보기 확인 후 적용" }));

    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "apply-automation-execution",
        evaluatedRules: expect.arrayContaining([
          expect.objectContaining({ id: "automation-rule-atomic-ui", revision: 2 }),
        ]),
        notifications: expect.any(Array),
        tasks: expect.any(Array),
      }),
      expect.stringContaining("하나의 변경"),
    ));
  });


  it("requires an explicit opt-in before exposing original review evidence links", async () => {
    const execute = renderWorkspace();

    openView("외부 검수");
    const allowDownload = screen.getByLabelText(/원본 자료 링크 허용/u);
    expect((allowDownload as HTMLInputElement).checked).toBe(false);
    fireEvent.click(allowDownload);
    fireEvent.click(screen.getByRole("button", { name: "외부 검수 링크 만들기" }));

    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "upsert-operations-record",
        record: expect.objectContaining({
          kind: "external-review-access",
          value: expect.objectContaining({
            permissions: expect.arrayContaining(["view", "comment", "approve", "download"]),
          }),
        }),
      }),
      expect.any(String),
    ));
  });

  it("creates a link with the chosen permission preset and expiry preset", async () => {
    const execute = renderWorkspace();

    openView("외부 검수");
    const permissionSelects = screen.getAllByLabelText("권한");
    fireEvent.change(permissionSelects[0] as HTMLSelectElement, { target: { value: "viewer" } });
    fireEvent.click(screen.getByRole("button", { name: /^30일$/u }));
    fireEvent.click(screen.getByRole("button", { name: "외부 검수 링크 만들기" }));

    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "upsert-operations-record",
        record: expect.objectContaining({
          kind: "external-review-access",
          value: expect.objectContaining({ permissions: ["view"] }),
        }),
      }),
      expect.any(String),
    ));
    const [, message] = execute.mock.calls[0] as [ProductionClientCommand, string];
    expect(message).toContain("외부 검수 링크를 만들었어요.");
    const command = execute.mock.calls[0]![0] as Extract<ProductionClientCommand, { type: "upsert-operations-record" }>;
    const value = (command.record as { value: { expiresAt: string } }).value;
    const days = (Date.parse(value.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThan(31);
  });

  it("changes an active link's permissions and extends its expiry", async () => {
    const execute = vi.fn(async (_command: ProductionClientCommand, _message: string) => undefined);
    const demo = createProductionDemoProject();
    const access: ExternalReviewAccess = {
      id: "external-review-1",
      projectId: demo.projectId,
      scope: { kind: "project", id: demo.projectId, ancestors: [] },
      label: "편집부 최종 검수",
      tokenDigest: "digest",
      submissionIds: ["submission-1"],
      permissions: ["view", "comment", "approve"],
      watermark: true,
      expiresAt: "2099-01-01T00:00:00.000Z",
      status: "active",
      createdByAssignmentId: "assignment-producer",
      createdAt: "2026-09-29T00:00:00.000Z",
      lastAccessedAt: null,
      responses: [],
    };
    render(
      <ProductionOperationsControlWorkspace
        aggregate={{ ...demo, externalReviewAccesses: [access] }}
        execute={execute}
        canEdit
        canManage
      />,
    );

    openView("외부 검수");
    expect(screen.getByText("편집부 최종 검수")).toBeTruthy();
    expect(screen.getByText("활성")).toBeTruthy();
    const permissionSelects = screen.getAllByLabelText("권한");
    expect(permissionSelects).toHaveLength(2);
    fireEvent.change(permissionSelects[1]!, { target: { value: "viewer" } });
    fireEvent.click(screen.getByRole("button", { name: "7일 연장" }));
    fireEvent.click(screen.getByRole("button", { name: "변경 저장" }));

    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "upsert-operations-record",
        record: expect.objectContaining({
          kind: "external-review-access",
          value: expect.objectContaining({ id: "external-review-1", permissions: ["view"] }),
        }),
      }),
      expect.stringContaining("설정을 변경했어요."),
    ));
    const command = execute.mock.calls[0]![0] as Extract<ProductionClientCommand, { type: "upsert-operations-record" }>;
    const value = (command.record as { value: { expiresAt: string } }).value;
    expect(Date.parse(value.expiresAt)).toBeGreaterThan(Date.parse("2026-10-06T00:00:00.000Z"));
  });

  it("외부 검수자가 남긴 응답을 글과 함께 보이고, 회수한 링크의 응답도 남긴다", () => {
    const demo = createProductionDemoProject();
    const hostile = '<img src=x onerror="alert(1)"> https://evil.example/login';
    const access: ExternalReviewAccess = {
      id: "external-review-1", projectId: demo.projectId, scope: { kind: "project", id: demo.projectId, ancestors: [] },
      label: "편집부 최종 검수", tokenDigest: "digest", submissionIds: ["submission-1"], permissions: ["view", "comment"],
      watermark: true, expiresAt: "2099-01-01T00:00:00.000Z", status: "active", createdByAssignmentId: "assignment-producer",
      createdAt: "2026-09-29T00:00:00.000Z", lastAccessedAt: null,
      responses: [
        { id: "response-1", reviewerName: "김편집", decision: "request-changes", note: "[pin: img2 70%, 40%] 말풍선 간격을 넓혀 주세요", createdAt: "2026-09-30T00:00:00.000Z" },
        { id: "response-2", reviewerName: "모르는 사람", decision: "comment", note: hostile, createdAt: "2026-10-01T00:00:00.000Z" },
      ],
    };
    const revoked: ExternalReviewAccess = { ...access, id: "external-review-2", label: "지난달 검수", status: "revoked",
      responses: [{ id: "response-3", reviewerName: "이피디", decision: "approve", note: "좋아요", createdAt: "2026-09-01T00:00:00.000Z" }] };
    render(
      <ProductionOperationsControlWorkspace
        aggregate={{ ...demo, externalReviewAccesses: [revoked, access] }}
        execute={vi.fn(async () => undefined)}
        canEdit
        canManage
      />,
    );

    const view = within(openView("외부 검수"));
    expect(view.getByText("말풍선 간격을 넓혀 주세요")).toBeTruthy();
    expect(view.getByText("이미지 2 · 가로 70% · 세로 40%")).toBeTruthy();
    expect(view.getByText(hostile).children).toHaveLength(0);
    expect(view.queryByRole("link")).toBeNull();
    // 회수한 링크는 설정을 바꿀 수 없지만 받은 응답은 읽을 수 있다.
    expect(view.getByText("좋아요")).toBeTruthy();
    const closed = view.getByText("지난달 검수").closest("div.rounded-xl");
    if (!(closed instanceof HTMLElement)) throw new Error("회수한 검수 카드 누락");
    expect((within(closed).getByRole("button", { name: "접근 즉시 회수" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("revokes an active external review link", async () => {
    const execute = vi.fn(async (_command: ProductionClientCommand, _message: string) => undefined);
    const demo = createProductionDemoProject();
    const access: ExternalReviewAccess = {
      id: "external-review-1",
      projectId: demo.projectId,
      scope: { kind: "project", id: demo.projectId, ancestors: [] },
      label: "편집부 최종 검수",
      tokenDigest: "digest",
      submissionIds: ["submission-1"],
      permissions: ["view"],
      watermark: true,
      expiresAt: "2026-10-06T00:00:00.000Z",
      status: "active",
      createdByAssignmentId: "assignment-producer",
      createdAt: "2026-09-29T00:00:00.000Z",
      lastAccessedAt: null,
      responses: [],
    };
    render(
      <ProductionOperationsControlWorkspace
        aggregate={{ ...demo, externalReviewAccesses: [access] }}
        execute={execute}
        canEdit
        canManage
      />,
    );

    openView("외부 검수");
    fireEvent.click(screen.getByRole("button", { name: "접근 즉시 회수" }));

    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "upsert-operations-record",
        record: expect.objectContaining({
          kind: "external-review-access",
          value: expect.objectContaining({ id: "external-review-1", status: "revoked" }),
        }),
      }),
      expect.any(String),
    ));
  });

  it("localizes schedule process keys in Korean when schedule inputs are complete", () => {
    const demo = createProductionDemoProject();
    const resourceCalendars = demo.assignments.map((assignment) => ({
      id: `cal-${assignment.id}`,
      projectId: demo.projectId,
      assignmentId: assignment.id,
      timezone: "Asia/Seoul",
      weeklyHours: 40,
      dailyHours: 8,
      workingWeekdays: [1, 2, 3, 4, 5],
      exceptions: [],
      revision: 1,
      updatedAt: "2026-09-29T00:00:00.000Z",
    }));
    render(
      <ProductionOperationsControlWorkspace
        aggregate={{ ...demo, resourceCalendars }}
        execute={vi.fn(async () => undefined)}
        canEdit
        canManage
      />,
    );
    openView("일정 회복");
    const table = screen.getByRole("table");
    expect(table.textContent).toMatch(/콘티|선화|채색|배경/u);
    expect(table.textContent).not.toMatch(/line-art|storyboard|color|background/u);
  });

  it("컷 범위 배정 시 팀 공정 프로필 단계를 따르고 새 작업을 draft 상태로 만든다", async () => {
    const demo = createProductionDemoProject();
    const aggregate = {
      ...demo,
      workflowProfile: createProductionWorkflowProfile(demo.projectId, "solo", demo.updatedAt),
    };
    const execute = vi.fn(async (_command: ProductionClientCommand, _message: string) => undefined);
    render(
      <ProductionOperationsControlWorkspace
        aggregate={aggregate}
        execute={execute}
        canEdit
        canManage
      />,
    );

    const dialog = within(openView("컷 분배"));
    fireEvent.change(dialog.getByLabelText("회차"), { target: { value: "episode-12" } });
    fireEvent.click(dialog.getByRole("button", { name: "선택 범위 업무로 배정" }));
    await waitFor(() => expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "upsert-task-batch",
        tasks: expect.arrayContaining([
          expect.objectContaining({ status: "draft", processKey: "line-art" }),
        ]),
      }),
      expect.any(String),
    ));
  });

});
