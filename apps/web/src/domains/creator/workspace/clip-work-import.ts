/**
 * 여러 쪽짜리 CLIP STUDIO PAINT 작품 가져오기. 설계 문서 5.6절.
 *
 * 작품 파일(`.cmc`)에는 그림이 없고 같은 폴더의 `.clip`을 가리키기만 한다. 브라우저는 고른 파일만 읽을 수 있으므로 작품 파일과 쪽 파일을 함께
 * 받아 이름으로 짝을 짓는다. 작품 파일 없이 `.clip`만 여럿 고르면 파일 이름 차례로 늘어놓는다. 쪽은 하나씩 읽고 바꿔 메모리에 한 쪽만 풀어 둔다.
 *
 * 한 번에 넣을 수 있는 크기에 작품 전체가 들어가도록 그림의 촘촘함을 정한다: 큰 파일부터 바꿔 보고, 파일 크기에 견주어 전체의 크기를 어림한다.
 * 가장 많이 줄여도 넘치면 넘치기 전까지만 바꾸고 어디서 멈췄는지 알린다. 적용은 `prepareStudioDocumentInterchangeCommit`의 `clip-work`가 한다.
 */
import { STUDIO_CANVAS_MAX_WIDTH } from "@toonstudio/contracts/studio-authoring-geometry";

import { CLIP_DOCUMENT_LIMITS, ClipDocumentError } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document";
import { readClipWork, type ClipWork, type ClipWorkPageNumber } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-work-pages";
import {
  CLIP_PICTURE_DENSITIES,
  CLIP_SOURCE_NOTICE,
  clipEmbeddedBytes,
  clipPaperNotice,
  clipPictureShare,
  clipReductionNotice,
  importStudioClip,
  StudioClipImportError,
  type StudioClipImportOptions,
  type StudioClipImportResult,
} from "./clip-interchange";
import { CLIP_WORK_RULER_MAX_TRAVERSALS } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-rulers";
import { CLIP_PRINT_FRAME_NOTICE } from "./clip-print-frame-convert";
import { CLIP_RULER_NOTICE } from "./clip-ruler-convert";
import { createClipSqliteOpener } from "./clip-sqlite-reader";
import { CLIP_PAGE_EXTENSION, CLIP_WORK_EXTENSION, hasClipExtension } from "./clip-work-files";
import type { StudioInterchangeLossConstraint, StudioInterchangeLossPreviewInput } from "./interchange-loss-preview";

export interface StudioClipWorkPage {
  readonly name: string;
  /** 페이지의 폭. 지금 페이지의 폭과 같으면 null이다(펼침면만 두 배다). */
  readonly pageWidth: number | null;
  readonly result: StudioClipImportResult;
}

export interface StudioClipWorkImportResult {
  readonly fileName: string;
  readonly pages: readonly StudioClipWorkPage[];
  /** 한도 때문에 바꾸지 않은 첫 페이지의 파일 이름. 다 바꿨으면 null이다. */
  readonly nextFileName: string | null;
  readonly lossPreview: StudioInterchangeLossPreviewInput;
}

export interface StudioClipWorkImportOptions extends StudioClipImportOptions {
  /** 더 넣을 수 있는 페이지 수. */
  readonly maxPages: number;
  readonly onProgress?: (progress: { readonly page: number; readonly total: number }) => void;
  /** 작품 파일 읽기 주입(시험에서 스텁으로 바꾼다). */
  readonly readWork?: (bytes: Uint8Array, signal: AbortSignal | undefined) => Promise<ClipWork>;
}

/** 바꿀 쪽 하나. */
interface PlannedPage {
  readonly name: string;
  readonly file: File;
  readonly isDoublePage: boolean;
}

interface ClipWorkPlan {
  readonly fileName: string;
  readonly pages: readonly PlannedPage[];
  /** 작품의 쪽 수. */
  readonly pageCount: number;
  /** 파일을 고르지 않은 쪽의 이름. */
  readonly missing: readonly string[];
  /** 작품에 들어 있지 않은 `.clip`의 수. */
  readonly unusedCount: number;
  readonly notices: readonly string[];
}

