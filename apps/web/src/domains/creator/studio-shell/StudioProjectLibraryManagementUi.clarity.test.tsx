// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { createDefaultStudioSaveProfile, type StudioSaveProfile } from "../save-first/studio-save-profile";
import { createStudioProject } from "../project/project-library-store";
import { StudioProjectLibraryCompactCard } from "./StudioProjectLibraryCompactCard";
import { StudioProjectRenameForm, StudioProjectSaveBadge } from "./StudioProjectLibraryManagementUi";
import { studioProjectLibraryDateLabel } from "./studio-project-library-management-model";

const MANUAL_AT = "2026-10-01T02:00:00.000Z";
const METADATA_AT = "2026-11-11T03:00:00.000Z";
const OPENED_AT = "2026-11-20T05:00:00.000Z";
const noop = () => {};

// 앱이 실제로 그리는 목록 카드(StudioProjectLibraryCompactCard)로 저장 정보 표현을 확인한다.
function renderCard(profile: StudioSaveProfile) {
  const project = createStudioProject(window.localStorage, { id: profile.projectId, title: "메타데이터 확인", kind: "webtoon", createdAt: OPENED_AT });
  return render(<MemoryRouter><StudioProjectLibraryCompactCard
    project={project} profile={profile} locale="ko" authUserId={null} checked={false}
    temporary={false} localFileSaved={false} busy={false}
    continueHref="/studio/test-document" resumeSummary={null} resumeExact={false}
    overviewHref="/studio/test-overview" storageHref={`/studio?view=storage&project=${project.id}`}
    onToggle={noop} onTouch={noop} onOpenSave={noop} onSavePackage={noop}
    onDuplicate={noop} onArchive={noop} onTrash={noop}
  /></MemoryRouter>);
}

beforeEach(() => { window.localStorage.clear(); useI18n.setState({ lang: "ko" }); });
afterEach(() => { cleanup(); window.localStorage.clear(); useI18n.setState({ lang: "ko" }); });

describe("프로젝트 목록의 저장 정보 표현", () => {
  it("브라우저 작업의 분류를 자동저장 완료로 표현하지 않는다", () => {
    const profile = createDefaultStudioSaveProfile("browser-work", { now: METADATA_AT });
    const { container } = render(<StudioProjectSaveBadge profile={profile} locale="ko" />);
    expect(screen.getByText("임시 작업", { exact: true })).toBeTruthy();
    expect(container.textContent).not.toMatch(/자동저장|저장됨|완료|백업/u);
  });

  it("프로필의 synced 메타데이터만으로 저장 성공을 단정하지 않는다", () => {
    const base = createDefaultStudioSaveProfile("configured-work", { provider: "local-file", now: METADATA_AT });
    const profile: StudioSaveProfile = {
      ...base,
      lastManualSaveAt: MANUAL_AT,
      bindings: base.bindings.map((binding) => ({ ...binding, syncState: "synced", connectionRequired: false, lastSyncedAt: MANUAL_AT })),
    };
    const { container } = render(<StudioProjectSaveBadge profile={profile} locale="ko" />);
    expect(screen.getByText("프로젝트", { exact: true })).toBeTruthy();
    expect(container.textContent).not.toMatch(/저장됨|완료|안전|백업|실패|충돌/u);
    expect(container.querySelector(".text-success, .text-warning, .text-danger")).toBeNull();
  });

  it.each([
    ["error", "저장 오류 확인 필요"],
    ["conflict", "저장 충돌 확인 필요"],
  ] as const)("보고된 %s 상태에는 확인할 문제를 직접 표시한다", (syncState, label) => {
    const base = createDefaultStudioSaveProfile("attention-work", { provider: "local-file", now: METADATA_AT });
    const profile: StudioSaveProfile = { ...base, bindings: base.bindings.map((binding) => ({ ...binding, syncState })) };
    renderCard(profile);
    // 확인할 문제는 카드 면(⋯ 메뉴 밖)에 저장 상태로 가는 링크로 바로 보인다.
    const attention = screen.getByRole("link", { name: label });
    expect(attention.closest("details")).toBeNull();
    expect(attention.getAttribute("href")).toBe("/studio?view=storage&project=attention-work");
  });

  it("연결이 필요한 저장소는 중립 프로필과 구분하여 연결 필요를 표시한다", () => {
    const profile = createDefaultStudioSaveProfile("pending-work", { provider: "google-drive", now: METADATA_AT });
    render(<StudioProjectSaveBadge profile={profile} locale="ko" />);
    expect(screen.getByText("저장소 연결 필요", { exact: true })).toBeTruthy();
  });

  it("카드의 관리를 펼치면 마지막으로 연 시각만 보여 주며 프로필의 정식 저장 시각을 완료로 오인시키지 않는다", () => {
    const profile: StudioSaveProfile = {
      ...createDefaultStudioSaveProfile("metadata-only", { provider: "local-file", now: METADATA_AT }),
      lastManualSaveAt: MANUAL_AT,
    };
    const { container } = renderCard(profile);
    const manage = screen.getByLabelText("메타데이터 확인 작업 관리");
    const menu = manage.closest("details");
    expect(menu?.open).toBe(false);
    fireEvent.click(manage);
    expect(menu?.open).toBe(true);
    expect(screen.getByText(`마지막 열기 ${studioProjectLibraryDateLabel(OPENED_AT, "ko")}`).closest("details")).toBe(menu);
    expect(container.textContent).not.toContain(studioProjectLibraryDateLabel(MANUAL_AT, "ko"));
    expect(container.textContent).not.toContain(studioProjectLibraryDateLabel(METADATA_AT, "ko"));
    expect(screen.queryByText("마지막 정식 저장", { exact: true })).toBeNull();
  });
});

describe("⋯ 메뉴가 여는 이름 바꾸기 입력", () => {
  it("열리면 입력에 초점을 두고 Enter로 저장하며 Esc로 취소하고 빈 이름은 거부한다", () => {
    const onRename = vi.fn(() => true);
    const onClose = vi.fn();
    const view = render(<StudioProjectRenameForm title="첫 원고" onRename={onRename} onClose={onClose} />);
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: "작품 이름" });
    expect(input.value).toBe("첫 원고");
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: "바뀐 이름" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    view.unmount();
    render(<StudioProjectRenameForm title="첫 원고" onRename={onRename} onClose={onClose} />);
    const again = screen.getByRole<HTMLInputElement>("textbox", { name: "작품 이름" });
    fireEvent.change(again, { target: { value: "" } });
    fireEvent.submit(again.closest("form")!);
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("이름을 비워 둘 수 없어요.");
    expect(again.getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(again, { target: { value: " 두 번째 원고 " } });
    fireEvent.submit(again.closest("form")!);
    expect(onRename).toHaveBeenCalledWith("두 번째 원고");
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("저장소가 거절하면 입력을 닫지 않고 다시 시도를 안내하며 영어 모드에는 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const onClose = vi.fn();
    render(<StudioProjectRenameForm title="Draft" onRename={() => false} onClose={onClose} />);
    const input = screen.getByRole("textbox", { name: "Work name" });
    fireEvent.change(input, { target: { value: "Next" } });
    fireEvent.submit(input.closest("form")!);
    expect(screen.getByRole("alert").textContent).toBe("Couldn't rename the work. Please try again.");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Work name" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
