/**
 * 5축 극적 전제(Dramatic Premise: 주체·결핍 / 촉발 사건 / 가시적 목표 / 적대 장벽 / 비가역 시한·대가) 매트릭스 진단,
 * 분량별(4·8·16컷) 8비트 서사 척추(Spine) & 텐션 포락선 할당,
 * 1클릭 컷 배분 대본 골격 컴파일러 및 PD·플랫폼 투고용 기획 시놉시스(`.md`) 익스포터.
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type {
  PlotrConsistencyAsset,
  PlotrDraftLength,
  PlotrDocumentState,
  PlotrStoryScope,
} from "./story-beat-types";

export type DramaticPremisePillarId =
  | "protagonist-flaw"
  | "inciting-catalyst"
  | "tangible-goal"
  | "antagonistic-force"
  | "irreversible-stakes";

export interface DramaticPremisePillarAudit {
  readonly id: DramaticPremisePillarId;
  readonly labelKo: string;
  readonly present: boolean;
  readonly strength: number;
  readonly matchedCueKo: string;
  readonly suggestionKo: string;
}

export interface LoglineFivePillarAuditReport {
  readonly logline: string;
  readonly completenessScore: number;
  readonly presentCount: number;
  readonly missingPillarIds: readonly DramaticPremisePillarId[];
  readonly pillars: readonly DramaticPremisePillarAudit[];
  readonly strengthenedLoglineKo: string;
  readonly summaryKo: string;
}

export type NarrativeSpineBeatId =
  | "opening-image"
  | "catalyst-hook"
  | "debate-threshold"
  | "midpoint-reversal"
  | "bad-guys-close-in"
  | "all-is-lost"
  | "climax-choice"
  | "resolution-or-cliffhanger";

export interface AllocatedCutBeatPlan {
  readonly cutNumber: number;
  readonly beatIndex: number;
  readonly beatId: NarrativeSpineBeatId;
  readonly beatLabelKo: string;
  readonly targetTensionScore: number;
  readonly recommendedShotKo: string;
  readonly dramaticGoalKo: string;
}

export interface EpisodeEightBeatArchitecturePlan {
  readonly targetCutCount: number;
  readonly scope: PlotrStoryScope;
  readonly length: PlotrDraftLength;
  readonly averageTargetTension: number;
  readonly peakTargetTension: number;
  readonly endingHookTension: number;
  readonly cuts: readonly AllocatedCutBeatPlan[];
}

interface PillarRuleSpec {
  readonly id: DramaticPremisePillarId;
  readonly labelKo: string;
  readonly weight: number;
  readonly regex: RegExp;
  readonly fallbackBuilder: (doc: PlotrDocumentState) => string;
  readonly suggestionKo: string;
}

function findAssetName(
  assets: readonly PlotrConsistencyAsset[],
  category: PlotrConsistencyAsset["category"],
  index = 0,
): string {
  const filtered = assets.filter((a) => a.category === category && a.name.trim().length > 0);
  return filtered[index]?.name.trim() ?? "";
}

const PILLAR_SPECS: readonly PillarRuleSpec[] = Object.freeze([
  {
    id: "protagonist-flaw",
    labelKo: "주체·결핍",
    weight: 20,
    regex: /(?:주인공|영애|헌터|학생|형사|기사|마법사|의사|신입|작가|소녀|소년|황녀|공녀|회귀|파혼|몰락|추방|무능|고립|빚|기억을\s*잃|최하급)/u,
    fallbackBuilder: (doc) => `벼랑 끝에 몰린 ${findAssetName(doc.assets, "character") || `${doc.helper.genre.trim() || "판타지"}의 주인공`}`,
    suggestionKo: "누가 어떤 결핍·위기 상태에 놓여 있는지 주체를 명시해 주세요.",
  },
  {
    id: "inciting-catalyst",
    labelKo: "촉발 사건",
    weight: 20,
    regex: /(?:돌아온|회귀한|깨어난|발견|마주|초대|사건|납치|붕괴|열린|배신|살해|소환|계약서|단서|징후|비밀을\s*알게)/u,
    fallbackBuilder: (doc) => `예기치 못한 '${doc.helper.trendTags[0] ?? "금지된 단서"}' 사건과 마주한 뒤`,
    suggestionKo: "일상을 깨뜨리는 첫 촉발 사건(회귀·단서·배신 등)을 넣어 주세요.",
  },
  {
    id: "tangible-goal",
    labelKo: "가시적 목표",
    weight: 20,
    regex: /(?:역제안|막아|되찾|복수|탈출|증명|구하|승리|밝히|생존|파괴|독점|계약한|엎는|뒤집|설계한|잠입|추적한|쟁취)/u,
    fallbackBuilder: () => "판세를 뒤집을 역제안을 성사시키려 한다",
    suggestionKo: "주인공이 이번 회차에서 달성하려는 구체적 행동 목표를 동사로 끝맺어 주세요.",
  },
  {
    id: "antagonistic-force",
    labelKo: "적대 장벽",
    weight: 20,
    regex: /(?:공작|황실|마왕|보스|추적자|가문|길드|범인|권력|저주|함정|심문관|교단|재벌|라이벌|감시망|적대|상대)/u,
    fallbackBuilder: (doc) => {
      const rival = findAssetName(doc.assets, "character", 1);
      return rival ? `냉혹한 ${rival}의 견제 속에서` : "거대한 권력자의 감시망 한복판에서";
    },
    suggestionKo: "목표를 가로막는 적대 인물이나 제도적 장벽을 대립항으로 세워 주세요.",
  },
  {
    id: "irreversible-stakes",
    labelKo: "시한·대가",
    weight: 20,
    regex: /(?:직전|오늘|자정|시한|목숨|파멸|대가|시간제한|마지막|죽음|소멸|영원히|봉인|처형|폐위|전부\s*잃|시간\s*안)/u,
    fallbackBuilder: () => "자정 시한 안에 실패하면 모든 퇴로가 영구 봉쇄되는 대가를 걸고",
    suggestionKo: "실패 시 치러야 할 비가역적 대가나 마감 시한(Ticking Clock)을 덧붙여 주세요.",
  },
]);

interface SpineBeatSpec {
  readonly id: NarrativeSpineBeatId;
  readonly labelKo: string;
  readonly baseTension: number;
  readonly shotKo: string;
  readonly goalTemplateKo: string;
}

const EIGHT_BEAT_SPINE: readonly SpineBeatSpec[] = Object.freeze([
  { id: "opening-image", labelKo: "1비트 · 세계관 앵커 & 결핍 제시", baseTension: 36, shotKo: "와이드 설정샷 (Establishing)", goalTemplateKo: "공간 공기와 주인공의 현재 결핍을 한 장의 대비 이미지로 각인해요." },
  { id: "catalyst-hook", labelKo: "2비트 · 촉발 사건 & 균열 점화", baseTension: 58, shotKo: "바스트 샷 · 비대칭 구도", goalTemplateKo: "일상을 깨는 단서·사건이 침투하며 시한이 작동해요." },
  { id: "debate-threshold", labelKo: "3비트 · 딜레마 & 퇴로 차단", baseTension: 52, shotKo: "투샷 대치 · 어깨너머(OTS)", goalTemplateKo: "회피할 수 없는 대가를 확인하고 첫 승부수를 선택해요." },
  { id: "midpoint-reversal", labelKo: "4비트 · 미드포인트 주도권 역전", baseTension: 74, shotKo: "로우 앵글 미디엄 클로즈업", goalTemplateKo: "숨겨진 정보나 역제안이 공개되며 대화 주도권이 뒤집혀요." },
  { id: "bad-guys-close-in", labelKo: "5비트 · 포위망 압박 & 대가 상승", baseTension: 78, shotKo: "더치 틸트 · 압박 클로즈업", goalTemplateKo: "적대 장벽이 반격하며 주인공의 약점을 정면으로 겨눠요." },
  { id: "all-is-lost", labelKo: "6비트 · 최대 위기 & 침묵 정지", baseTension: 86, shotKo: "익스트림 아이 클로즈업", goalTemplateKo: "기존 계획이 무력화되는 절체절명의 정적이 흘러요." },
  { id: "climax-choice", labelKo: "7비트 · 클라이맥스 결단 & 돌파", baseTension: 93, shotKo: "다이나믹 정면 클로즈업", goalTemplateKo: "주인공이 대가를 감수하는 비가역 결단으로 판을 갈라놓아요." },
  { id: "resolution-or-cliffhanger", labelKo: "8비트 · 엔딩 여운 / 클리프행어 훅", baseTension: 95, shotKo: "여백 강조 엔딩 임팩트 컷", goalTemplateKo: "다음 화 열람을 견인하는 반전 질문 또는 완결 카타르시스로 닫아요." },
]);

function targetCutCountForLength(length: PlotrDraftLength): number {
  return length === "short" ? 4 : length === "long" ? 16 : 8;
}

/** 현재 문서의 로그라인(`helper.logline`)을 5대 극적 전제 축으로 정량 진단하고 보강 로그라인을 합성한다. */
export function auditLoglineFivePillarPremise(doc: PlotrDocumentState): LoglineFivePillarAuditReport {
  const rawLogline = doc.helper.logline.trim();
  const contextText = `${rawLogline} ${doc.helper.worldSettingNote.trim()} ${doc.helper.trendTags.join(" ")}`.trim();
  const leadName = findAssetName(doc.assets, "character", 0);
  const rivalName = findAssetName(doc.assets, "character", 1);

  const strengths = new Float64Array(PILLAR_SPECS.length);
  const pillars: DramaticPremisePillarAudit[] = [];
  const missingPillarIds: DramaticPremisePillarId[] = [];
  let presentCount = 0;

  for (let i = 0; i < PILLAR_SPECS.length; i += 1) {
    const spec = PILLAR_SPECS[i]!;
    const directMatch = spec.regex.exec(rawLogline);
    const namedLeadHit = spec.id === "protagonist-flaw" && leadName.length > 0 && rawLogline.includes(leadName);
    const namedRivalHit = spec.id === "antagonistic-force" && rivalName.length > 0 && rawLogline.includes(rivalName);
    const contextMatch = !directMatch ? spec.regex.exec(contextText) : null;

    let strength = 0;
    let matchedCueKo = "";
    if (directMatch || namedLeadHit || namedRivalHit) {
      strength = 1.0;
      matchedCueKo = directMatch?.[0] ?? (namedLeadHit ? leadName : rivalName);
    } else if (contextMatch) {
      strength = 0.45;
      matchedCueKo = `설정 보조(${contextMatch[0]})`;
    }
    strengths[i] = strength;

    const present = strength >= 0.95;
    if (present) presentCount += 1;
    else missingPillarIds.push(spec.id);

    pillars.push({
      id: spec.id,
      labelKo: spec.labelKo,
      present,
      strength: Number(strength.toFixed(2)),
      matchedCueKo,
      suggestionKo: spec.suggestionKo,
    });
  }

  let weightedSum = 0;
  for (let i = 0; i < PILLAR_SPECS.length; i += 1) {
    weightedSum += (strengths[i] ?? 0) * (PILLAR_SPECS[i]?.weight ?? 20);
  }
  const completenessScore = Math.max(0, Math.min(100, Math.round(weightedSum)));

  let strengthenedLoglineKo = rawLogline;
  if (missingPillarIds.length > 0 || strengthenedLoglineKo.length === 0) {
    const p0 = pillars[0]!.present ? "" : PILLAR_SPECS[0]!.fallbackBuilder(doc);
    const p1 = pillars[1]!.present ? "" : PILLAR_SPECS[1]!.fallbackBuilder(doc);
    const p3 = pillars[3]!.present ? "" : PILLAR_SPECS[3]!.fallbackBuilder(doc);
    const p4 = pillars[4]!.present ? "" : PILLAR_SPECS[4]!.fallbackBuilder(doc);
    const p2 = pillars[2]!.present ? "" : PILLAR_SPECS[2]!.fallbackBuilder(doc);

    if (!rawLogline) {
      strengthenedLoglineKo = resolveJosa(`${p0}이(가) ${p1}, ${p3} ${p4} ${p2}.`).replace(/\s+/gu, " ").trim();
    } else {
      const prefixes = [p4, p3, p1].filter((s) => s.length > 0);
      const cleanBase = rawLogline.replace(/[.!?]+$/u, "").trim();
      const subjectPrefix = p0 ? `${p0}, ` : "";
      const goalSuffix = p2 && !pillars[2]!.present ? ` — 결국 ${p2}` : "";
      const preClause = prefixes.length > 0 ? `${prefixes.join(" ")} ` : "";
      strengthenedLoglineKo = `${subjectPrefix}${preClause}${cleanBase}${goalSuffix}.`.replace(/\s+/gu, " ").trim();
    }
  }

  const summaryKo =
    missingPillarIds.length === 0
      ? `로그라인 5대 전제 축이 모두 갖춰졌어요 (${completenessScore}점).`
      : `전제 완성도 ${completenessScore}점 · 보강 권장 축 ${missingPillarIds.length}개(${pillars.filter((p) => !p.present).map((p) => p.labelKo).join("·")})`;

  return {
    logline: rawLogline,
    completenessScore,
    presentCount,
    missingPillarIds,
    pillars,
    strengthenedLoglineKo,
    summaryKo,
  };
}

