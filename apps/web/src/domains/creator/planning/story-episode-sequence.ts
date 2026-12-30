import { resolveJosa } from "@/shared/lib/resolve-josa";
import { buildStudioStoryAdaptationPlan, incompleteStoryPlan, MAX_STORY_CHAPTERS, MAX_STORY_SCRIPT_CHARS, type StudioStoryAdaptationPlan } from "./story-adaptation";
import {
  readLastStoryScene, recentScript, storyEnding, type EpisodeSequenceDraft, type StoryContinuationSource,
  type StoryDirection, type StoryDraft,
} from "./story-continuation";
import { nextScriptQuote, readStoryScriptLines } from "./story-beats/story-script-parser";
import { episodeReplyText } from "./story-episode-reply";
import { joinedPanelNumbers, MAX_STORY_PANELS, minimumPanelCount, previewStoryPanelCount, type StoryPanelPreview } from "./story-panel-count";
import { storyRhythmLine, type StoryRhythm } from "./story-rhythm";
import { connectStoryProp, sceneReaction, sharedStoryProp, storyTurns } from "./story-sequence-scenes";
import type { SceneTurn } from "./story-subplots";
import { selectedStoryThread, type StoryMotif } from "./story-prop-thread";
import { matchNamedStudioScene, readStudioStorySceneSources } from "./studio-story-scene-source";

export interface EpisodeSequenceInput {
  readonly source: StoryContinuationSource;
  readonly count: number;
  readonly direction: StoryDirection;
  readonly lead: string;
  readonly events: string;
  readonly finale: string;
  readonly ko: boolean;
  readonly defaultPanels?: number;
  /** 분석한 분량만 받는다. 번호는 저장한 기획까지 포함한 미리보기 순서다. */
  readonly panelTargets?: readonly number[];
  readonly motif?: StoryMotif;
  readonly rhythm?: readonly (StoryRhythm | undefined)[];
  readonly planned?: ReadonlyMap<number, StoryDraft>;
}

export interface SequenceEntry {
  readonly draft: StoryDraft;
  readonly number: number;
  readonly count: string;
  /** 직접 고친 목표는 배분할 때 기본으로 고정한다. 미리보기를 닫으면 버린다. */
  readonly countEdited?: boolean;
  readonly analysis: StudioStoryAdaptationPlan;
  readonly summary: string;
  readonly eventLine?: { start: number; end: number };
  /** 다른 문장과 겹쳐 생략한 도입도 기억한다. 직접 고친 대본은 연결을 끊는다. */
  readonly linkedOpening?: { readonly text: string; readonly visible: boolean };
  /** 미리보기에서만 쓰며, 직접 고친 대사와 기획에서 가져온 원문에는 표시하지 않는다. */
  readonly reply?: { readonly text: string; readonly speaker: string; readonly original?: string };
}

/** 빈 줄은 해당 화를 기기에 맡긴다는 뜻이다. 끝의 빈 줄은 입력 개수에 넣지 않는다. */
export function sequenceEvents(text: string) {
  return text.trimEnd().split(/\r\n?|\n/u).map(line => line.trim());
}

function reviewScript(body: string, previousSummary?: string) {
  const analysis = buildStudioStoryAdaptationPlan(body);
  const source = readStudioStorySceneSources(body);
  const scenes = source.scenes.filter(scene => scene.text);
  const turn = scenes[Math.floor(scenes.length / 2)]?.text.split("\n")[0] ?? "";
  // 세 장면 대본의 두 번째 장면 첫 줄만 별도로 편집한다. 줄을 비워도 다음 대사가 올라오지 않는다.
  const second = source.headings[1];
  if (second && source.headings.length === 3 && source.headings.every((heading, i) => heading.number === i + 1)
    && !body.includes("\r") && body[second.end] === "\n") {
    const start = second.end + 1;
    const end = body.indexOf("\n", start);
    const line = body.slice(start, end);
    if (end >= start && end < (source.headings[2]?.start ?? 0) && !nextScriptQuote(line, null)) {
      return { analysis, summary: line || turn, eventLine: { start, end } };
    }
  }
  const keepEvent = scenes.length === 1 && previousSummary && body.split("\n").includes(previousSummary);
  return { analysis, summary: keepEvent ? previousSummary : turn, eventLine: undefined };
}

