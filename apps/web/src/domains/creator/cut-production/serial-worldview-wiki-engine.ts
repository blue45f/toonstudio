import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";

export interface WikiCharacterEntry {
  readonly id: string; readonly nameKo: string; readonly appearanceCount: number;
  readonly speechStyleKo: "존댓말" | "반말" | "혼용"; readonly dominantToneKo: string;
  readonly traitTags: readonly string[]; readonly sampleQuote: string;
}
export interface WikiWorldbuildingRule {
  readonly category: "시대" | "장소" | "소품" | "복선"; readonly labelKo: string;
  readonly evidenceCount: number; readonly noteKo: string;
}
export interface ShortformCropPlan {
  readonly frameId: string; readonly aspect: "9:16";
  readonly cropX: number; readonly cropY: number; readonly cropW: number; readonly cropH: number;
  readonly reasonKo: string;
}
export interface InteractiveBranchSeed {
  readonly afterFrameId: string; readonly promptKo: string; readonly optionA: string; readonly optionB: string;
}
export interface SerialWorldviewWikiReport {
  readonly titleKo: string; readonly inferredEraKo: string; readonly frameCount: number;
  readonly characters: readonly WikiCharacterEntry[]; readonly worldRules: readonly WikiWorldbuildingRule[];
  readonly readerRetentionTipsKo: readonly string[]; readonly soundtrackCueKo: string;
  readonly shortformCrops: readonly ShortformCropPlan[]; readonly interactiveBranches: readonly InteractiveBranchSeed[];
  readonly summaryKo: string; readonly markdown: string;
}

interface FrameBucket { readonly frame: FrameEl; readonly bubbles: BubbleEl[]; readonly texts: TextEl[] }
interface SpeakerAccumulator {
  readonly id: string; readonly nameKo: string; appearanceCount: number; politeCount: number; casualCount: number;
  exclamationCount: number; questionCount: number; thoughtCount: number; shoutCount: number;
  quotes: string[]; toneScores: Map<string, number>;
}

const SCRIPT_LINE_RE = /^\s*(?!https?\b)(?!\d+$)([^:\n：]{1,20}?)\s*[:：]\s+(.+?)\s*$/u;
const META_SPEAKER_LABELS = new Set(["배경", "장소", "시간", "효과음", "SFX", "내레이션", "나레이션", "지문", "참고", "제목", "화수", "컷", "장면"]);
const NON_CHARACTER_VARIANTS = new Set<BubbleEl["variant"]>(["box", "comic-narrative", "system"]);
const EMPHASIS_VARIANTS = new Set<BubbleEl["variant"]>(["shout", "angry"]);
const POLITE_ENDING_RE = /(습니다|십니까|습니까|입니까|ㅂ니다|세요|시오|어요|아요|해요|예요|이에요|군요|네요|까요|나요|죠|요|옵니다|나이다)$/u;
const BIEUP_POLITE_RE = /([가-힣])(?:니다|니까)$/u;
const CASUAL_ENDING_RE = /(거야|이야|잖아|거든|다니까|겠어|할래|하자|해라|냐|니|야|어|아|해|지|래)$/u;
const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu;
const BRANCH_CUE_RE = /(어떻게|선택|갈림길|말할까|숨길까|믿을까|따를까|도망칠까|맞설까|돌아갈까|결심|증거|비밀|위험|누구|정말|\?|…|\.\.\.)/u;
const CLIFFHANGER_RE = /(\?|!|…|\.\.\.)$/u;

const ERA_PATTERNS: readonly { readonly era: string; readonly note: string; readonly re: RegExp }[] = [
  { era: "조선·사극", note: "궁중·신분 어휘가 확인되어 한복·한옥 소품 톤 유지가 유리합니다.", re: /(전하|마마|나리|대감|한양|궐|주막|서찰|갓|한복|도포|양반|포졸|사또|조선)/gu },
  { era: "판타지·이세계", note: "마법·길드 계열 용어가 확인되어 문장·건축 양식을 일관되게 묶습니다.", re: /(마법|마나|기사단|영주|왕국|드래곤|길드|포션|던전|마왕|성녀|마탑|정령|엘프|황궁)/gu },
  { era: "근미래·사이버", note: "기술·미래 장비 단서가 확인되어 광원 색온도와 단말 디자인을 통일합니다.", re: /(네오|홀로그램|사이보그|안드로이드|드론|인공지능|궤도|우주선|해킹|디스토피아|센서|20\d{2}년)/gu },
  { era: "현대·도시", note: "일상 기기·도시 공간 어휘가 확인되어 현대 배경 기준을 적용합니다.", re: /(스마트폰|휴대폰|지하철|편의점|카페|회사|팀장|학교|교실|옥상|아파트|버스|택시|컴퓨터|노트북|CCTV|SNS|메신저)/gu },
  { era: "근현대·레트로", note: "아날로그 통신·생활 어휘가 확인되어 채도와 간판 서체를 맞춥니다.", re: /(전차|다방|타자기|라디오|공중전화|여관|국민학교|기차역|필름|카세트)/gu },
];

