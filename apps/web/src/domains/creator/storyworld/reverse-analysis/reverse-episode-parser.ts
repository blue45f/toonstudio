import { panelMarker, sceneMarker } from "../../planning/episode-reference/script-markers";
import type { StoryworldProject } from "../studio-storyworld-causality";
import type {
  AnalysisEvidence,
  EpisodeSource,
  EpisodeForeshadowLink,
  ParsedEpisodeLine,
} from "./reverse-analysis-types";

const MAX_EVIDENCE_PER_ITEM = 3;
const MAX_QUOTE_LENGTH = 120;

const NON_SPEAKER_LABELS = new Set([
  "장소", "배경", "시간", "소품", "효과음", "sfx", "내레이션", "해설", "나레이션",
  "지문", "액션", "카메라", "앵글", "샷", "컷", "cut", "scene", "int", "ext",
  "제목", "메모", "노트", "주석", "비고", "bgm", "음악", "자막", "캡션", "상태",
]);

const TIME_CUE_PATTERNS: readonly RegExp[] = [
  /그\s*다음\s*날(?:\s*(?:아침|낮|저녁|밤|새벽))?/gu,
  /다음\s*날(?:\s*(?:아침|낮|저녁|밤|새벽))?/gu,
  /이튿날/gu,
  /그날\s*(?:아침|낮|저녁|밤|새벽)/gu,
  /(?:이틀|사흘|나흘|며칠|몇\s*(?:일|주|달|년))\s*(?:뒤|후|전)/gu,
  /\d{1,4}\s*(?:년|개월|달|주일|주|일|시간)\s*(?:뒤|후|전)/gu,
  /\d{4}년(?:\s*\d{1,2}월)?/gu,
  /한\s*(?:달|해|주)\s*(?:뒤|후|전)/gu,
  /[[(（]\s*(?:회상|과거|플래시백|flashback)\s*[\])）]/giu,
];

const SHOT_TAG_PATTERNS: readonly { readonly label: string; readonly pattern: RegExp }[] = [
  { label: "CU(클로즈업)", pattern: /(?:클로즈업|익스트림\s*클로즈업|\bECU\b|\bCU\b)/giu },
  { label: "바스트샷", pattern: /(?:바스트\s*샷|바스트)/gu },
  { label: "미디엄샷", pattern: /(?:미디엄\s*샷|미디엄|\bMS\b)/giu },
  { label: "풀샷·롱샷", pattern: /(?:풀\s*샷|롱\s*샷|전신\s*샷|\bFS\b|\bLS\b)/giu },
  { label: "와이드샷", pattern: /(?:와이드\s*샷|와이드|부감|\bWS\b)/giu },
  { label: "하이앵글", pattern: /(?:하이\s*앵글|내려다보)/gu },
  { label: "로우앵글", pattern: /(?:로우\s*앵글|올려다보)/gu },
  { label: "오버숄더", pattern: /(?:오버\s*숄더|\bOTS\b)/giu },
  { label: "POV(1인칭)", pattern: /\bPOV\b|1인칭\s*시점/giu },
];

const SILENCE_MARKER_PATTERN = /[[(（]\s*(?:침묵|정적|무음|사이|여운|말\s*없음|silence)\s*[\])）]/iu;
const SILENCE_ONLY_PATTERN = /^(?:\.{2,}|…+)$/u;

export function stripEpisodeSilenceMarkers(text: string): string {
  return text.replace(new RegExp(SILENCE_MARKER_PATTERN.source, "giu"), " ");
}
const ACTION_PATTERN = /(?:달려|뛰어|휘두르|막아|쓰러|폭발|충돌|추격|날아|피하|잡아|던지|부딪|격돌|밀치|베어|쏘아|도망|무너|깨지)/u;
const FLASHBACK_PATTERN = /[[(（]\s*(?:회상|과거|플래시백|flashback|꿈|환상)\s*[\])）]|(?:과거의|회상\s*장면)/iu;