function closing(body: string) {
  return storyEnding({ body, title: "", number: 1, synopsis: "", logline: "" }, true);
}

function episodeSetting(body: string) {
  const context = readLastStoryScene(body);
  if (!context.location || !/^(?:마지막 순간|Final moment|마무리|Closing)$/iu.test(context.location)) return context;
  const { headings } = readStudioStorySceneSources(body);
  const previous = readLastStoryScene(body.slice(0, headings.at(-1)?.start));
  return {
    speaker: context.speaker || previous.speaker,
    location: matchNamedStudioScene(headings[0]?.heading ?? "")?.location ?? null,
  };
}

function writeEpisode(
  input: EpisodeSequenceInput, index: number, opening: string, lead: string, place: string, event: string,
  turn: SceneTurn, position: number,
) {
  const { source, ko, count } = input;
  const number = source.number + index;
  const finale = index === count - 1 ? input.finale.trim() : "";
  const [title, action, dialogue, hook] = turn;
  const subject = ko ? resolveJosa`${lead || "주인공"}은(는)` : lead || "The lead";
  const reaction = `${subject} ${sceneReaction(opening, position, ko)}`;
  const scene = (n: number, label: string, ...lines: string[]) =>
    [`${ko ? "장면" : "Scene"} ${n} — ${label}`, ...lines.filter(Boolean)].join("\n");
  const key = event || action;
  const spoken = lead ? `${lead}: ${dialogue}` : dialogue;
  const last = finale || hook;
  const first = opening === key || opening === last ? "" : opening;
  const eventText = Array.from(event);
  const sub = event ? eventText.slice(0, 36).join("") + (eventText.length > 36 ? "…" : "") : title;
  const middle = [key === last ? "" : key, [last, key].includes(dialogue) || [last, key].includes(spoken) ? "" : spoken];
  const mark = input.rhythm?.[index];
  const stage = (part: StoryRhythm["scene"]) => mark?.scene === part ? storyRhythmLine(mark, ko) : "";
  // 짧은 형식은 처음부터 장면 수를 맞춘다. 작가가 쓴 대본의 장면 경계는 합치지 않는다.
  const body = input.defaultPanels === 1 ? scene(1, place, first, reaction, ...middle, last)
    : input.defaultPanels === 2 ? [scene(1, place, first, reaction), scene(2, place, ...middle, last)].join("\n\n")
    : [
      scene(1, place, first, reaction, stage(1)), scene(2, title, ...middle, stage(2)),
      scene(3, ko ? "마지막 순간" : "Final moment", stage(3), last),
    ].join("\n\n");
  return {
    draft: { title: ko ? `${number}화 · ${sub}` : `Episode ${number} · ${sub}`, body },
    linkedOpening: position > 0 ? { text: opening, visible: Boolean(first) } : undefined,
    summary: key,
    reply: middle[1] ? { text: middle[1], speaker: lead } : undefined,
  };
}

/** 작가가 적은 사건과 가져온 기획을 먼저 고정한다. 같은 소품을 쓰는 두 사건 사이만 잇는다. */
function sequenceAnchors(input: EpisodeSequenceInput, events: readonly string[], opening: string) {
  const reserved = new Set<number>();
  const links = new Map<number, SceneTurn>();
  const endings = new Set<string>();
  let before = opening, start = 0;
  const addLinks = (end: number, after: string) => {
    if (input.motif) return;
    const prop = input.ko && end > start ? sharedStoryProp(before, after) : "";
    if (!prop) return;
    for (let i = start, step = 0; i < end; step++) {
      const turn = connectStoryProp(prop, input.direction, step);
      if (!turn) break;
      if (endings.has(turn[3])) continue;
      links.set(i, turn);
      endings.add(turn[3]);
      reserved.add(i);
      i++;
    }
  };
  for (let i = 0; i < input.count; i++) {
    const plan = input.planned?.get(input.source.number + i);
    const event = events[i];
    if (!plan && !event) continue;
    if (event) addLinks(i, event);
    reserved.add(i);
    before = plan ? closing(plan.body) : event ?? "";
    start = i + 1;
  }
  if (input.finale.trim()) addLinks(input.count, input.finale);
  return { reserved, links };
}

