/**
 * 외부 연재처 납품 묶음 — 원고 + 크레딧 + 다국어 메타를 하나의 납품 단위로 묶고,
 * 이전 납품(기준 파일)과 비교해 바뀐 부분을 보고한다.
 *
 * 묶음은 파일 자체가 아니라 **매니페스트**다. 원고 이미지는 내보내기 단계에서
 * 이미 만들어진 파일 목록을 받아, 각 파일의 규격 검사 결과·용량·해시를 기록한다.
 * 크레딧 JSON/TXT와 로케일별 대사 파일 목록, 규격 검사 요약을 함께 담아
 * 연재처 담당자가 묶음만 보고도 "무엇이, 어떤 규격으로, 누가 만들었는지"를
 * 확인할 수 있게 한다.
 *
 * 기준 파일 비교: 이전 회차 납품 매니페스트(또는 플랫폼 샘플 매니페스트)를
 * 기준으로 삼아 추가·삭제·변경된 파일, 합계 용량 변화, 규격 검사 후퇴
 * (이전에는 통과했는데 지금은 차단)를 가려낸다. 전부 순수·결정적이라 node
 * 단위 테스트가 가능하다. 사용자 노출 문자열은 한글.
 */

import {
  formatStudioByteSize,
} from "./studio-episode-byte-budget";
import type {
  PlatformDeliveryCheckResult,
  PlatformDeliveryCredit,
  PlatformDeliveryLocale,
} from "./studio-platform-delivery-spec";
import type { ExportFormat } from "./studio-export-slice-helpers";

/** 납품 묶음에 들어가는 원고 파일 1건. */
export interface PlatformDeliveryBundleFileInput {
  readonly fileName: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly format: ExportFormat;
  readonly bytes: number;
  readonly dpi?: number;
  /** 호출자가 가진 실제 파일 내용 해시(선택). 있으면 기준 비교에 쓴다. */
  readonly contentHash?: string;
}

export interface PlatformDeliveryBundleInput {
  readonly specCheck: PlatformDeliveryCheckResult;
  readonly seriesTitle: string;
  readonly episodeLabel: string;
  readonly files: readonly PlatformDeliveryBundleFileInput[];
  readonly credits: readonly PlatformDeliveryCredit[];
  readonly locales?: readonly PlatformDeliveryLocale[];
  readonly generatedAtIso?: string;
}

export interface PlatformDeliveryBundleFile {
  readonly path: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly format: ExportFormat;
  readonly bytes: number;
  /** 파일 메타데이터 기반 결정적 해시(내용 해시가 없을 때 기준 비교에 쓴다). */
  readonly metadataHash: string;
  readonly contentHash?: string;
}

export interface PlatformDeliveryBundleLocaleFile {
  readonly locale: string;
  readonly title: string;
  readonly dialogueFilename: string;
  readonly dialogueTxtIncluded: boolean;
}

