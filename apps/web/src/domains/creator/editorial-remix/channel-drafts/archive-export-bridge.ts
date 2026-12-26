/**
 * Fresh Ideas v2.3 Workspace Export Bridge & Closed-Loop Idea Bank Helpers.
 * Produces RFC-4180 Google Sheets CSV (+ UTF-8 BOM download variant), Google Docs Markdown + 4-Seed Appendix,
 * and composable/filterable/reopenable Idea Bank records.
 */

import { SUPPORTED_CHANNEL_OPTIONS } from "./korean-localization";
import type { AnyLensId, TargetChannelId } from "../contracts";
import type { FreshIdeaLensCardV2 } from "../lenses/orthogonal-lenses";
import {
  deidentifyInternalDraftText,
  type IdeaBankSpreadsheetRow,
  type ModeCEcosystemBundle,
} from "./distribution-quality";

export const IDEA_BANK_LIMIT = 200;

export type IdeaBankStatusFilter = "All" | IdeaBankSpreadsheetRow["draftStatus"];

export interface StoredIdeaBankRecord extends IdeaBankSpreadsheetRow {
  readonly id: string;
  readonly savedAtIso: string;
}

const VALID_ANY_LENS_IDS = new Set<string>([
  "contrarian-take",
  "personal-story-hook",
  "data-evidence-angle",
  "practical-playbook",
  "what-they-missed",
  "historical-parallel",
  "failure-autopsy",
  "cross-domain-analogy",
  "three-year-backcast",
  "unit-economics",
  "myth-vs-reality",
  "workflow-stack",
  "uncomfortable-tradeoff",
  "scale-10x-01x",
]);

const SUPPORTED_CHANNEL_IDS = new Set<string>(SUPPORTED_CHANNEL_OPTIONS.map((opt) => opt.id));

function escapeCsvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, " ");
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeIdeaBankCsv(
  rows: readonly IdeaBankSpreadsheetRow[],
  options?: { readonly deidentify?: boolean },
): string {
  const fmt = (text: string) => (options?.deidentify ? deidentifyInternalDraftText(text) : text);
  const header = [
    "Date",
    "Source Title & URL",
    "Lens ID",
    "1-Line Headline",
    "Target Persona & Channel",
    "Effort Tag",
    "Draft Status",
  ].join(",");

  const body = rows.map((row) =>
    [
      row.dateIso,
      fmt(row.sourceTitleAndUrl),
      row.lensId,
      fmt(row.headlineKo),
      fmt(row.targetPersonaAndChannel),
      row.effortTagKo,
      row.draftStatus,
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  return [header, ...body].join("\n");
}

/** Excel·Numbers·Sheets 한글 깨짐 방지를 위한 UTF-8 BOM 포함 CSV 직렬화. */
export function serializeIdeaBankCsvWithBom(
  rows: readonly IdeaBankSpreadsheetRow[],
  options?: { readonly deidentify?: boolean },
): string {
  return `\uFEFF${serializeIdeaBankCsv(rows, options)}`;
}

/** 로컬 아이디어 뱅크의 상태(`All`/`Seed`/`Drafted`/`Published`) 및 키워드 검색 필터링. */
export function filterStoredIdeaBankRecords(
  records: readonly StoredIdeaBankRecord[],
  options?: {
    readonly statusFilter?: IdeaBankStatusFilter;
    readonly query?: string;
  },
): readonly StoredIdeaBankRecord[] {
  const statusFilter = options?.statusFilter ?? "All";
  const normalizedQuery = (options?.query ?? "").trim().toLocaleLowerCase("ko-KR");

  return Object.freeze(
    records.filter((record) => {
      if (statusFilter !== "All" && record.draftStatus !== statusFilter) {
        return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        record.lensId,
        record.headlineKo,
        record.sourceTitleAndUrl,
        record.targetPersonaAndChannel,
        record.effortTagKo,
      ]
        .join(" ")
        .toLocaleLowerCase("ko-KR");
      return haystack.includes(normalizedQuery);
    }),
  );
}

export function buildStructuredGoogleDocMarkdown(
  bundle: ModeCEcosystemBundle,
  options?: {
    readonly deidentify?: boolean;
    readonly customFusion?: {
      readonly combinedLabelKo: string;
      readonly top40HookFrameKo: string;
      readonly bottom60ProofResolutionKo: string;
    };
  },
): string {
  const fmt = (text: string) => (options?.deidentify ? deidentifyInternalDraftText(text) : text);
  const { googleDocExportPayload, serializedSeries } = bundle;
  const activeFusion = options?.customFusion ?? bundle.hybridFusion;
  const lines = [
    `# ${fmt(googleDocExportPayload.titleKo)}`,
    "",
    "## 본문 초안 (Mode B)",
    "",
    fmt(googleDocExportPayload.mainDraftKo),
    "",
    `## 40/60 하이브리드 결합 (${fmt(activeFusion.combinedLabelKo)})`,
    "",
    fmt(activeFusion.top40HookFrameKo),
    "",
    fmt(activeFusion.bottom60ProofResolutionKo),
    "",
    "## 부록 1 · 잔여 4개 아이디어 씨앗 (후속 연재용)",
    "",
    ...googleDocExportPayload.appendixRemainingSeedsKo.map((seed) => `- ${fmt(seed)}`),
    "",
    `## 부록 2 · ${serializedSeries.length}부작 연재 커리큘럼`,
    "",
    ...serializedSeries.map(
      (ep) => `${ep.partNumber}. ${fmt(ep.episodeTitleKo)} — ${fmt(ep.cliffhangerBridgeKo)}`,
    ),
  ];
  return lines.join("\n");
}

function isIdeaBankRecord(value: unknown): value is StoredIdeaBankRecord {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return ["id", "savedAtIso", "dateIso", "sourceTitleAndUrl", "lensId", "headlineKo",
    "targetPersonaAndChannel", "effortTagKo"].every((key) => typeof row[key] === "string")
    && (row.draftStatus === "Seed" || row.draftStatus === "Drafted" || row.draftStatus === "Published");
}

export function parseIdeaBankSnapshot(parsed: unknown): readonly StoredIdeaBankRecord[] {
  if (!Array.isArray(parsed) || parsed.length > IDEA_BANK_LIMIT || !parsed.every(isIdeaBankRecord)) {
    throw new Error("아이디어 뱅크 저장 형식이 올바르지 않아요.");
  }
  return parsed;
}

export function appendIdeaBankRows(
  existing: readonly StoredIdeaBankRecord[],
  rows: readonly IdeaBankSpreadsheetRow[],
  nowIso: string,
): readonly StoredIdeaBankRecord[] {
  const existingKeys = new Set(existing.map((item) => JSON.stringify([item.lensId, item.headlineKo])));
  const existingIds = new Set(existing.map((item) => item.id));
  const additions: StoredIdeaBankRecord[] = [];
  let idSuffix = existing.length + 1;
  for (const row of rows) {
    const key = JSON.stringify([row.lensId, row.headlineKo]);
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    let id: string;
    do {
      id = `gfi-${row.dateIso}-${row.lensId}-${idSuffix++}`;
    } while (existingIds.has(id));
    existingIds.add(id);
    additions.push({ ...row, id, savedAtIso: nowIso });
  }
  return Object.freeze([...additions, ...existing].slice(0, IDEA_BANK_LIMIT));
}

export function updateIdeaBankRecordStatus(
  existing: readonly StoredIdeaBankRecord[],
  recordId: string,
  nextStatus: IdeaBankSpreadsheetRow["draftStatus"],
): readonly StoredIdeaBankRecord[] {
  if (!existing.some((item) => item.id === recordId)) {
    throw new Error("변경할 아이디어를 찾을 수 없어요.");
  }
  return Object.freeze(existing.map((item) =>
    item.id === recordId ? { ...item, draftStatus: nextStatus } : item,
  ));
}

export function removeIdeaBankRecord(
  existing: readonly StoredIdeaBankRecord[],
  recordId: string,
): readonly StoredIdeaBankRecord[] {
  if (!existing.some((item) => item.id === recordId)) {
    throw new Error("삭제할 아이디어를 찾을 수 없어요.");
  }
  return Object.freeze(existing.filter((item) => item.id !== recordId));
}

/** 저장된 `sourceTitleAndUrl`에서 제목과 `https://...` URL을 무손실 분리한다. */
function extractIdeaBankSourceParts(sourceTitleAndUrl: string): {
  readonly titleKo: string;
  readonly url: string;
} {
  const match = /^(.*?)\s*\((https?:\/\/[^\s]+)\)\s*$/iu.exec(sourceTitleAndUrl.trim());
  if (match) {
    return Object.freeze({
      titleKo: match[1]!.trim() || "복원된 아이디어 원문",
      url: match[2]!.trim(),
    });
  }
  return Object.freeze({
    titleKo: sourceTitleAndUrl.trim() || "복원된 아이디어 원문",
    url: "",
  });
}

export function buildIdeaBankSourceDraft(record: StoredIdeaBankRecord) {
  const { titleKo, url } = extractIdeaBankSourceParts(record.sourceTitleAndUrl);
  return {
    promptOrGoalKo: "",
    enabled: true,
    kind: "self-past-post" as const,
    titleKo,
    url,
    contentKo: record.headlineKo,
    secondDocTitleKo: "",
    secondDocContentKo: "",
  };
}

/**
 * 저장된 아이디어 뱅크 행을 Mode B 채널 초안 워크플로로 즉시 재열기할 수 있도록
 * 일치하는 활성 렌즈 또는 복원된 `FreshIdeaLensCardV2` 및 대상 채널 ID를 반환한다.
 */
export function rehydrateIdeaBankRecordForModeB(
  record: StoredIdeaBankRecord,
  activeLenses: readonly FreshIdeaLensCardV2[],
): {
  readonly lens: FreshIdeaLensCardV2;
  readonly matchedLensIndex: number | null;
  readonly channelId?: TargetChannelId;
} {
  const rawLensSlug = record.lensId.replace(/^\d{2}-/u, "");
  const indexPrefixMatch = /^(\d{2})-/u.exec(record.lensId);
  const indexTag = indexPrefixMatch?.[1] ?? "01";

  const channelSuffix = record.targetPersonaAndChannel.split("·").pop()?.trim() ?? "";
  const channelId = SUPPORTED_CHANNEL_IDS.has(channelSuffix)
    ? (channelSuffix as TargetChannelId)
    : undefined;

  const source = extractIdeaBankSourceParts(record.sourceTitleAndUrl);
  const exactIdx = activeLenses.findIndex(
    (l) => l.headlineKo === record.headlineKo
      && (l.id === rawLensSlug || `${l.indexTag}-${l.id}` === record.lensId)
      && (!source.url || l.preservedUrls.includes(source.url)),
  );
  if (exactIdx >= 0) {
    return Object.freeze({
      lens: activeLenses[exactIdx]!,
      matchedLensIndex: exactIdx,
      channelId,
    });
  }

  const parsedLensId: AnyLensId = VALID_ANY_LENS_IDS.has(rawLensSlug)
    ? (rawLensSlug as AnyLensId)
    : "contrarian-take";
  const sameIdTemplate = activeLenses.find((l) => l.id === parsedLensId);
  const preservedUrls = Object.freeze(Array.from(new Set([
    ...(source.url ? [source.url] : []),
    ...(source.titleKo.match(/https?:\/\/[^\s)>"']+/giu) ?? []).map((url) => url.replace(/[.,;)]+$/u, "")),
  ])));
  const sourceTitleOnly = source.titleKo;

  const synthesized: FreshIdeaLensCardV2 = Object.freeze({
    id: parsedLensId,
    indexTag: sameIdTemplate?.indexTag ?? indexTag,
    labelKo: sameIdTemplate?.labelKo ?? "아이디어 뱅크 복원 시드",
    labelEn: sameIdTemplate?.labelEn ?? "Rehydrated Seed",
    headlineKo: record.headlineKo,
    angleKo: `${sourceTitleOnly}의 핵심 병목을 기준선 잠금과 사전 검수 게이트 관점으로 재구성해 실행 기준을 세워요.`,
    effortTagKo: record.effortTagKo,
    experienceSlotPromptKo:
      parsedLensId === "personal-story-hook"
        ? `[실제 경험 슬롯: ${sourceTitleOnly} 진행 중 수동 재작업 병목을 겪고 기준선을 바꿨던 사건]`
        : undefined,
    preservedUrls,
  });

  return Object.freeze({
    lens: synthesized,
    matchedLensIndex: null,
    channelId,
  });
}

export function resolveRovingKeyIndex(
  key: string,
  currentIndex: number,
  total: number,
): number | null {
  if (total <= 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (currentIndex + 1) % total;
  if (key === "ArrowLeft" || key === "ArrowUp") return (currentIndex - 1 + total) % total;
  if (key === "Home") return 0;
  if (key === "End") return total - 1;
  return null;
}

export function sanitizeUnslopText(raw: string): string {
  return raw
    .replace(/[🔥📖📊✅🎯💡\u2728🚀🎉]+/gu, "")
    .replace(/!+/gu, ".")
    .replace(/\[\s*(?:X|XX|X%|XX%|TBD|\.\.\.|수치|수치\s*입력|데이터\s*입력)\s*\]/giu, "[대상·기간·지표·단위]")
    .replace(new RegExp(["게임\\s*체인저|혁", "신적인|놀랍게도|새로운\\s*패러", "다임|오늘날\\s*급변하는\\s*환경에서"].join(""), "gu"), "")
    .replace(/\s{2,}/gu, " ")
    .trim();
}