/** 한 편을 쓸 때마다 앞 화의 실제 마지막 대목을 읽는다. 선택한 기획은 새로 쓰지 않는다. */
export function draftEpisodeSequence(input: EpisodeSequenceInput, prior: readonly SequenceEntry[] = []): SequenceEntry[] {
  const { source, count, planned, ko } = input;
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_STORY_CHAPTERS || source.number < 1
    || !Number.isSafeInteger(source.number) || !Number.isSafeInteger(source.number + count - 1)) return [];
  const events = sequenceEvents(input.events);
  if (events.length > count) return [];
  let opening = storyEnding(source, true);
  const selectedThread = input.motif ? selectedStoryThread(input.motif, input.direction, ko) : undefined;
  if (input.motif && !selectedThread) return [];
  const guided = Boolean(input.events.trim() || input.finale.trim() || planned?.size);
  if (!opening && !selectedThread && !events.some(Boolean) && !input.finale.trim() && !planned?.size) return [];
  const { speaker, location } = episodeSetting(source.body);
  const chosenLead = input.lead.trim();
  let lead = chosenLead || speaker || "";
  let place = location || (ko ? "그 자리" : "Same place");
  const { reserved, links } = sequenceAnchors(input, events, opening);
  const turns = storyTurns({
    direction: input.direction, ko, guided, opening, count, reserved, selectedThread,
    payoffAt: input.motif && typeof input.motif === "object" && "payoff" in input.motif
      ? input.motif.episode - source.number : undefined,
    prior: prior.flatMap(row => [row.summary, closing(row.draft.body)]),
    clues: [source.nextOpening ?? "", location ?? "", opening, recentScript(source.body, 700), source.synopsis.slice(-300), source.logline],
  });
  const rows: SequenceEntry[] = [];
  if (turns.length !== count) return rows;
  for (let i = 0; i < count; i++) {
    const number = source.number + i;
    const plan = planned?.get(number);
    const event = events[i] ?? "";
    if (plan && (event || (i === count - 1 && input.finale.trim()))) return [];
    const turn = links.get(i) ?? turns[i];
    if (!turn) return [];
    const suggested = !plan ? input.panelTargets?.[i] : undefined;
    const panels = input.defaultPanels ?? suggested;
    if (panels !== undefined && (!Number.isSafeInteger(panels) || panels < 1 || panels > MAX_STORY_PANELS)) return [];
    const generated = plan ? undefined : writeEpisode({ ...input, defaultPanels: panels }, i, opening, lead, place, event, turn, prior.length + i);
    const draft = plan ?? generated?.draft;
    if (!draft) return [];
    const result = reviewScript(draft.body);
    const saved = plan?.targetCutCount;
    const target = saved !== undefined && Number.isSafeInteger(saved) && saved > 0 ? saved : panels;
    const summary = panels === 1 && generated ? generated.summary : result.summary;
    rows.push({ number, draft, ...result, summary, count: String(target ?? result.analysis.beats.length),
      linkedOpening: generated?.linkedOpening, reply: generated?.reply });
    opening = closing(draft.body);
    if (plan) {
      const context = episodeSetting(plan.body);
      lead = chosenLead || context.speaker || lead;
      place = context.location || place;
    }
  }
  return rows;
}

/** 수를 줄일 때 기존 행은 유지한다. 다시 늘리면 남겨 둔 화를 먼저 쓰고, 모자란 분량만 이어 쓴다. */
export function extendEpisodeSequence(
  rows: readonly SequenceEntry[], count: number, options: Pick<EpisodeSequenceInput, "lead" | "direction" | "ko" | "defaultPanels">,
  repeat?: readonly number[],
): readonly SequenceEntry[] {
  const last = rows.at(-1);
  if (!last || !Number.isSafeInteger(count) || count > MAX_STORY_CHAPTERS || count <= rows.length) return rows;
  const source = { ...last.draft, logline: "", synopsis: "", number: last.number + 1 };
  const opening = closing(last.draft.body);
  if (!opening) return rows;
  const added = count - rows.length;
  const panelTargets = repeat?.length ? Array.from({ length: added }, (_, i) => repeat[(rows.length + i) % repeat.length] ?? 0) : undefined;
  const tail = draftEpisodeSequence({ ...options, source, count: added, panelTargets, events: "", finale: "" }, rows);
  return [...rows, ...tail];
}