/** 줄이는 촘촘함(페이지 1px에 두는 그림의 화소 수) 가운데 가장 큰 것. 원본이 넘칠 작품은 이만큼으로 바꿔 보고 정한다. */
const [TRIAL_DENSITY, MIDDLE_DENSITY, LEAST_DENSITY] = CLIP_PICTURE_DENSITIES;
/** `TRIAL_DENSITY`로 줄인 그림에 견준 크기의 배수. 원본은 최대다. 표본 네 개에서 원본은 1.2~3.7배, `MIDDLE_DENSITY`는 0.65~0.67배였다. */
const ORIGINAL_COST = 4;
const MIDDLE_COST = 0.67;
/** 재지 않은 쪽의 크기에 두는 여유. */
const ESTIMATE_MARGIN = 1.1;
/** 파일 크기의 합이 한도의 이 비율을 넘지 않으면 원본부터 바꿔 본다. 표본 여섯 개에서 담은 그림은 원본 크기로도 파일보다 작았다. */
const LIGHT_WORK = 0.5;
/** 까닭별로 묶은 알림을 보여 주는 최대 수. */
const MAX_LOSS_LINES = 12;
/** 이름을 늘어놓는 최대 수. */
const MAX_LISTED = 5;

const COVER_NAMES = ["앞표지", "앞표지 안쪽", "뒤표지 안쪽", "뒤표지"] as const;

/** 저장소마다 다른 유니코드 정규화와 대소문자를 맞춘 파일 이름. */
const fileKey = (name: string): string => name.normalize("NFC").toLowerCase();
const byName = new Intl.Collator("ko", { numeric: true, sensitivity: "base" });

/** 쪽 번호를 페이지 이름으로 적는다. */
export function clipWorkPageName(numbers: readonly ClipWorkPageNumber[]): string {
  if (numbers.every(({ kind }) => kind === "body")) return `${numbers.map(({ number }) => number).join("–")}쪽`;
  return numbers.map(({ kind, number }) => (kind === "cover" ? COVER_NAMES[number - 1] ?? "표지" : `${number}쪽`)).join("·");
}

const count = (value: number): string => value.toLocaleString("ko-KR");
const listed = (names: readonly string[]): string =>
  names.length > MAX_LISTED ? `${names.slice(0, MAX_LISTED).join(", ")} 등 ${count(names.length)}페이지` : names.join(", ");

async function readWorkFile(file: File, { signal, loadSqlite, readWork, limits }: StudioClipWorkImportOptions): Promise<ClipWork> {
  if (signal?.aborted) throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled");
  const maxSourceBytes = limits?.maxSourceBytes ?? CLIP_DOCUMENT_LIMITS.maxSourceBytes;
  if (file.size > maxSourceBytes) throw new StudioClipImportError("작품 파일(.cmc)이 가져오기 크기 한도를 넘어요.", "limit");
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (signal?.aborted) throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled");
    if (readWork !== undefined) return await readWork(bytes, signal);
    return await readClipWork(bytes, { openSqlite: createClipSqliteOpener(loadSqlite === undefined ? {} : { loadSqlite }), ...(signal === undefined ? {} : { signal }) });
  } catch (cause) {
    if (signal?.aborted === true || (cause instanceof ClipDocumentError && cause.code === "aborted")) {
      throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled", { cause });
    }
    throw new StudioClipImportError("작품 파일(.cmc)을 읽지 못했어요. 파일이 손상됐거나 지원하지 않는 형식일 수 있어요.", "decode", { cause });
  }
}