/** 분량(`short`=4컷, `medium`=8컷, `long`=16컷)과 범위에 맞춰 8비트 서사 척추와 텐션 포락선을 계산한다. */
export function planEpisodeEightBeatArchitecture(doc: PlotrDocumentState): EpisodeEightBeatArchitecturePlan {
  const targetCutCount = targetCutCountForLength(doc.helper.length);
  const scope = doc.helper.scope;
  const beatIndices = new Int32Array(targetCutCount);
  const tensionEnvelope = new Float64Array(targetCutCount);
  const fourCutMap = [0, 1, 5, 7] as const;

  for (let i = 0; i < targetCutCount; i += 1) {
    const bIdx = targetCutCount === 4 ? (fourCutMap[i] ?? 7) : Math.min(7, Math.floor((i * 8) / targetCutCount));
    beatIndices[i] = bIdx;
    const spec = EIGHT_BEAT_SPINE[bIdx]!;
    let tension = spec.baseTension;
    if (bIdx === 7) tension = scope === "oneshot" ? 54 : 96;
    else if (targetCutCount === 16 && i % 2 === 1) tension = Math.min(95, tension + 4);
    tensionEnvelope[i] = tension;
  }

  let sum = 0;
  let peak = 0;
  const cuts: AllocatedCutBeatPlan[] = [];
  for (let i = 0; i < targetCutCount; i += 1) {
    const bIdx = beatIndices[i] ?? 0;
    const spec = EIGHT_BEAT_SPINE[bIdx]!;
    const score = Math.round(tensionEnvelope[i] ?? 50);
    sum += score;
    if (score > peak) peak = score;
    const beatLabelKo =
      bIdx === 7
        ? scope === "oneshot"
          ? "8비트 · 단편 완결 카타르시스 & 여운"
          : "8비트 · 연재 1화 클리프행어 훅"
        : spec.labelKo;
    cuts.push({
      cutNumber: i + 1,
      beatIndex: bIdx,
      beatId: spec.id,
      beatLabelKo,
      targetTensionScore: score,
      recommendedShotKo: spec.shotKo,
      dramaticGoalKo: spec.goalTemplateKo,
    });
  }

  return {
    targetCutCount,
    scope,
    length: doc.helper.length,
    averageTargetTension: Math.round(sum / Math.max(1, targetCutCount)),
    peakTargetTension: peak,
    endingHookTension: Math.round(tensionEnvelope[targetCutCount - 1] ?? 50),
    cuts,
  };
}