const LOCATION_KEYWORDS = ["학교", "교실", "옥상", "복도", "카페", "편의점", "지하철", "골목", "아파트", "사무실", "회사", "병원", "경찰서", "항구", "부두", "주막", "궁궐", "왕궁", "던전", "마탑", "연구실", "창고", "기차역", "공원", "도서관", "거실", "식당", "시장", "극장", "성곽", "성당", "신전", "길드홀"] as const;
const PROP_KEYWORDS = ["목걸이", "반지", "안경", "우산", "흉터", "단검", "열쇠", "시계", "편지", "서찰", "일기장", "사진", "휴대폰", "스마트폰", "노트북", "카드", "부적", "거울", "유리병", "약병", "포션", "봉투", "지갑", "모자", "장갑", "라이터", "카메라"] as const;
const FORESHADOW_KEYWORDS = ["떡밥", "비밀", "약속", "단서", "증거", "실종", "거짓말", "정체", "봉인", "저주", "예언", "유언", "그날 밤", "숨긴", "수상", "흔적", "사라진"] as const;
const SINGLE_CHAR_PROP_KEYWORDS = ["검", "총"] as const;

const TONE_MATCHERS: readonly { readonly tone: string; readonly tag: string; readonly re: RegExp }[] = [
  { tone: "격양·분노", tag: "추진력", re: /(분노|화나|꺼져|죽여|젠장|당장|닥쳐|용서|복수|부숴)/u },
  { tone: "긴장·경계", tag: "경계심", re: /(조심|위험|누구|들렸|발소리|그림자|숨어|도망|들키|경고|잠깐)/u },
  { tone: "차분·냉정", tag: "분석형", re: /(알겠습니다|계획|확인|기록|증거|분석|냉정|사실|결론|침착)/u },
  { tone: "다정·배려", tag: "배려형", re: /(괜찮|걱정|고마|미안|도와|함께|웃|좋아|기다|따뜻|힘내)/u },
  { tone: "의문·탐색", tag: "탐색형", re: /(왜|뭐|어디|누가|정말|설마|혹시|대체|무슨|\?)/u },
  { tone: "고독·성찰", tag: "내면형", re: /(혼자|기억|그때|후회|잊지|오래전|그리워|꿈)/u },
];
const TONE_TAG_MAP = new Map<string, string>(TONE_MATCHERS.map((item) => [item.tone, item.tag]));

const SOUNDTRACK_PROFILES: readonly { readonly cue: string; readonly re: RegExp }[] = [
  { cue: "긴박한 타악·현악 스태카토 · 132~148 BPM (추격·충돌 구간)", re: /(달려|공격|부숴|도망|폭발|비명|추격|단검|격돌)/u },
  { cue: "저음 드론·미니멀 피아노 · 72~88 BPM (미스터리·긴장 구간)", re: /(비밀|단서|그림자|발소리|실종|수상|정체|흔적|봉인)/u },
  { cue: "잔잔한 피아노·솔로 첼로 · 62~76 BPM (회상·감정선 구간)", re: /(회상|기억|눈물|미안|고마|오래전|그리워|약속|후회|혼자)/u },
  { cue: "어쿠스틱 기타·따뜻한 신스 패드 · 88~104 BPM (일상·설렘 구간)", re: /(좋아|두근|설레|웃|함께|따뜻|기다|햇살|카페)/u },
  { cue: "오케스트라 브라스·합창 패드 · 96~116 BPM (세계관 전개 구간)", re: /(마법|왕국|던전|기사단|예언|신전|황궁)/u },
];
const DEFAULT_SOUNDTRACK = "담백한 로파이 건반·퍼커션 · 84~96 BPM (일상·대화 전개 구간)";

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const isCenterInsideFrame = (cx: number, cy: number, frame: FrameEl): boolean =>
  cx >= frame.x && cx <= frame.x + frame.width && cy >= frame.y && cy <= frame.y + frame.height;

function hashKey(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) hash = Math.imul(hash ^ input.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}

function buildCharacterId(nameKo: string, fixedId?: string): string {
  if (fixedId) return fixedId;
  const cleaned = nameKo.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
  return cleaned ? `char-${cleaned}-${hashKey(nameKo).slice(0, 4)}` : `char-${hashKey(nameKo)}`;
}

