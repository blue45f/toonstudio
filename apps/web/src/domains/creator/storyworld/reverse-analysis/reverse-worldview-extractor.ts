import type { StoryworldProject } from "../studio-storyworld-causality";
import type {
  AnalysisEvidence,
  CharacterRelationEdge,
  ContinuityConflictCandidate,
  EpisodeSource,
  EvidenceBasis,
  ExtractedCharacter,
  ForeshadowCandidate,
  NamedFrequencyEntry,
  ParsedEpisodeLine,
  ReverseWorldviewCoreResult,
  TimelineMilestone,
} from "./reverse-analysis-types";
import {
  clipQuote,
  collectTimeCues,
  extractEpisodeLines,
  pushEvidence,
  stableSlug,
} from "./reverse-episode-parser";

const CO_OCCURRENCE_LINE_WINDOW = 4;
const CHARACTER_STOPWORDS = new Set([
  "그녀", "그것", "이것", "저것", "사람", "남자", "여자", "아이", "누구", "모두",
  "우리", "당신", "자신", "오늘", "어제", "내일", "시간", "순간", "마음", "눈빛",
  "목소리", "표정", "세계", "사건", "비밀", "진실", "생각", "기억", "이야기", "다음",
  "지금", "여기", "거기", "이곳", "저곳", "아무", "무엇", "하나", "모든", "다른",
  "어떤", "그날", "문밖", "창밖", "말투", "대사", "내레이션", "해설", "장면", "배경",
  "장소", "소품", "효과음", "지문", "효과", "프레임", "카메라", "앵글", "전원", "일동",
  "시민", "행인", "기자", "의사", "경찰", "학생", "선생", "교수", "상대", "사이",
  "소리", "바람", "햇빛", "어둠", "그림자", "시선", "고개", "손끝", "발걸음", "눈물",
  "아침", "저녁", "새벽", "밤중", "오후", "오전", "이유", "결과", "사실", "문제",
]);
const FACTION_STOPWORDS = new Set([
  "이번", "그", "이", "저", "다음", "어느", "각", "모든", "다른", "같은", "우리", "저희", "어떤", "작은", "큰", "새", "옛",
  "판단", "결단", "중단", "차단", "진단", "집단", "수단", "계단", "제단", "명단", "일단", "절단", "전단", "횡단", "종단",
  "식단", "원단", "단단", "초단", "장단", "극단", "분단", "연단", "구단", "하단", "상단", "첨단", "후단",
]);
const PROP_LEXICON: readonly string[] = [
  "열쇠", "반지", "편지", "일기장", "일기", "검", "단검", "칼", "권총", "휴대폰", "스마트폰",
  "사진", "시계", "목걸이", "계약서", "약병", "문서", "노트", "지도", "가면", "인장", "상자",
  "구슬", "거울", "우산", "펜던트", "녹음기", "카드", "팔찌", "안경", "배지", "USB",
];
const LOCATION_SUFFIX_PATTERN =
  /(?<![가-힣A-Za-z0-9])([가-힣]{1,6}(?:학교|교실|옥상|카페|골목|정류장|공항|공원|병원|연구실|지하철|지하실|마을|광장|사무실|도서관|창고|항구|식당|복도|현관|서재|성당|궁전|주점|강당|체육관)|옥상|교실|카페|골목|공원|병원|연구실|지하|도서관|창고|항구|식당|복도|서재)(?=(?:에서|으로|로|에|의|을|를|은|는|이|가|\s|$|[.,!?\])]))/gu;
const FACTION_PATTERN =
  /(?<![가-힣A-Za-z0-9])([가-힣A-Za-z0-9]{2,8}(?:기사단|위원회|길드|연합|연맹|본부|가문|재단|학원|부대|조직|상단|협회|교단|제국|왕국|사단)|[가-힣]{2,4}단)(?=(?:에서|으로|로|에|의|을|를|은|는|이|가|\s|$|[.,!?\])]))/gu;
