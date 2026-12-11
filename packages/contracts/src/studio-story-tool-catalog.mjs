/** 집필 UI와 MCP가 함께 사용하는 독립 작성 도구 정본. AI 호출은 소비자가 맡는다. */
const freeze = (value) => Object.freeze(value);
const field = (id, labelKo, labelEn, kind, required, maxLength, extra = {}) => freeze({
  id, labelKo, labelEn, kind, required, maxLength, ...extra,
});
const genre = field("genre", "장르", "Genre", "text", false, 120);
const tone = field("tone", "분위기", "Tone", "text", false, 160);
const premise = field("premise", "이야기 줄거리", "Premise", "textarea", true, 4_000);
const concept = field("concept", "캐릭터 구상", "Character concept", "textarea", true, 3_000);
const setting = field("setting", "세계와 배경", "World and setting", "textarea", false, 1_500);
const vibe = field("vibe", "역할과 인상", "Role and personality", "textarea", true, 1_500);
const gender = field("gender", "성별·호칭 참고", "Gender or address preference", "text", false, 120);
const scene = field("scene", "등장인물과 상황", "Characters and situation", "textarea", true, 4_000);
const style = field("style", "그림체·색감", "Art style and colors", "text", false, 300);
const variants = field("variants", "구도 제안 수", "Composition options", "select", true, 1, {
  defaultValue: "1",
  options: freeze(["1", "4"].map(value => freeze({ value, labelKo: value + "개", labelEn: value }))),
});
const nameField = (id, ko, en, required = true) => field(id, ko, en, "text", required, 100);
const note = (id, ko, en, required = false) => field(id, ko, en, "textarea", required, 1200);
const pair = freeze([nameField("first", "첫 번째 인물", "First person"), nameField("second", "두 번째 인물", "Second person")]);
const child = nameField("child", "아이 이름", "Child's name");
const beatCount = field("beatCount", "컷 수", "Number of beats", "select", true, 2, {
  defaultValue: "8",
  options: freeze([4, 8, 12].map((n) => freeze({ value: String(n), labelKo: `${n}컷`, labelEn: `${n} beats` }))),
});
const fields = {
  ideas: freeze([genre, field("seed", "주제나 시작점", "Theme or seed", "textarea", false, 1_500)]),
  titles: freeze([premise, tone]),
  names: freeze([vibe, gender]),
  randomNames: freeze([field("vibe", "참고할 인상", "Optional personality", "textarea", false, 1_500), gender]),
  characters: freeze([concept, setting]),
  powers: freeze([concept, setting]),
  places: freeze([field("place", "장소 구상", "Location concept", "textarea", true, 3_000), genre]),
  scripts: freeze([premise, genre, beatCount]),
  fourPanels: freeze([premise, genre]),
  card: freeze([
    field("recipient", "받는 사람과 관계", "Recipient and relationship", "text", true, 200),
    field("memory", "함께한 기억", "Shared memory", "textarea", true, 2_000),
    tone,
  ]),
  dialogue: freeze([scene, tone]),
  planning: freeze([premise, genre, setting]),
  proposal: freeze([...pair, field("place", "청혼할 장소", "Proposal location", "text", true, 300),
    note("memory", "함께한 기억", "Shared memory"), note("line", "마지막에 전할 말", "Closing words", true), style]),
  meeting: freeze([...pair, field("place", "처음 만난 장소", "Meeting place", "text", true, 300),
    note("memory", "처음 나눈 말과 행동", "First words and actions", true), note("difference", "서로 다르게 기억하는 점", "Different recollections"), style]),
  pet: freeze([nameField("pet", "반려동물 이름", "Pet's name"), nameField("guardian", "함께 사는 사람", "Caregiver"),
    note("arrival", "가족이 된 날", "Arrival day", true), note("habit", "반려동물의 버릇", "Pet's habit", true), style]),
  birthday: freeze([child, nameField("adult", "함께하는 어른", "Adult companion"), field("age", "맞이하는 나이", "Age this birthday", "text", true, 40),
    note("habit", "아이만의 습관", "Child's habit", true), note("wish", "생일 소원", "Birthday wish", true), style]),
  bedtime: freeze([child, nameField("companion", "모험 친구", "Companion", false), note("start", "모험을 시작하는 곳", "Starting place", true),
    note("challenge", "아이가 해결할 작은 문제", "Small problem to solve"), note("sound", "잠들기 전 들리는 소리", "Familiar bedtime sound", true), style]),
  graduation: freeze([nameField("graduate", "졸업하는 사람", "Graduate"), nameField("companion", "곁에 있던 사람", "Companion", false),
    note("memory", "간직하고 싶은 장소와 순간", "Place and memory", true), note("next", "졸업 뒤 첫걸음", "First step after graduation", true), style]),
};