function computeBgLuma(frame: FrameEl): number | null {
  const raw = (frame.bgColor ?? frame.bg ?? "").trim();
  if (!HEX_COLOR_RE.test(raw)) return null;
  const full = raw.length === 4 ? raw.slice(1).split("").map((ch) => `${ch}${ch}`).join("") : raw.slice(1);
  const [r, g, b] = [0, 2, 4].map((idx) => Number.parseInt(full.slice(idx, idx + 2), 16));
  return r === undefined || g === undefined || b === undefined ? null : (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
const BLOCKED_LEXICAL_COLLISIONS = new Set(["카페인"]);
const BASE_VOWEL_CASE_PARTICLES = ["에서", "에게서", "한테서", "에게", "한테", "까지", "부터", "마다", "보다", "에"] as const;
const BASE_CONSONANT_CASE_PARTICLES = ["처럼"] as const;
const VOWEL_CASE_DELIMITERS = ["만은", "만도", "부터", "까지", "조차", "마저", "밖에", "라도", "만", "도", "는"] as const;
const CONSONANT_CASE_DELIMITERS = ["만은", "만도", "부터", "까지", "조차", "마저", "밖에", "라도", "만", "도", "은"] as const;
const MAN_STACKED_SUFFIXES = [
  "으로는", "으로도", "에서도", "에서만", "에는", "에도", "으로", "에서", "은", "도", "에", "의", "이", "을",
] as const;

const expandStacked = (bases: readonly string[], delimiters: readonly string[]): string[] =>
  bases.flatMap((base) => [base, ...delimiters.map((delim) => `${base}${delim}`)]);

const STACKED_EURO_SUFFIXES = expandStacked(["으로"], VOWEL_CASE_DELIMITERS);
const STACKED_RO_SUFFIXES = expandStacked(["로"], VOWEL_CASE_DELIMITERS);
const STACKED_NEUTRAL_SUFFIXES = [
  ...expandStacked(BASE_VOWEL_CASE_PARTICLES, VOWEL_CASE_DELIMITERS),
  ...expandStacked(BASE_CONSONANT_CASE_PARTICLES, CONSONANT_CASE_DELIMITERS),
  "만",
  ...MAN_STACKED_SUFFIXES.map((tail) => `만${tail}`),
] as const;

const BATCHIM_ONLY_SUFFIXES = [
  "으로서", "으로써", ...STACKED_EURO_SUFFIXES, "이었는데", "이었다", "이었어", "이었어요", "이었습니다", "이었습", "이었지",
  "이라면", "이라고", "이라서", "이라도", "이라며", "이라니", "이라는", "이지만", "이었던", "이면서", "이에요", "이든지", "이나마",
  "입니다", "입니까", "이거나", "으론", "이랑", "이야", "이다", "이었", "이던", "이란", "이라", "이고", "이며", "인데", "이면",
  "인지", "인가", "이냐", "이든", "이나", "이", "은", "을", "과", "인",
] as const;
const RIEUL_RO_SUFFIXES = ["로서", "로써", ...STACKED_RO_SUFFIXES, "론"] as const;
const VOWEL_ONLY_SUFFIXES = [
  ...RIEUL_RO_SUFFIXES,
  // 모음 뒤에서도 서술격 조사 이다의 완전한 형태(학교입니다, 카페이다)를 쓸 수 있다.
  "입니다", "입니까", "이다", "이었다", "이었어", "이었어요", "이었습니다", "이었는데", "이었지",
  "이었던", "이지만", "이라는", "이라면", "이라고", "이라서", "이라도", "이라며", "이라니", "이면서", "이에요", "이든지", "이나마", "이거나",
  "인데", "이면", "인가", "인지", "이냐", "이든", "이나", "이던", "이고", "이며", "인",
  "였는데", "였다", "였어", "였어요", "였습니다", "였지", "였던", "지만", "라는", "라면", "라고", "라서", "라도", "라며", "라니", "면서", "예요", "거나",
  "랑", "야", "여", "다", "요", "죠", "네", "지", "고", "며", "였", "나", "가", "는", "를", "와",
] as const;
const NEUTRAL_SUFFIXES = [
  ...STACKED_NEUTRAL_SUFFIXES,
  "조차", "마저", "밖에", "에선", "에겐", "하고", "같이", "되는", "되어", "의", "엔", "께", "도", "뿐", "된", "될",
] as const;
const BATCHIM_NON_RIEUL_NO_EURO = BATCHIM_ONLY_SUFFIXES.filter((s) => !s.startsWith("으"));
const sortByDescLength = (values: readonly string[]): string[] => [...new Set(values)].sort((a, b) => b.length - a.length);
const PLURAL_SUFFIX_ALT = sortByDescLength([...BATCHIM_NON_RIEUL_NO_EURO, ...RIEUL_RO_SUFFIXES, ...NEUTRAL_SUFFIXES]).join("|");
const BATCHIM_DIRECT_ALT = sortByDescLength([...BATCHIM_ONLY_SUFFIXES, ...NEUTRAL_SUFFIXES]).join("|");
const RIEUL_DIRECT_ALT = sortByDescLength([...BATCHIM_NON_RIEUL_NO_EURO, ...RIEUL_RO_SUFFIXES, ...NEUTRAL_SUFFIXES]).join("|");
const VOWEL_DIRECT_ALT = sortByDescLength([...VOWEL_ONLY_SUFFIXES, ...NEUTRAL_SUFFIXES]).join("|");
const ANY_DIRECT_ALT = sortByDescLength([...BATCHIM_ONLY_SUFFIXES, ...VOWEL_ONLY_SUFFIXES, ...NEUTRAL_SUFFIXES]).join("|");
const TOKEN_REGEX_CACHE = new Map<string, RegExp>();

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function getHangulBatchimIndex(token: string): number | null {
  const lastChar = token.at(-1);
  if (!lastChar) return null;
  const code = lastChar.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return null;
  return (code - 0xac00) % 28;
}

function getTokenBoundaryRegex(token: string): RegExp {
  const cached = TOKEN_REGEX_CACHE.get(token);
  if (cached) return cached;
  const jong = getHangulBatchimIndex(token);
  const directAlt = jong === null ? ANY_DIRECT_ALT : jong === 0 ? VOWEL_DIRECT_ALT : jong === 8 ? RIEUL_DIRECT_ALT : BATCHIM_DIRECT_ALT;
  const suffixGroup = `(?:들(?:${PLURAL_SUFFIX_ALT})?|(?:${directAlt}))?`;
  const compiled = new RegExp(`(?<![가-힣A-Za-z0-9])${escapeRegExp(token)}(?=(${suffixGroup})(?![가-힣A-Za-z0-9]))`, "gu");
  TOKEN_REGEX_CACHE.set(token, compiled);
  return compiled;
}

function countOccurrences(corpus: string, token: string): number {
  if (!token) return 0;
  const re = getTokenBoundaryRegex(token);
  re.lastIndex = 0;
  let count = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(corpus)) !== null) {
    if (BLOCKED_LEXICAL_COLLISIONS.has(`${token}${match[1] ?? ""}`)) continue;
    count += 1;
  }
  return count;
}