export interface PlatformDeliveryBundle {
  readonly bundleSchemaVersion: 1;
  readonly platformId: string;
  readonly platformLabel: string;
  readonly seriesTitle: string;
  readonly episodeLabel: string;
  readonly generatedAtIso: string;
  readonly specCheck: PlatformDeliveryCheckResult;
  readonly files: readonly PlatformDeliveryBundleFile[];
  readonly totalBytes: number;
  readonly creditsFilename: "credits.json";
  readonly creditsJson: string;
  readonly creditsTxtFilename: "credits.txt";
  readonly creditsTxt: string;
  readonly localeFiles: readonly PlatformDeliveryBundleLocaleFile[];
  readonly manifestFilename: "delivery-manifest.json";
  readonly manifestJson: string;
  readonly manifestMarkdown: string;
  readonly manifestIntegrityHash: string;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function metadataHashForFile(file: PlatformDeliveryBundleFileInput): string {
  return fnv1aHex(
    JSON.stringify({
      fileName: file.fileName,
      widthPx: file.widthPx,
      heightPx: file.heightPx,
      format: file.format,
      bytes: file.bytes,
      dpi: file.dpi ?? null,
    }),
  );
}

function serializeCreditsJson(credits: readonly PlatformDeliveryCredit[]): string {
  return JSON.stringify(
    credits.map((credit, index) => ({
      order: index + 1,
      role: credit.role.trim(),
      name: credit.name.trim(),
    })),
    null,
    2,
  );
}

function serializeCreditsTxt(
  seriesTitle: string,
  episodeLabel: string,
  credits: readonly PlatformDeliveryCredit[],
): string {
  const lines = [
    `${seriesTitle} ${episodeLabel} 크레딧`,
    ...credits.map((credit, index) => `${index + 1}. ${credit.role.trim()}: ${credit.name.trim()}`),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * 납품 묶음 매니페스트를 만든다. 규격 검사를 통과하지 못한 묶음도 만들 수
 * 있다 — 차단 항목이 있으면 매니페스트에 그대로 기록해, 담당자가 "왜
 * 반려됐는지"를 묶음만 보고 알 수 있게 한다. 다만 `specCheck.passed`가
 * false면 Markdown 요약 첫 줄에 차단 문구를 붙인다.
 */
export function buildPlatformDeliveryBundle(
  input: PlatformDeliveryBundleInput,
): PlatformDeliveryBundle {
  const generatedAtIso = input.generatedAtIso ?? new Date().toISOString();
  const files: PlatformDeliveryBundleFile[] = input.files.map((file) => ({
    path: file.fileName,
    widthPx: file.widthPx,
    heightPx: file.heightPx,
    format: file.format,
    bytes: Math.max(0, Math.floor(file.bytes)),
    metadataHash: metadataHashForFile(file),
    ...(file.contentHash !== undefined ? { contentHash: file.contentHash } : {}),
  }));
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const credits = input.credits.filter(
    (credit) => credit.role.trim().length > 0 && credit.name.trim().length > 0,
  );
  const creditsJson = serializeCreditsJson(credits);
  const creditsTxt = serializeCreditsTxt(input.seriesTitle, input.episodeLabel, credits);
  const localeFiles: PlatformDeliveryBundleLocaleFile[] = (input.locales ?? []).map(
    (locale) => ({
      locale: locale.locale,
      title: locale.title.trim(),
      dialogueFilename: `dialogue-${locale.locale}.txt`,
      dialogueTxtIncluded: locale.dialogueTxtIncluded,
    }),
  );

  const manifestIntegrityHash = fnv1aHex(
    JSON.stringify({
      platformId: input.specCheck.presetId,
      seriesTitle: input.seriesTitle,
      episodeLabel: input.episodeLabel,
      generatedAtIso,
      files: files.map((file) => ({
        path: file.path,
        bytes: file.bytes,
        hash: file.contentHash ?? file.metadataHash,
      })),
      credits: credits.map((credit) => `${credit.role.trim()}:${credit.name.trim()}`),
      locales: localeFiles.map((entry) => `${entry.locale}:${entry.title}`),
      specPassed: input.specCheck.passed,
      specBlockerCount: input.specCheck.blockerCount,
    }),
  );

  const manifestJson = JSON.stringify(
    {
      bundleSchemaVersion: 1,
      platformId: input.specCheck.presetId,
      platformLabel: input.specCheck.platformLabel,
      seriesTitle: input.seriesTitle,
      episodeLabel: input.episodeLabel,
      generatedAtIso,
      specPassed: input.specCheck.passed,
      specBlockerCount: input.specCheck.blockerCount,
      specWarningCount: input.specCheck.warningCount,
      specSummaryKo: input.specCheck.summaryKo,
      files: files.map((file) => ({
        path: file.path,
        widthPx: file.widthPx,
        heightPx: file.heightPx,
        format: file.format,
        bytes: file.bytes,
        hash: file.contentHash ?? file.metadataHash,
      })),
      totalBytes,
      creditsFilename: "credits.json",
      creditsTxtFilename: "credits.txt",
      localeFiles: localeFiles.map((entry) => ({
        locale: entry.locale,
        title: entry.title,
        dialogueFilename: entry.dialogueFilename,
        dialogueTxtIncluded: entry.dialogueTxtIncluded,
      })),
      manifestIntegrityHash,
    },
    null,
    2,
  );

  const fileRows = files.map(
    (file) =>
      `| ${file.path} | ${file.widthPx}×${file.heightPx} | ${file.format.toUpperCase()} | ${formatStudioByteSize(file.bytes)} |`,
  );
  const creditRows = credits.map(
    (credit, index) => `| ${index + 1} | ${credit.role.trim()} | ${credit.name.trim()} |`,
  );
  const localeRows = localeFiles.map(
    (entry) =>
      `| ${entry.locale} | ${entry.title || "(제목 없음)"} | ${entry.dialogueTxtIncluded ? entry.dialogueFilename : "대사 TXT 없음"} |`,
  );
  const manifestMarkdown = [
    `# 납품 묶음 — ${input.seriesTitle} ${input.episodeLabel}`,
    `- 플랫폼: ${input.specCheck.platformLabel}`,
    `- 생성 시각: ${generatedAtIso}`,
    `- 규격 검사: ${input.specCheck.summaryKo}`,
    ...(input.specCheck.passed
      ? []
      : ["- ⚠️ 차단 항목이 있어 이 묶음은 그대로 납품하면 반려될 수 있어요."]),
    `- 이미지 ${files.length}장 · 합계 ${formatStudioByteSize(totalBytes)}`,
    `- 매니페스트 해시: \`${manifestIntegrityHash}\``,
    "",
    "## 원고 파일",
    "| 파일 | 크기 | 형식 | 용량 |",
    "| --- | --- | --- | --- |",
    ...fileRows,
    "",
    "## 크레딧",
    "| 순서 | 역할 | 이름 |",
    "| --- | --- | --- |",
    ...(creditRows.length > 0 ? creditRows : ["| - | - | (크레딧 없음) |"]),
    "",
    "## 다국어 묶음",
    "| 로케일 | 현지 제목 | 대사 파일 |",
    "| --- | --- | --- |",
    ...(localeRows.length > 0 ? localeRows : ["| - | - | (다국어 묶음 없음) |"]),
  ].join("\n");

  return Object.freeze({
    bundleSchemaVersion: 1,
    platformId: input.specCheck.presetId,
    platformLabel: input.specCheck.platformLabel,
    seriesTitle: input.seriesTitle,
    episodeLabel: input.episodeLabel,
    generatedAtIso,
    specCheck: input.specCheck,
    files: Object.freeze(files),
    totalBytes,
    creditsFilename: "credits.json",
    creditsJson,
    creditsTxtFilename: "credits.txt",
    creditsTxt,
    localeFiles: Object.freeze(localeFiles),
    manifestFilename: "delivery-manifest.json",
    manifestJson,
    manifestMarkdown,
    manifestIntegrityHash,
  });
}

/** 기준 비교에 쓰는 이전 납품 매니페스트(이전 묶음 또는 플랫폼 샘플). */
export interface PlatformDeliveryBaseline {
  readonly platformId: string;
  readonly seriesTitle: string;
  readonly episodeLabel: string;
  readonly files: readonly {
    readonly path: string;
    readonly bytes: number;
    readonly contentHash?: string;
    readonly metadataHash?: string;
  }[];
  readonly specPassed: boolean;
  readonly specBlockerCount: number;
  readonly manifestIntegrityHash?: string;
}

/** 이전 묶음에서 새 묶음으로 만들 때 쓰는 기준 — 이전 묶음 전체를 그대로 넘기면 된다. */
export function baselineFromBundle(bundle: PlatformDeliveryBundle): PlatformDeliveryBaseline {
  return {
    platformId: bundle.platformId,
    seriesTitle: bundle.seriesTitle,
    episodeLabel: bundle.episodeLabel,
    files: bundle.files.map((file) => ({
      path: file.path,
      bytes: file.bytes,
      ...(file.contentHash !== undefined ? { contentHash: file.contentHash } : {}),
      metadataHash: file.metadataHash,
    })),
    specPassed: bundle.specCheck.passed,
    specBlockerCount: bundle.specCheck.blockerCount,
    manifestIntegrityHash: bundle.manifestIntegrityHash,
  };
}

export interface PlatformDeliveryChangedFile {
  readonly path: string;
  readonly beforeBytes: number;
  readonly afterBytes: number;
  readonly beforeHash: string | null;
  readonly afterHash: string | null;
}

export interface PlatformDeliveryBundleDiff {
  readonly platformMismatch: boolean;
  readonly matched: boolean;
  readonly addedFiles: readonly string[];
  readonly removedFiles: readonly string[];
  readonly changedFiles: readonly PlatformDeliveryChangedFile[];
  readonly totalBytesDelta: number;
  /** 이전에는 통과했는데 지금은 차단 — 납품 후퇴. */
  readonly specRegressed: boolean;
  readonly summaryKo: string;
  readonly markdown: string;
}

function fileHash(entry: {
  readonly contentHash?: string;
  readonly metadataHash?: string;
  readonly bytes: number;
}): string {
  return entry.contentHash ?? entry.metadataHash ?? `bytes:${entry.bytes}`;
}

/**
 * 새 납품 묶음을 기준(이전 납품)과 비교한다. 파일 목록·용량·해시·규격
 * 검사 결과를 가려내, "이번 회차에 무엇이 바뀌었고, 규격이 후퇴했는지"를
 * 보고한다. 플랫폼이 다르면 파일 비교는 하되 `platformMismatch`를 세운다.
 */
export function compareDeliveryBundleToBaseline(
  bundle: PlatformDeliveryBundle,
  baseline: PlatformDeliveryBaseline,
): PlatformDeliveryBundleDiff {
  const platformMismatch = bundle.platformId !== baseline.platformId;
  const beforeByPath = new Map(baseline.files.map((file) => [file.path, file]));
  const afterByPath = new Map(bundle.files.map((file) => [file.path, file]));

  const addedFiles: string[] = [];
  const removedFiles: string[] = [];
  const changedFiles: PlatformDeliveryChangedFile[] = [];

  for (const file of bundle.files) {
    const before = beforeByPath.get(file.path);
    if (before === undefined) {
      addedFiles.push(file.path);
      continue;
    }
    const beforeHash = fileHash(before);
    const afterHash = file.contentHash ?? file.metadataHash;
    if (before.bytes !== file.bytes || beforeHash !== afterHash) {
      changedFiles.push({
        path: file.path,
        beforeBytes: before.bytes,
        afterBytes: file.bytes,
        beforeHash,
        afterHash,
      });
    }
  }
  for (const file of baseline.files) {
    if (!afterByPath.has(file.path)) removedFiles.push(file.path);
  }

  const baselineTotalBytes = baseline.files.reduce((sum, file) => sum + file.bytes, 0);
  const totalBytesDelta = bundle.totalBytes - baselineTotalBytes;
  const specRegressed = baseline.specPassed && !bundle.specCheck.passed;
  const matched =
    !platformMismatch
    && addedFiles.length === 0
    && removedFiles.length === 0
    && changedFiles.length === 0
    && !specRegressed;

  const summaryParts = [
    matched
      ? "기준과 일치해요."
      : `기준(${baseline.seriesTitle} ${baseline.episodeLabel})과 비교: 추가 ${addedFiles.length}장 · 삭제 ${removedFiles.length}장 · 변경 ${changedFiles.length}장 · 용량 ${totalBytesDelta >= 0 ? "+" : ""}${formatStudioByteSize(Math.abs(totalBytesDelta))}${totalBytesDelta === 0 ? "" : totalBytesDelta > 0 ? " 증가" : " 감소"}`,
  ];
  if (platformMismatch) {
    summaryParts.push(`플랫폼이 달라요(기준 ${baseline.platformId} → 이번 ${bundle.platformId}).`);
  }
  if (specRegressed) {
    summaryParts.push(`규격 검사 후퇴: 기준은 통과했는데 이번 묶음은 차단 ${bundle.specCheck.blockerCount}건.`);
  }
  const summaryKo = summaryParts.join(" ");

  const markdown = [
    `# 납품 묶음 기준 비교 — ${bundle.seriesTitle} ${bundle.episodeLabel}`,
    `- 기준: ${baseline.seriesTitle} ${baseline.episodeLabel} (${baseline.platformId})`,
    `- 이번: ${bundle.seriesTitle} ${bundle.episodeLabel} (${bundle.platformId})`,
    `- 결과: ${matched ? "기준과 일치해요." : "기준과 달라요."}`,
    ...(platformMismatch ? ["- ⚠️ 플랫폼이 달라 기준 비교가 온전하지 않아요."] : []),
    ...(specRegressed ? ["- ⚠️ 규격 검사 후퇴: 기준은 통과했는데 이번 묶음은 차단돼요."] : []),
    `- 합계 용량 변화: ${totalBytesDelta >= 0 ? "+" : "−"}${formatStudioByteSize(Math.abs(totalBytesDelta))}`,
    "",
    "## 추가된 파일",
    ...(addedFiles.length > 0 ? addedFiles.map((path) => `- ${path}`) : ["- 없음"]),
    "",
    "## 삭제된 파일",
    ...(removedFiles.length > 0 ? removedFiles.map((path) => `- ${path}`) : ["- 없음"]),
    "",
    "## 변경된 파일",
    ...(changedFiles.length > 0
      ? changedFiles.map(
          (file) =>
            `- ${file.path}: ${formatStudioByteSize(file.beforeBytes)} → ${formatStudioByteSize(file.afterBytes)}`,
        )
      : ["- 없음"]),
  ].join("\n");

  return Object.freeze({
    platformMismatch,
    matched,
    addedFiles: Object.freeze(addedFiles),
    removedFiles: Object.freeze(removedFiles),
    changedFiles: Object.freeze(changedFiles),
    totalBytesDelta,
    specRegressed,
    summaryKo,
    markdown,
  });
}
