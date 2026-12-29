/**
 * 대본에서 낱말을 찾는 규칙.
 *
 * '울', '비', '칼'처럼 짧은 말을 글자 그대로 찾으면 '겨울', '준비', '머리칼'까지 걸려 엉뚱한 장면으로 읽는다.
 * 명사는 뒤에 조사만 올 때, 동사는 그 말의 어미가 이어질 때만 찾은 것으로 본다. 영어 대본의 낱말도 함께 찾는다.
 */

/** ‘손바닥만 한 책’처럼 크기를 비유하는 말은 손동작의 근거로 삼지 않는다. */
export const handDetail = /(?:손끝|손바닥|손가락|손등|손목)(?!\s*(?:만\s*(?:한|하|했|큼)|크기))|\b(?:hands?|fingers?|wrist|palm)\b(?![-\s]+(?:siz(?:e|ed)|tree|oil|print)\b)/iu;

export type ScriptCueId =
  | "cry" | "grief" | "startle" | "anger" | "smile" | "resolve" | "fear"
  | "fight" | "blade" | "blast" | "shoot" | "aim" | "run" | "detail" | "place" | "shift"
  | "flutter" | "gun" | "crisis" | "rain" | "cold" | "day" | "night" | "rest" | "home" | "street" | "dream";

export interface ScriptCue {
  /** 화면에 근거로 보여 줄 이름. */
  readonly label: string;
  readonly pattern: RegExp;
}

/** 앞에 한글이 붙어 있으면 다른 낱말의 일부다. */
const START = "(?<![가-힣])";
const END = "(?![가-힣])";
/** 조사는 하나만 오거나 '에서는'처럼 겹친다. 그 뒤에 한글이 이어지면 다른 낱말이다('칼로리', '비로소'). */
const PARTICLE = `(?:이|가|을|를|은|는|의|과|와|랑|도|만|(?:에서|에게|에|으로|로|까지|부터|처럼|보다|마다)(?:는|도|만|의)?)?${END}`;
/** '밤이었다', '꿈이야'. */
const COPULA = "이(?:다|었|야|라|니|에요|지|고|며|면)";
/** 같은 문장에서 가까이 이어지는 말. */
const NEAR = "[^.!?…]{0,12}?";
/** 사람이 아니라 동물이나 종이 우는 말. '새가 구슬프게 운다', '고양이 울음소리'. */
const ANIMAL_OR_BELL =
  "(?<!(?:새|매미|귀뚜라미|벌레|개구리|닭|까마귀|뻐꾸기|부엉이|고양이|늑대|종|벨|알람|전화)(?:들)?(?:이|가|은|는|의)?\\s+(?:[가-힣]+\\s+)?)";
const HEARTBEAT = "(?:심장|가슴|맥박)(?:이|은|도)?\\s*";
/** 칼과 검. '검은 우산', '점검', '머리칼', '칼같이'는 아니다. */
const BLADE = `${START}(?:(?:장|대|단|마|보|쌍|목|진|성|흑|명)?검|(?:식|부엌|단|장|커터)?칼(?!\\s*같))(?:날|끝|집|자루)?(?:이|을|의|과|도|만|에|로|으로)?${END}`;
const GUN = `${START}(?:권|장|소|기관|엽|저격|산탄|기관단)?총`;

function cue(label: string, ...patterns: readonly string[]): ScriptCue {
  return Object.freeze({ label, pattern: new RegExp(patterns.join("|"), "giu") });
}