const FORESHADOW_OPEN_KEYWORDS: readonly string[] = [
  "비밀", "숨긴", "숨겨", "정체", "복선", "약속", "예언", "징조", "의문의", "수상한",
  "사라진", "잃어버린", "단서", "봉인", "열쇠", "표식", "기억나지", "편지", "반지", "일기",
];
const FORESHADOW_PAYOFF_KEYWORDS: readonly string[] = [
  "밝혀", "드러나", "드러났", "회수", "해결", "진실", "정체는", "알고 보니", "기억해", "열렸", "돌려받",
];
const DEATH_STATUS_PATTERN = /(?:사망했|죽었|숨졌|목숨을\s*잃|세상을\s*떠났)/u;
const AGE_MENTION_PATTERN = /([가-힣]{2,4}?)(?:은|는|이|가)?\s+(?:(?:올해|당시|이제)\s+)?(\d{1,3})\s*(?:살|세)/gu;

interface MutableFrequency {
  id: string;
  name: string;
  kind: "location" | "faction" | "prop";
  count: number;
  episodes: Set<number>;
  basis: EvidenceBasis;
  evidence: AnalysisEvidence[];
}

interface MutableCharacter {
  id: string;
  name: string;
  aliases: Set<string>;
  mentionCount: number;
  dialogueLineCount: number;
  episodes: Set<number>;
  basis: EvidenceBasis;
  evidence: AnalysisEvidence[];
}

function recordFrequency(
  map: Map<string, MutableFrequency>,
  kind: "location" | "faction" | "prop",
  name: string,
  epNum: number,
  epTitle: string,
  quote: string,
  basis: EvidenceBasis,
): void {
  const clean = name.trim();
  if (clean.length < 2) return;
  const key = clean.toLowerCase();
  const existing = map.get(key);
  if (existing) {
    existing.count += 1;
    existing.episodes.add(epNum);
    if (basis === "measured") existing.basis = "measured";
    pushEvidence(existing.evidence, { episodeNumber: epNum, episodeTitle: epTitle, quote: clipQuote(quote), basis });
    return;
  }
  map.set(key, {
    id: stableSlug(kind, clean),
    name: clean,
    kind,
    count: 1,
    episodes: new Set([epNum]),
    basis,
    evidence: [{ episodeNumber: epNum, episodeTitle: epTitle, quote: clipQuote(quote), basis }],
  });
}

function toFrequencyList(map: Map<string, MutableFrequency>, minCount = 1): readonly NamedFrequencyEntry[] {
  return [...map.values()]
    .filter((entry) => entry.count >= minCount || entry.basis === "measured")
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"))
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      kind: entry.kind,
      count: entry.count,
      episodeNumbers: [...entry.episodes].sort((a, b) => a - b),
      basis: entry.basis,
      evidence: entry.evidence,
    }));
}

function extractForeshadows(parsedLines: readonly ParsedEpisodeLine[]): readonly ForeshadowCandidate[] {
  const result: ForeshadowCandidate[] = [];
  for (const keyword of FORESHADOW_OPEN_KEYWORDS) {
    const openHits: AnalysisEvidence[] = [];
    const payoffHits: AnalysisEvidence[] = [];
    const openEps = new Set<number>();
    const payoffEps = new Set<number>();
    for (const line of parsedLines) {
      if (line.kind === "blank" || !line.rawText.includes(keyword)) continue;
      const ev: AnalysisEvidence = { episodeNumber: line.episodeNumber, episodeTitle: line.episodeTitle, quote: clipQuote(line.rawText), basis: "inferred" };
      if (FORESHADOW_PAYOFF_KEYWORDS.some((cue) => line.rawText.includes(cue))) {
        payoffEps.add(line.episodeNumber);
        pushEvidence(payoffHits, ev);
      } else {
        openEps.add(line.episodeNumber);
        pushEvidence(openHits, ev);
      }
    }
    if (openEps.size === 0 && payoffEps.size === 0) continue;
    const openSorted = [...openEps].sort((a, b) => a - b);
    const payoffSorted = [...payoffEps].sort((a, b) => a - b);
    const status: ForeshadowCandidate["status"] = payoffSorted.length === 0
      ? "open"
      : (openSorted.length > 0 && payoffSorted[0]! < openSorted[0]! ? "check-needed" : "paid");
    result.push({
      id: stableSlug("foreshadow", keyword),
      keyword,
      status,
      openEpisodes: openSorted,
      payoffEpisodes: payoffSorted,
      basis: "inferred",
      evidence: [...openHits, ...payoffHits].slice(0, 3),
    });
  }
  return result.sort((a, b) => (a.status === "open" ? -1 : 1) - (b.status === "open" ? -1 : 1) || a.keyword.localeCompare(b.keyword, "ko"));
}