export function replaceSequenceEvent(row: SequenceEntry, text: string) {
  const { eventLine, draft } = row;
  if (!eventLine || draft.episodeId) return draft.body;
  return draft.body.slice(0, eventLine.start) + text + draft.body.slice(eventLine.end);
}

// 문장 일부나 여러 줄 대사 안에서 같은 글자가 발견돼도 자동 교체하지 않는다.
function findReply(body: string, text: string) {
  const block = "\n" + text + "\n";
  const start = body.indexOf(block);
  if (start < 0 || start !== body.lastIndexOf(block)) return null;
  const lines = readStoryScriptLines(body);
  const first = lines.findIndex(line => line.start === start + 1);
  if (first < 0 || !text.split("\n").every((part, i) => lines[first + i]?.text === part)) return null;
  let scene = 0, heading = "";
  for (const line of lines) {
    if (line.start >= start) break;
    if (line.text.includes("\n")) continue;
    const match = matchNamedStudioScene(line.text);
    if (match) { scene++; heading = match.heading; }
  }
  return { start, scene, heading };
}

function unchangedReply(row: SequenceEntry, body: string) {
  if (!row.reply) return undefined;
  const before = row.draft.body;
  const old = findReply(before, row.reply.text);
  const current = findReply(body, row.reply.text);
  // 장면을 옮겨 결말 등으로 채택한 문장은 내용이 같더라도 작가가 쓴 부분으로 보호한다.
  if (!old || !current || old.scene !== current.scene || old.heading !== current.heading) return undefined;
  return body.startsWith(before.slice(0, old.start + row.reply.text.length + 2)) || body.endsWith(before.slice(old.start))
    ? row.reply : undefined;
}

function replyLocation(row: SequenceEntry, lead: string) {
  const { body, episodeId } = row.draft;
  if (episodeId || body.includes("\r")) return null;
  if (row.reply) {
    const location = findReply(body, row.reply.text);
    if (!location) return null;
    return { start: location.start, end: location.start + 1 + row.reply.text.length, speaker: row.reply.speaker };
  }
  // 작가가 직접 쓴 대본은 세 장면 경계가 명확할 때만 두 번째 장면 끝에 덧붙인다.
  const { headings } = readStudioStorySceneSources(body);
  const second = headings[1], last = headings[2];
  if (!second || !last || headings.length !== 3 || !headings.every((h, i) => h.number === i + 1)) return null;
  const before = body.slice(0, last.start).trimEnd();
  if (before.length <= second.end || !body.slice(last.end).trim()) return null;
  const start = body.indexOf("\n", before.length);
  return start < 0 ? null : { start, end: start, speaker: lead.trim() };
}

function connectOpening(row: SequenceEntry, body: string, ending = row.linkedOpening?.text) {
  const previous = row.linkedOpening;
  if (!previous || !ending) return { body, linkedOpening: previous };
  const lines = body.split("\n");
  if (previous.visible) {
    if (lines[1] !== previous.text) return { body, linkedOpening: undefined };
    lines.splice(1, 1);
  }
  const visible = !lines.includes(ending, 1);
  if (visible) lines.splice(1, 0, ending);
  return { body: lines.join("\n"), linkedOpening: { text: ending, visible } };
}

