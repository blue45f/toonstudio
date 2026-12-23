/** 브러시 편집기를 어디에서 열었는지 주소로 가린다. 편집기의 주소는 `studio-brush-product-model.ts`가 만든다. */

import { createHref, STUDIO_BRUSH_CREATE_ROUTE, STUDIO_BRUSH_LABELS } from "./studio-brush-product-model";

export const STUDIO_BRUSH_LIBRARY_ROUTE = "/studio/assets/brushes";

export type StudioBrushEditorMode = "create" | "edit";
export type StudioBrushEditorContextKind = "draft" | "work" | "remix" | "document" | "brush";

export interface StudioBrushEditorRouteParams {
  readonly workId?: string;
  readonly sourceWorkId?: string;
  readonly brushId?: string;
}

export interface StudioBrushEditorContext {
  readonly kind: StudioBrushEditorContextKind;
  readonly mode: StudioBrushEditorMode;
  readonly scope: string;
  readonly baseHref: string;
  readonly returnHref: string;
  readonly returnLabel: string;
  readonly contextLabel: string;
  readonly workspaceTitle: string;
}

function clean(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function workContext(workId: string): StudioBrushEditorContext {
  const encoded = encodeURIComponent(workId);
  return {
    kind: "work",
    mode: "create",
    scope: `work:${workId}`,
    baseHref: createHref({ context: "work", workId }),
    returnHref: `/studio/work/${encoded}/canvas`,
    returnLabel: "원고로 돌아가기",
    contextLabel: `원고 ${workId}`,
    workspaceTitle: "원고용 브러시 만들기",
  };
}

function remixContext(sourceWorkId: string): StudioBrushEditorContext {
  const encoded = encodeURIComponent(sourceWorkId);
  return {
    kind: "remix",
    mode: "create",
    scope: `remix:${sourceWorkId}`,
    baseHref: createHref({ context: "remix", sourceWorkId }),
    returnHref: `/studio/remix/${encoded}/canvas`,
    returnLabel: "리믹스로 돌아가기",
    contextLabel: `리믹스 ${sourceWorkId}`,
    workspaceTitle: "리믹스용 브러시 만들기",
  };
}

function documentContext(projectId: string, documentId: string): StudioBrushEditorContext {
  const encodedProject = encodeURIComponent(projectId);
  const encodedDocument = encodeURIComponent(documentId);
  return {
    kind: "document",
    mode: "create",
    scope: `document:${projectId}:${documentId}`,
    baseHref: createHref({ context: "document", documentId, projectId }),
    returnHref: `/studio/p/${encodedProject}/d/${encodedDocument}`,
    returnLabel: "원고로 돌아가기",
    contextLabel: `프로젝트 ${projectId} · 문서 ${documentId}`,
    workspaceTitle: "현재 원고용 브러시 만들기",
  };
}

/** Resolve legacy scoped routes and the canonical query-based context into one editor contract. */
export function resolveStudioBrushEditorContext(
  params: StudioBrushEditorRouteParams,
  search = "",
): StudioBrushEditorContext {
  const brushId = clean(params.brushId);
  if (brushId) {
    const encoded = encodeURIComponent(brushId);
    return {
      kind: "brush",
      mode: "edit",
      scope: `brush:${brushId}`,
      baseHref: `/studio/assets/brushes/${encoded}/edit`,
      returnHref: `${STUDIO_BRUSH_LIBRARY_ROUTE}?selected=${encoded}`,
      returnLabel: "브러시 선택으로",
      contextLabel: `브러시 ${brushId}`,
      workspaceTitle: "브러시 전체 편집",
    };
  }

  const routeWorkId = clean(params.workId);
  if (routeWorkId) return workContext(routeWorkId);

  const routeSourceWorkId = clean(params.sourceWorkId);
  if (routeSourceWorkId) return remixContext(routeSourceWorkId);

  const query = new URLSearchParams(search);
  const context = query.get("context");
  if (context === "work") {
    const workId = clean(query.get("workId"));
    if (workId) return workContext(workId);
  }
  if (context === "remix") {
    const sourceWorkId = clean(query.get("sourceWorkId"));
    if (sourceWorkId) return remixContext(sourceWorkId);
  }
  if (context === "document") {
    const projectId = clean(query.get("projectId"));
    const documentId = clean(query.get("documentId"));
    if (projectId && documentId) return documentContext(projectId, documentId);
  }

  return {
    kind: "draft",
    mode: "create",
    scope: "draft",
    baseHref: STUDIO_BRUSH_CREATE_ROUTE,
    returnHref: "/studio/canvas",
    returnLabel: "캔버스로 돌아가기",
    contextLabel: "새 브러시",
    workspaceTitle: STUDIO_BRUSH_LABELS.create,
  };
}
