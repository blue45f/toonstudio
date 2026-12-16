import { fortuneKstDate, resolveFortuneBirth } from "./fortune-calendar";
import { ELEMENT_LUCK, ELEMENT_NAMES_KO, TIME_SLOTS, buildTarotCard, characterOf, curateTitles, dailySeed, getFallbackCompatibilityInterpretation, getFallbackPrescription, getFallbackSajuInterpretation, getFallbackTarotInterpretation, getFallbackTarotSpread, getFallbackTodayInterpretation, getFallbackZodiacInterpretation, getGenresBySaju, getGenresByTarot, getGenresByTenGod, parsePanels, seededRandom, type CurateTitleLike, type FortuneCharacter, type FortuneTextGenerator, type TodayFortuneResult } from "./fortune-engine-data";
import { analyzeCompatibility, analyzeSaju, analyzeTodayByIljin, analyzeYearLuck, todayCategoryScores } from "./saju-analysis";
import { calculateSaju, type SajuResult } from "./saju-utils";
import { getZodiacSign, genresByZodiacElement, ZODIAC_ELEMENT_COLOR } from "./zodiac";

export { CHARACTERS, curateTitles, dailySeed, fortuneMajorArcanaCatalog, getCharacters, parsePanels, seededRandom } from "./fortune-engine-data";
export type { CurateTitleLike, FortuneCharacter, FortunePanel, FortunePanelLine, FortuneTextGenerator, TarotCard, TodayFortuneResult } from "./fortune-engine-data";

/* ── 메인 엔진(각 운세 한 판) ───────────────────────────────────────────── */
// 각 draw* 는 LLM 가공기(generateText)와 카탈로그(catalog)를 받아 한 판을 완성한다.
// generateText 가 없거나 throw 하면 결정적 폴백 콘티를 쓴다(항상 panels 가 채워짐).

async function withInterpretation(
  generateText: FortuneTextGenerator | undefined,
  type: string,
  dataText: string,
  character: FortuneCharacter,
  fallback: () => string,
): Promise<string> {
  if (!generateText) return fallback();
  try {
    return await generateText(type, dataText, character);
  } catch {
    return fallback();
  }
}

export async function drawTarot<T extends CurateTitleLike>(
  catalog: T[],
  characterId: string,
  cardIdx = 0,
  spread: "one" | "three" = "one",
  generateText?: FortuneTextGenerator,
  referenceDate?: string,
) {
  const character = characterOf(characterId);
  // Freeze the reference day before any async interpretation; legacy defaults are unchanged.
  const date = referenceDate === undefined ? fortuneKstDate() : resolveFortuneBirth({ date: referenceDate }).solarDate;
  const day = `${date}:${characterId}`;

  if (spread === "three") {
    const positions = ["과거", "현재", "미래"];
    const used = new Set<number>();
    const cards = positions.map((position, i) => {
      let c = buildTarotCard(`${day}:tarot3:${cardIdx}:${i}`);
      let salt = 0;
      while (used.has(c.id) && salt < 30) {
        salt += 1;
        c = buildTarotCard(`${day}:tarot3:${cardIdx}:${i}:${salt}`);
      }
      used.add(c.id);
      return { ...c, position };
    });
    const present = cards[1];
    const recommendations = curateTitles(catalog, getGenresByTarot(present));

    const text = cards
      .map((c) => `[${c.position}] ${c.name}(${c.type === "upright" ? "정방향" : "역방향"}) — ${c.keywords.slice(0, 3).join(", ")}`)
      .join("\n");
    const interpretation = await withInterpretation(
      generateText, `3카드 타로 스프레드(과거·현재·미래)`, text, character,
      () => getFallbackTarotSpread(cards, character),
    );

    return {
      character,
      card: present, // 공유/하위호환용 대표 카드(현재)
      cards,
      spread: "three" as const,
      interpretation,
      panels: parsePanels(interpretation, character.id),
      recommendations,
    };
  }

  const card = buildTarotCard(`${day}:tarot:${cardIdx}`);
  const recommendations = curateTitles(catalog, getGenresByTarot(card));

  const interpretation = await withInterpretation(
    generateText, `오늘의 타로 운세`,
    `뽑힌 카드: ${card.name} (${card.type === "upright" ? "정방향" : "역방향"})\n키워드: ${card.keywords.join(", ")}`,
    character,
    () => getFallbackTarotInterpretation(card, character),
  );

  return {
    character,
    card,
    cards: [{ ...card, position: "오늘" }],
    spread: "one" as const,
    interpretation,
    panels: parsePanels(interpretation, character.id),
    recommendations,
  };
}