export interface CompiledBeatScriptSkeletonResult {
  readonly nextDocument: PlotrDocumentState;
  readonly auditAfter: LoglineFivePillarAuditReport;
  readonly beatPlan: EpisodeEightBeatArchitecturePlan;
}

/** 누락된 로그라인 5축을 보강하고 4·8·16컷 8비트 설계표와 1:1 대응하는 한국어 대본 골격(`rawScript`)을 생성한다. */
export function compileStructuredBeatScriptSkeleton(doc: PlotrDocumentState): CompiledBeatScriptSkeletonResult {
  const auditBefore = auditLoglineFivePillarPremise(doc);
  const effectiveLogline = auditBefore.strengthenedLoglineKo;
  const workingDoc: PlotrDocumentState = { ...doc, helper: { ...doc.helper, logline: effectiveLogline } };
  const beatPlan = planEpisodeEightBeatArchitecture(workingDoc);

  const lead = findAssetName(doc.assets, "character", 0) || "주인공";
  const rival = findAssetName(doc.assets, "character", 1) || "상대역";
  const location = findAssetName(doc.assets, "location", 0) || doc.helper.worldSettingNote.trim() || `${doc.helper.genre.trim() || "판타지"} 핵심 무대`;
  const prop = findAssetName(doc.assets, "prop", 0) || doc.helper.trendTags[0] || "봉인된 회중시계";
  const mood = doc.helper.mood.trim() || "팽팽한 긴장감";

  const lines: string[] = [];
  for (const slot of beatPlan.cuts) {
    const n = slot.cutNumber;
    if (slot.beatIndex === 0) {
      lines.push(resolveJosa(`[컷 ${n}] ${location}. ${mood} 공기 속에서 ${lead}이(가) ${prop}을(를) 내려다본다. (${slot.recommendedShotKo})`), `${lead}: (나레이션) ${effectiveLogline}`);
    } else if (slot.beatIndex === 1) {
      lines.push(resolveJosa(`[컷 ${n}] ${location} 입구가 열리며 ${rival}이(가) 결정적 단서를 들이민다. (${slot.recommendedShotKo})`), `${rival}: "시한이 시작됐어. 지금 선택하지 않으면 퇴로는 영원히 닫혀."`);
    } else if (slot.beatIndex === 2) {
      lines.push(resolveJosa(`[컷 ${n}] ${lead}이(가) ${prop}을(를) 고쳐 쥐며 물러서지 않고 시선을 맞춘다. (${slot.recommendedShotKo})`), `${lead}: "도망칠 생각은 처음부터 없었어. 조건은 내가 다시 정해."`);
    } else if (slot.beatIndex === 3) {
      lines.push(resolveJosa(`[컷 ${n}] ${lead}이(가) 숨겨 둔 역제안 카드를 테이블 위에 꺼내 놓자 공기가 반전된다. (${slot.recommendedShotKo})`), `${lead}: "당신이 감춰 온 진짜 약점, 오늘 밤 내 손으로 직접 증명할게."`);
    } else if (slot.beatIndex === 4) {
      lines.push(resolveJosa(`[컷 ${n}] ${rival}이(가) 반보 다가서며 그림자가 ${lead}의 어깨를 덮는다. (${slot.recommendedShotKo})`), `${rival}: "그 거래의 대가를 감당할 수 있겠나? 실패하면 전부를 잃는다!"`);
    } else if (slot.beatIndex === 5) {
      lines.push(`[컷 ${n}] 정적. ${prop}에 금이 가며 예상치 못한 위기 징후가 번쩍인다. (${slot.recommendedShotKo})`, `${lead}: (나레이션) 준비해 둔 첫 번째 방어선이 눈앞에서 무너져 내렸다.`);
    } else if (slot.beatIndex === 6) {
      lines.push(resolveJosa(`[컷 ${n}] ${lead}이(가) 정면으로 고개를 들어 비가역적 승부수를 선언한다. (${slot.recommendedShotKo})`), `${lead}: "돌이킬 수 없어도 상관없어. 이 판은 지금 여기서 내가 끝낸다!"`);
    } else if (beatPlan.scope === "oneshot") {
      lines.push(resolveJosa(`[컷 ${n}] 폭풍이 지나간 ${location}. ${lead}이(가) 달라진 새벽빛 속에서 ${prop}을(를) 거둔다. (${slot.recommendedShotKo})`), `${lead}: (나레이션) 대가를 치른 끝에야 비로소 내 진짜 시간이 움직이기 시작했다.`);
    } else {
      lines.push(`[컷 ${n}] 암전 직전, 문 너머에서 뜻밖의 진실이 드러나며 ${rival}의 눈동자가 흔들린다. (${slot.recommendedShotKo})`, `${rival}: "설마… 처음부터 진짜 목표는 따로 있었던 건가?"`);
    }
  }

  const nextDocument: PlotrDocumentState = { ...workingDoc, rawScript: lines.join("\n") };
  return { nextDocument, auditAfter: auditLoglineFivePillarPremise(nextDocument), beatPlan };
}

