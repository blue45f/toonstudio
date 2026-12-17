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

/** 모양으로 고르는 다섯 형식. 화면의 순서와 같다. */
export const STUDIO_SHAPE_FORMATS = [
  "vertical-webtoon",
  "cuttoon",
  "page-comic",
  "motion-toon",
  "illustration",
] as const satisfies readonly StudioProjectFormat[];

export type StudioShapeFormat = (typeof STUDIO_SHAPE_FORMATS)[number];

/**
 * 고른 모양의 기본값(이름·크기·첫 템플릿)으로 작품을 하나 만들고 편집기 주소를 돌려준다.
 * 이름·크기·장르는 편집기에서 바꾼다. 같은 방문 안에서 같은 모양을 다시 누르면 만든 작품을 다시 연다.
 * 이 브라우저에 저장하지 못하면 던진다.
 */
export function launchStudioShape(input: {
  readonly format: StudioShapeFormat;
  readonly locale: "ko" | "en";
  readonly sessionKey: string;
  readonly target?: Window;
}): string {
  const target = input.target ?? window;
  const profile = studioProjectFormatProfile(input.format);
  const template = studioProjectFormatTemplate(profile, null);
  const plan = resolveStudioModeCreationPlan(profile.projectKind, template.id);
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
      width: plan.document.width,
      height: plan.document.height,
      dpi: requestedDpi(null),
      pageCount: template.pageCount,
    },
  };
  const receiptKey = `shape:${input.format}`;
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
