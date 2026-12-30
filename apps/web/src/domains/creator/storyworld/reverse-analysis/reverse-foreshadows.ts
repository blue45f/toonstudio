import { panelMarker, sceneMarker } from "../../planning/episode-reference/script-markers";
import { isStoryParticle } from "../../planning/story-subplots";
import type { ForeshadowCandidate, ForeshadowEvidence, ParsedEpisodeLine } from "./reverse-analysis-types";
import { clipQuote, stableSlug } from "./reverse-episode-parser";

const keywords = new Set([
  "비밀", "숨긴", "숨겨", "정체", "복선", "약속", "예언", "징조", "의문의", "수상한",
  "사라진", "잃어버린", "단서", "봉인", "열쇠", "표식", "기억나지", "편지", "반지", "일기",
]);

// ‘정체는’, ‘진실’ 같은 명사만으로는 회수 여부를 알 수 없다.
const resolution = /(?:밝혀졌|밝혀진|밝혀냈|밝혔|드러났|드러난|회수했|회수됐|회수되었|해결했|해결됐|해결되었|풀렸|알게\s*됐|기억해\s*냈|열렸|돌려받았)/u;
const uncertain = /[?？]|(?:^|\s)(?:안|못)\s+|(?:아직|어쩌면|설마|만약|소문|추측|듯하|지도\s*몰|지\s*않|지\s*못|아니|않았|다면|을까|을지|겠지|는지|나\s*봐|것\s*같)/u;
const note = /\[소품\s*[:：][^\]]+\]/gu;
const nounEnding = /^(?:이?(?:다|야|니까|라면|라니|잖아|지|죠|에요|라고|래)|예요|이었(?:어|다)|였(?:어|다)|이다가|일(?:까|지|지도)|인(?:데|가|지)?)(?:요)?$/u;

function specificPayoff(term: string, sentence: string) {
  if (term === "약속") return /(?:지켰|지켜졌|이행했)/u.test(sentence);
  if (term === "예언") return /(?:이루어졌|이뤄졌|실현됐|맞아떨어졌)/u.test(sentence);
  return false;
}

function keywordOf(word: string) {
  if (keywords.has(word)) return word;
  if (word === "일기장" || (word.startsWith("일기장") && isStoryParticle(word.slice(3)))) return "일기";
  for (const keyword of keywords) {
    if (!word.startsWith(keyword)) continue;
    const suffix = word.slice(keyword.length);
    if (isStoryParticle(suffix) || nounEnding.test(suffix)) return keyword;
    if (keyword === "봉인" && /^(?:된|한|했다|했다가|되어|된다)$/u.test(suffix)) return keyword;
    if (keyword === "숨겨" && /^(?:진|져|둔|뒀다)$/u.test(suffix)) return keyword;
  }
}

interface Hit {
  readonly order: number;
  readonly evidence: ForeshadowEvidence;
}

interface Trail {
  readonly first: Hit;
  readonly setupEpisodes: Set<number>;
  readonly payoffEpisodes: Set<number>;
  setup?: Hit;
  payoff?: Hit;
}

function summarize(keyword: string, trail: Trail): ForeshadowCandidate {
  const { first, setup, payoff } = trail;
  // 첫 언급과 가장 최근의 단서·회수 근거를 남긴다. 같은 화, 같은 컷 안에서도 대사 순서를 지킨다.
  const selected = new Set([first]);
  if (setup) selected.add(setup);
  if (payoff) selected.add(payoff);
  const evidence = [...selected].sort((a, b) => a.order - b.order).map(hit => hit.evidence);
  const status = !payoff ? "open"
    : first.evidence.phase === "payoff" || !setup || setup.order > payoff.order ? "check-needed" : "paid";
  return {
    id: stableSlug("foreshadow", keyword),
    keyword, status, evidence, basis: "inferred",
    openEpisodes: [...trail.setupEpisodes],
    payoffEpisodes: [...trail.payoffEpisodes],
  };
}

function excerpt(sentence: string, keyword: string) {
  const index = sentence.indexOf(keyword);
  if (index < 100) return clipQuote(sentence);
  return clipQuote("…" + sentence.slice(index - 48));
}

// 회차 순으로 파싱한 줄을 한 번만 훑는다. 다른 문장, 등장인물 이름과 소품 목록은 근거에 섞지 않는다.
export function extractForeshadows(lines: readonly ParsedEpisodeLine[]): readonly ForeshadowCandidate[] {
  const trails = new Map<string, Trail>();
  let episode: number | undefined;
  let cutNumber: number | undefined;
  let order = 0;
  for (const line of lines) {
    const raw = line.rawText.trim();
    if (episode !== line.episodeNumber || sceneMarker.test(raw)) cutNumber = undefined;
    episode = line.episodeNumber;
    const panel = panelMarker.exec(raw);
    if (panel) cutNumber = line.cutNumber > 0 ? line.cutNumber : undefined;
    // 컷 번호에 직접 붙은 지문은 헤더로 분류되더라도 읽는다. 명시적인 장소/장면 헤더는 제외한다.
    const panelDescription = panel?.[3]?.trim();
    const hasPanelDescription = !!panelDescription && !/^(?:장소|배경|INT\.|EXT\.)\s*[:：]?\s*/iu.test(panelDescription);
    if (line.kind === "blank" || line.kind === "silence" || (line.kind === "header" && !hasPanelDescription)) continue;
    const content = line.text.normalize("NFC").replace(note, " ");
    for (const part of content.match(/[^.!?。！？…\r\n]+[.!?。！？…]*/gu) ?? []) {
      const sentence = part.trim();
      const terms = new Set<string>();
      for (const word of sentence.match(/[\p{L}\p{M}\p{N}_]+/gu) ?? []) {
        const term = keywordOf(word);
        if (term) terms.add(term);
      }
      if (!terms.size) continue;
      const guessed = uncertain.test(sentence);
      const resolved = resolution.test(sentence);
      for (const term of terms) {
        const paid = !guessed && (resolved || specificPayoff(term, sentence));
        const hit: Hit = { order: order++, evidence: {
          episodeNumber: episode, episodeTitle: line.episodeTitle,
          ...(cutNumber === undefined ? {} : { cutNumber }),
          quote: excerpt(sentence, term), phase: paid ? "payoff" : "setup", basis: "inferred",
        } };
        const trail: Trail = trails.get(term) ?? { first: hit, setupEpisodes: new Set(), payoffEpisodes: new Set() };
        if (paid) {
          trail.payoff = hit;
          trail.payoffEpisodes.add(episode);
        } else {
          trail.setup = hit;
          trail.setupEpisodes.add(episode);
        }
        trails.set(term, trail);
      }
    }
  }
  const results = [...trails].map(([keyword, trail]) => summarize(keyword, trail));
  return results.sort((a, b) => Number(b.status === "open") - Number(a.status === "open") || a.keyword.localeCompare(b.keyword, "ko"));
}

export function foreshadowPosition(hit: ForeshadowEvidence) {
  const number = hit.cutNumber;
  const panel = number !== undefined && Number.isSafeInteger(number) && number > 0 ? ` ${number}컷` : "";
  const role = hit.phase === "setup" ? "단서" : hit.phase === "payoff" ? "회수 후보" : "근거";
  return `${hit.episodeNumber}화${panel} · ${role}`;
}