function isPoliteClause(clause: string): boolean {
  if (POLITE_ENDING_RE.test(clause)) return true;
  const stem = BIEUP_POLITE_RE.exec(clause)?.[1];
  return stem !== undefined && (stem.charCodeAt(0) - 0xac00) % 28 === 17;
}

function tallySpeechLevels(text: string): { polite: number; casual: number } {
  const strippedRaw = text.replace(/["“][^"”]*["”]/gu, " ").trim();
  const stripped = strippedRaw || text.trim().replace(/^["“]|["”]$/gu, "").trim();
  let polite = 0;
  let casual = 0;
  for (const rawClause of stripped.split(/[.!?\n…]+/u)) {
    const clause = rawClause.replace(/[~'"”’)\]]+$/gu, "").trim();
    if (clause.length < 2) continue;
    if (isPoliteClause(clause)) polite += 1;
    else if (CASUAL_ENDING_RE.test(clause)) casual += 1;
  }
  return { polite, casual };
}

function recordUtterance(
  map: Map<string, SpeakerAccumulator>,
  nameKo: string,
  quote: string,
  options: { fixedId?: string; isThought?: boolean; isEmphasis?: boolean } = {},
): void {
  const cleaned = quote.replace(/\s+/gu, " ").trim();
  if (!cleaned) return;
  const id = buildCharacterId(nameKo, options.fixedId);
  let entry = map.get(id);
  if (!entry) {
    entry = { id, nameKo, appearanceCount: 0, politeCount: 0, casualCount: 0, exclamationCount: 0, questionCount: 0, thoughtCount: 0, shoutCount: 0, quotes: [], toneScores: new Map() };
    map.set(id, entry);
  }
  entry.appearanceCount += 1;
  entry.quotes.push(cleaned);
  if (options.isThought) { entry.thoughtCount += 1; entry.toneScores.set("고독·성찰", (entry.toneScores.get("고독·성찰") ?? 0) + 1); }
  if (options.isEmphasis) { entry.shoutCount += 1; entry.toneScores.set("격양·분노", (entry.toneScores.get("격양·분노") ?? 0) + 1); }
  if (cleaned.includes("!")) entry.exclamationCount += 1;
  if (cleaned.includes("?")) entry.questionCount += 1;
  const tally = tallySpeechLevels(cleaned);
  entry.politeCount += tally.polite;
  entry.casualCount += tally.casual;
  for (const matcher of TONE_MATCHERS) {
    if (matcher.re.test(cleaned)) entry.toneScores.set(matcher.tone, (entry.toneScores.get(matcher.tone) ?? 0) + 1);
  }
}

function resolveFallbackSpeaker(bubble: BubbleEl): { nameKo: string; fixedId: string } {
  const side = bubble.tail === "left" || bubble.tail === "right"
    ? bubble.tail
    : bubble.tailDirection === "left" || bubble.tailDirection === "right" ? bubble.tailDirection : null;
  if (side === "left") return { nameKo: "화자 A (좌측)", fixedId: "speaker-left" };
  if (side === "right") return { nameKo: "화자 B (우측)", fixedId: "speaker-right" };
  return { nameKo: "화자 C (중앙)", fixedId: "speaker-center" };
}

function buildCharacterEntries(map: Map<string, SpeakerAccumulator>): WikiCharacterEntry[] {
  return [...map.values()].map((acc): WikiCharacterEntry => {
    const speechStyleKo: WikiCharacterEntry["speechStyleKo"] =
      acc.politeCount > 0 && acc.casualCount > 0 ? "혼용" : acc.politeCount > 0 ? "존댓말" : acc.casualCount > 0 ? "반말" : "혼용";
    const dominantToneKo = [...acc.toneScores.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"))[0]?.[0] ?? "담담·일상";
    const tags: string[] = [speechStyleKo === "존댓말" ? "예의형" : speechStyleKo === "반말" ? "직설형" : "유연화법"];
    const toneTag = TONE_TAG_MAP.get(dominantToneKo);
    if (toneTag) tags.push(toneTag);
    if (acc.thoughtCount > 0 && !tags.includes("내면형")) tags.push("내면 독백");
    if (acc.shoutCount > 0 || acc.exclamationCount >= 2) tags.push("감정선 강함");
    if (acc.questionCount >= 2) tags.push("질문형");
    const scoreQuote = (q: string): number => (q.length >= 6 && q.length <= 60 ? 2 : 0) + (/[!?…]/u.test(q) ? 1 : 0);
    const bestQuote = [...acc.quotes].sort((a, b) => scoreQuote(b) - scoreQuote(a))[0] ?? "";
    const sampleQuote = bestQuote.length > 80 ? `${bestQuote.slice(0, 77)}...` : bestQuote;
    return { id: acc.id, nameKo: acc.nameKo, appearanceCount: acc.appearanceCount, speechStyleKo, dominantToneKo, traitTags: [...new Set(tags)].slice(0, 4), sampleQuote };
  }).sort((a, b) => b.appearanceCount - a.appearanceCount || a.nameKo.localeCompare(b.nameKo, "ko"));
}

function buildWorldRules(corpus: string): { inferredEraKo: string; worldRules: WikiWorldbuildingRule[] } {
  const rules: WikiWorldbuildingRule[] = [];
  let inferredEraKo = "현대·미정";
  let topEraCount = 0;
  for (const item of ERA_PATTERNS) {
    const count = corpus.match(item.re)?.length ?? 0;
    if (count === 0) continue;
    rules.push({ category: "시대", labelKo: item.era, evidenceCount: count, noteKo: item.note });
    if (count > topEraCount) { topEraCount = count; inferredEraKo = item.era; }
  }
  const collectTop = (category: WikiWorldbuildingRule["category"], counts: Map<string, number>, noteFor: (l: string) => string): void => {
    rules.push(...[...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko")).slice(0, 6).map(([labelKo, evidenceCount]) => ({ category, labelKo, evidenceCount, noteKo: noteFor(labelKo) })));
  };
  const countKeywords = (keywords: readonly string[]): Map<string, number> => {
    const hits = new Map<string, number>();
    for (const label of keywords) { const count = countOccurrences(corpus, label); if (count > 0) hits.set(label, count); }
    return hits;
  };
  collectTop("장소", countKeywords(LOCATION_KEYWORDS), (l) => `"${l}" 공간 배치·시간대 조명 기준을 회차마다 유지합니다.`);
  const propHits = countKeywords(PROP_KEYWORDS);
  for (const label of SINGLE_CHAR_PROP_KEYWORDS) { const count = countOccurrences(corpus, label); if (count > 0) propHits.set(label, count); }
  collectTop("소품", propHits, (l) => `"${l}" 외형·소지 위치를 연속 컷에서 대조합니다.`);
  collectTop("복선", countKeywords(FORESHADOW_KEYWORDS), (l) => `"${l}" 언급을 회수 예정 체크리스트에 등록합니다.`);
  return { inferredEraKo, worldRules: rules };
}

function buildShortformCrops(buckets: readonly FrameBucket[]): ShortformCropPlan[] {
  return buckets.map(({ frame, bubbles, texts }): ShortformCropPlan => {
    const frameW = Math.max(1, frame.width);
    const frameH = Math.max(1, frame.height);
    const targetRatio = 9 / 16;
    const isWider = frameW / frameH > targetRatio;
    const cropW = Math.min(frameW, isWider ? Math.max(1, Math.round(frameH * targetRatio)) : frameW);
    const cropH = Math.min(frameH, isWider ? frameH : Math.max(1, Math.round(frameW / targetRatio)));
    let sumX = 0; let sumY = 0; let weightSum = 0; let hasEmphasis = false;
    for (const bubble of bubbles) {
      const emphasis = EMPHASIS_VARIANTS.has(bubble.variant);
      const weight = emphasis ? 1.5 : 1;
      if (emphasis) hasEmphasis = true;
      sumX += (bubble.x + bubble.width * 0.5) * weight; sumY += (bubble.y + bubble.height * 0.5) * weight; weightSum += weight;
    }
    for (const text of texts) {
      sumX += (text.x + text.width * 0.5) * 0.8; sumY += (text.y + (text.fontSize || 16) * 0.5) * 0.8; weightSum += 0.8;
    }
    const cropX = Math.round(clamp((weightSum > 0 ? sumX / weightSum : frame.x + frameW * 0.5) - cropW * 0.5, frame.x, frame.x + frameW - cropW));
    const cropY = Math.round(clamp((weightSum > 0 ? sumY / weightSum : frame.y + frameH * 0.5) - cropH * 0.5, frame.y, frame.y + frameH - cropH));
    const reasonKo = hasEmphasis ? "강조 대사 중심으로 세로 시선 고정" : bubbles.length > 0 ? "대사 말풍선 밀집 구간 중심 크롭" : texts.length > 0 ? "효과음·문구 배치 기준 세로 크롭" : "대사 없는 연출 컷 중앙 구도 유지";
    return { frameId: frame.id, aspect: "9:16", cropX, cropY, cropW, cropH, reasonKo };
  });
}

function buildBranchSeed(bucket: FrameBucket, frameText: string): InteractiveBranchSeed {
  const afterFrameId = bucket.frame.id;
  if (/(비밀|단서|증거|열쇠|숨긴|떡밥)/u.test(frameText)) return { afterFrameId, promptKo: "단서를 마주한 직후, 독자가 고를 다음 전개는?", optionA: "바로 추궁해 진실을 확인한다", optionB: "모르는 척 단서를 확보하고 물러선다" };
  if (/(위험|도망|맞설|공격|추격|부숴)/u.test(frameText) || bucket.bubbles.some((b) => EMPHASIS_VARIANTS.has(b.variant))) return { afterFrameId, promptKo: "위기가 고조된 컷 이후, 인물의 행동 방향은?", optionA: "정면 돌파로 상황을 뒤집는다", optionB: "우회해 동료와 합류한 뒤 반격한다" };
  if (/\?/u.test(frameText)) return { afterFrameId, promptKo: "질문이 던져진 순간, 어떤 대답으로 이어갈까요?", optionA: "속마음을 솔직하게 털어놓는다", optionB: "답을 유보하고 긴장감을 이어 간다" };
  return { afterFrameId, promptKo: "전환점 이후 다음 회차의 도입 구도는?", optionA: "주인공 시점으로 결단을 즉시 보여 준다", optionB: "상대방 반응 컷으로 여운을 남긴다" };
}

function buildBranchesAndTips(
  buckets: readonly FrameBucket[],
  characters: readonly WikiCharacterEntry[],
): { interactiveBranches: InteractiveBranchSeed[]; readerRetentionTipsKo: string[] } {
  const branches: InteractiveBranchSeed[] = [];
  const tips: string[] = [];
  let denseRun = 0; let silentRun = 0; let flaggedDense = false; let flaggedSilent = false;

  for (let i = 0; i < buckets.length; i += 1) {
    const bucket = buckets[i];
    if (!bucket) continue;
    const frameText = [...bucket.bubbles.map((b) => b.text), ...bucket.texts.map((t) => t.text), bucket.frame.storyBeat?.summary ?? ""].join(" ").trim();
    const charCount = frameText.replace(/\s+/gu, "").length;
    const isSilent = bucket.bubbles.length === 0 && bucket.texts.length === 0;
    denseRun = bucket.bubbles.length >= 4 || charCount >= 100 ? denseRun + 1 : 0;
    silentRun = isSilent ? silentRun + 1 : 0;
    if (denseRun >= 2 && !flaggedDense) { tips.push(`연속 ${denseRun}컷에 대사가 밀집해 호흡 컷(여백·반응 컷)을 한 번 넣으면 스크롤 피로를 줄일 수 있습니다.`); flaggedDense = true; }
    if (silentRun >= 3 && !flaggedSilent) { tips.push("무언 컷이 3컷 이상 이어집니다. 짧은 효과음이나 시선 안내 문구를 더하면 흐름이 또렷해집니다."); flaggedSilent = true; }
    if (i === 0 && charCount > 80) tips.push("첫 컷 텍스트가 길어 초반 진입이 무겁습니다. 핵심 한 줄과 시각 갈등으로 좁혀 보세요.");
    else if (i === 0 && isSilent && buckets.length >= 2) tips.push("첫 컷에 대사·문구가 없습니다. 상황을 한눈에 알리는 짧은 훅 문구 배치를 권장합니다.");
    const beatType = bucket.frame.storyBeat?.type;
    if (branches.length < 4 && (beatType === "turn" || beatType === "climax" || beatType === "inciting" || BRANCH_CUE_RE.test(frameText))) branches.push(buildBranchSeed(bucket, frameText));
  }
  const tailBucket = buckets[buckets.length - 1];
  if (tailBucket) {
    const tailText = [...tailBucket.bubbles.map((b) => b.text), ...tailBucket.texts.map((t) => t.text)].join(" ").trim();
    const tailBeat = tailBucket.frame.storyBeat?.type;
    if (!CLIFFHANGER_RE.test(tailText) && tailBeat !== "turn" && tailBeat !== "climax") tips.push("마지막 컷에 미해결 질문이나 반전 단서가 약합니다. 짧은 여운·의문형 문장으로 다음 화 클릭을 유도하세요.");
    if (branches.length === 0) branches.push({ afterFrameId: tailBucket.frame.id, promptKo: "엔딩 컷 이후 다음 화 전개 선택지는?", optionA: "숨겨 둔 복선을 바로 회수한다", optionB: "다른 인물의 등장으로 갈등을 키운다" });
  }
  const totalAppearances = characters.reduce((sum, c) => sum + c.appearanceCount, 0);
  if (characters.length >= 2 && totalAppearances > 0 && characters[0] && characters[0].appearanceCount / totalAppearances > 0.75) {
    tips.push(`"${characters[0].nameKo}" 대사 비중이 75%를 넘습니다. 상대 인물의 반응 컷을 섞어 대화 리듬을 살리세요.`);
  }
  if (buckets.length > 0 && tips.length === 0) tips.push("현재 컷 리듬은 대사 밀도와 마무리가 안정적입니다. 주요 복선 컷만 강조해 몰입을 유지하세요.");
  return { interactiveBranches: branches, readerRetentionTipsKo: tips.slice(0, 5) };
}

function selectSoundtrackCue(corpus: string, buckets: readonly FrameBucket[]): string {
  for (const profile of SOUNDTRACK_PROFILES) if (profile.re.test(corpus)) return profile.cue;
  const hasDarkFrame = buckets.some((b) => { const luma = computeBgLuma(b.frame); return luma !== null && luma < 0.25; });
  return hasDarkFrame ? "저음 드론·미니멀 피아노 · 72~88 BPM (미스터리·긴장 구간)" : DEFAULT_SOUNDTRACK;
}

export function buildWorldviewWikiMarkdown(report: Omit<SerialWorldviewWikiReport, "markdown">): string {
  const pushSection = (lines: string[], heading: string, items: readonly string[], empty: string): void => {
    lines.push("", `## ${heading}`);
    lines.push(...(items.length > 0 ? items : [`- ${empty}`]));
  };
  const lines = [`# ${report.titleKo}`, "", `- 추정 시대: ${report.inferredEraKo}`, `- 분석 컷 수: ${report.frameCount}컷`, `- 사운드트랙 큐: ${report.soundtrackCueKo}`, `- 요약: ${report.summaryKo}`];
  pushSection(lines, "등장 인물·성격 DNA", report.characters.map((ch) => `- **${ch.nameKo}** (${ch.appearanceCount}회 · ${ch.speechStyleKo} · ${ch.dominantToneKo} · [${ch.traitTags.join(", ")}]${ch.sampleQuote ? ` · 대표 대사: "${ch.sampleQuote}"` : ""})`), "확인된 대사 화자가 없습니다.");
  pushSection(lines, "세계관·복선 규칙", report.worldRules.map((r) => `- [${r.category}] **${r.labelKo}** (${r.evidenceCount}회): ${r.noteKo}`), "추출된 시대·장소·소품·복선 키워드가 없습니다.");
  pushSection(lines, "독자 이탈 완화 리듬 제안", report.readerRetentionTipsKo.map((tip) => `- ${tip}`), "분석할 컷이 없어 제안 사항이 없습니다.");
  pushSection(lines, "9:16 숏폼 크롭 가이드", report.shortformCrops.map((c) => `- \`${c.frameId}\`: x=${c.cropX}, y=${c.cropY}, ${c.cropW}×${c.cropH} (${c.aspect}) — ${c.reasonKo}`), "크롭할 컷이 없습니다.");
  pushSection(lines, "독자 참여형 분기점 씨앗", report.interactiveBranches.map((s) => `- \`${s.afterFrameId}\` 이후: ${s.promptKo} (A: ${s.optionA} / B: ${s.optionB})`), "분기점 후보가 없습니다.");
  return lines.join("\n");
}

export function extractSerialWorldviewWiki(input: {
  readonly titleKo?: string;
  readonly elements: readonly El[];
  readonly extraScriptText?: string;
}): SerialWorldviewWikiReport {
  const titleKo = input.titleKo?.trim() || "연재 작품 위키";
  const visible = input.elements.filter((el) => el.hidden !== true);
  const frames = visible.filter((el): el is FrameEl => el.type === "frame").sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  const buckets: FrameBucket[] = frames.map((frame) => ({ frame, bubbles: [], texts: [] }));
  const speakers = new Map<string, SpeakerAccumulator>();
  const corpusParts: string[] = frames.map((f) => f.storyBeat?.summary ?? "").filter(Boolean);

  for (const el of visible) {
    if (el.type === "bubble") {
      const idx = buckets.findIndex((b) => isCenterInsideFrame(el.x + el.width * 0.5, el.y + el.height * 0.5, b.frame));
      if (idx >= 0) buckets[idx]?.bubbles.push(el);
      const rawText = el.text.trim();
      if (!rawText) continue;
      corpusParts.push(rawText);
      const parsed = SCRIPT_LINE_RE.exec(rawText);
      if (parsed?.[1] && parsed[2] && !META_SPEAKER_LABELS.has(parsed[1].trim())) {
        recordUtterance(speakers, parsed[1].trim(), parsed[2], { isThought: el.variant === "thought", isEmphasis: EMPHASIS_VARIANTS.has(el.variant) });
      } else if (!NON_CHARACTER_VARIANTS.has(el.variant)) {
        const speaker = resolveFallbackSpeaker(el);
        recordUtterance(speakers, speaker.nameKo, rawText, { fixedId: speaker.fixedId, isThought: el.variant === "thought", isEmphasis: EMPHASIS_VARIANTS.has(el.variant) });
      }
    } else if (el.type === "text") {
      const idx = buckets.findIndex((b) => isCenterInsideFrame(el.x + el.width * 0.5, el.y + (el.fontSize || 16) * 0.5, b.frame));
      if (idx >= 0) buckets[idx]?.texts.push(el);
      if (el.text.trim()) corpusParts.push(el.text.trim());
    }
  }
  if (input.extraScriptText) {
    for (const rawLine of input.extraScriptText.split(/\r?\n/u)) {
      const line = rawLine.trim();
      if (!line) continue;
      corpusParts.push(line);
      const parsed = SCRIPT_LINE_RE.exec(line);
      if (parsed?.[1] && parsed[2] && !META_SPEAKER_LABELS.has(parsed[1].trim())) recordUtterance(speakers, parsed[1].trim(), parsed[2]);
    }
  }

  const corpus = corpusParts.join("\n");
  const characters = buildCharacterEntries(speakers);
  const { inferredEraKo, worldRules } = buildWorldRules(corpus);
  const shortformCrops = buildShortformCrops(buckets);
  const { interactiveBranches, readerRetentionTipsKo } = buildBranchesAndTips(buckets, characters);
  const soundtrackCueKo = selectSoundtrackCue(corpus, buckets);
  const summaryKo = `컷 ${frames.length}개 · 등장 인물 ${characters.length}명 · 세계관 규칙 ${worldRules.length}개 · 추정 시대 ${inferredEraKo} 기준으로 정리했습니다.`;
  const baseReport: Omit<SerialWorldviewWikiReport, "markdown"> = { titleKo, inferredEraKo, frameCount: frames.length, characters, worldRules, readerRetentionTipsKo, soundtrackCueKo, shortformCrops, interactiveBranches, summaryKo };
  return { ...baseReport, markdown: buildWorldviewWikiMarkdown(baseReport) };
}