export async function drawSaju<T extends CurateTitleLike>(
  catalog: T[],
  birthDate: string,
  birthTime?: string,
  gender = "none",
  characterId = "ara",
  generateText?: FortuneTextGenerator,
) {
  const character = characterOf(characterId);
  const sajuResult: SajuResult = calculateSaju(birthDate, birthTime);
  const analysis = analyzeSaju(sajuResult);

  const recommendedGenres = getGenresBySaju(sajuResult);
  const recommendations = curateTitles(catalog, recommendedGenres);

  const tg = analysis.tenGodCounts;
  const sajuText = `
        생년월일시: ${birthDate} ${birthTime || "시간 모름"} (${gender === "male" ? "남성" : gender === "female" ? "여성" : "성별 미상"})
        년주 ${sajuResult.yearPillar.kanKorean}${sajuResult.yearPillar.jiKorean} · 월주 ${sajuResult.monthPillar.kanKorean}${sajuResult.monthPillar.jiKorean} · 일주 ${sajuResult.dayPillar.kanKorean}${sajuResult.dayPillar.jiKorean} · 시주 ${sajuResult.hourPillar.kanKorean}${sajuResult.hourPillar.jiKorean}
        [핵심 명리 분석]
        일간(나): ${analysis.dayMasterKan}(${analysis.dayMasterElement}·${analysis.yinYang}) — ${analysis.personality}
        신강/신약: ${analysis.strength}
        십성 분포: 비겁 ${tg.비겁} · 식상 ${tg.식상} · 재성 ${tg.재성} · 관성 ${tg.관성} · 인성 ${tg.인성} (주된 기운: ${analysis.dominantTenGod})
        용신(보완하면 좋은 기운): ${analysis.usefulElement}
        오행 비율: 목 ${sajuResult.elementsRatio.wood}% 화 ${sajuResult.elementsRatio.fire}% 토 ${sajuResult.elementsRatio.earth}% 금 ${sajuResult.elementsRatio.metal}% 수 ${sajuResult.elementsRatio.water}%
        위 명리 분석을 근거로(일간 성향·신강신약·주된 십성·용신을 반드시 녹여), 성격·강점·올해 흐름·조언을 충실히 풀어줘.
      `;
  const interpretation = await withInterpretation(
    generateText, `평생 사주 및 성향 분석`, sajuText, character,
    () => getFallbackSajuInterpretation(sajuResult, character, analysis),
  );

  // 세운 — 올해/내년의 운세(연 간지 vs 일간)
  const kstYear = new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCFullYear();
  const yearLuck = {
    thisYear: analyzeYearLuck(analysis, kstYear),
    nextYear: analyzeYearLuck(analysis, kstYear + 1),
  };

  return {
    character,
    saju: sajuResult,
    analysis,
    yearLuck,
    interpretation,
    panels: parsePanels(interpretation, character.id),
    recommendations,
  };
}

