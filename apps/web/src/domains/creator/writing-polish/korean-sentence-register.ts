/**
 * 한국어 대사 한 문장의 말투를 말끝으로 가른다.
 *
 * 형태소 분석을 하지 않는다. 그래서 확실한 말끝만 단정하고, 이름씨로 끝난 말("어머니!"),
 * 외침("헉!"), 말이 이어지는 중인 문장("비가 와서")은 "neutral"로 남긴다. 틀리게 단정하면
 * 작가가 멀쩡한 대사를 고치게 되지만, 모른다고 하면 그런 일이 없다.
 */

export type SpeechRegister = "banmal" | "haeyo" | "hapsyo" | "haoche" | "archaic";

const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;

/** 한글 음절의 받침 번호(유니코드 차례). 말끝이 줄기의 받침을 가리는 규칙에 쓴다. */
const FINAL = {
  nieun: 4, nieunHieut: 6, digeut: 7, rieul: 8, rieulHieut: 15, bieup: 17, bieupSiot: 18, ssangSiot: 20, ieung: 21, jieut: 22,
  tieut: 25, hieut: 27,
} as const;

/** `ending` 바로 앞 글자의 받침이 `finals`에 있으면 참. 예: "합" + "니다". */
function followsFinal(text: string, ending: string, ...finals: readonly number[]): boolean {
  if (!text.endsWith(ending)) return false;
  const code = text.charCodeAt(text.length - ending.length - 1);
  return code >= HANGUL_FIRST && code <= HANGUL_LAST && finals.includes((code - HANGUL_FIRST) % 28);
}