/** 고른 파일로 바꿀 쪽을 정한다. */
async function planClipWork(files: readonly File[], options: StudioClipWorkImportOptions): Promise<ClipWorkPlan> {
  const works = files.filter((file) => hasClipExtension(file, CLIP_WORK_EXTENSION));
  const sources = files.filter((file) => hasClipExtension(file, CLIP_PAGE_EXTENSION));
  if (works.length > 1) throw new StudioClipImportError("작품 파일(.cmc)은 한 번에 하나만 골라 주세요.", "invalid-file");
  const workFile = works[0];
  if (workFile === undefined) {
    const pages = [...sources].sort((a, b) => byName.compare(a.name, b.name)).map((file) => ({ name: file.name.slice(0, -CLIP_PAGE_EXTENSION.length) || file.name, file, isDoublePage: false }));
    return { fileName: `.clip 파일 ${count(sources.length)}개`, pages, pageCount: pages.length, missing: [], unusedCount: 0, notices: [] };
  }

  const work = await readWorkFile(workFile, options);
  if (options.signal?.aborted) throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled");
  const fileByName = new Map<string, File>();
  const ambiguousNames = new Set<string>();
  for (const file of sources) {
    const key = fileKey(file.name);
    if (fileByName.has(key)) ambiguousNames.add(key);
    else fileByName.set(key, file);
  }
  const referencedNames = new Set<string>();
  for (const { path } of work.pages) {
    const key = fileKey(path.at(-1) ?? "");
    if (referencedNames.has(key)) ambiguousNames.add(key);
    referencedNames.add(key);
  }
  const used = new Set<File>();
  const missing: string[] = [];
  const pages: PlannedPage[] = [];
  for (const { path, isDoublePage, numbers } of work.pages) {
    const name = clipWorkPageName(numbers);
    const key = fileKey(path.at(-1) ?? "");
    if (ambiguousNames.has(key) && fileByName.has(key)) {
      throw new StudioClipImportError(`같은 이름의 페이지 파일을 구분할 수 없어요: ${path.at(-1)}. 한 작품의 파일만 골라 다시 가져와 주세요.`, "invalid-file");
    }
    const file = fileByName.get(key);
    if (file === undefined) {
      missing.push(name);
      continue;
    }
    used.add(file);
    pages.push({ name, file, isDoublePage });
  }
  if (work.pages.length === 0) throw new StudioClipImportError("작품 파일(.cmc)에서 페이지를 찾지 못했어요.", "invalid-file");
  if (options.signal?.aborted) throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled");
  if (pages.length === 0) {
    throw new StudioClipImportError(
      `작품 파일(.cmc)에는 그림이 들어 있지 않아요. 같은 폴더의 페이지 파일 ${count(work.pages.length)}개(${work.pages[0]!.path.at(-1)}${work.pages.length > 1 ? " 등" : ""})를 작품 파일과 함께 골라 주세요.`,
      "invalid-file",
    );
  }
  const notices = [
    ...work.warnings.map(({ message }) => message),
    ...(work.isBoundOnRight && !work.isVertical ? ["오른쪽에서 묶는 책이에요. 책으로 내보낼 때 제본 방향을 우철로 골라 주세요."] : []),
  ];
  return { fileName: workFile.name, pages, pageCount: work.pages.length, missing, unusedCount: sources.length - used.size, notices };
}

interface PageFailure {
  readonly name: string;
  readonly message: string;
}

/** 한도에 닿아 멈춘 자리와 그 까닭. */
interface PageStop {
  readonly page: PlannedPage;
  readonly reason: string;
}

/** 여러 쪽의 손실을 까닭별로 묶는다. */
function groupLosses(pages: readonly StudioClipWorkPage[]): readonly StudioInterchangeLossConstraint[] {
  const groups = new Map<string, { readonly message: string; readonly unit: string; readonly severity: "notice" | "warning"; total: number; readonly pages: Set<StudioClipWorkPage> }>();
  for (const page of pages) {
    const add = (key: string, message: string, unit: string, severity: "notice" | "warning", total: number): void => {
      const group = groups.get(key) ?? { message, unit, severity, total: 0, pages: new Set() };
      group.total += total;
      group.pages.add(page);
      groups.set(key, group);
    };
    for (const { reason } of page.result.skipped) add(`skipped:${reason}`, reason, "레이어", "warning", 1);
    for (const notice of page.result.codecNotices) add(`codec:${notice.code}`, notice.message, "알림", notice.isUnsupported ? "warning" : "notice", notice.count);
  }
  const all = [...groups.values()].sort((a, b) => b.pages.size - a.pages.size || b.total - a.total);
  const shown = all.slice(0, MAX_LOSS_LINES).map(({ message, unit, severity, total, pages: found }): StudioInterchangeLossConstraint => ({
    category: "editability",
    severity,
    message: `${message} · ${count(found.size)}페이지의 ${unit} ${count(total)}개`,
  }));
  if (all.length > MAX_LOSS_LINES) {
    shown.push({ category: "editability", severity: "warning", message: `그 밖의 알림 ${count(all.length - MAX_LOSS_LINES)}가지가 더 있어요. 페이지 파일을 하나씩 가져오면 모두 볼 수 있어요.` });
  }
  return shown;
}