export const SCRIPT_CUES: Readonly<Record<ScriptCueId, ScriptCue>> = Object.freeze({
  cry: cue(
    "울다",
    `${ANIMAL_OR_BELL}${START}(?:엉엉|펑펑|흑흑)?(?:울(?:고|며|면|다|었|어|음|먹|컥|부짖|상|적|던|지(?!\\s*않)|기|까|자|게|려고|려는|\\s+것)|운다|우는|웁니다)`,
    "눈물|흐느끼|흐느껴|흐느낀|훌쩍|오열|통곡",
    "\\b(?:cry|cries|cried|crying|sob(?:s|bed|bing)?|weep(?:s|ing)?|wept|teary)\\b",
    "\\b(?:in|into|with|through|her|his|their) tears\\b|\\b(?:a|single) tear\\b",
  ),
  grief: cue(
    "슬픔",
    "슬프(?!지)|슬픔|슬픈|슬퍼|슬펐|비탄|비통|애통|침통|절망|주저앉|서러|서럽|서글",
    "\\b(?:sad|sadly|sadness|sorrow(?:ful)?|grief|grieving|despair|heartbroken|mourn(?:s|ing)?)\\b",
  ),
  startle: cue(
    "놀람",
    "경악|놀라(?!운|울|움|웠|워|지\\s*않)|놀란|놀랐|놀랄(?!\\s*만)|깜짝(?!할)|충격|소스라|화들짝|흠칫|휘둥그|말문이 막",
    `${HEARTBEAT}(?:쿵|덜컥|철렁|내려앉)|숨(?:이|결이|을)?\\s*(?:멎|멈추|멈춘|삼키|삼킨|들이켜|들이켠)`,
    "\\b(?:shock(?:ed)?|startl(?:e|es|ed|ing)|gasp(?:s|ed|ing)?|stunned|horrified|surprise[ds]?|flinch(?:es|ed|ing)?)\\b",
  ),
  anger: cue(
    "분노",
    "분노|격분|격노|짜증|노려보|노려본|노려봤|째려|버럭|호통|고함|이를 갈",
    `${START}화(?:가\\s*(?:나(?=서|고|게|면|다|는|며|${END})|난|났|치)|를\\s*(?:내|낸|냈|버럭)|난|났|나(?=서|고|게|면|다|${END})|내(?=고|며|는|다|어|지|면)|낸|냈)`,
    "주먹(?:을|에|이)?\\s*(?:(?:꽉|꼭|불끈|힘껏|세게)\\s*)?(?:쥐|쥔|움켜|힘)",
    "\\b(?:angry|angrily|anger|furious(?:ly)?|rage|enraged|glar(?:e|es|ed|ing)|scowl(?:s|ed|ing)?)\\b",
  ),
  smile: cue(
    "웃다",
    `(?:${START}|함박|눈)웃(?:는|고|으|었|음(?!기)|다|자|네|어(?!른))`,
    "미소(?!년|녀)|행복(?!하지\\s*(?:않|못))|기쁨|기쁘(?!지)|기쁜|기뻐|기뻤|환호|신나|신난|신이 나|즐겁(?!지)|즐거",
    "\\b(?:smil(?:e|es|ed|ing)|laugh(?:s|ed|ing|ter)?|grin(?:s|ned|ning)?|giggl(?:e|es|ed|ing)|happy|happily|joy(?:ful)?|cheer(?:s|ed|ing)?|delighted)\\b",
  ),
  resolve: cue(
    "결의",
    "다짐(?<!주먹다짐)|결심|각오|맹세|반드시|기필코|이를 악|결의에 찬|포기하지 않|포기 못|물러서지 않",
    "\\b(?:determined|determination|resolves?|resolved|vow(?:s|ed)?|swears?|never give up)\\b",
  ),
  fear: cue(
    "겁",
    `${START}겁(?:(?:이|을|에|도|은)?${END}|나(?!지)|난|났|내(?!지)|낸|먹|쟁이|주|질)|무서|무섭(?!지)|두려|두렵(?!지)|공포|비명|소름|오싹|벌벌`,
    "\\b(?:afraid|scared|terrified|frightened|fear|scream(?:s|ed|ing)?)\\b",
  ),
  flutter: cue(
    "설렘",
    `설레|설렌|두근|콩닥|수줍|얼굴이 붉|떨리는 마음|${HEARTBEAT}(?:[가-힣]+\\s+)?(?:뛰|뛴)`,
    "\\b(?:flutter(?:s|ed|ing)?|blush(?:es|ed|ing)?)\\b",
  ),
  fight: cue(
    "싸움",
    "결투|격투|난투|전투(?!적|복|화|기)|타격|맞붙|덮치|덮친|덤벼|덤비|내리치|내려친|후려|걷어차|걷어찬|휘두르|휘두른|휘둘|공격(?!적)",
    "(?<!(?:코를|하늘을|허를)\\s*)(?:찌르|찌른|찔러|찔렀)|주먹(?:(?:을|이)\\s*(?:날|휘|뻗|내지|내질|꽂)|질|다짐|으로)",
    "때(?:리(?=고|며|는|던|려|자|다|면)|린|렸|려(?!\\s*치))",
    `싸(?:우(?=고|며|는|던|다|자|면|려)|운|웠)|(?<!눈|물|말|기|닭|물총\\s?)싸움|${START}베어\\s*(?:넘|버|내|낸)|${START}퍽${END}`,
    "\\b(?:fight(?:s|ing)?|fought|punch(?:es|ed|ing)?|kick(?:s|ed|ing)?|slash(?:es|ed|ing)?|stab(?:s|bed|bing)?|attack(?:s|ed|ing)?|battle|duel)\\b",
  ),
  blade: cue(
    "칼",
    `${BLADE}${NEAR}(?:뽑|겨누|겨눈|겨눴|휘두|휘둘|들이대|들이민|들이밀|찌르|찌른|찔|베어|벤다|내리치|치켜|빼들|빼 들|부딪|맞부딪|날아)`,
    `${START}(?:칼(?:부림|싸움|잡이)|검술)`,
    "\\b(?:draw(?:s|n|ing)?|drew|swing(?:s|ing)?|swung|raise[sd]?|clash(?:es|ed|ing)?)\\b[^.!?]{0,16}\\b(?:swords?|blades?|daggers?|knife|knives)\\b|\\bsword ?fight",
  ),
  blast: cue(
    "폭발·큰 소리",
    "(?<!(?:분노|화|감정|울분|웃음|울음|인기)(?:가|이)?\\s*)폭발(?!적)|폭파|박살|충돌|산산조각",
    `(?<!${HEARTBEAT})${START}(?:쾅|콰앙|쿵(?!\\s*내려))${END}`,
    "\\b(?:explo(?:de|des|ded|ding|sion)|crash(?:es|ed|ing)?|slam(?:s|med|ming)?|boom|bang)\\b",
  ),
  shoot: cue(
    "총을 쏘다",
    `${GUN}(?:을|이|으로)?${NEAR}(?:쏘|쏜|쐈|발사|당기|당긴)|총성|총격|방아쇠`,
    "\\b(?:shoots|gunshots?|gunfire|pulls? the trigger)\\b",
  ),
  aim: cue("총을 겨누다", `${GUN}(?:을|으로)?${NEAR}(?:겨누|겨눈|겨눴)`, "\\b(?:points?|pointed|pointing|aims?|aimed|aiming) (?:a|the|his|her) (?:gun|pistol|rifle)\\b"),
  run: cue(
    "달리다",
    `${START}달(?:리(?:고|며|면서|는|던|기(?=\\s*시작)|자|다${END})|린다|려(?!\\s*있))|(?<=(?:을|를|로|힘껏|빨리)\\s+)달렸`,
    `(?<!${HEARTBEAT}(?:[가-힣]+\\s+)?)${START}(?:뛰(?=고|며|는|던|다|자|었|기|쳐)|뛴다|뛰어(?!난|나(?!가|간|갔|오|온|왔|와)))`,
    "도망|쫓|추격|질주|돌진|도약|내달",
    "(?<!\\b(?:tears?|blood|water|sweat)\\s+)\\b(?:runs?|ran)\\s+(?:away|off|after|toward|towards|into|through|across|up|down|past|for|to)\\b|\\brunning\\b(?!\\s+(?:a|an|the)\\b)",
    "\\b(?:sprint(?:s|ed|ing)?|dash(?:es|ed|ing)?|chas(?:e|es|ed|ing)|flee(?:s|ing)?|fled)\\b",
  ),
  detail: cue("가까이 볼 곳", "눈빛|눈동자|동공|숨결|입술|손끝|속눈썹", "\\b(?:pupils|eyelashes|fingertips?)\\b"),
  place: cue(
    "장소",
    `${START}(?:밤)?(?:거리|시장)${PARTICLE}`,
    `${START}(?:[가-힣]{1,4})?(?:골목|교실|학교|복도|옥상|운동장|광장|공원|마을|도시|들판|해변|바닷가|부엌|거실|병원|카페|식당|사무실|도서관|체육관|놀이터|정류장|주차장|지하실|승강장|궁궐|성벽)${PARTICLE}`,
    `${START}(?:[가-힣]{1,5}(?<![지구번통무면검배단악영용]))?역(?:에서|으로|까지|\\s*앞)|숲(?:속|에서|길|으로)`,
    "\\b(?:street|alley|classroom|school|hallway|corridor|rooftop|square|market|station|park|forest|beach|village|city|castle|cafe|restaurant|hospital|office|kitchen|library|playground)\\b",
  ),
  shift: cue(
    "장면 전환",
    "장면\\s*전환|잠시\\s*(?:후|뒤)|다음\\s*날|이튿날|며칠\\s*(?:후|뒤)|(?:몇|한|두|세|\\d+)\\s*(?:시간|년|달|주|개월)\\s*(?:후|뒤)|같은 시각",
    "(?:^|[.!?[(:]\\s*)\\s*한편(?=[,\\s]|$)",
    "\\b(?:meanwhile|the next (?:day|morning)|later that (?:day|night)|(?:years|months|days|hours) later|scene change)\\b",
  ),
  gun: cue(
    "총",
    `${GUN}(?:(?:이|을|은|의|과|도|만|에|으로)${END}|${END}(?!\\s*(?:\\d|몇|[한두세네]\\s|다섯|여섯|일곱|여덟|아홉|열)))`,
    `${START}권?총(?:알|성|구|소리|격|잡이)`,
    "\\b(?:guns?|pistol|rifle|revolver|gunshots?|gunfire)\\b",
  ),
  crisis: cue("위기", `${START}위기`, "\\b(?:crisis|danger)\\b"),
  rain: cue(
    "비",
    `(?<![을를]\\s*)${START}(?:봄|여름|가을|겨울|이슬|가랑|보슬|부슬|장맛|밤|찬)?비(?:가|를|는|에|와|도|만|까지|처럼|속|속에서)?${END}(?!\\s*(?:그치|그친|그쳤|갠|개고|개인))`,
    `${START}비(?:바람|구름)|빗(?:방울|소리|물|줄기|속|길|발)|소나기|장마|폭우|호우`,
    "\\b(?:rain(?:s|ed|ing|y)?|raindrops?|drizzl(?:e|es|ing)|downpour)\\b",
  ),
  cold: cue(
    "추위",
    `겨울|눈보라|차(?:갑|가(?:운|워|웠|움|우))|${START}서리(?:가|를|에|도)?${END}|바람이 차(?:다|고|가)|추위|추운|한파`,
    "\\b(?:winter|snowstorm|blizzard|frost|freezing)\\b",
  ),
  day: cue("낮", `${START}(?:한|대)?낮(?:이|의|과|도|만|에|에는|에도|부터|까지)?${END}`, "\\b(?:daytime|noon|midday|daylight)\\b"),
  night: cue(
    "밤",
    `${START}(?:한|오늘|어젯|그날|봄|여름|가을|겨울|첫)?밤(?:${PARTICLE}|${COPULA})`,
    `${START}한?밤(?:하늘|거리|길|새|늦|중|마다|낮|바다|공기|풍경)|심야|자정`,
    "\\b(?:night|nighttime|midnight)\\b",
  ),
  rest: cue(
    "쉬다",
    `(?<!숨(?:을|만|도|조차)?\\s*(?:[가-힣]+\\s+)?)${START}(?:쉬(?=고|며|면서|었|자|던|는(?!\\s*시간))|쉰다)`,
    "\\b(?:resting|relax(?:es|ed|ing)?)\\b",
  ),
  home: cue(
    "집",
    `${START}(?:우리|빈|시골|외갓|친구|부잣|초가|기와|옆|이웃|자기)?집(?:${PARTICLE}|${COPULA})`,
    `${START}집(?:안|앞|밖|마당|들이)`,
    "\\b(?:home|house)\\b",
  ),
  street: cue("거리", `${START}(?:밤)?거리${PARTICLE}`, "\\bstreets?\\b"),
  dream: cue(
    "꿈",
    `${START}(?:태|개|봄)?꿈(?:${PARTICLE}|${COPULA})|${START}꿈(?:속|결|같|꾸|꾼|꿨)|악몽`,
    "\\b(?:dream(?:s|ed|ing|y)?|nightmare)\\b",
  ),
});

/** 낱말이 나온 횟수. */
export function countScriptCue(text: string, id: ScriptCueId): number {
  return text.match(SCRIPT_CUES[id].pattern)?.length ?? 0;
}

export function hasScriptCue(text: string, id: ScriptCueId): boolean {
  return countScriptCue(text, id) > 0;
}

/** 낱말표의 한 칸. 다른 낱말에 섞일 일이 없는 말은 글자 그대로 적는다. */
export type ScriptKeyword = string | ScriptCue;

export const scriptKeywordLabel = (keyword: ScriptKeyword): string => (typeof keyword === "string" ? keyword : keyword.label);

export function countScriptKeyword(text: string, keyword: ScriptKeyword): number {
  if (typeof keyword !== "string") return text.match(keyword.pattern)?.length ?? 0;
  const pieces = text.split(keyword);
  if (!/^[a-z]/u.test(keyword)) return pieces.length - 1;
  // 영어 낱말은 앞뒤에 글자가 이어지면 다른 낱말이다. 'sigh'와 'sight'.
  return pieces.slice(1).filter((after, index) => !/[a-z]$/u.test(pieces[index]!) && !/^[a-z]/u.test(after)).length;
}