/** 문장 끝의 부호·닫는 따옴표·웃음과 울음 표시를 떼어 낸다. */
export function cleanSentenceTail(sentence: string): string {
  return sentence.trim().replace(/[\s.!?…~,"'”’)\]』」ㅋㅎㅠㅜ♥♡★☆]+$/gu, "");
}

/** 외침과 소리 흉내("으아악", "쏴아아"). */
const EXCLAMATION = /^(?:[으크꺄끄아악앗앙우와오억어헉흑흐하히호후이잉에엥휴윽읏욱얏]+|[가-힣]아{2,})$/u;

/** "필요", "수요"처럼 '요'로 끝나는 이름씨. */
const YO_NOUN = /(?:필요|중요|개요|소요|[중행기]가요|동요|민요|요요|수요|강요|주요|(?:^|\s)[일월화목금토]요)$/u;

const ARCHAIC_END = /(?:느냐|(?<!\s)거라|너라|도다|노라|이니라|로다|렷다|지어다|나이다)$/u;
const HAOCHE_END = /(?:하오|[가-힣][시지]오|(?<!바)이오|니오|라오|다오|구려|지\s?마오|되오|보오|주오|[먹죽잡]소)$/u;

/** 끝 글자만 보면 말끝 같지만 이름씨나 어찌씨인 말. */
const NOUN_LIKE_END = new RegExp(
  `(?:${[
    "어머니|할머니|언니|주머니|비구니",
    "편지|강아지|송아지|망아지|바지|반지|가지|아버지|할아버지|(?<!\\s)거지|돼지|먼지|휴지|엄지|단지|잡지|의지|경지|성지|묘지|기지|표지|까지",
    "페이지|메시지|이미지|소시지|오렌지|유지|금지|방지|정지|중지|폐지|감지|저지",
    "바다|수다|판다|소다|베란다|캐나다|보다|마다",
    "동네|그네|(?:^|\\s)[너얘걔쟤]네",
    "노래|미래|모래|고래|빨래|거래|원래|본래|술래|몰래|(?:^|\\s)(?:오래|아래|나래)",
    "영어|국어|한국어|일본어|외국어|상어|문어|단어|언어|용어|악어|인어|연어|잉어|붕어|장어|방어|은어",
    "분야|광야|심야|(?<![몇한두세네섯곱덟홉열]\\s?)시야",
    "(?:^|\\s)(?:이해|오해|피해|방해|손해|올해|새해|동해|서해|남해|화해|항해|견해|침해|재해)",
    "육아",
    "샤워|파워|타워|플라워|배려|우려|고려|격려|염려|장려|독려|심려|반려",
  ].join("|")})$`,
  "u",
);

/** 말이 아직 끝나지 않은 꼴("했으니까", "와서", "해야", "보니"). */
const LINKING_END =
  /(?:더니|보니|으니|으면|다면|라면|려면|면서|[아어여와가해라]서|려고|도록|거나|든지|[는은을]지|할지|될지|갈지|지만|으며|므로|[아어여해가와봐돼서줘져내라]야|그런데|근데|(?:^|\s)한데|가운데|군데)$/u;

/** "가"·"와"는 토씨("내가", "너와")일 때가 많아, 움직씨가 분명할 때만 말끝으로 본다. */
const GO_COME_END =
  /(?:(?:^|\s)[가와]|나가|들어[가와]|돌아[가와]|올라[가와]|내려[가와]|따라[가와]|가져[가와]|데려[가와]|찾아[가와]|걸어[가와]|뛰어[가와]|지나가|다가[가와]|넘어[가와]|건너[가와]|도망가|물러가|잘가|나와)$/u;

/** 이음 없이 문장을 닫는 반말 말끝. */
const BANMAL_END = new RegExp(
  `(?:${[
    "거든|구나|더라|란다|말라|아니|(?:^|\\s|지)마|(?:^|\\s|물러)서|[가-힣]혀",
    "[해야어아지냐네다래줘봐둬워켜져쳐춰돼꿔눠껴겨려펴놔]",
    "[다라냐자]고",
    "아파|고파|나빠|바빠|기뻐|슬퍼|예뻐|이뻐",
    "몰라|달라|빨라|골라|올라|눌러|불러|질러|굴러|들러|서둘러",
    "떠나|일어나|만나|태어나|신나|화나|혼나|끝나|겁나|깨어나|물러나|짜증나|생각나|빛나",
    "힘내|보내|꺼내|끝내|해내|이겨내",
  ].join("|")})$`,
  "u",
);

/** 해라체 시킴꼴 "-아라/-어라". "나라·카메라"처럼 이름씨가 되는 짧은 꼴은 뺀다. */
const COMMAND_END = /(?:[해봐줘와서써꺼떠둬눠놔져쳐켜껴겨펴텨뎌셔여혀춰워려러가하되]라|[가-힣][아어여]라|지\s?마라|(?:떠|일어|만|물러|깨어)나라|[보꺼끝힘]내라)$/u;

/** 함께하자는 말 "-자". '자'로 끝나는 이름씨가 많아 움직씨 줄기를 적어 둔다. */
const PROPOSAL_END = new RegExp(
  `(?:${[
    "하자|(?<!참)가자|먹자|쓰자|놀자|앉자|나자|내자|두자|말자|걷자|뛰자|숨자|찾자|잊자|믿자|넣자|열자|닫자|살자|죽자|되자|웃자|울자|자자",
    "(?:^|\\s|[어아해려])보자",
    "(?:\\s|[해봐와어아놔려여겨])주자",
    "기다리자|달리자|내리자|때리자|버리자|돌리자|올리자|살리자|말리자|알리자|그리자",
    "르자|움직이자|죽이자|줄이자|모이자|마시자|싸우자|지우자|세우자|비우자|태우자|키우자|채우자|치우자|깨우자|외우자",
    "지키자|비키자|시키자|버티자|이기자|맡기자|즐기자|옮기자|넘기자|숨기자|남기자|부수자|던지자|헤어지자",
  ].join("|")})$`,
  "u",
);

/**
 * 이름만 부르거나 이름으로 끝난 말. "민지"의 '지'와 "지아"의 '아'는 말끝이 아니다.
 * 반말 "-아"는 받침 있는 줄기에 붙으므로("좋아", "참아") 받침이 없으면 이름이나 이름씨다("러시아").
 */
function endsWithName(text: string): boolean {
  return (
    /(?:^|\s)[가-힣]?[민은수예현윤연영혜]지$/u.test(text) ||
    followsFinal(text, "아", 0) ||
    (/(?:^|\s)[^안\s]아$/u.test(text) && followsFinal(text, "아", FINAL.nieun, FINAL.ieung))
  );
}

const NAMELIKE_GA = /(?:누군가|언젠가|어딘가|뭔가|무언가|전문가)$/u;

function isHapsyo(text: string): boolean {
  return (
    followsFinal(text, "니다", FINAL.bieup) ||
    followsFinal(text, "니까", FINAL.bieup) ||
    (followsFinal(text, "시다", FINAL.bieup) && !text.endsWith("접시다")) ||
    /(?:십시오|옵소서|올시다)$/u.test(text)
  );
}

/** "-소"는 받침 있는 줄기에만 붙는다. 그래서 "장소·정류소·주소"와 갈린다. */
function isHaoche(text: string): boolean {
  return (
    HAOCHE_END.test(text) ||
    followsFinal(
      text, "소",
      FINAL.ssangSiot, FINAL.bieupSiot, FINAL.nieunHieut, FINAL.rieulHieut, FINAL.hieut, FINAL.jieut, FINAL.tieut, FINAL.digeut,
    )
  );
}

function isBanmal(text: string, asks: boolean): boolean {
  // 띄어 쓴 "다"(모두)와 "래"가 아닌 홀로 선 한 글자는 말끝이 아니다.
  if (/(?:^|\s)다$/u.test(text)) return false;
  if (GO_COME_END.test(text) || COMMAND_END.test(text) || PROPOSAL_END.test(text)) return true;
  if (followsFinal(text, "가", FINAL.nieun)) return !NAMELIKE_GA.test(text);
  // "빠질 걸"처럼 띄어 쓰거나 "할께"처럼 잘못 적은 꼴도 같은 말끝이다.
  if (["까", "게", "걸", " 걸"].some((ending) => followsFinal(text, ending, FINAL.rieul))) return true;
  if (followsFinal(text, "께", FINAL.rieul)) return !text.endsWith("들께");
  if (followsFinal(text, "데", FINAL.nieun)) return true;
  if (followsFinal(text, "나", FINAL.ssangSiot, FINAL.bieupSiot, FINAL.tieut, FINAL.hieut, FINAL.nieunHieut, FINAL.jieut)) return true;
  // "대"와 "군"은 이름씨("무대", "장군")가 많아, 풀이말에 붙은 꼴만 본다.
  if (followsFinal(text, "대", FINAL.ssangSiot, FINAL.hieut, FINAL.nieunHieut) || /[는한간온된준]대$/u.test(text)) return true;
  if (
    followsFinal(text, "군", FINAL.ssangSiot, FINAL.bieupSiot, FINAL.hieut, FINAL.nieunHieut, FINAL.jieut, FINAL.tieut) ||
    /[는이하쁘르크]군$/u.test(text)
  ) return true;
  // "-니"는 묻는 말일 때만 말끝이다("뭐 하니?"). 그 밖에는 이어지는 말일 수 있다.
  if (text.endsWith("니")) return asks || /(?:^|\s)아니$/u.test(text);
  return BANMAL_END.test(text);
}

function classifyText(text: string, asks: boolean): SpeechRegister | "neutral" {
  // "끝났습니다, 대표님", "같이 가요, 민지야"처럼 부르는 말이 뒤에 붙으면 그 앞이 말끝이다.
  const called = /^(.+)[,，]\s*([^,，]{1,8})$/u.exec(text);
  if (called) {
    const before = cleanSentenceTail(called[1]!);
    // "어, 잠깐"의 "어"는 말끝이 아니라 부르는 소리다.
    const said = before.length > 2 ? classifyText(before, asks) : "neutral";
    if (said !== "neutral" && (/^\S+[아야]$/u.test(called[2]!) || classifyText(called[2]!, false) === "neutral")) return said;
  }

  if (/^(?:네|예|아니오)$/u.test(text)) return "haeyo";
  if (/^(?:응|어|어어|그래|야)$/u.test(text)) return "banmal";
  if (text.length <= 1 || EXCLAMATION.test(text.replace(/\s+/gu, ""))) return "neutral";

  if (isHapsyo(text)) return "hapsyo";
  if (ARCHAIC_END.test(text)) return "archaic";
  if (isHaoche(text)) return "haoche";
  if (/[요죠]$/u.test(text)) return YO_NOUN.test(text) ? "neutral" : "haeyo";
  if (endsWithName(text) || NOUN_LIKE_END.test(text) || LINKING_END.test(text)) return "neutral";
  return isBanmal(text, asks) ? "banmal" : "neutral";
}

/** 대사 한 문장의 말투. 말끝만으로 알 수 없으면 "neutral". */
export function classifyKoreanSentenceRegister(sentence: string): SpeechRegister | "neutral" {
  return classifyText(cleanSentenceTail(sentence), /\?[^가-힣]*$/u.test(sentence));
}
