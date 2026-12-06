import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const pageSource = readFileSync(
  new URL("./StudioModeProjectCreatePage.tsx", import.meta.url),
  "utf8",
);
const summarySource = readFileSync(
  new URL("./StudioCreateLaunchSummary.tsx", import.meta.url),
  "utf8",
);

describe("Studio project start UX contract", () => {
  it("presents device autosave as default and cloud/team backup as optional", () => {
    expect(summarySource).toContain("작업은 이 기기에 자동 저장돼요");
    expect(summarySource).toContain("팀 공유와 클라우드 백업은 작업 중 언제든 연결할 수 있어요");
    expect(pageSource).not.toContain("저장 버튼을 처음 누르면 파일·Google Drive·Dropbox·OneDrive 중에서 고릅니다");
  });

  it("keeps the project start as a visible three-step flow", () => {
    expect(pageSource).toContain("<StudioCreateStepNavigation");
    expect(pageSource).toContain("<StudioCreateStepPanel step={1}");
    expect(pageSource).toContain("<StudioCreateStepPanel step={2}");
    expect(pageSource).toContain("<StudioCreateStepPanel step={3}");
  });

  it("explains why the primary action is disabled when a project name or size is missing", () => {
    expect(summarySource).toContain("<DisabledReason id={CREATE_DISABLED_REASON_ID}");
    expect(summarySource).toContain("프로젝트 이름을 입력해 주세요.");
    expect(summarySource).toContain("<DisabledReason id={CREATE_SIZE_REASON_ID}");
    expect(summarySource).toContain("aria-describedby={reasons}");
  });

  it("preserves the current input and exposes an error alert on creation failure", () => {
    expect(pageSource).toContain("writeStudioCreateSessionDraft");
    expect(summarySource).toContain('role="alert" data-studio-create-error="true"');
  });

  it("summarizes the selected outcome before starting", () => {
    expect(pageSource).toContain("<StudioCreateLaunchSummary");
    expect(summarySource).toContain("이 설정으로 시작해요");
    expect(summarySource).toContain("nextStepLabel");
  });

  it("guards narrow layouts from clipping long labels and actions", () => {
    expect(pageSource).toContain("min-w-0");
    expect(summarySource).toContain("break-words");
    expect(summarySource).toContain("min-h-12 w-full");
  });
});