/** PD · 웹툰 플랫폼 투고용 작품 기획 시놉시스 & 8비트 컷 텐션 설계표를 Markdown(`.md`)으로 직렬화한다. */
export function exportEditorialPitchSynopsisMarkdown(doc: PlotrDocumentState): string {
  const audit = auditLoglineFivePillarPremise(doc);
  const plan = planEpisodeEightBeatArchitecture(doc);
  const title = doc.title.trim() || "제목 미정 프로젝트";
  const scopeKo = doc.helper.scope === "oneshot" ? "단편 완결" : "연재 1화 런칭";
  const tagsKo = doc.helper.trendTags.length > 0 ? doc.helper.trendTags.map((t) => `#${t}`).join(" ") : "#오리지널";
  const charRows = doc.assets
    .filter((a) => a.category === "character")
    .map((c) => `- **${c.name}**: ${c.costumeOrMaterial || "주요 등장인물"} ${c.visualNote ? `(${c.visualNote})` : ""}`.trim());
  const pillarRows = audit.pillars.map((p) => `| ${p.labelKo} | ${p.present ? "충족" : "보강 권장"} | ${Math.round(p.strength * 100)}% | ${p.matchedCueKo || p.suggestionKo} |`);
  const beatRows = plan.cuts.map((c) => `| 컷 ${c.cutNumber} | ${c.beatLabelKo} | ${c.targetTensionScore}점 | ${c.recommendedShotKo} | ${c.dramaticGoalKo} |`);

  return [
    `# 작품 기획 시놉시스 — ${title}`,
    "",
    `- **장르 / 타깃 독자**: ${doc.helper.genre || "판타지"} / ${doc.helper.targetReader || "전 연령 웹툰 독자"}`,
    `- **연재 범위 / 목표 분량**: ${scopeKo} / ${plan.targetCutCount}컷 (평균 텐션 ${plan.averageTargetTension}점 · 최고 ${plan.peakTargetTension}점)`,
    `- **분위기 / 트렌드 키워드**: ${doc.helper.mood || "몰입감 중심"} / ${tagsKo}`,
    `- **핵심 로그라인**: ${doc.helper.logline.trim() || audit.strengthenedLoglineKo}`,
    `- **5축 보강 제안 로그라인**: ${audit.strengthenedLoglineKo}`,
    `- **세계관 · 무대 설정**: ${doc.helper.worldSettingNote.trim() || "본편 대본 기준"}`,
    "",
    "## 1. 로그라인 5대 극적 전제 진단표",
    "",
    "| 전제 축 | 판정 | 신호 강도 | 검출 단서 / 보강 가이드 |",
    "| --- | --- | --- | --- |",
    ...pillarRows,
    "",
    "## 2. 주요 등장인물 바이블 요약",
    "",
    ...(charRows.length > 0 ? charRows : ["- 대본에서 등장인물을 추출하면 인물 소개가 자동 수록돼요."]),
    "",
    `## 3. ${plan.targetCutCount}컷 8비트 서사 척추 & 텐션 설계표`,
    "",
    "| 컷 번호 | 서사 비트 | 목표 텐션 | 권장 카메라 샷 | 연출 목표 |",
    "| --- | --- | --- | --- | --- |",
    ...beatRows,
    "",
  ].join("\n");
}