const EPISODE_HEADING_PATTERNS: readonly RegExp[] = [
  /^(?:#{1,3}\s*)?(?:제\s*)?(\d{1,4})\s*화(?:\s*[:\-–—.]?\s*(.*))?$/u,
  /^(?:#{1,3}\s*)?(?:제\s*)?(\d{1,4})\s*장(?:\s*[:\-–—.]?\s*(.*))?$/u,
  /^(?:#{1,3}\s*)?(?:EP|Episode)\.?\s*(\d{1,4})(?:\s*[:\-–—.]?\s*(.*))?$/iu,
];

export function clipQuote(text: string): string {
  const normalized = text.replace(/\s+/gu, " ").trim();
  return normalized.length <= MAX_QUOTE_LENGTH ? normalized : `${normalized.slice(0, MAX_QUOTE_LENGTH)}…`;
}

export function stableSlug(prefix: string, raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/\s+/gu, "-").replace(/[^a-z0-9가-힣_-]/gu, "");
  if (clean.length > 0) return `${prefix}-${clean}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  return `${prefix}-${hash.toString(36)}`;
}

export function pushEvidence(bucket: AnalysisEvidence[], next: AnalysisEvidence): void {
  if (bucket.length >= MAX_EVIDENCE_PER_ITEM) return;
  if (bucket.some((item) => item.episodeNumber === next.episodeNumber && item.quote === next.quote)) return;
  bucket.push(next);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStoryworldLike(value: unknown): value is StoryworldProject {
  return isRecord(value) && Array.isArray(value.characters) && Array.isArray(value.scenes) && Array.isArray(value.facts);
}

export function parseEpisodeSourcesFromStoryworld(project: StoryworldProject): readonly EpisodeSource[] {
  const characterNameById = new Map(project.characters.map((c) => [c.id, c.name]));
  const setupById = new Map((project.setupContracts ?? []).map((s) => [s.id, s]));
  const motifLabelById = new Map((project.motifs ?? []).map((m) => [m.id, m.label]));
  const grouped = new Map<number, typeof project.scenes[number][]>();
  for (const scene of project.scenes) {
    if (scene.disabled) continue;
    const ep = typeof scene.episodeNumber === "number" && scene.episodeNumber > 0 ? scene.episodeNumber : 1;
    const list = grouped.get(ep) ?? [];
    list.push(scene);
    grouped.set(ep, list);
  }
  const sortedEntries = [...grouped.entries()].sort(([a], [b]) => a - b);
  if (sortedEntries.length === 0) {
    return [{ episodeNumber: 1, title: project.title, rawText: "", format: "storyworld-json" }];
  }
  return sortedEntries.map(([episodeNumber, scenes]) => {
    const ordered = [...scenes].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const lines: string[] = [];
    const foreshadowRows: NonNullable<EpisodeSource["foreshadowRows"]>[number][] = [];
    const append = (text: string) => lines.push(...text.split(/\r?\n/u));
    const appendLinks = (ids: readonly string[], phase: EpisodeForeshadowLink["phase"]) => {
      const links = [...new Set(ids)].flatMap(id => {
        const contract = setupById.get(id);
        if (!contract) return [];
        const required = contract.requiredPayoffCount;
        return [{ contractId: id, label: contract.label, phase,
          requiredPayoffCount: typeof required === "number" && Number.isSafeInteger(required) && required > 0 ? required : 1 }];
      });
      foreshadowRows.push({ lineIndex: lines.length, links });
      const labels = ids.map(id => setupById.get(id)?.label ?? id).map(label => label.replace(/\s+/gu, " "));
      append(`${phase === "setup" ? "복선" : "회수"}: ${labels.join(", ")}`);
    };
    ordered.forEach((scene, index) => {
      append(`컷 ${index + 1}: ${scene.title}`);
      if (scene.locationId) append(`장소: ${scene.locationId}`);
      if (scene.source?.timeCues?.length) append(`시간: ${scene.source.timeCues.join(", ")}`);
      if (scene.participantIds?.length) append(`등장: ${scene.participantIds.map((id) => characterNameById.get(id) ?? id).join(", ")}`);
      if (scene.setupIds?.length) appendLinks(scene.setupIds, "setup");
      if (scene.payoffIds?.length) appendLinks(scene.payoffIds, "payoff");
      if (scene.motifIds?.length) append(`[소품: ${scene.motifIds.map((id) => motifLabelById.get(id) ?? id).join(", ")}]`);
      if (scene.description?.trim()) append(scene.description.trim());
      if (scene.source?.excerpt?.trim()) append(scene.source.excerpt.trim());
      append("");
    });
    return {
      episodeNumber,
      title: ordered[0]?.title ? `${episodeNumber}화 · ${ordered[0].title}` : `${episodeNumber}화`,
      rawText: lines.join("\n").trim(),
      format: "storyworld-json",
      foreshadowRows,
    };
  });
}

const EPISODE_TEXT_FIELDS = ["rawText", "text", "content"] as const;
const UNREAD_EPISODE_BODY_FIELDS = ["scene", "script", "description"] as const;

function hasOwnField(item: Record<string, unknown>, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(item, field);
}

/** 빈 본문임을 확인할 수 있을 때만 빈 회차 경고를 사용한다. */
function isKnownEmptyEpisode(item: unknown): boolean {
  if (!isRecord(item)) return false;
  const fields = EPISODE_TEXT_FIELDS.filter((field) => hasOwnField(item, field));
  return fields.length > 0
    && fields.every((field) => typeof item[field] === "string" && !item[field].trim())
    && !UNREAD_EPISODE_BODY_FIELDS.some((field) => hasOwnField(item, field));
}

function parseJsonEpisodeList(raw: unknown, fallbackTitle: string): readonly EpisodeSource[] | null {
  if (isStoryworldLike(raw)) return parseEpisodeSourcesFromStoryworld(raw);
  let candidateList: readonly unknown[];
  if (Array.isArray(raw)) {
    candidateList = raw;
  } else if (isRecord(raw) && Array.isArray(raw.episodes)) {
    candidateList = raw.episodes;
  } else if (
    isRecord(raw)
    && (typeof raw.rawText === "string" || typeof raw.text === "string" || typeof raw.content === "string")
  ) {
    candidateList = [raw];
  } else {
    return null;
  }
  const parsed: EpisodeSource[] = [];
  candidateList.forEach((item, index) => {
    if (!isRecord(item)) return;
    // 기존 본문 필드 우선순위를 유지하되, 빈 필드는 다음 읽을 수 있는 본문을 가리지 않는다.
    const textValue = EPISODE_TEXT_FIELDS.map((field) => item[field])
      .find((value): value is string => typeof value === "string" && value.trim().length > 0);
    if (textValue === undefined) return;
    const epNum = typeof item.episodeNumber === "number" && Number.isFinite(item.episodeNumber) && item.episodeNumber > 0
      ? Math.floor(item.episodeNumber)
      : index + 1;
    const title = typeof item.title === "string" && item.title.trim() ? item.title.trim() : `${fallbackTitle} ${epNum}화`;
    parsed.push({ episodeNumber: epNum, title, rawText: textValue, format: "dialogue-json" });
  });
  // 인식 가능한 회차는 혼합 배열에서도 유지한다. 모두 읽지 못했다면
  // 실제 빈 회차만 빈 원고로, 그 외 구조는 미지원 형식으로 구분한다.
  return parsed.length > 0 || candidateList.every(isKnownEmptyEpisode) ? parsed : null;
}

export function parseEpisodeSourcesFromText(rawText: string, fallbackTitle = "연재 원고"): readonly EpisodeSource[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsedJson = parseJsonEpisodeList(JSON.parse(trimmed), fallbackTitle);
      if (parsedJson && parsedJson.length > 0) return parsedJson;
    } catch {
      // JSON 형태가 아니면 일반 원고 텍스트로 계속 읽는다.
    }
  }
  const episodes: { episodeNumber: number; title: string; buffer: string[] }[] = [];
  let current: { episodeNumber: number; title: string; buffer: string[] } | null = null;
  for (const line of trimmed.split(/\r?\n/u)) {
    const clean = line.trim();
    let matched: { num: number; title: string } | null = null;
    for (const pattern of EPISODE_HEADING_PATTERNS) {
      const match = pattern.exec(clean);
      if (match) {
        matched = { num: Number.parseInt(match[1] ?? "1", 10), title: (match[2] ?? "").trim() };
        break;
      }
    }
    if (matched) {
      if (current) episodes.push(current);
      current = { episodeNumber: matched.num, title: matched.title || `${matched.num}화`, buffer: [] };
      continue;
    }
    if (!current) current = { episodeNumber: 1, title: `${fallbackTitle} 1화`, buffer: [] };
    current.buffer.push(line);
  }
  if (current) episodes.push(current);
  return episodes.map((episode) => ({
    episodeNumber: episode.episodeNumber,
    title: episode.title,
    rawText: episode.buffer.join("\n").trim(),
  }));
}

export interface UploadedEpisodeFileInput {
  readonly name: string;
  readonly text: string;
}

export interface MergedUploadedEpisodeFiles {
  readonly episodes: readonly EpisodeSource[];
  readonly displaySourceText: string;
  readonly warnings: readonly string[];
}

export type ParseJsonEpisodeTextResult =
  | { readonly ok: true; readonly episodes: readonly EpisodeSource[] }
  | { readonly ok: false; readonly warning: string };

/**
 * `.json` 확장자 업로드 파일의 원문을 엄격하게 JSON으로 파싱한다.
 * 문법 오류나 미지원 구조는 일반 산문으로 조용히 폴백하지 않고 경고로 돌려준다.
 */
export function parseEpisodeSourcesFromJsonText(
  rawText: string,
  fallbackTitle = "연재 원고",
  fileName = "원고.json",
): ParseJsonEpisodeTextResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, warning: `${fileName}: 파일 내용이 비어 있어 건너뛰었어요.` };
  }
  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      warning: `${fileName}: JSON 문법을 해석하지 못해 건너뛰었어요. 괄호·따옴표·쉼표를 확인해 주세요.`,
    };
  }
  const parsedEpisodes = parseJsonEpisodeList(parsedRaw, fallbackTitle);
  if (parsedEpisodes === null) {
    return {
      ok: false,
      warning: `${fileName}: 지원하는 회차 배열 또는 스토리월드 JSON 형식이 아니어서 건너뛰었어요.`,
    };
  }
  const nonEmpty = parsedEpisodes.filter((episode) => episode.rawText.trim().length > 0);
  if (nonEmpty.length === 0) {
    return {
      ok: false,
      warning: `${fileName}: JSON에 분석할 회차 텍스트나 장면이 비어 있어 건너뛰었어요.`,
    };
  }
  return { ok: true, episodes: nonEmpty };
}

function isJsonExtensionFile(fileName: string): boolean {
  return fileName.trim().toLowerCase().endsWith(".json");
}

function isJsonFileCandidate(file: UploadedEpisodeFileInput): boolean {
  if (isJsonExtensionFile(file.name)) return true;
  const trimmed = file.text.trim();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}

function formatMergedEpisodesAsScript(episodes: readonly EpisodeSource[]): string {
  return episodes
    .map((episode) => {
      const heading = episode.title && episode.title !== `${episode.episodeNumber}화`
        ? `${episode.episodeNumber}화: ${episode.title}`
        : `${episode.episodeNumber}화`;
      return `${heading}\n${episode.rawText}`.trim();
    })
    .filter((block) => block.length > 0)
    .join("\n\n");
}

/**
 * 다중 업로드 파일(.json/.txt/.md)을 파일 단위로 파싱해 EpisodeSource 배열로 안전하게 병합한다.
 * JSON 파일 앞에 Markdown 제목을 덧붙여 JSON 문법이 깨지는 문제를 방지한다.
 */
export function mergeUploadedEpisodeFiles(
  files: readonly UploadedEpisodeFileInput[],
  fallbackTitle = "연재 원고",
): MergedUploadedEpisodeFiles {
  if (files.length === 0) {
    return { episodes: [], displaySourceText: "", warnings: [] };
  }
  const merged: EpisodeSource[] = [];
  const warnings: string[] = [];
  const validFiles: UploadedEpisodeFileInput[] = [];
  const usedEpisodeNumbers = new Set<number>();
  let maxEpisodeNumber = 0;
  let hasAnyJsonFile = false;

  for (const file of files) {
    const trimmed = file.text.trim();
    if (!trimmed) continue;
    const stem = file.name.replace(/\.[^.]+$/u, "").trim() || fallbackTitle;
    const jsonExtension = isJsonExtensionFile(file.name);
    const jsonCandidate = isJsonFileCandidate(file);
    if (jsonCandidate) hasAnyJsonFile = true;

    let parsed: readonly EpisodeSource[];
    if (jsonExtension) {
      const jsonResult = parseEpisodeSourcesFromJsonText(trimmed, stem, file.name);
      if (!jsonResult.ok) {
        warnings.push(jsonResult.warning);
        continue;
      }
      parsed = jsonResult.episodes;
    } else {
      parsed = parseEpisodeSourcesFromText(trimmed, stem);
    }

    validFiles.push(file);
    for (const episode of parsed) {
      if (!episode.rawText.trim()) continue;
      let nextNumber = episode.episodeNumber;
      if (usedEpisodeNumbers.has(nextNumber)) {
        nextNumber = maxEpisodeNumber + 1;
      }
      usedEpisodeNumbers.add(nextNumber);
      if (nextNumber > maxEpisodeNumber) maxEpisodeNumber = nextNumber;
      merged.push({
        ...episode,
        episodeNumber: nextNumber,
      });
    }
  }

  const ordered = [...merged].sort((a, b) => a.episodeNumber - b.episodeNumber);
  if (validFiles.length === 0) {
    return { episodes: [], displaySourceText: "", warnings };
  }
  if (validFiles.length === 1 && !hasAnyJsonFile) {
    return {
      episodes: ordered,
      displaySourceText: validFiles[0]!.text.trim(),
      warnings,
    };
  }
  if (hasAnyJsonFile) {
    if (validFiles.length === 1 && files.length === 1) {
      return {
        episodes: ordered,
        displaySourceText: validFiles[0]!.text.trim(),
        warnings,
      };
    }
    return {
      episodes: ordered,
      displaySourceText: formatMergedEpisodesAsScript(ordered),
      warnings,
    };
  }
  const displaySourceText = validFiles
    .map((file) => {
      const trimmed = file.text.trim();
      if (!trimmed) return "";
      const stem = file.name.replace(/\.[^.]+$/u, "").trim();
      const firstLine = trimmed.split(/\r?\n/u)[0]?.trim() ?? "";
      const hasHeading = EPISODE_HEADING_PATTERNS.some((pattern) => pattern.test(firstLine));
      return hasHeading || !stem ? trimmed : `## ${stem}\n${trimmed}`;
    })
    .filter(Boolean)
    .join("\n\n");
  return { episodes: ordered, displaySourceText, warnings };
}

