// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { createDefaultStudioSaveProfile } from "../save-first/studio-save-profile";
import { createStudioProject } from "../project/project-library-store";
import { StudioProjectLibraryResumeCard } from "./StudioProjectLibraryResumeCard";

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("StudioProjectLibraryResumeCard 3D 틸트 표지 및 도메인 안료 데이터 훅", () => {
  it("최근 원고 카드에 3D 스테이지 표지와 도메인 종류 속성을 부여하고 단일 이어서 작업 계약을 유지한다", () => {
    const project = createStudioProject(window.localStorage, {
      id: "proj-cuttoon-1",
      title: "네 컷 산책 일기",
      kind: "webtoon",
      createdAt: "2026-12-01T09:00:00.000Z",
    });
    const profile = createDefaultStudioSaveProfile(project.id, { now: "2026-12-01T09:00:00.000Z" });

    const { container } = render(
      <MemoryRouter>
        <StudioProjectLibraryResumeCard
          project={project}
          profile={profile}
          authUserId={null}
          locale="ko"
          resumeHref="/studio/canvas?project=proj-cuttoon-1"
          overviewHref="/studio/projects/proj-cuttoon-1"
          onResume={() => {}}
          resumeSummary="1화 3컷 작업 중"
        />
      </MemoryRouter>,
    );

    const region = screen.getByRole("region", { name: "최근 작업 빠른 이어하기" });
    expect(region.getAttribute("data-project-kind")).toBe("webtoon");

    const tiltCover = container.querySelector("[data-studio-resume-tilt-cover='true']");
    expect(tiltCover).toBeTruthy();
    expect(tiltCover?.classList.contains("atelier-stage-3d")).toBe(true);

    const continueLink = screen.getByRole("link", { name: "이어서 작업: 네 컷 산책 일기" });
    expect(continueLink.getAttribute("href")).toBe("/studio/canvas?project=proj-cuttoon-1");
  });
});