function createWorkLossPreview(
  plan: ClipWorkPlan,
  pages: readonly StudioClipWorkPage[],
  failures: readonly PageFailure[],
  stop: PageStop | null,
  density: number | undefined,
): StudioInterchangeLossPreviewInput {
  const constraints: StudioInterchangeLossConstraint[] = [];
  const pageNote = (message: string, severity: "notice" | "warning"): void => { constraints.push({ category: "pages", severity, message }); };
  if (stop !== null) pageNote(`${stop.reason} ${stop.page.name}(${stop.page.file.name})부터는 이번 것을 넣은 뒤 다시 골라 주세요.`, "warning");
  if (plan.missing.length > 0) pageNote(`파일을 고르지 않은 페이지는 빼고 가져와요: ${listed(plan.missing)}`, "warning");
  for (const { name, message } of failures.slice(0, MAX_LISTED)) pageNote(`가져오지 못해 빼는 페이지 ${name}: ${message}`, "warning");
  if (failures.length > MAX_LISTED) pageNote(`가져오지 못한 페이지가 ${count(failures.length - MAX_LISTED)}개 더 있어요.`, "warning");
  if (plan.unusedCount > 0) pageNote(`작품에 들어 있지 않은 .clip 파일 ${count(plan.unusedCount)}개는 가져오지 않아요.`, "notice");
  for (const notice of plan.notices) pageNote(notice, "notice");
  if (density !== undefined && pages.some(({ result }) => result.hasReducedPictures)) {
    constraints.push({ category: "resolution", severity: "warning", message: `한 번에 들어가도록 ${clipReductionNotice(density)} 페이지를 나눠 고르면 더 선명하게 들어와요.` });
  }
  constraints.push(...groupLosses(pages));
  for (const notice of new Set(pages.map(({ result }) => clipPaperNotice(result.paper)))) {
    if (notice !== null) constraints.push({ category: "editability", severity: "notice", message: notice });
  }
  if (pages.some(({ result }) => result.drawingAssist !== null)) constraints.push({ category: "editability", severity: "notice", message: CLIP_RULER_NOTICE });
  if (pages.some(({ result }) => result.printFrames !== null)) constraints.push({ category: "editability", severity: "notice", message: CLIP_PRINT_FRAME_NOTICE });
  constraints.push({ category: "editability", severity: "notice", message: CLIP_SOURCE_NOTICE });

  const largest = pages.reduce((most, page) => (page.result.sourceWidth * page.result.sourceHeight > most.result.sourceWidth * most.result.sourceHeight ? page : most)).result;
  const layerCount = pages.reduce((total, { result }) => total + result.summary.layers, 0);
  const elementCount = pages.reduce((total, { result }) => total + result.elements.length + (result.paper?.element ? 1 : 0), 0);
  return {
    format: "clip",
    formatLabel: "CLIP STUDIO PAINT 작품 (.cmc·.clip)",
    fileName: plan.fileName,
    source: {
      pageCount: plan.pageCount,
      layerCount,
      width: largest.sourceWidth,
      height: largest.sourceHeight,
      alpha: "present",
      colorSpace: "CLIP 문서(색상 프로필 미확인)",
      editability: "layered",
    },
    result: {
      pageCount: pages.length,
      layerCount: elementCount,
      width: largest.canvasWidth,
      height: largest.canvasHeight,
      alpha: "present",
      colorSpace: "sRGB 캔버스",
      editability: "layered",
    },
    proxy: { enabled: false, originalRetained: false },
    clipRasterizedStrokes: pages.some(({ result }) => result.lossPreview.clipRasterizedStrokes === true),
    constraints,
  };
}

/** 페이지 하나를 바꾼다. 읽지 못하면 그 까닭을 돌려준다. */
async function convertPage(page: PlannedPage, density: number | undefined, options: StudioClipWorkImportOptions): Promise<StudioClipWorkPage | PageFailure> {
  const { canvasWidth } = options;
  const pageWidth = page.isDoublePage ? Math.min(STUDIO_CANVAS_MAX_WIDTH, canvasWidth * 2) : null;
  try {
    const result = await importStudioClip(page.file, { ...options, canvasWidth: pageWidth ?? canvasWidth, ...(density === undefined ? {} : { maxPictureDensity: density }) });
    return { name: page.name, pageWidth, result };
  } catch (cause) {
    if (!(cause instanceof StudioClipImportError) || cause.code === "cancelled") throw cause;
    return { name: page.name, message: cause.message };
  }
}

/**
 * 작품 전체가 한 번에 들어가게 할 그림의 촘촘함을 정한다. undefined면 원본의 화소를 그대로 둔다. 재느라 바꾼 쪽 가운데 다시 바꿀 까닭이 없는 것은
 * `done`에 남긴다.
 */