/** 사건과 결말을 그대로 두고 그 사이의 반응만 제안한다. 취소할 때는 제목·컷 수와 앞 화의 최신 도입을 유지한다. */
export function previewEpisodeReply(
  row: SequenceEntry, direction: StoryDirection | "restore", ko: boolean, lead: string,
  neighbors: readonly SequenceEntry[] = [],
): SequenceEntry | null {
  const place = replyLocation(row, lead);
  if (!place) return null;
  const { start, end, speaker } = place;
  const { body } = row.draft;
  const insert = start === end;
  const restore = direction === "restore";
  const original = insert ? "" : row.reply?.original ?? row.reply?.text;
  if (restore && (insert || row.reply?.original === undefined)) return null;
  const used = new Set(body.split("\n"));
  for (const neighbor of neighbors) {
    for (const line of neighbor.reply?.text.split("\n") ?? []) used.add(line);
  }
  const opening = body.slice(0, start).split("\n").filter(line => line && !matchNamedStudioScene(line)).slice(-3).join("\n");
  const text = restore ? original : episodeReplyText(row.summary, opening, speaker, row.number, direction, ko, used);
  if (text == null) return null;
  const replacement = body.slice(0, start) + (text ? "\n" + text : "") + body.slice(end);
  const { body: updated, linkedOpening } = connectOpening(row, replacement);
  if (updated.length > MAX_STORY_SCRIPT_CHARS || closing(body) !== closing(updated)) return null;
  // 취소할 제안은 이미 한 곳으로 확인했다. 되살린 대사가 다른 장면에도 있으면 둘 다 자동 교체에서 뺀다.
  const reply = text && findReply(updated, text) ? { text, speaker, ...(!restore && { original }) } : undefined;
  if (!restore && !reply) return null;
  return { ...row, draft: { ...row.draft, body: updated }, ...reviewScript(updated, row.summary), reply, linkedOpening };
}

/** 도입을 직접 수정했거나 기획에서 가져온 회차는 이어 쓰기 대상에서 뺀다. */
export function editSequenceEntry(
  rows: readonly SequenceEntry[], index: number, patch: { title?: string; body?: string; count?: string },
): readonly SequenceEntry[] {
  const row = rows[index];
  if (!row) return rows;
  const next = [...rows];
  const { body, title, count } = patch;
  const draft = { ...row.draft, title: title ?? row.draft.title, body: body ?? row.draft.body };
  const updatedRow = { ...row, draft, ...(count !== undefined && count !== row.count && { count, countEdited: true }) };
  next[index] = updatedRow;
  if (body === undefined || body === row.draft.body) return next;
  // 편집한 대본은 이후에 앞 화를 다시 바꿔도 한 글자도 손대지 않는다.
  next[index] = { ...updatedRow, ...reviewScript(body, row.summary),
    reply: unchangedReply(row, body), linkedOpening: undefined };
  const following = rows[index + 1];
  if (following?.linkedOpening === undefined) return next;
  const ending = closing(body);
  if (!ending || ending === following.linkedOpening.text) return next;
  const { body: updated, linkedOpening } = connectOpening(following, following.draft.body, ending);
  next[index + 1] = {
    ...following, draft: { ...following.draft, body: updated },
    ...reviewScript(updated, following.summary), linkedOpening,
  };
  return next;
}

export function sequencePanelPreview(row: SequenceEntry, ko: boolean) {
  return previewStoryPanelCount(row.analysis.beats, Number(row.count), ko);
}

/** 대본에서 나눈 컷은 지문에 화자와 대사가 들어 있다. 합친 컷의 대사를 다시 붙이지 않는다. */
export function formatSequencePanels(preview: StoryPanelPreview, ko: boolean) {
  const lines = preview.beats.map((beat, i) => {
    const origin = preview.origins[i];
    const merged = origin && origin.first !== origin.last && joinedPanelNumbers(origin.first, origin.last, preview.removed);
    const note = origin?.inserted ? (ko ? " (반응)" : " (reaction)")
      : merged ? (ko ? ` (${merged}컷 합침)` : ` (merged ${merged})`) : "";
    const number = ko ? `${i + 1}컷` : `Panel ${i + 1}`;
    return `${number}${note}  ${beat.summary.replaceAll("\n", "\n    ")}`;
  });
  return [ko ? "컷 계획" : "Panel plan", ...lines].join("\n");
}

export function sequenceEntryIssue(row: SequenceEntry, ko: boolean) {
  if (!row.draft.title.trim() || row.draft.title.length > 240) return ko ? "제목을 확인하세요." : "Check the title.";
  if (!row.draft.body.trim() || row.draft.body.length > MAX_STORY_SCRIPT_CHARS || !row.analysis.beats.length) {
    return ko ? "장면에 대사나 지문을 적어 주세요." : "Add dialogue or action to the script.";
  }
  if (incompleteStoryPlan(row.analysis)) return ko ? "64장면 또는 원본 180컷을 넘었어요. 대본을 나눠 주세요." : "Split the script into at most 64 scenes and 180 source panels.";
  // 늘리는 경우는 원본을 검증한 뒤 분량만 확인한다. 100편 전체의 반응 컷을 미리 만들지 않는다.
  const target = Number(row.count);
  if (Number.isSafeInteger(target) && target >= row.analysis.beats.length && target <= MAX_STORY_PANELS) return "";
  if (target > MAX_STORY_PANELS || !sequencePanelPreview(row, ko)) {
    const min = minimumPanelCount(row.analysis.beats);
    return ko ? `목표 컷 수를 확인하세요. 최소 ${min}컷이 필요해요.` : `Check the target. At least ${min} panels are needed.`;
  }
  return "";
}