export async function drawTodayFortune<T extends CurateTitleLike>(
  catalog: T[],
  characterId: string,
  birthDate?: string,
  birthTime?: string,
  gender = "none",
  generateText?: FortuneTextGenerator,
) {
  const character = characterOf(characterId);
  const saju = birthDate ? calculateSaju(birthDate, birthTime) : null;
  const analysis = saju ? analyzeSaju(saju) : null;
  const iljin = analysis ? analyzeTodayByIljin(analysis) : null;

  const seed = `${dailySeed(characterId)}:${birthDate ?? "anon"}:${birthTime ?? ""}`;
  const rng = seededRandom(seed);

  let luckyElement: string | null = null;
  let todayData: TodayFortuneResult;
  if (analysis && iljin) {
    luckyElement = analysis.usefulElementEn; // 용신
    const luck = ELEMENT_LUCK[luckyElement];
    todayData = {
      score: iljin.score, // 일진 명리 기반 점수
      color: luck.color,
      direction: luck.direction,
      time: TIME_SLOTS[Math.floor(rng() * TIME_SLOTS.length)],
      luckyNumber: luck.numbers[Math.floor(rng() * luck.numbers.length)],
    };
  } else {
    const score = Math.floor(rng() * 41) + 60;
    const colors = ["금색", "보라색", "청록색", "검은색", "붉은색", "은색", "주황색", "푸른색"];
    const directions = ["동쪽", "서쪽", "남쪽", "북쪽", "남동쪽", "북동쪽", "남서쪽", "북서쪽"];
    todayData = {
      score,
      color: colors[Math.floor(rng() * colors.length)],
      direction: directions[Math.floor(rng() * directions.length)],
      time: TIME_SLOTS[Math.floor(rng() * TIME_SLOTS.length)],
      luckyNumber: Math.floor(rng() * 10),
    };
  }
  const score = todayData.score;

  let recommendedGenres = ["일상", "드라마", "로맨스"];
  if (iljin) {
    recommendedGenres = getGenresByTenGod(iljin.relationTenGod);
  } else if (score < 75) {
    recommendedGenres = ["액션", "스릴러", "느와르"];
  } else if (score < 90) {
    recommendedGenres = ["판타지", "현판", "성장"];
  }

  const recommendations = curateTitles(catalog, recommendedGenres);

  const grounding = analysis && iljin
    ? `\n        [명리 근거]\n        내 일간: ${analysis.dayMasterKan}(${analysis.dayMasterElement}·${analysis.yinYang}), ${analysis.strength} 사주\n        오늘의 일진: ${iljin.todayPillar} → 내 일간과의 관계는 '${iljin.relationTenGod}'\n        오늘의 테마: ${iljin.themeName} — ${iljin.themeFocus}\n        오늘 보완하면 좋은 기운(용신): ${ELEMENT_NAMES_KO[analysis.usefulElementEn]}\n        ※ 위 일진 관계와 테마를 반드시 근거로 삼아 오늘 하루를 구체적으로 풀어줘.`
    : "";
  const todayText = `
        오늘의 종합 운세 지수: ${score}%${gender !== "none" ? ` (${gender === "male" ? "남성" : "여성"})` : ""}
        행운의 컬러: ${todayData.color} / 방향: ${todayData.direction} / 시간: ${todayData.time} / 숫자: ${todayData.luckyNumber}${grounding}
      `;
  const interpretation = await withInterpretation(
    generateText, `오늘의 종합 운세`, todayText, character,
    () => getFallbackTodayInterpretation(todayData, character, iljin),
  );

  return {
    character,
    today: todayData,
    saju,
    analysis,
    iljin,
    categories: iljin ? todayCategoryScores(iljin, rng) : null, // 애정·금전·직장·건강
    luckyElement,
    interpretation,
    panels: parsePanels(interpretation, character.id),
    recommendations,
  };
}