export function collectTimeCues(text: string): readonly string[] {
  const found: { text: string; at: number }[] = [];
  for (const pattern of TIME_CUE_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      found.push({ text: match[0].replace(/\s+/gu, " ").trim(), at: match.index ?? 0 });
    }
  }
  found.sort((a, b) => a.at - b.at);
  const unique: string[] = [];
  for (const item of found) {
    if (!unique.includes(item.text)) unique.push(item.text);
    if (unique.length >= 8) break;
  }
  return unique;
}

function collectShotTags(line: string): readonly string[] {
  return SHOT_TAG_PATTERNS.filter((entry) => {
    entry.pattern.lastIndex = 0;
    return entry.pattern.test(line);
  }).map((entry) => entry.label);
}

function collectPropHints(line: string): readonly string[] {
  const hints: string[] = [];
  for (const match of line.matchAll(/\[소품\s*[:：]\s*([^\]]+)\]/gu)) {
    hints.push(...(match[1] ?? "").split(/[,·/]/u).map((part) => part.trim()).filter(Boolean));
  }
  return hints;
}

function stripOuterQuotes(value: string): string {
  const line = value.trim();
  if (line.startsWith("“") && line.endsWith("”")) return line.slice(1, -1).trim();
  return line.replace(/^["“「『']+|[”」』"']+$/gu, "").trim();
}

// 장면 머리와 지문은 앞뒤 컷에 딸린다. 명시된 컷 없이 장면만 있으면 장면을 기준으로 추정한다.
function firstPanelNumber(lines: readonly string[]) {
  for (const line of lines) {
    const marker = panelMarker.exec(line.trim());
    if (marker) return Number(marker[1] ?? marker[2]);
  }
}

function isDirectionTag(label: string) {
  return NON_SPEAKER_LABELS.has(label.toLowerCase()) || label.startsWith("소품")
    || /^(?:회상|현재|복귀|과거|플래시백|침묵|정적|무음|여운|flashback|silence)$/iu.test(label)
    || collectShotTags(label).length > 0;
}

export function extractEpisodeLines(episode: EpisodeSource): {
  readonly lines: readonly ParsedEpisodeLine[];
  readonly hasExplicitCutMarkers: boolean;
} {
  const parsed: ParsedEpisodeLine[] = [];
  const foreshadowRows = new Map((episode.foreshadowRows ?? []).map(row => [row.lineIndex, row.links]));
  const rows = episode.rawText.split(/\r?\n/u);
  const firstPanel = firstPanelNumber(rows);
  let cutNumber = firstPanel ?? 1;
  let seenCut = false;
  let hasExplicitCutMarkers = false;
  let isFlashback = false;
  const base = (lineIndex: number, rawText: string) => ({
    episodeNumber: episode.episodeNumber,
    episodeTitle: episode.title,
    lineIndex,
    cutNumber,
    rawText,
    isFlashback,
  });

  rows.forEach((raw, lineIndex) => {
    const original = raw.trim();
    const links = foreshadowRows.get(lineIndex);
    if (links) {
      parsed.push({ ...base(lineIndex, raw), kind: "header", text: original, foreshadowLinks: links, propHints: [], shotTags: [] });
      return;
    }
    if (!original) {
      parsed.push({ ...base(lineIndex, raw), kind: "blank", text: "", propHints: [], shotTags: [] });
      return;
    }
    const panel = panelMarker.exec(original);
    const scene = panel ? null : sceneMarker.exec(original);
    const trimmed = panel ? (panel[3] ?? "").trim() : original;
    if (FLASHBACK_PATTERN.test(trimmed)) isFlashback = true;
    if ((panel || scene) && /[[(（]\s*(?:현재|복귀)\s*[\])）]/u.test(trimmed)) isFlashback = false;
    const shotTags = collectShotTags(trimmed);
    const propHints = collectPropHints(trimmed);

    if (panel || scene) {
      hasExplicitCutMarkers = true;
      if (panel) cutNumber = Number(panel[1] ?? panel[2]);
      else if (firstPanel === undefined) cutNumber = Number(scene?.[1]);
      seenCut = true;
    }
    if (scene || !trimmed) {
      const tail = (scene?.[2] ?? "").trim();
      parsed.push({
        ...base(lineIndex, raw),
        kind: "header",
        text: tail,
        locationHint: tail ? tail.replace(/[[(（][^\])）]*[\])）]/gu, "").trim() : undefined,
        propHints,
        shotTags,
      });
      return;
    }

    const locationHeader = /^(?:장소|배경|INT\.|EXT\.)\s*[:：]?\s*(.+)$/iu.exec(trimmed);
    if (locationHeader) {
      parsed.push({ ...base(lineIndex, raw), kind: "header", text: trimmed, locationHint: (locationHeader[1] ?? "").trim(), propHints, shotTags });
      return;
    }
    if ((SILENCE_MARKER_PATTERN.test(trimmed) || SILENCE_ONLY_PATTERN.test(trimmed)) && !/["“「]/u.test(trimmed)) {
      if (seenCut && !hasExplicitCutMarkers) cutNumber += 1;
      parsed.push({ ...base(lineIndex, raw), kind: "silence", text: trimmed, propHints, shotTags });
      return;
    }
    const colonDialogue = /^([가-힣A-Za-z][가-힣A-Za-z0-9\s]{0,14})\s*[:：]\s*(.+)$/u.exec(trimmed);
    if (colonDialogue && !isDirectionTag((colonDialogue[1] ?? "").trim())) {
      seenCut = true;
      parsed.push({ ...base(lineIndex, raw), kind: "dialogue", text: stripOuterQuotes(colonDialogue[2] ?? ""), speakerName: (colonDialogue[1] ?? "").trim(), propHints, shotTags });
      return;
    }
    const bracketDialogue = /^\[([가-힣A-Za-z][가-힣A-Za-z0-9\s]{0,12})\]\s*(.+)$/u.exec(trimmed);
    if (bracketDialogue) {
      const candidate = (bracketDialogue[1] ?? "").trim();
      if (!isDirectionTag(candidate)) {
        seenCut = true;
        parsed.push({ ...base(lineIndex, raw), kind: "dialogue", text: stripOuterQuotes(bracketDialogue[2] ?? ""), speakerName: candidate, propHints, shotTags });
        return;
      }
    }
    // 복원된 한 말풍선 안에는 다른 인용문이나 220자를 넘는 대사도 들어간다.
    const balloon = trimmed.startsWith("“") && trimmed.endsWith("”") ? trimmed.slice(1, -1).trim() : "";
    if (balloon) {
      seenCut = true;
      parsed.push({ ...base(lineIndex, raw), kind: "dialogue", text: balloon, propHints, shotTags });
      return;
    }
    const quotedMatch = /["“「]([^"”」]{1,220})["”」]/u.exec(trimmed);
    if (quotedMatch) {
      const around = trimmed.replace(quotedMatch[0], " ").trim();
      const speakerHint = /([가-힣]{2,4})(?:이|가|은|는)\s*(?:말했|물었|외쳤|속삭였|중얼거렸|대답했|소리쳤|웃으며|째려보며)/u.exec(around);
      seenCut = true;
      parsed.push({ ...base(lineIndex, raw), kind: "dialogue", text: (quotedMatch[1] ?? "").trim(), speakerName: speakerHint?.[1], propHints, shotTags });
      return;
    }
    seenCut = true;
    // 기존 ‘컷 1 항구 창고 [회상]’ 형식의 장소는 보존하되 대사와 지문을 장소로 등록하지 않는다.
    if (panel && /^\[?\s*(?:컷|CUT)/iu.test(original) && !ACTION_PATTERN.test(trimmed) && !/[!?。.…:：]/u.test(trimmed)) {
      const locationHint = trimmed.replace(/[[(（][^\])）]*[\])）]/gu, "").trim() || undefined;
      parsed.push({ ...base(lineIndex, raw), kind: "header", text: trimmed, locationHint, propHints, shotTags });
      return;
    }
    const kind = ACTION_PATTERN.test(trimmed) || shotTags.length > 0 ? "action" : "narration";
    parsed.push({ ...base(lineIndex, raw), kind, text: trimmed, propHints, shotTags });
  });

  if (!hasExplicitCutMarkers) {
    let blockCut = 1;
    let inContent = false;
    return {
      lines: parsed.map((line) => {
        if (line.kind === "blank") {
          if (inContent) { blockCut += 1; inContent = false; }
          return { ...line, cutNumber: blockCut };
        }
        inContent = true;
        return { ...line, cutNumber: blockCut };
      }),
      hasExplicitCutMarkers: false,
    };
  }
  return { lines: parsed, hasExplicitCutMarkers: true };
}
