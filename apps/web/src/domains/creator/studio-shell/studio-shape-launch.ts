import type { StudioProjectFormat } from "../project/project-definition";
import {
  studioProjectDefinitionFromSelection,
  studioProjectFormatDocumentTitle,
  studioProjectFormatProfile,
  studioProjectFormatTemplate,
} from "../project/project-format-catalog";
import {
  createStudioProjectWithInitialDocument,
  reuseOrCreateStudioProjectWithInitialDocument,
} from "../project/project-creation";
import { ensureStudioSaveProfile } from "../save-first/studio-save-profile";
import { buildStudioModeLaunchHref, resolveStudioModeCreationPlan } from "../workspace/mode-creation-plan";
import { hrefWithFormat, requestedDpi } from "./studio-mode-project-create-helpers";
import { readStudioQuickStartReceipt, writeStudioQuickStartReceipt } from "./studio-mode-project-create-session";

/** 첫 화면에 놓는 핵심 형식 3종(세로 웹툰 · 4컷 SNS · 출판 페이지). */
export const STUDIO_PRIMARY_SHAPE_FORMATS = [
  "vertical-webtoon",
  "cuttoon",
  "page-comic",
] as const satisfies readonly StudioProjectFormat[];

/** 닫힌 "직접 고르기"에 수납하는 추가 형식 2종. */
export const STUDIO_EXTRA_SHAPE_FORMATS = [
  "motion-toon",
  "illustration",
] as const satisfies readonly StudioProjectFormat[];

export type StudioShapeFormat =
  | (typeof STUDIO_PRIMARY_SHAPE_FORMATS)[number]
  | (typeof STUDIO_EXTRA_SHAPE_FORMATS)[number];

/** 첫 화면에서 고른 형식·템플릿·크기를 세부 설정 양식으로 넘긴다. */
export function studioShapeCustomHref(input: {
  readonly format: StudioShapeFormat;
  readonly templateId?: string | null;
  readonly width?: number | null;
  readonly height?: number | null;
}): string {
  const params = new URLSearchParams({ mode: "custom", format: input.format });
  if (input.templateId) params.set("template", input.templateId);
  if (
    input.width !== undefined
    && input.width !== null
    && input.height !== undefined
    && input.height !== null
  ) {
    params.set("width", String(input.width));
    params.set("height", String(input.height));
  }
  return `/studio/new?${params.toString()}`;
}

/**
 * 고른 형식과 템플릿·크기로 작품을 하나 만들고 편집기 주소를 돌려준다.
 * 같은 방문 안에서 같은 선택을 다시 누르면 만든 작품을 다시 연다.
 * 이 브라우저에 저장하지 못하면 던진다.
 */
export function launchStudioShape(input: {
  readonly format: StudioShapeFormat;
  readonly locale: "ko" | "en";
  readonly sessionKey: string;
  readonly templateId?: string | null;
  readonly width?: number | null;
  readonly height?: number | null;
  readonly target?: Window;
}): string {
  const target = input.target ?? window;
  const profile = studioProjectFormatProfile(input.format);
  const template = studioProjectFormatTemplate(profile, input.templateId ?? null);
  const plan = resolveStudioModeCreationPlan(profile.projectKind, template.id);
  const width = input.width ?? plan.document.width;
  const height = input.height ?? plan.document.height;
  const title = input.locale === "ko" ? profile.defaultTitleKo : profile.defaultTitleEn;
  const payload = {
    title,
    kind: profile.projectKind,
    templateId: template.id,
    primaryLocale: input.locale,
    definition: studioProjectDefinitionFromSelection(profile, "serial", "idea", "solo"),
    document: {
      title: studioProjectFormatDocumentTitle(profile.id, title, input.locale),
      kind: plan.document.kind,
      defaultWorkspace: plan.document.workspace,
      width,
      height,
      dpi: requestedDpi(null),
      pageCount: template.pageCount,
    },
  };
  const receiptKey = `shape:${input.format}:${template.id}:${width}x${height}`;
  const existing = readStudioQuickStartReceipt(input.sessionKey, receiptKey);
  const result = existing
    ? reuseOrCreateStudioProjectWithInitialDocument(target.localStorage, existing, payload, target)
    : createStudioProjectWithInitialDocument(target.localStorage, payload, target);
  writeStudioQuickStartReceipt(input.sessionKey, receiptKey, {
    projectId: result.project.id,
    documentId: result.document.id,
  });
  ensureStudioSaveProfile(target.localStorage, result.project.id, {
    provider: "browser",
    autoSave: true,
    createVersions: true,
    target,
  });
  return hrefWithFormat(buildStudioModeLaunchHref(result, plan), profile.id);
}