export async function drawZodiac<T extends CurateTitleLike>(
  catalog: T[],
  characterId: string,
  month: number,
  day: number,
  generateText?: FortuneTextGenerator,
) {
  const character = characterOf(characterId);
  const sign = getZodiacSign(month, day);

  const rng = seededRandom(`${dailySeed(characterId)}:zodiac:${sign.id}`);
  const score = Math.floor(rng() * 36) + 62; // 62~97
  const luckyColor = ZODIAC_ELEMENT_COLOR[sign.element];
  const luckyNumber = Math.floor(rng() * 10);

  const recommendations = curateTitles(catalog, genresByZodiacElement(sign.element));

  const text = `
        별자리: ${sign.ko}(${sign.en} ${sign.glyph}) · ${sign.element}의 별자리 · 지배행성 ${sign.ruling}
        성향 키워드: ${sign.traits.join(", ")}
        오늘의 별자리 운세 지수: ${score}% / 행운 컬러: ${luckyColor} / 행운 숫자: ${luckyNumber}
        ※ 위 별자리 성향과 오늘의 기운을 근거로 오늘 하루를 구체적으로 풀어줘.
      `;
  const interpretation = await withInterpretation(
    generateText, `오늘의 별자리 운세`, text, character,
    () => getFallbackZodiacInterpretation(sign, score, luckyColor, character),
  );

  return {
    character,
    zodiac: { ...sign, score, luckyColor, luckyNumber },
    interpretation,
    panels: parsePanels(interpretation, character.id),
    recommendations,
  };
}

export async function drawCompatibility<T extends CurateTitleLike>(
  catalog: T[],
  myBirthDate: string,
  myBirthTime: string | undefined,
  partnerBirthDate: string,
  partnerBirthTime: string | undefined,
  characterId = "ara",
  generateText?: FortuneTextGenerator,
) {
  const character = characterOf(characterId);
  const mySaju: SajuResult = calculateSaju(myBirthDate, myBirthTime);
  const partnerSaju: SajuResult = calculateSaju(partnerBirthDate, partnerBirthTime);

  const compat = analyzeCompatibility(mySaju, partnerSaju);
  const compatibilityScore = compat.score;

  const recommendations = curateTitles(catalog, ["로맨스", "로판", "드라마"]);

  const compatText = `
        나의 일주: ${mySaju.dayPillar.kanKorean}${mySaju.dayPillar.jiKorean} (일간 ${mySaju.dayPillar.kanKorean}·${mySaju.dayPillar.elementKan})
        상대의 일주: ${partnerSaju.dayPillar.kanKorean}${partnerSaju.dayPillar.jiKorean} (일간 ${partnerSaju.dayPillar.kanKorean}·${partnerSaju.dayPillar.elementKan})
        궁합 지수: ${compatibilityScore}% (${compat.grade})
        [명리 궁합 근거]
        ${compat.factors.map((f) => `- ${f}`).join("\n        ")}
        ※ 위 명리 근거(일간 합충·일지 관계·오행 상생상극)를 반드시 녹여 두 사람의 궁합을 풀어줘.
      `;
  const interpretation = await withInterpretation(
    generateText, `두 사람의 찰떡 궁합 분석`, compatText, character,
    () => getFallbackCompatibilityInterpretation(compatibilityScore, character, compat),
  );

  return {
    character,
    mySaju,
    partnerSaju,
    score: compatibilityScore,
    compat,
    interpretation,
    panels: parsePanels(interpretation, character.id),
    recommendations,
  };
}

export async function drawPrescription<T extends CurateTitleLike>(
  catalog: T[],
  query: string,
  characterId: string,
  generateText?: FortuneTextGenerator,
) {
  const character = characterOf(characterId);

  let recommendedGenres = ["일상", "드라마", "치유"];
  if (query.includes("우울") || query.includes("슬픈") || query.includes("울고") || query.includes("외롭")) {
    recommendedGenres = ["로맨스", "성장", "드라마"];
  } else if (query.includes("가벼운") || query.includes("시원한") || query.includes("웃고") || query.includes("킬링")) {
    recommendedGenres = ["개그", "일상", "판타지"];
  } else if (query.includes("스트레스") || query.includes("화나") || query.includes("답답") || query.includes("액션")) {
    recommendedGenres = ["액션", "무협", "학원"];
  }

  const recommendations = curateTitles(catalog, recommendedGenres);

  const dataText = `
        사용자의 마음고민: "${query}"
        분류된 처방 장르: ${recommendedGenres.join(", ")}
      `;
  const interpretation = await withInterpretation(
    generateText, `독서 처방전`, dataText, character,
    () => getFallbackPrescription(query, character),
  );

  return {
    character,
    query,
    interpretation,
    panels: parsePanels(interpretation, character.id),
    recommendations,
  };
}
