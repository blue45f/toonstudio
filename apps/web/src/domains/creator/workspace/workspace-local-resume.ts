import { readStudioProjectLibrary, type StudioProjectLibraryEntry } from "../project/project-library-reader";
import { resolveStudioProjectResumeTarget } from "../project/project-resume-target";
import { studioLibraryRecentWork } from "../studio-shell/studio-library-recent-work";

export interface LocalResume {
  readonly href: string;
  readonly title: string;
}

/** 작품 목록과 같은 기준으로 이 기기에서 계속 그릴 작품 한 건을 고른다. */
export function readLocalResume(storage: Storage, locale: "ko" | "en"): LocalResume | null {
  const resumeTarget = (project: StudioProjectLibraryEntry) =>
    resolveStudioProjectResumeTarget(storage, project, locale);
  const [recent] = studioLibraryRecentWork(readStudioProjectLibrary(storage).projects, resumeTarget, 1);
  return recent ? { href: resumeTarget(recent).href, title: recent.title } : null;
}