export const STORY_TOOL_CATEGORIES = freeze([
  freeze({ id: "story-ideas", nameKo: "이야기 아이디어", nameEn: "Story ideas" }),
  freeze({ id: "titles", nameKo: "작품 제목", nameEn: "Titles" }),
  freeze({ id: "character-names", nameKo: "캐릭터 이름", nameEn: "Character names" }),
  freeze({ id: "original-characters", nameKo: "오리지널 캐릭터", nameEn: "Original characters" }),
  freeze({ id: "powers-abilities", nameKo: "능력과 클래스", nameEn: "Powers and abilities" }),
  freeze({ id: "places-locations", nameKo: "장소와 공간", nameEn: "Places and locations" }),
  freeze({ id: "comic-scripts", nameKo: "만화·애니메이션 대본", nameEn: "Comic and animation scripts" }),
  freeze({ id: "dialogue", nameKo: "장면 대사", nameEn: "Dialogue" }),
  freeze({ id: "comic-planning", nameKo: "만화 기획", nameEn: "Comic planning" }),
]);

const formats = {
  "comic-planning": "Return a production note with titled sections. Separate supplied facts from suggestions. Keep proper names and setting constraints consistent.",
  "story-ideas": "Return one developed concept under Premise, Lead (want and flaw), Conflict, Turning point, and Three drawable moments. Make the choices cause the next events. If no seed is provided, invent a coherent original starting point.",
  titles: "Return exactly ten distinct title candidates, numbered, with one short rationale for each. Vary the wording and rhythm. Retain the supplied premise; do not invent an unrelated plot or claim title availability.",
  "character-names": "Return exactly eight distinct original name candidates, each with pronunciation guidance and a short story-relevant rationale. Do not claim invented names have verified etymologies. Avoid recognizable franchise character names.",
  "original-characters": "Return a single usable character profile: Name, Visual reference (silhouette, palette, outfit and identifying detail), Past cause, Flaw in action, Private want, and One scene that tests the flaw. Keep the parts causally consistent.",
  "powers-abilities": "Return one ability design with explicit activation, effect, limitation, consequence and development. Give one scene where it succeeds and one where it cannot solve the problem. Respect any world rules supplied.",
  "places-locations": "Return Name and aliases, Viewpoint, Left, Right, Ahead, Ground, and exactly five immutable visual facts. Specify object counts and relative positions that an artist can repeat across panels. Finish with one staging opportunity.",
  "comic-scripts": "Return only an importable comic script, beginning immediately with Page 1. Use these exact English structural headers with numeric page/panel numbers: Page 1\\nPanel 1\\nScene: location, shot and one visible action\\nNarration: optional caption or sound cue\\nDialogue:\\nSpeaker: spoken line. Repeat Panel 2 and subsequent panels; add Page 2 only when needed. Leave Dialogue empty for silence. Do not add markdown fences, an introduction, a summary, or commentary outside the panels. Preserve the supplied cast and premise. Use beatCount exactly unless this preset explicitly fixes its length.",
  dialogue: "Return a short exchange with named speakers, one utterance per line, and separate bracketed visual or silent beats. Give each speaker a distinct voice and goal. Keep the lines letterable; do not use narration to explain every emotion.",
};

function preset(id, categoryId, nameKo, nameEn, descriptionKo, descriptionEn, instruction, inputFields) {
  return freeze({ id, categoryId, nameKo, nameEn, descriptionKo, descriptionEn,
    instruction, outputInstructions: id === "anime-script"
      ? "Return numbered animation cuts with duration, camera motion, action and dialogue, followed by the total duration. This is an animation script; adapting it into comic panels requires a separate composition step."
      : formats[categoryId], fields: inputFields });
}

