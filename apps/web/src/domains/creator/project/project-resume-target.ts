import { readStudioProjectDocuments } from "./project-document-store";
import { studioDocumentWorkspaceById } from "./document-workspace";
import {
  readStudioExactResumeContext,
  studioExactResumeHref,
  studioExactResumeSummary,
  type StudioExactResumeStorage,
} from "../workspace/exact-resume-context";

import type { StudioProjectLibraryEntry } from "./project-library-store";

export interface StudioProjectResumeTarget {
  readonly href: string;
  readonly documentId: string | null;
  readonly summary: string | null;
  readonly exact: boolean;
}

export function resolveStudioProjectResumeTarget(
  storage: StudioExactResumeStorage,
  project: StudioProjectLibraryEntry,
  locale: "ko" | "en",
): StudioProjectResumeTarget {
  const overviewHref = `/studio/p/${encodeURIComponent(project.id)}/overview`;
  try {
    const documents = readStudioProjectDocuments(storage, project.id).documents;
    const document = documents.find((candidate) =>
      candidate.id === project.lastOpenedDocumentId && candidate.status === "active")
      ?? documents.find((candidate) => candidate.status === "active")
      ?? documents.find((candidate) =>
        candidate.id === project.lastOpenedDocumentId && candidate.status !== "trashed")
      ?? documents.find((candidate) => candidate.status !== "trashed")
      ?? null;
    if (!document) {
      return {
        href: overviewHref,
        documentId: null,
        summary: null,
        exact: false,
      };
    }
    const rawContext = readStudioExactResumeContext(storage, project.id, document.id);
    const context = rawContext && document.allowedWorkspaces.includes(rawContext.workspace)
      ? rawContext
      : null;
    const workspace = context?.workspace ?? document.defaultWorkspace;
    const workspaceDefinition = studioDocumentWorkspaceById(workspace);
    return {
      href: studioExactResumeHref({
        projectId: project.id,
        documentId: document.id,
        workspace,
        context,
      }),
      documentId: document.id,
      summary: context
        ? studioExactResumeSummary(context, locale, document.title, { includeZoom: false })
        : `${document.title} · ${locale === "ko" ? workspaceDefinition.labelKo : workspaceDefinition.labelEn}`,
      exact: Boolean(context),
    };
  } catch {
    return {
      href: overviewHref,
      documentId: null,
      summary: null,
      exact: false,
    };
  }
}
