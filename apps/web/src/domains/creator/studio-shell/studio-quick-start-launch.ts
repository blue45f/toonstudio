import { getActiveI18nLocale, translateBilingualValueForLocale } from "@/shared/lib/i18n-bilingual-copy";

import { buildStudioModeLaunchHref, resolveStudioModeCreationPlan } from "../workspace/mode-creation-plan";
import {
  createStudioProjectWithInitialDocument,
  reuseOrCreateStudioProjectWithInitialDocument,
} from "../project/project-creation";
import {
  readBrowserHistoryEntrySessionKey,
  readStudioQuickStartReceipt,
  writeStudioQuickStartReceipt,
} from "./studio-mode-project-create-session";

/** 설정 없이 바로 여는 두 가지 시작. 화면마다 같은 목록과 같은 생성 규칙을 쓴다. */
export const STUDIO_QUICK_START_DEFINITIONS = [
  {
    id: "webtoon",
    kind: "webtoon",
    templateId: "webtoon-vertical",
    labelKo: "웹툰 시작하기",
    labelEn: "Start a webtoon",
    titleKo: "새 웹툰",
    titleEn: "New webtoon",
  },
  {
    id: "draw",
    kind: "illustration",
    templateId: "quick-sketch",
    labelKo: "그림 시작하기",
    labelEn: "Start drawing",
    titleKo: "빠른 스케치",
    titleEn: "Quick sketch",
  },
] as const;

export type StudioQuickStartDefinition = (typeof STUDIO_QUICK_START_DEFINITIONS)[number];
export type StudioQuickStartId = StudioQuickStartDefinition["id"];

/**
 * 실제로 저장되는 새 작품을 하나 만들고 그 작품의 에디터 주소를 돌려준다.
 * 사용자가 누른 순간에만 부른다(마운트·미리 받기로는 만들지 않는다). 같은 방문(sessionKey)
 * 안에서 다시 부르면 이미 만든 작품을 다시 쓴다. 이 브라우저에 저장하지 못하면 던진다.
 */
export function launchStudioQuickStart(input: {
  readonly id: StudioQuickStartId;
  readonly locale: string;
  readonly sessionKey: string;
}): string {
  const item = STUDIO_QUICK_START_DEFINITIONS.find((candidate) => candidate.id === input.id);
  if (!item) throw new Error(`Unknown studio quick start: ${input.id}`);
  const plan = resolveStudioModeCreationPlan(item.kind, item.templateId);
  const existingReceipt = readStudioQuickStartReceipt(input.sessionKey, item.id);
  const payload = {
    title: translateBilingualValueForLocale(
      input.locale,
      "domains.creator.studio.shell.StudioQuickStart",
      item.titleKo,
      item.titleEn,
    ),
    kind: item.kind,
    templateId: item.templateId,
    primaryLocale: input.locale,
    document: {
      kind: plan.document.kind,
      defaultWorkspace: plan.document.workspace,
      width: plan.document.width,
      height: plan.document.height,
      pageCount: plan.document.pageCount,
    },
  };
  const result = existingReceipt
    ? reuseOrCreateStudioProjectWithInitialDocument(window.localStorage, existingReceipt, payload, window)
    : createStudioProjectWithInitialDocument(window.localStorage, payload, window);
  writeStudioQuickStartReceipt(input.sessionKey, item.id, {
    projectId: result.project.id,
    documentId: result.document.id,
  });
  return buildStudioModeLaunchHref(result, plan);
}

/**
 * 라우터 훅 없이 부르는 판. 지금 화면의 언어와 브라우저 히스토리 엔트리를 그대로 쓴다.
 * 다른 화면의 링크가 누른 순간에 이 모듈을 늦게 불러와 부른다.
 */
export function startStudioQuickStartInBrowser(id: StudioQuickStartId): string {
  return launchStudioQuickStart({
    id,
    locale: getActiveI18nLocale(),
    sessionKey: readBrowserHistoryEntrySessionKey(),
  });
}