// 이름은 작업의 목적을 나타낸다. 원래 복구 묶음이 돌아오면 ID 대응을 별도로 대조한다.
export const STORY_TOOL_PRESETS = freeze([
  preset("story-idea", "story-ideas", "이야기 아이디어", "Story idea", "욕망·갈등·전환점이 연결된 출발점을 만듭니다.", "Build a premise with a motivated lead and a causal turn.",
    "Design a premise driven by a specific protagonist choice. Tie their flaw to the obstacle, and make the turn force a new decision rather than adding an arbitrary surprise.", fields.ideas),
  preset("romance-story-idea", "story-ideas", "로맨스 아이디어", "Romance story idea", "두 사람을 끌어당기는 이유와 관계의 장애물을 설계합니다.", "Develop attraction, relational obstacles and an earned emotional turn.",
    "Develop two leads with compatible wants but conflicting ways of protecting themselves. Give both agency, a believable reason to remain in contact, and one vulnerable action that changes the relationship.", fields.ideas),
  preset("action-story-idea", "story-ideas", "액션 아이디어", "Action story idea", "잃을 것과 싸우는 방식이 맞물리는 액션을 기획합니다.", "Connect a physical conflict to personal stakes and fighting choices.",
    "Establish the consequence of losing before proposing spectacle. Derive the lead's combat or escape strategy from their personality; escalate through three different tactical problems rather than larger explosions.", fields.ideas),
  preset("isekai-story-idea", "story-ideas", "이세계 아이디어", "Isekai story idea", "이동 계기·이전 삶·새 세계의 규칙을 연결합니다.", "Link a world crossing, an old-life skill and a new-world dilemma.",
    "Explain the crossing and what cannot be brought back. Make a mundane skill from the former life useful but incomplete under one unfamiliar world rule; give the new-world residents goals independent of the visitor.", fields.ideas),
  preset("revenge-story-idea", "story-ideas", "복수극 아이디어", "Revenge story idea", "상처·계획·대가·마지막 선택을 설계합니다.", "Build an injustice, a plan, a cost and a final moral choice.",
    "Specify the original wrong and evidence of responsibility. Build a plausible fictional revenge plan with an escalating personal cost, then force a choice between the original goal and someone the lead now values.", fields.ideas),
  preset("teach-a-lesson-story-idea", "story-ideas", "반전 응징 아이디어", "Teach-a-lesson story idea", "과소평가된 인물의 준비와 공정한 반전을 만듭니다.", "Set up an underestimated lead and a fair, prepared comeuppance.",
    "Give the underestimated lead a concrete overlooked competence. Plant evidence of preparation early, let the opponent's own arrogant rule create the reversal, and show a proportionate consequence without an unexplained power reveal.", fields.ideas),
  preset("fantasy-story-idea", "story-ideas", "판타지 아이디어", "Fantasy story idea", "하나의 세계 규칙에서만 가능한 갈등을 만듭니다.", "Make an invented rule indispensable to the conflict.",
    "Invent one clear supernatural rule with a cost and an exception people misunderstand. Place the lead where that rule disadvantages them, and resolve the pitch through a choice that changes their understanding of the rule.", fields.ideas),
  preset("horror-story-idea", "story-ideas", "공포 아이디어", "Horror story idea", "일상의 이상 징후와 점진적인 공포를 설계합니다.", "Develop dread from an everyday anomaly and a discoverable rule.",
    "Start with a recognizable routine and one small inconsistency. Escalate through a recurring pattern the lead can test, keep the threat partly unseen, and end the concept with a consequential discovery rather than gratuitous gore.", fields.ideas),
  preset("mystery-story-idea", "story-ideas", "미스터리 아이디어", "Mystery story idea", "질문·단서·오해·공정한 해답의 뼈대를 만듭니다.", "Build a solvable question with fair clues and a motivated investigator.",
    "State the central question, the investigator's personal stake, three observable clues and one plausible misreading. Supply a solution that reinterprets those clues; do not solve it with information hidden from the reader.", fields.ideas),
  preset("school-life-story-idea", "story-ideas", "학원물 아이디어", "School-life story idea", "친구·동아리·평판에서 시작하는 갈등을 만듭니다.", "Ground a school story in relationships, clubs and everyday stakes.",
    "Use an age-appropriate school routine and a manageable deadline. Build the conflict from belonging, trust or unequal effort; let a student choice change a relationship without escalating into an unrelated world-ending threat.", fields.ideas),
  preset("plot-twist-story-idea", "story-ideas", "반전 아이디어", "Plot-twist story idea", "초기 믿음과 다시 읽히는 단서를 함께 설계합니다.", "Design a reversal with clues that reward a second reading.",
    "State the reader's initial interpretation and the true situation separately. Plant three drawable clues compatible with both readings. Make the reveal change the protagonist's next action, not simply announce a hidden identity.", fields.ideas),
  preset("random-story-idea", "story-ideas", "무작위 조합 아이디어", "Random story idea", "낯선 인물·장소·문제를 하나의 인과로 엮습니다.", "Combine unexpected ingredients into a coherent story engine.",
    "Choose an unusual occupation, a contrasting location and a concrete obstacle from different registers. Explain why these ingredients must meet and give the lead a decision that makes the unlikely combination emotionally legible.", fields.ideas),
  preset("sci-fi-story-idea", "story-ideas", "SF 아이디어", "Sci-fi story idea", "기술 변화의 이득과 대가를 인물에게 연결합니다.", "Explore the social and personal consequences of one speculative change.",
    "Change one technology or scientific assumption and keep the remaining world understandable. Identify who benefits, who pays, and a protagonist caught between them. Separate invented science from established facts.", fields.ideas),
  preset("kids-story-idea", "story-ideas", "어린이 이야기 아이디어", "Kids story idea", "어린 주인공이 스스로 해결하는 따뜻한 이야기를 만듭니다.", "Create a child-led story with a gentle challenge and a warm resolution.",
    "Default to a general elementary-age audience unless the seed specifies an age. Use an understandable, non-graphic problem, a child's own resourceful choice, supportive relationships and a satisfying resolution without a preachy final lecture.", fields.ideas),

  preset("webtoon-title", "titles", "웹툰 제목", "Webtoon title", "작은 화면에서 기억되는 작품의 핵심 약속을 뽑습니다.", "Express a memorable story promise for a mobile feed.",
    "Make the hook understandable at a glance. Mix short memorable names with concise premise-led titles; keep the lead's specific predicament visible and avoid interchangeable dramatic adjectives.", fields.titles),
  preset("manga-title", "titles", "망가 제목", "Manga title", "상징·사물·행동을 압축한 제목을 만듭니다.", "Distill a motif or decisive action into a compact title.",
    "Prefer compact noun phrases or strong concrete images connected to the central motif. Include a varied balance of literal and metaphorical options without appending fake Japanese translations.", fields.titles),
  preset("manhwa-title", "titles", "한국 만화 제목", "Manhwa title", "신분·역할·관계가 뒤집히는 약속을 담습니다.", "Signal a role, social position or relationship about to change.",
    "Foreground the lead's role or social position and the reversal promised by the premise. Keep status details true to the brief; vary direct statement, contrast and a character-centered formulation.", fields.titles),
  preset("romance-webtoon-title", "titles", "로맨스 웹툰 제목", "Romance webtoon title", "감정 이름 대신 두 사람의 구체적인 상황을 담습니다.", "Name the couple's situation or obstacle, not just an emotion.",
    "Use the couple's shared obligation, awkward proximity or incompatible roles as the naming material. Mix playful and sincere options appropriate to the supplied tone, without implying a relationship absent from the premise.", fields.titles),
  preset("isekai-title", "titles", "이세계 제목", "Isekai title", "전생의 역할과 새 세계의 역설을 한 문장에 담습니다.", "Explain the old-life/new-world contrast in a premise-led title.",
    "Make the crossing, former occupation or surprising new role clear. Offer several longer premise statements and several shorter alternatives, each carrying a different true hook from the supplied story.", fields.titles),
  preset("action-webtoon-title", "titles", "액션 웹툰 제목", "Action webtoon title", "출발점과 도전의 높이가 드러나는 제목을 만듭니다.", "Convey the starting disadvantage and the scale of the challenge.",
    "Anchor the title in an actual challenge, rank, arena or threat from the premise. Suggest the direction of escalation without inventing a ranking system when the supplied world has none.", fields.titles),
  preset("horror-webtoon-title", "titles", "공포 웹툰 제목", "Horror webtoon title", "평범한 장소·사물에 숨어 있는 불안을 이름 붙입니다.", "Find an unsettling everyday detail without revealing the threat.",
    "Prefer precise mundane objects, addresses, routines or unexplained instructions linked to the brief. Withhold the monster's identity and major twist; create unease through understatement rather than generic words such as terror.", fields.titles),

  preset("character-name", "character-names", "캐릭터 이름", "Character name", "역할과 성격에 어울리는 이름 후보를 만듭니다.", "Create names with distinct sounds that fit a character's role.",
    "Match each name's rhythm to the supplied personality while keeping the candidates phonetically distinct. Explain the creative association honestly rather than asserting an unsupported linguistic meaning.", fields.names),
  preset("manhwa-character-name", "character-names", "한국 만화 캐릭터 이름", "Manhwa character name", "한국식 이름 구조와 인물의 분위기를 맞춥니다.", "Use plausible Korean name structure and character-appropriate tone.",
    "Use Korean family/given-name structure, providing Hangul and a readable romanization where useful. Do not fabricate Hanja etymology; explain tone, era and pronunciation as suggestions, not legal name or identity checks.", fields.names),
  preset("anime-character-name", "character-names", "애니메이션 캐릭터 이름", "Anime character name", "일본식 발음과 역할에 맞는 이름 후보를 만듭니다.", "Suggest Japanese-style names suited to the character's dramatic role.",
    "Provide plausible Japanese-style surname/given-name pairs with a stated ordering and pronunciation. Treat proposed kanji meanings as optional creative choices, not established etymology. Vary sound and character register.", fields.names),
  preset("fantasy-character-name", "character-names", "판타지 캐릭터 이름", "Fantasy character name", "한 세계에서 온 듯한 이름의 소리를 설계합니다.", "Design names with a coherent invented-world sound.",
    "Choose a small phonetic palette suited to the described role or culture. Use it consistently but vary stress and length; avoid arbitrary apostrophes and copying familiar fantasy-franchise names.", fields.names),
  preset("villain-name", "character-names", "악역 이름", "Villain name", "위협의 방식이 느껴지는 이름을 만듭니다.", "Express an antagonist's particular kind of threat.",
    "Distinguish institutional authority, quiet calculation and theatrical menace according to the brief. Include humanly plausible names alongside restrained epithets; avoid making every option a literal synonym of evil.", fields.names),
  preset("webtoon-character-name", "character-names", "웹툰 캐릭터 이름", "Webtoon character name", "말풍선에서 잘 구분되는 현대적인 이름을 만듭니다.", "Create contemporary names that remain distinct in small speech bubbles.",
    "Favor readily pronounceable contemporary names with distinct starting sounds and word shapes. Keep them short enough for dialogue labels, and explain how each avoids confusion with the other candidates.", fields.names),
  preset("isekai-character-name", "character-names", "이세계 캐릭터 이름", "Isekai character name", "외부인과 세계 주민의 이름 체계를 구분합니다.", "Differentiate an outsider's name from the new world's naming system.",
    "Use the brief to identify whether the character is an outsider or a local. For an outsider keep an ordinary former-world register; for a local define a consistent invented convention. If unspecified, label four options of each kind.", fields.names),
  preset("oc-name", "character-names", "오리지널 캐릭터 이름", "OC name", "발음·철자가 기억되는 오래 쓸 이름을 찾습니다.", "Suggest durable names that are easy to say and remember.",
    "Prioritize pronounceability, spelling clarity and a recognizable nickname. Explain one practical use in dialogue or a character sheet for each option. Do not claim usernames, trademarks or franchise uniqueness have been verified.", fields.names),
  preset("hero-name", "character-names", "주인공 이름", "Hero name", "일상성과 주인공의 상징성을 함께 담습니다.", "Balance a relatable given name with a memorable heroic presence.",
    "Make the lead approachable in everyday dialogue and distinctive when their full name is revealed. Vary surname or epithet weight, and connect it to the protagonist's values rather than simply calling them powerful.", fields.names),
  preset("random-character-name", "character-names", "무작위 캐릭터 이름", "Random character name", "길이·어감·분위기가 다른 후보를 넓게 탐색합니다.", "Explore names across contrasting lengths and tones.",
    "Deliberately vary syllable count, tone and naming register across the eight options. Label invented conventions clearly and avoid treating any culture as inherently comic or sinister. Use any supplied vibe as a loose constraint.", fields.randomNames),
  preset("elf-name", "character-names", "엘프 이름", "Elf name", "같은 음운 규칙을 공유하는 엘프 이름을 만듭니다.", "Create elven names within one consistent invented sound system.",
    "State a compact invented phonetic rule and follow it across all candidates. Use flowing vowels and a limited consonant set, vary endings meaningfully, and include a short spoken form without borrowing a franchise language.", fields.names),

  preset("oc", "original-characters", "오리지널 캐릭터", "Original character", "외형·과거·결함·욕망이 연결된 인물 시트를 만듭니다.", "Connect design, history, flaw and desire in one profile.",
    "Start from the supplied concept and make the backstory explain a behavior visible in scenes. Add repeatable artist-facing details and a choice the character finds difficult; avoid filling the profile with unrelated trivia.", fields.characters),
  preset("anime-oc", "original-characters", "애니메이션 캐릭터 구상", "Anime original character", "즉시 읽히는 역할과 예상 밖의 행동을 함께 설계합니다.", "Combine readable archetype design with an unexpected personal choice.",
    "Give the silhouette and gestures a recognizable dramatic role, then complicate that archetype with a credible contradictory value. Specify a repeatable expression and an animation-friendly design detail.", fields.characters),
  preset("manhwa-oc", "original-characters", "한국 만화 캐릭터 구상", "Manhwa original character", "컬러 팔레트와 사회적 관계에서 인물을 설계합니다.", "Build a color-readable character shaped by social relationships.",
    "Use a limited color palette and a social obligation that generates the backstory. Show how rank, family, work or community affects the character's choices without assuming a single stereotyped Korean social setting.", fields.characters),
  preset("isekai-oc", "original-characters", "이세계 캐릭터 구상", "Isekai original character", "세계 안팎의 위치에서 인물의 관점과 결함을 만듭니다.", "Define a character by what their position makes familiar or strange.",
    "Explicitly identify outsider or native status. Derive their mistaken assumption, useful knowledge and private want from that status, and give a scene in which another character understands the world's rule better than they do.", fields.characters),
  preset("fantasy-oc", "original-characters", "판타지 캐릭터 구상", "Fantasy original character", "맹세·소속·규칙이 삶에 남긴 흔적을 설계합니다.", "Make an oath, institution or magical rule shape the character's life.",
    "Attach the character to a specific duty, trade, oath or debt. Make that attachment affect clothing, daily behavior and a personal conflict; show the world through the character's obligations instead of a detached lore dump.", fields.characters),
  preset("villain-oc", "original-characters", "악역 캐릭터 구상", "Villain original character", "이해 가능한 목적과 받아들이기 어려운 방법을 연결합니다.", "Combine an understandable goal with a damaging method.",
    "Give the antagonist a defensible underlying concern and a method that harms others. Their central flaw must help them pursue that method. Include a boundary they claim to respect and a choice that tests whether they actually do.", fields.characters),
  preset("webtoon-oc", "original-characters", "웹툰 캐릭터 구상", "Webtoon original character", "썸네일에서도 읽히고 연재에서 반복 가능한 인물을 만듭니다.", "Design a thumbnail-readable character with an enduring scene engine.",
    "Choose one large-scale visual hook that survives a small thumbnail. Pair it with a recurring reaction or habit that can produce changing consequences over a long series, while keeping the visual design simple enough to redraw.", fields.characters),
  preset("romance-oc", "original-characters", "로맨스 캐릭터 구상", "Romance original character", "친밀함을 방해하는 습관과 숨은 욕망을 설계합니다.", "Tie a relationship-blocking habit to a private need for connection.",
    "Make the flaw a specific protective behavior that interferes with closeness. Explain how it was learned, what the character wants but cannot yet ask for, and an intimate low-stakes scene where the behavior becomes visible.", fields.characters),

  preset("isekai-power", "powers-abilities", "이세계 능력", "Isekai power", "효과·대가·한계·성장으로 플롯을 만드는 능력을 설계합니다.", "Create a power with an effect, price, limit and path of growth.",
    "Use sections Name, Effect, Activation, Cost, Hard limit and Growth. A cost must change a character decision and a hard limit must remain binding even at a dramatic climax. Link growth to learned behavior rather than arbitrary escalation.", fields.powers),
  preset("isekai-ability", "powers-abilities", "이세계 전술 능력", "Isekai ability", "파티의 역할과 해결할 수 없는 문제를 정합니다.", "Develop a role-specific action and a problem it cannot solve.",
    "Design a narrow repeatable action with a clear party or social role. Describe novice, practiced and expert use of the same rule, then name a situation where asking another character for help is necessary.", fields.powers),
  preset("isekai-skill", "powers-abilities", "이세계 스킬 명세", "Isekai skill", "랭크·소모·재사용 시간·상위 단계의 수치를 정합니다.", "Write a consistent fictional RPG skill specification.",
    "Return a stat block: Name, Rank, Activation cost with units, Target, Range, Duration, Effect, Cooldown and Next-rank change. Check the invented numbers for internal consistency and explain one example turn; label them fictional game values.", fields.powers),
  preset("cheat-skill", "powers-abilities", "치트 스킬", "Cheat skill", "압도적인 효과와 수치로 피할 수 없는 서사적 대가를 만듭니다.", "Pair an overwhelming effect with a consequential narrative cost.",
    "Make the advantage clearly exceptional instead of merely a slightly stronger conventional skill. Keep its rule understandable; impose a social, ethical or emotional consequence the effect cannot erase, with one scene proving that consequence.", fields.powers),
  preset("isekai-class", "powers-abilities", "이세계 클래스", "Isekai class", "팀의 역할·대표 능력 두 개·의존 관계를 설계합니다.", "Define a party role, two signature abilities and a necessary dependency.",
    "Return Class name, Team role, Exactly two signature abilities, Shared resource, Critical weakness and Complementary teammate. Both abilities must support the role without covering every weakness; show a cooperative encounter.", fields.powers),

  preset("fantasy-location", "places-locations", "판타지 장소 시트", "Fantasy location", "반복 작화에 사용할 시점·배치·불변 요소를 정합니다.", "Specify a repeatable viewpoint, layout and immutable visual anchors.",
    "Choose a single unambiguous camera entrance and define left/right relative to that viewpoint. Give counts and materials for prominent objects, one navigable route, and five non-conflicting fixed facts; avoid vague mood-only geography.", fields.places),

  preset("comic-script", "comic-scripts", "만화 대본", "Comic script", "장면을 작화 가능한 컷과 대사로 나눕니다.", "Turn a premise into drawable panels with clear action and dialogue.",
    "Build an opening, complication and changed situation within the requested panel budget. Keep each panel to one drawable instant, maintain location continuity, and give each camera choice a narrative reason.", fields.scripts),
  preset("manga-script", "comic-scripts", "망가 대본", "Manga script", "정적과 반응 컷을 활용한 페이지 호흡을 만듭니다.", "Shape page rhythm with silence, reaction panels and a decisive turn.",
    "Use deliberate decompression before a decisive action, separate internal captions from speech, and mark a possible page-turn reveal. Do not pack multiple sequential actions into one panel; keep right/left staging consistent.", fields.scripts),
  preset("webtoon-script", "comic-scripts", "웹툰 대본", "Webtoon script", "세로 스크롤의 여백과 다음 장면을 읽을 이유를 설계합니다.", "Write for vertical spacing, phone-sized dialogue and scroll reveals.",
    "Write for a vertical reading order. Mark intentional scroll gaps and what is revealed below them, limit each bubble to one thought, and make the last beat create a specific reason to continue reading.", fields.scripts),
  preset("4-koma-script", "comic-scripts", "4컷 대본", "4-koma script", "도입·전개·전환·결말을 정확히 네 컷으로 만듭니다.", "Write exactly four beats with an earned final payoff.",
    "Write exactly four panels regardless of other length conventions: introduce, develop, turn, pay off. Reuse a concrete visual detail from panel one in panel four; make the payoff understandable without a paragraph of explanation.", fields.fourPanels),
  preset("manhwa-script", "comic-scripts", "한국 만화 대본", "Manhwa script", "컬러 연출과 인물의 감정 반응을 중심으로 컷을 만듭니다.", "Use color cues and sustained reactions in a vertical scene.",
    "Stage the scene for full color and vertical reading. Use an establishing color cue and a held facial reaction to communicate changing status or emotion; label silent beats clearly and keep interior thought separate from dialogue.", fields.scripts),
  preset("anime-script", "comic-scripts", "애니메이션 대본", "Anime script", "카메라 움직임·시간·연기로 이어지는 컷을 작성합니다.", "Write timed animation cuts with camera movement and performable lines.",
    "Write animation cuts, not static comic panels. Use the requested beatCount as the cut count. For each cut provide approximate duration in seconds, camera motion, continuous action and spoken lines; finish with the approximate total duration.", fields.scripts),
  preset("comic-strip", "comic-scripts", "짧은 연재 만화", "Comic strip", "이전 회차를 몰라도 통하는 네 컷의 짧은 이야기를 만듭니다.", "Create a self-contained four-panel strip with a clear final turn.",
    "Write exactly four panels with a small cast and one observable idea. Establish the situation without backstory, heighten it twice, then pay it off visually. Do not require knowledge of an earlier installment or add a subplot.", fields.fourPanels),
  preset("one-shot-script", "comic-scripts", "단편 완결 대본", "One-shot script", "첫 질문을 마지막 컷에서 회수하는 완결편을 만듭니다.", "Resolve the opening question within a complete short arc.",
    "Complete the arc within the selected panel budget. Use a small cast, one complication and a final image that answers or changes the opening image. Resolve the central question; do not replace the ending with a sequel teaser.", fields.scripts),
  preset("action-scene-script", "comic-scripts", "액션 장면 대본", "Action scene script", "위치·이동·방향이 이어지는 액션 동선을 작성합니다.", "Choreograph an action sequence with readable positions and movement.",
    "Establish the terrain and each participant's position first. Track a change of position, objective or leverage in every later panel, preserve screen direction unless a new establishing shot resets it, and finish on a decisive exchange.", fields.scripts),
  preset("horror-comic-script", "comic-scripts", "공포 만화 대본", "Horror comic script", "보이지 않는 위협과 반응 컷으로 긴장을 쌓습니다.", "Build tension with withheld information and reaction shots.",
    "Delay a clear view of the threat through framing, occlusion or off-panel sound. Reduce dialogue as tension rises, include a reaction shot without its cause visible, and place any reveal only after a planted detail has gained significance.", fields.scripts),
  preset("romance-comic-script", "comic-scripts", "로맨스 만화 대본", "Romance comic script", "말보다 앞서는 몸짓과 반응의 순간을 배치합니다.", "Make gestures and delayed reactions carry the emotional change.",
    "Give both leads a goal they cannot state directly. Reserve panels for gesture, distance and the reaction after a line; use a small shared object to change meaning, and let an action earn any explicit confession.", fields.scripts),
  preset("christmas-comic-card", "comic-scripts", "크리스마스 만화 카드", "Christmas comic card", "함께한 기억을 네 컷과 마지막 인사로 옮깁니다.", "Turn a shared memory into four panels and a personal closing message.",
    "Write exactly four panels for a single-page greeting card addressed to the supplied recipient. Center the supplied real memory without inventing major personal events. Include a warm final greeting; avoid assuming a religious belief not supplied.", fields.card),
  preset("gift-proposal", "comic-scripts", "청혼 만화", "Proposal comic", "두 사람의 장소와 기억을 마지막 질문으로 잇습니다.", "Build a proposal around a place and a final line.",
    "Write exactly four panels. Show first asking second at place. If memory is supplied, echo one detail from it. End on the supplied line verbatim without inventing the reply. Respect style in the scene descriptions.", fields.proposal),
  preset("gift-first-meeting", "comic-scripts", "첫 만남 만화", "First meeting comic", "두 사람이 기억하는 첫 순간을 그립니다.", "Revisit a first encounter from both perspectives.",
    "Write exactly four panels about first and second meeting at place. Ground their exchange in memory. If difference is supplied, show both recollections without deciding which one is true. Reflect style in the scene directions.", fields.meeting),
  preset("gift-pet-adoption", "comic-scripts", "반려동물이 가족이 된 날", "A pet joins the family", "가족이 된 첫날과 지금의 버릇을 연결합니다.", "Connect the day a pet arrived to a familiar habit.",
    "Write exactly four panels. Give pet and guardian separate roles. Use arrival as the opening and habit as the closing visual echo. Keep the animal nonverbal unless the user says otherwise. Match style.", fields.pet),
  preset("gift-birthday", "comic-scripts", "아이의 생일 만화", "Birthday comic", "아이만의 습관과 올해 소원으로 생일을 기념합니다.", "Celebrate a child's habit and birthday wish.",
    "Write exactly four panels on this birthday. Show child turning age and using habit to surprise adult. Let child name wish using words appropriate for that age. Keep the mood joyful. Follow style.", fields.birthday),
  preset("gift-bedtime", "comic-scripts", "잠자리 모험 만화", "Bedtime adventure", "작은 모험 뒤 익숙한 소리를 들으며 잠듭니다.", "Finish a little adventure with a familiar sound.",
    "Write exactly four panels. Begin at start. Let child solve one gentle challenge before returning to bed. Include companion only if named. End in a still scene with sound, in the given style.", fields.bedtime),
  preset("gift-graduation", "comic-scripts", "졸업 기념 만화", "Graduation comic", "기억에 남은 졸업 순간과 다음 걸음을 담습니다.", "Move from a graduation memory to the next step.",
    "Write exactly four panels with graduate at the center. Stage memory as a specific action. Include companion only if supplied. End on the action in next without inventing an achievement or destination. Follow style.", fields.graduation),

  preset("comic-dialogue", "dialogue", "만화 대사", "Comic dialogue", "서로 다른 목적과 목소리가 드러나는 대화를 만듭니다.", "Write a bubble-ready exchange with distinct goals and voices.",
    "Write 10–16 short lines. Let each reply respond to what the other person actually said while pursuing the speaker's own objective. Give one visible turning point and cut exposition both characters would already know.", fields.dialogue),
  preset("webtoon-dialogue", "dialogue", "웹툰 대사", "Webtoon dialogue", "한 말풍선에 한 생각, 스크롤마다 한 박자를 만듭니다.", "Use one thought per bubble and a beat at each scroll break.",
    "Keep each utterance concise enough for a phone bubble. Group 2–3 lines per beat, mark a scroll gap where the situation changes, and end with a concrete question, discovery or decision instead of a generic cliffhanger phrase.", fields.dialogue),
  preset("manga-dialogue", "dialogue", "망가 대사", "Manga dialogue", "짧은 발화·내면 독백·침묵을 구분합니다.", "Separate compact speech, internal thought and meaningful silence.",
    "Use separate SPEECH, THOUGHT and SILENCE labels translated into the requested language. Let internal thought contradict or qualify one spoken line, and use a silent reaction instead of explaining its emotion aloud.", fields.dialogue),
  preset("manhwa-dialogue", "dialogue", "한국 만화 대사", "Manhwa dialogue", "관계와 지위 변화가 호칭과 말투에 드러나게 합니다.", "Make address and register reveal relationships and shifting status.",
    "Identify the relationship and relative standing before writing the exchange. Make a shift in politeness or form of address carry a turning point. In Korean use plausible speech levels; in other languages express the same relationship naturally rather than forcing Korean suffixes.", fields.dialogue),
  preset("romance-dialogue", "dialogue", "로맨스 대사", "Romance dialogue", "직접 말하지 못한 욕망이 질문과 침묵으로 새어 나옵니다.", "Reveal unspoken attraction through evasions, questions and pauses.",
    "Give both speakers an unsaid need. Use a redirected question, a revealing practical gesture and a line that lands more sincerely than intended. Avoid having both characters explain every feeling in the first exchange.", fields.dialogue),
  preset("villain-dialogue", "dialogue", "악역 대사", "Villain dialogue", "악역의 논리와 상대의 반박을 장면 속에서 충돌시킵니다.", "Let an antagonist's reasoning meet a credible opposing voice.",
    "Write from the antagonist's sincerely held premise, then let the other speaker challenge a specific hidden cost. Keep both people present in the exchange, avoid a generic evil monologue, and reveal control through a concrete choice or offer.", fields.dialogue),
  preset("argument-dialogue", "dialogue", "논쟁 대사", "Argument dialogue", "겉의 쟁점과 오래된 서운함이 부딪히는 대화를 만듭니다.", "Build a disagreement with defensible positions and an underlying grievance.",
    "Give each participant one valid point. Include an interruption, a misunderstood reply and a repeated phrase whose meaning changes when the real grievance surfaces. End with a changed relationship or actionable boundary, not an instant tidy agreement.", fields.dialogue),

  preset("comic-concept", "comic-planning", "만화 기획안", "Comic concepts", "같은 줄거리에서 서로 다른 기획안 세 가지를 만듭니다.", "Develop three directions for one premise.",
    "Propose exactly three distinct comic concepts. Preserve premise, genre and setting constraints in each. Give each a working title, protagonist, stakes, opening image and a different recurring source of conflict.", fields.planning),
  preset("comic-story-bible", "comic-planning", "스토리 바이블", "Story bible", "세계의 규칙과 인물의 변화, 장별 사건과 결말을 엮습니다.", "Track world rules, character arcs, chapters and the ending.",
    "Build one story bible from premise, genre and setting. List world rules, relationships and motivations. Outline cause and effect across chapters, including the conflict, character change and consequence in each. Resolve the central question in an ending. List unresolved continuity risks.", fields.planning),
  preset("comic-cast-extraction", "comic-planning", "등장인물 추출", "Extract a cast", "원고에서 인물과 별칭, 외형의 근거를 찾아 정리합니다.", "Identify characters, aliases and evidence for visual details.",
    "Extract only characters present in premise. For each list name, aliases, role, appearance and short verbatim evidence. Mark unknown details and uncertainty. Keep ambiguous identities separate. Do not invent visual traits. If no character is present, report an empty cast.", freeze([premise])),
  preset("comic-visual-prompt", "comic-planning", "그림 지시문", "Visual prompts", "같은 장면의 구도와 시선, 조명을 글로 정리합니다.", "Describe framing, sight lines and lighting for a scene.",
    "Return exactly the number of visual prompts selected in variants, one or four. Keep scene, character features and style consistent. For each prompt include composition, camera, gesture, lighting, references to retain, and exclusions. Vary the framing for each option. Produce text only.", freeze([scene, style, variants])),
]);

const definitionsById = new Map(STORY_TOOL_PRESETS.map((definition) => [definition.id, definition]));
export function getStoryToolDefinition(id) {
  return typeof id === "string" ? definitionsById.get(id) ?? null : null;
}
