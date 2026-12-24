/**
 * §15.3 Help ▸ Current Tool Help — "지금 잡고 있는 도구가 뭘 하는 물건인가".
 *
 * 정직성 규율이 이 파일의 설계를 결정한다. 카탈로그에서 확인할 수 있는 실제 값과
 * 출하된 작성형 Guided Help를 결합하되, 존재하지 않는 문서나 실행 경로를 지어내지 않는다.
 *
 * - 카탈로그의 한국어·영어 라벨과 설명(있으면)
 * - 그 도구가 실제로 주장하는 단축키
 * - CSP·Photoshop·Krita·Procreate 에서 이 도구를 부르던 이름(별칭 실측치)
 * - 통합 검색 색인이 그 이름으로 찾아 주는 관련 명령·속성·패널·튜토리얼
 * - 현재 명령 ID에 실제 작성형 Guided Help 문서가 있는지 여부
 *
 * 관련 항목을 손으로 적지 않고 검색 색인에서 끌어오는 이유: 손으로 적은 표는
 * 기능이 바뀌면 조용히 거짓말이 된다. 색인은 카탈로그가 바뀌면 같이 바뀐다.
 * 작성형 도움말 존재 여부도 같은 이유로 Guided Help 그래프에서 직접 확인한다.
 *
 * 순수 모듈 — React·DOM 없음.
 */

import { STUDIO_COMMAND_CATALOG } from "./studio-command-catalog";
import { currentStudioShortcut } from "./shortcuts/studio-command-shortcut";
import { searchStudio } from "./studio-command-search";
import { studioGuidedHelpArticleForCommand } from "./drawing/guided-help";
import { studioCommandPlace } from "./planning/studio-command-search-place";

import type { StudioCommandCatalogEntry } from "./studio-command-catalog";
import type { StudioSearchEntry } from "./studio-command-search";
import type { TerminologyAlias } from "@toonstudio/studio-command-registry";

export {
  resolveStudioActiveToolCommandId,
  type StudioActiveToolSignals,
} from "./studio-active-tool-command";

/* ------------------------------------------------------------------ view */

export interface StudioToolHelpRelatedItem {
  readonly id: string;
  readonly kind: StudioSearchEntry["kind"];
  readonly label: string;
  readonly location: string;
  readonly shortcut?: string;
  readonly description?: string;
}

export interface StudioToolHelpView {
  readonly commandId: string;
  readonly label: string;
  readonly labelEn: string | null;
  /** 카탈로그가 들고 있는 한 줄 설명. 없으면 `null` — 지어내지 않는다. */
  readonly description: string | null;
  /** 카탈로그에 영어 설명이 따로 있을 때만 있다. */
  readonly descriptionEn: string | null;
  readonly shortcut: string | null;
  /** 화면에서 찾아가는 자리. 예: «메뉴 › 파일». */
  readonly location: string;
  readonly helpNodeId: string;
  /** 이 명령 ID에 연결된 작성형 Guided Help 문서가 실제로 출하됐는가. */
  readonly authoredHelp: boolean;
  readonly aliases: readonly TerminologyAlias[];
  readonly related: readonly StudioToolHelpRelatedItem[];
  readonly tutorialIds: readonly string[];
}

let catalogIndex: Map<string, StudioCommandCatalogEntry> | null = null;

function entryById(commandId: string): StudioCommandCatalogEntry | null {
  catalogIndex ??= new Map(
    STUDIO_COMMAND_CATALOG.map((entry) => [entry.id, entry]),
  );
  return catalogIndex.get(commandId) ?? null;
}

function localized(
  entry: StudioCommandCatalogEntry,
  locale: string,
): { label: string | null; description: string | null } {
  const match = entry.labels.find((label) => label.locale === locale);
  return {
    label: match?.label ?? null,
    description: match?.description ?? null,
  };
}

const RELATED_LIMIT = 8;

/**
 * 카탈로그 + 검색 색인 + 작성형 도움말 그래프에서 실재하는 것만 모아 뷰를 만든다.
 * 모르는 명령 id 면 `null` — 빈 껍데기를 만들어 "도움말이 있다"고 속이지 않는다.
 */
export function buildStudioToolHelp(commandId: string): StudioToolHelpView | null {
  const entry = entryById(commandId);
  if (!entry) return null;

  const ko = localized(entry, "ko");
  const en = localized(entry, "en");
  const label = ko.label ?? en.label ?? entry.id;

  // 색인은 라벨로 조회한다 — 사용자가 도구 이름으로 검색했을 때와 같은 결과를
  // 보여 주는 편이 "검색과 도움말이 다른 말을 한다"는 혼란보다 낫다.
  const outcome = searchStudio(label, { sectionLimit: 4, totalLimit: 16 });
  const related: StudioToolHelpRelatedItem[] = [];
  const tutorialIds: string[] = [];
  for (const section of outcome.sections) {
    for (const result of section.results) {
      const target = result.entry.target;
      if (target.type === "tutorial") tutorialIds.push(target.tutorialId);
      if (result.entry.id === entry.id) continue;
      if (related.length >= RELATED_LIMIT) continue;
      const shortcut = currentStudioShortcut(result.entry.id, result.entry.shortcut);
      related.push({
        id: result.entry.id,
        kind: result.entry.kind,
        label: result.entry.label,
        location: result.entry.location,
        ...(shortcut === undefined ? {} : { shortcut }),
        ...(result.entry.description === undefined
          ? {}
          : { description: result.entry.description }),
      });
    }
  }

  return {
    commandId: entry.id,
    label,
    labelEn: en.label,
    description: ko.description ?? en.description,
    descriptionEn: en.description,
    shortcut: currentStudioShortcut(entry.id, entry.shortcut) ?? null,
    location: studioCommandPlace(entry),
    helpNodeId: entry.helpNodeId,
    authoredHelp: studioGuidedHelpArticleForCommand(entry.id) !== null,
    aliases: entry.aliases,
    related,
    tutorialIds,
  };
}