/** 옆으로 복사한 표나 한 열의 숫자를 편집 중인 회차 순서로 확인한다. 빈 칸을 건너뛰면 다음 화의 목표가 당겨진다. */
export function previewSequenceTargets(
  rows: readonly SequenceEntry[], visible: number, input: string, ko: boolean,
  source: "manual" | "budget" = "manual",
) {
  const fail = (message: string, selection?: { start: number; end: number }) =>
    ({ ok: false as const, message, ...(selection && { selection }) });
  if (!Number.isSafeInteger(visible) || visible < 1 || visible > rows.length || visible > MAX_STORY_CHAPTERS) {
    return fail(ko ? "목차의 편수를 다시 확인해 주세요." : "Check the number of episodes in the outline.");
  }
  if (input.length > 4096) return fail(ko ? "목표 컷 수만 붙여 넣어 주세요." : "Paste just the panel counts.");
  // 표에서 한 열을 복사하면 마지막 행 뒤에 줄바꿈이 하나 붙는다. 행과 열 구분자는 그대로 둔다.
  const list = input.replace(/\r\n?/gu, "\n").replace(/\n$/u, "");
  if (list.includes("\n") && /[,，·\t]/u.test(list)) return fail(ko
    ? "표에서 한 줄이나 한 열만 복사해 주세요."
    : "Copy just one row or one column.");
  const values = list.split(/[,，·\n\t]/u);
  if (values.length !== visible) return fail(ko
    ? `${visible}편에 맞춰 ${visible}개를 입력해 주세요. 지금은 ${values.length}개예요.`
    : `Enter one value for each of the ${visible} episodes. Found ${values.length}.`);
  const next = [...rows];
  const changes: { number: number; before: string; after: string }[] = [];
  let total = 0;
  let offset = 0;
  for (const [index, raw] of values.entries()) {
    const row = rows[index];
    if (!row) return fail(ko ? "회차를 다시 확인해 주세요." : "Check the episode list.");
    const value = raw.trim();
    const digits = value === "-" ? row.count : /^(\d{1,3})(?: *컷| +panels?)?$/iu.exec(value)?.[1];
    const count = Number(digits);
    const min = Math.max(1, minimumPanelCount(row.analysis.beats));
    if (!Number.isSafeInteger(count) || count < min || count > MAX_STORY_PANELS) {
      const start = offset + raw.length - raw.trimStart().length;
      const message = ko
        ? `${row.number}화는 ${min}~${MAX_STORY_PANELS} 사이의 정수로 입력하세요.`
        : `Episode ${row.number} needs a whole number between ${min} and ${MAX_STORY_PANELS}.`;
      return fail(message, { start, end: start + value.length });
    }
    // textarea처럼 줄바꿈을 LF로 맞췄으므로 구분자는 모두 한 자리다.
    offset += raw.length + 1;
    const after = value === "-" ? row.count : String(count);
    const candidate = after === row.count ? row : { ...row, count: after, ...(source === "manual" && { countEdited: true }) };
    const issue = sequenceEntryIssue(candidate, ko);
    if (issue) return fail(ko ? `${row.number}화 · ${issue}` : `Episode ${row.number} · ${issue}`);
    total += count;
    if (candidate === row) continue;
    next[index] = candidate;
    changes.push({ number: row.number, before: row.count, after });
  }
  return { ok: true as const, rows: next, changes, total };
}

export function reviewedEpisodes(rows: readonly SequenceEntry[], ko: boolean): EpisodeSequenceDraft[] | null {
  if (!rows.length || rows.some(row => sequenceEntryIssue(row, ko))) return null;
  return rows.map(({ number, draft, count }) => ({ ...draft, episodeNumber: number, targetCutCount: Number(count) }));
}