async function chooseDensity(pages: readonly PlannedPage[], options: StudioClipWorkImportOptions, done: Map<PlannedPage, StudioClipWorkPage | PageFailure>): Promise<number | undefined> {
  const { maxEmbeddedBytes, onProgress } = options;
  const size = pages.reduce((total, { file }) => total + file.size, 0);
  const isLight = pages.length === 1 || size <= maxEmbeddedBytes * LIGHT_WORK;
  onProgress?.({ page: 1, total: pages.length });
  for (const page of [...pages].sort((a, b) => b.file.size - a.file.size)) {
    for (const density of isLight ? [undefined, TRIAL_DENSITY] : [TRIAL_DENSITY]) {
      const outcome = await convertPage(page, density, options);
      if ("message" in outcome) {
        // 읽지 못하는 쪽은 빼고, 그다음으로 큰 쪽으로 잰다.
        done.set(page, outcome);
        break;
      }
      const { elements, sourceWidth, canvasWidth, hasReducedPictures } = outcome.result;
      const total = clipEmbeddedBytes(elements) * (1 + (size / page.file.size - 1) * ESTIMATE_MARGIN);
      const fits = (cost: number): boolean => total * cost <= maxEmbeddedBytes;
      if (density === undefined && !fits(1)) continue;
      // 가벼운 작품이 여기까지 오면 원본으로는 넘친 것이다.
      const keepsOriginal = density === undefined || (!isLight && fits(hasReducedPictures ? ORIGINAL_COST : 1));
      const chosen = keepsOriginal ? undefined : fits(1) ? TRIAL_DENSITY : fits(MIDDLE_COST) ? MIDDLE_DENSITY : LEAST_DENSITY;
      if (chosen === density || (!hasReducedPictures && clipPictureShare(canvasWidth / sourceWidth, chosen) === 1)) done.set(page, outcome);
      return chosen;
    }
  }
  return undefined;
}

/** 작품 파일과 쪽 파일들을 쪽의 차례대로 편집 가능한 페이지로 바꾼다. */
export async function importStudioClipWork(files: readonly File[], options: StudioClipWorkImportOptions): Promise<StudioClipWorkImportResult> {
  const { maxEmbeddedBytes, maxPages, onProgress } = options;
  options = { ...options, rulerTraversalBudget: { remaining: CLIP_WORK_RULER_MAX_TRAVERSALS } };
  if (options.signal?.aborted) throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled");
  const plan = await planClipWork(files, options);
  const done = new Map<PlannedPage, StudioClipWorkPage | PageFailure>();
  const density = await chooseDensity(plan.pages.slice(0, maxPages), options, done);
  const pages: StudioClipWorkPage[] = [];
  const failures: PageFailure[] = [];
  let embeddedBytes = 0;
  let stop: PageStop | null = null;
  for (const [index, page] of plan.pages.entries()) {
    if (pages.length >= maxPages) {
      stop = { page, reason: `프로젝트에 넣을 수 있는 페이지가 ${count(maxPages)}개 남아 거기까지만 바꿨어요.` };
      break;
    }
    onProgress?.({ page: index + 1, total: plan.pages.length });
    if (options.signal?.aborted) throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled");
    const outcome = done.get(page) ?? await convertPage(page, density, options);
    if ("message" in outcome) {
      failures.push(outcome);
      continue;
    }
    // 이 쪽 하나로 저장 한도를 넘는 것은 빼고 계속한다.
    const blocking = outcome.result.lossPreview.constraints?.find(({ gate }) => gate === "blocking");
    if (blocking !== undefined) {
      failures.push({ name: page.name, message: blocking.message });
      continue;
    }
    embeddedBytes += clipEmbeddedBytes(outcome.result.elements);
    if (embeddedBytes > maxEmbeddedBytes) {
      stop = { page, reason: `이 기기에서 한 번에 넣을 수 있는 그림이 ${Math.round(maxEmbeddedBytes / 1024 / 1024)}MB라 거기까지만 바꿨어요.` };
      break;
    }
    pages.push(outcome);
  }
  if (options.signal?.aborted) throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled");
  if (pages.length === 0) {
    throw new StudioClipImportError(failures[0]?.message ?? "페이지를 더 넣을 수 없어요.", "decode");
  }
  return {
    fileName: plan.fileName,
    pages,
    nextFileName: stop?.page.file.name ?? null,
    lossPreview: createWorkLossPreview(plan, pages, failures, stop, density),
  };
}