export function extractReverseWorldviewCore(
  episodes: readonly EpisodeSource[],
  options: { readonly projectTitle?: string; readonly seedProject?: StoryworldProject } = {},
): ReverseWorldviewCoreResult {
  const sortedEpisodes = [...episodes]
    .filter((ep) => ep.rawText.trim().length > 0 || Boolean(options.seedProject))
    .sort((a, b) => a.episodeNumber - b.episodeNumber);
  const projectTitle = options.projectTitle?.trim() || options.seedProject?.title || sortedEpisodes[0]?.title || "역분석 세계관";
  const warnings = sortedEpisodes.length === 0 ? ["분석할 회차 텍스트가 비어 있어요."] : [];

  const parsedLines: ParsedEpisodeLine[] = [];
  const hasExplicitCutMarkersByEpisode = new Map<number, boolean>();
  for (const episode of sortedEpisodes) {
    const { lines, hasExplicitCutMarkers } = extractEpisodeLines(episode);
    hasExplicitCutMarkersByEpisode.set(episode.episodeNumber, hasExplicitCutMarkers);
    parsedLines.push(...lines);
  }

  const charactersByKey = new Map<string, MutableCharacter>();
  const aliasToKey = new Map<string, string>();
  const registerCharacter = (name: string, id: string, aliases: readonly string[], basis: EvidenceBasis) => {
    const key = name.trim().toLowerCase();
    if (!key) return;
    if (!charactersByKey.has(key)) {
      charactersByKey.set(key, { id, name: name.trim(), aliases: new Set(aliases.filter((a) => a.trim())), mentionCount: 0, dialogueLineCount: 0, episodes: new Set(), basis, evidence: [] });
    }
    aliasToKey.set(key, key);
    for (const alias of aliases) if (alias.trim()) aliasToKey.set(alias.trim().toLowerCase(), key);
  };

  for (const seedChar of options.seedProject?.characters ?? []) registerCharacter(seedChar.name, seedChar.id, seedChar.aliases ?? [], "measured");
  for (const line of parsedLines) {
    if (line.kind !== "dialogue" || !line.speakerName) continue;
    const key = aliasToKey.get(line.speakerName.toLowerCase()) ?? line.speakerName.toLowerCase();
    if (!charactersByKey.has(key)) registerCharacter(line.speakerName, stableSlug("char", line.speakerName), [], "measured");
    const entry = charactersByKey.get(key)!;
    entry.dialogueLineCount += 1;
    entry.mentionCount += 1;
    entry.episodes.add(line.episodeNumber);
    entry.basis = "measured";
    pushEvidence(entry.evidence, { episodeNumber: line.episodeNumber, episodeTitle: line.episodeTitle, quote: clipQuote(line.rawText), basis: "measured" });
  }

  const proseCounts = new Map<string, number>();
  const prosePattern = /(?<![가-힣A-Za-z0-9])([가-힣]{2,3})(?:은|는|이|가|에게|께)(?=\s|$|[.,!?])/gu;
  for (const line of parsedLines) {
    if (line.kind === "blank" || line.kind === "header") continue;
    prosePattern.lastIndex = 0;
    for (const match of line.text.matchAll(prosePattern)) {
      const token = match[1] ?? "";
      if (!CHARACTER_STOPWORDS.has(token) && !aliasToKey.has(token.toLowerCase())) {
        proseCounts.set(token, (proseCounts.get(token) ?? 0) + 1);
      }
    }
  }
  for (const [token, count] of proseCounts.entries()) {
    if (count >= 2 && !charactersByKey.has(token.toLowerCase())) registerCharacter(token, stableSlug("char", token), [], "inferred");
  }

  const locationsMap = new Map<string, MutableFrequency>();
  const factionsMap = new Map<string, MutableFrequency>();
  const propsMap = new Map<string, MutableFrequency>();
  const edgeMap = new Map<string, { fromId: string; toId: string; fromName: string; toName: string; count: number; episodes: Set<number>; evidence: AnalysisEvidence[] }>();
  const timeline: TimelineMilestone[] = [];
  const ageRecords = new Map<string, { age: number; ep: number; title: string; quote: string; isFlashback: boolean }[]>();
  const deathRecords = new Map<string, { ep: number; lineIndex: number; title: string; quote: string }>();
  const conflicts: ContinuityConflictCandidate[] = [];

  for (const episode of sortedEpisodes) {
    const epLines = parsedLines.filter((line) => line.episodeNumber === episode.episodeNumber && line.kind !== "blank");
    const epCharacters = new Set<string>();
    const epLocations = new Set<string>();
    const epTimeCues = collectTimeCues(episode.rawText);
    const lineCharacters: string[][] = [];

    for (const line of epLines) {
      const presentKeys = new Set<string>();
      for (const [alias, canonicalKey] of aliasToKey.entries()) {
        const entry = charactersByKey.get(canonicalKey);
        if (!entry) continue;
        if (line.speakerName?.toLowerCase() === alias) { presentKeys.add(canonicalKey); continue; }
        if (alias.length >= 2 && line.rawText.toLowerCase().includes(alias)) {
          presentKeys.add(canonicalKey);
          entry.mentionCount += 1;
          entry.episodes.add(episode.episodeNumber);
          pushEvidence(entry.evidence, { episodeNumber: episode.episodeNumber, episodeTitle: episode.title, quote: clipQuote(line.rawText), basis: entry.basis });
        }
      }
      for (const key of presentKeys) { const c = charactersByKey.get(key); if (c) epCharacters.add(c.name); }
      lineCharacters.push([...presentKeys]);

      if (line.locationHint) {
        const cleanLoc = line.locationHint.replace(/^(?:CUT|S#|장면)\s*\d+\s*/iu, "").trim();
        if (cleanLoc.length >= 2 && cleanLoc.length <= 24) {
          recordFrequency(locationsMap, "location", cleanLoc, episode.episodeNumber, episode.title, line.rawText, "measured");
          epLocations.add(cleanLoc);
        }
      }
      LOCATION_SUFFIX_PATTERN.lastIndex = 0;
      for (const m of line.rawText.matchAll(LOCATION_SUFFIX_PATTERN)) {
        const loc = (m[1] ?? "").trim();
        if (loc.length >= 2) { recordFrequency(locationsMap, "location", loc, episode.episodeNumber, episode.title, line.rawText, "inferred"); epLocations.add(loc); }
      }
      FACTION_PATTERN.lastIndex = 0;
      for (const m of line.rawText.matchAll(FACTION_PATTERN)) {
        const faction = (m[1] ?? "").trim();
        if (faction && !FACTION_STOPWORDS.has(faction)) recordFrequency(factionsMap, "faction", faction, episode.episodeNumber, episode.title, line.rawText, "inferred");
      }
      for (const propHint of line.propHints) recordFrequency(propsMap, "prop", propHint, episode.episodeNumber, episode.title, line.rawText, "measured");
      for (const propWord of PROP_LEXICON) if (line.rawText.includes(propWord)) recordFrequency(propsMap, "prop", propWord, episode.episodeNumber, episode.title, line.rawText, "inferred");

      AGE_MENTION_PATTERN.lastIndex = 0;
      for (const m of line.rawText.matchAll(AGE_MENTION_PATTERN)) {
        const age = Number.parseInt(m[2] ?? "0", 10);
        const key = aliasToKey.get((m[1] ?? "").toLowerCase());
        if (key && age > 0 && age < 200) {
          const list = ageRecords.get(key) ?? [];
          list.push({ age, ep: episode.episodeNumber, title: episode.title, quote: clipQuote(line.rawText), isFlashback: line.isFlashback });
          ageRecords.set(key, list);
        }
      }
      if (DEATH_STATUS_PATTERN.test(line.rawText) && !line.isFlashback) {
        const targeted = [...presentKeys].filter((key) => {
          const entry = charactersByKey.get(key);
          return entry ? new RegExp(`${entry.name}(?:은|는|이|가|도)?\\s*(?:결국|이미|결말에)?\\s*(?:사망했|죽었|숨졌|목숨을\\s*잃|세상을\\s*떠났)`, "u").test(line.rawText) : false;
        });
        for (const key of targeted.length > 0 ? targeted : (presentKeys.size === 1 ? [...presentKeys] : [])) {
          if (!deathRecords.has(key)) deathRecords.set(key, { ep: episode.episodeNumber, lineIndex: line.lineIndex, title: episode.title, quote: clipQuote(line.rawText) });
        }
      }
      if (line.kind === "dialogue" && line.speakerName && !line.isFlashback) {
        const speakerKey = aliasToKey.get(line.speakerName.toLowerCase());
        const death = speakerKey ? deathRecords.get(speakerKey) : undefined;
        const afterDeath = death && (
          episode.episodeNumber > death.ep
          || (episode.episodeNumber === death.ep && line.lineIndex > death.lineIndex)
        );
        if (speakerKey && death && afterDeath) {
          const conflictId = `conflict-status-${speakerKey}-${episode.episodeNumber}`;
          if (!conflicts.some((item) => item.id === conflictId)) {
            conflicts.push({
              id: conflictId,
              kind: "status-reversal",
              summary: `${charactersByKey.get(speakerKey)?.name ?? line.speakerName}의 사망 언급(${death.ep}화) 이후 회상 표시 없이 대사(${episode.episodeNumber}화)가 이어져요.`,
              episodeNumbers: [death.ep, episode.episodeNumber],
              basis: "inferred",
              evidence: [
                { episodeNumber: death.ep, episodeTitle: death.title, quote: death.quote, basis: "inferred" },
                { episodeNumber: episode.episodeNumber, episodeTitle: episode.title, quote: clipQuote(line.rawText), basis: "inferred" },
              ],
            });
          }
        }
      }
    }

    for (let i = 0; i < epLines.length; i += 1) {
      const windowChars = new Set<string>(lineCharacters[i] ?? []);
      for (let j = i + 1; j < Math.min(epLines.length, i + CO_OCCURRENCE_LINE_WINDOW); j += 1) {
        if (epLines[j]!.cutNumber !== epLines[i]!.cutNumber && j - i > 2) continue;
        for (const key of lineCharacters[j] ?? []) windowChars.add(key);
      }
      const list = [...windowChars].sort();
      for (let a = 0; a < list.length; a += 1) {
        for (let b = a + 1; b < list.length; b += 1) {
          const first = charactersByKey.get(list[a]!);
          const second = charactersByKey.get(list[b]!);
          if (!first || !second) continue;
          const pairKey = `${first.id}::${second.id}`;
          const ev: AnalysisEvidence = { episodeNumber: episode.episodeNumber, episodeTitle: episode.title, quote: clipQuote(epLines[i]!.rawText), basis: "measured" };
          const existing = edgeMap.get(pairKey);
          if (existing) { existing.count += 1; existing.episodes.add(episode.episodeNumber); pushEvidence(existing.evidence, ev); }
          else edgeMap.set(pairKey, { fromId: first.id, toId: second.id, fromName: first.name, toName: second.name, count: 1, episodes: new Set([episode.episodeNumber]), evidence: [ev] });
        }
      }
    }

    timeline.push({
      episodeNumber: episode.episodeNumber,
      episodeTitle: episode.title,
      timeCues: epTimeCues,
      characterNames: [...epCharacters],
      locationNames: [...epLocations].slice(0, 6),
      basis: epTimeCues.length > 0 ? "measured" : "inferred",
      evidence: epTimeCues.length > 0 ? [{ episodeNumber: episode.episodeNumber, episodeTitle: episode.title, quote: epTimeCues.join(" · "), basis: "measured" }] : [],
    });
  }

  for (const [key, records] of ageRecords.entries()) {
    const forward = records.filter((r) => !r.isFlashback);
    if (forward.length < 2) continue;
    const minAge = Math.min(...forward.map((r) => r.age));
    const maxAge = Math.max(...forward.map((r) => r.age));
    const mismatch = new Set(forward.map((r) => `${r.ep}:${r.age}`)).size > new Set(forward.map((r) => r.ep)).size
      || forward.some((r, idx) => idx > 0 && r.ep > forward[idx - 1]!.ep && r.age < forward[idx - 1]!.age);
    if (mismatch) {
      conflicts.push({
        id: `conflict-age-${key}`,
        kind: "age-or-time",
        summary: `${charactersByKey.get(key)?.name ?? key}의 나이 표기가 ${minAge}세~${maxAge}세로 흔들려요. 회상 여부를 확인해 주세요.`,
        episodeNumbers: [...new Set(forward.map((r) => r.ep))].sort((a, b) => a - b),
        basis: "inferred",
        evidence: forward.slice(0, 2).map((r) => ({ episodeNumber: r.ep, episodeTitle: r.title, quote: r.quote, basis: "inferred" })),
      });
    }
  }

  const characters: ExtractedCharacter[] = [...charactersByKey.values()]
    .filter((entry) => entry.mentionCount > 0 || entry.dialogueLineCount > 0 || options.seedProject?.characters.some((c) => c.id === entry.id))
    .sort((a, b) => b.dialogueLineCount - a.dialogueLineCount || b.mentionCount - a.mentionCount || a.name.localeCompare(b.name, "ko"))
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      aliases: [...entry.aliases],
      mentionCount: entry.mentionCount,
      dialogueLineCount: entry.dialogueLineCount,
      episodeNumbers: [...entry.episodes].sort((a, b) => a - b),
      basis: entry.basis,
      evidence: entry.evidence,
    }));

  const relations: CharacterRelationEdge[] = [...edgeMap.values()]
    .sort((a, b) => b.count - a.count || a.fromName.localeCompare(b.fromName, "ko"))
    .slice(0, 40)
    .map((edge) => ({
      fromCharacterId: edge.fromId,
      toCharacterId: edge.toId,
      fromName: edge.fromName,
      toName: edge.toName,
      coOccurrenceCount: edge.count,
      episodeNumbers: [...edge.episodes].sort((a, b) => a - b),
      basis: "measured",
      evidence: edge.evidence,
    }));

  return {
    projectTitle,
    episodeCount: sortedEpisodes.length,
    totalChars: sortedEpisodes.reduce((sum, ep) => sum + ep.rawText.length, 0),
    parsedLines,
    hasExplicitCutMarkersByEpisode,
    characters,
    relations,
    locations: toFrequencyList(locationsMap, 1),
    factions: toFrequencyList(factionsMap, 1),
    props: toFrequencyList(propsMap, 2),
    timeline,
    foreshadows: extractForeshadows(parsedLines),
    conflicts,
    warnings,
  };
}
