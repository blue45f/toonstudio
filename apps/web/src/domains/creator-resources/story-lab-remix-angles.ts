import type { AiBlueprintLocale } from "@/domains/creator/public/ai-quick-blueprint";
import {
  buildThreeCutStoryboardSeedPacket,
  deconstructFreshIdeasThesis,
  freshIdeasIdeaBank,
  generateFiveOrthogonalLenses,
  ingestFreshIdeasSources,
  publishSparkHandoffToFreshIdeas,
  stagePendingStudioScriptSeed,
  type FreshIdeaLensCardV2,
  type FreshIdeasSourceItem,
  type FreshIdeasThreeCutStoryboardPacket,
  type PendingStudioScriptSeedPayload,
  type SparkToFreshIdeasHandoffPacket,
  type StoryboardCutCountOption,
} from "@/domains/creator/public/editorial-remix-bridges";
import type { StoryField } from "@/shared/lib/creator-resources";

export type { StoryboardCutCountOption };

export type StoryLabRemixLensId =
  | "contrarian"
  | "vulnerability"
  | "rule-evidence"
  | "tactical-move"
  | "hidden-cost";

export interface StoryLabRemixOption {
  readonly id: StoryLabRemixLensId;
  readonly indexTag: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly obstacle: string;
  readonly stakes: string;
  readonly turn: string;
  readonly ending: string;
}

export function buildStoryLabFreshIdeasAngles(
  story: Readonly<Partial<Record<StoryField, string>>>,
  locale: AiBlueprintLocale,
): readonly StoryLabRemixOption[] {
  const isKo = locale === "ko";
  const hero =
    story.protagonist?.trim() || (isKo ? "주인공" : "the protagonist");
  const goal =
    story.desire?.trim() || (isKo ? "절실한 목표" : "their urgent goal");
  const world =
    story.world?.trim() || (isKo ? "이 세계의 규칙" : "the rules of this world");

  if (isKo) {
    return Object.freeze([
      {
        id: "contrarian",
        indexTag: "01",
        labelKo: "통념 뒤집기",
        labelEn: "Contrarian Flip",
        obstacle: `${hero}를 막아서는 진짜 장벽은 외부 적이 아니라, "${goal}" 자체가 ${world}의 균형을 무너뜨린다는 역설이다.`,
        stakes: `목표를 달성하는 순간 가장 지키려 했던 동료의 신뢰를 영구히 잃는다.`,
        turn: `1화 중반, 조력자로 믿었던 인물이 사실 "${goal}"의 최대 피해자였다는 단서가 드러난다.`,
        ending: `${hero}가 기존의 정공법을 버리고 금기된 역방향 거래를 먼저 제안하며 1화가 끝난다.`,
      },
      {
        id: "vulnerability",
        indexTag: "02",
        labelKo: "균열·약점 오프닝",
        labelEn: "Wound & Crack",
        obstacle: `과거의 실패 트라우마 때문에 결정적 순간마다 ${hero} 스스로 판단을 0.5초 망설인다.`,
        stakes: `이번 기회를 놓치면 ${world}에서 마지막 남은 거처와 이름을 동시에 박탈당한다.`,
        turn: `약점을 숨기려던 거짓말이 현장에서 탄로 나지만, 오히려 그 솔직한 균열이 예상 밖의 동맹을 움직인다.`,
        ending: `완벽한 영웅의 가면을 벗어 던진 직후, 정체불명의 초대장이 발밑에 도착한다.`,
      },
      {
        id: "rule-evidence",
        indexTag: "03",
        labelKo: "세계관 규칙 검증",
        labelEn: "Rule & Proof",
        obstacle: `${world}의 공식 기록과 현장 수치가 서로 어긋나며 누군가 규칙을 조작하고 있음이 밝혀진다.`,
        stakes: `조작 증거를 24시간 안에 입증하지 못하면 ${hero}가 모든 사건의 주범으로 지목된다.`,
        turn: `사소한 영수증·출입 기록 한 줄에서 절대 불가능해 보였던 알리바이의 허점을 찾아낸다.`,
        ending: `조작된 규칙의 진짜 설계자 이름이 적힌 마지막 장부 페이지를 펼치며 화면이 암전된다.`,
      },
      {
        id: "tactical-move",
        indexTag: "04",
        labelKo: "실전 우회 반격",
        labelEn: "Tactical Bypass",
        obstacle: `정면 돌파에 필요한 자원과 권한이 모두 봉쇄된 채 제한 시간만 카운트다운된다.`,
        stakes: `정오 전까지 첫 성과를 증명하지 못하면 "${goal}"으로 가는 유일한 통로가 영구 폐쇄된다.`,
        turn: `모두가 버린 폐기 도구와 ${world}의 사소한 예외 조항을 결합해 30분 만에 우회로를 뚫는다.`,
        ending: `통과는 성공했지만, 우회로를 눈치챈 상위 감시자의 시선이 ${hero}에게 고정된다.`,
      },
      {
        id: "hidden-cost",
        indexTag: "05",
        labelKo: "대가의 사각지대",
        labelEn: "Hidden Cost",
        obstacle: `"${goal}"에 가까워질수록 ${hero}의 기억이나 감각 일부가 조용히 마모되는 숨은 비용이 작동한다.`,
        stakes: `끝까지 멈추지 않으면 목표를 손에 쥐는 날 왜 시작했는지조차 잊게 된다.`,
        turn: `이미 같은 길을 걸었던 선행자의 남겨진 노트를 통해 이 거래의 숨겨진 유지 비용을 목격한다.`,
        ending: `대가를 알면서도 첫 번째 지불에 서명하는 ${hero}의 손끝 클로즈업으로 1화를 닫는다.`,
      },
    ]);
  }

  return Object.freeze([
    {
      id: "contrarian",
      indexTag: "01",
      labelKo: "통념 뒤집기",
      labelEn: "Contrarian Flip",
      obstacle: `The true barrier facing ${hero} is not an outside villain, because achieving "${goal}" directly destabilizes ${world}.`,
      stakes: `Winning the prize means permanently forfeiting the trust of the one ally worth protecting.`,
      turn: `Midway through Episode 1, evidence reveals that their closest mentor was the primary victim of "${goal}".`,
      ending: `${hero} abandons the orthodox plan and proposes a forbidden reverse bargain before cutting to black.`,
    },
    {
      id: "vulnerability",
      indexTag: "02",
      labelKo: "균열·약점 오프닝",
      labelEn: "Wound & Crack",
      obstacle: `An unhealed failure causes ${hero} to hesitate for half a second whenever pressure peaks.`,
      stakes: `Missing this window strips away their last refuge and standing inside ${world}.`,
      turn: `The cover story hiding their flaw collapses in public, yet that raw honesty recruits an unlikely ally.`,
      ending: `Right after dropping the mask, an unsigned summons slides across the floor.`,
    },
    {
      id: "rule-evidence",
      indexTag: "03",
      labelKo: "세계관 규칙 검증",
      labelEn: "Rule & Proof",
      obstacle: `Official ledgers inside ${world} contradict physical traces on site, exposing deliberate tampering.`,
      stakes: `Without hard proof within twenty-four hours, ${hero} takes the blame for the entire breach.`,
      turn: `A single overlooked timestamp cracks an alibi everyone else treated as ironclad.`,
      ending: `The final ledger page turns to reveal the real architect's name right on the cliffhanger.`,
    },
    {
      id: "tactical-move",
      indexTag: "04",
      labelKo: "실전 우회 반격",
      labelEn: "Tactical Bypass",
      obstacle: `Every standard resource and clearance is locked out while the countdown clock keeps running.`,
      stakes: `Failing to prove viable progress by noon seals the only route toward "${goal}".`,
      turn: `${hero} pairs discarded gear with an obscure clause in ${world} to pry open a side path in thirty minutes.`,
      ending: `The bypass works, but a high-tier watcher locks onto ${hero}'s signature.`,
    },
    {
      id: "hidden-cost",
      indexTag: "05",
      labelKo: "대가의 사각지대",
      labelEn: "Hidden Cost",
      obstacle: `Each step toward "${goal}" quietly erodes a piece of ${hero}'s memory or perception.`,
      stakes: `Pushing all the way through risks forgetting why the quest mattered in the first place.`,
      turn: `A predecessor's margin notes expose the compounding toll hidden beneath the reward.`,
      ending: `Fully aware of the price, ${hero} signs the first installment in extreme close-up.`,
    },
  ]);
}

type StoryLabIdeaBankRow = Parameters<typeof freshIdeasIdeaBank.append>[0][number];

interface StoryLabLensBridgeSpec {
  readonly coreLensId: SparkToFreshIdeasHandoffPacket["recommendedCoreLensId"];
  readonly lensIndex: 0 | 1 | 2 | 3 | 4;
  readonly moodId: SparkToFreshIdeasHandoffPacket["moodId"];
  readonly moodLabelKo: string;
  readonly moodLabelEn: string;
  readonly cameraLabelKo: string;
  readonly cameraLabelEn: string;
}

const STORY_LAB_LENS_BRIDGE_MAP: Readonly<Record<StoryLabRemixLensId, StoryLabLensBridgeSpec>> = {
  contrarian: {
    coreLensId: "contrarian-take",
    lensIndex: 0,
    moodId: "tension",
    moodLabelKo: "긴장 · 통념 뒤집기",
    moodLabelEn: "Tension · Contrarian flip",
    cameraLabelKo: "클로즈업 반전",
    cameraLabelEn: "Close-up twist",
  },
  vulnerability: {
    coreLensId: "personal-story-hook",
    lensIndex: 1,
    moodId: "flutter",
    moodLabelKo: "현장 공감 · 균열",
    moodLabelEn: "Empathy · Vulnerability",
    cameraLabelKo: "오버숄더 밀착",
    cameraLabelEn: "Over-shoulder close",
  },
  "rule-evidence": {
    coreLensId: "data-evidence-angle",
    lensIndex: 2,
    moodId: "tension",
    moodLabelKo: "단서 검증",
    moodLabelEn: "Rule & proof",
    cameraLabelKo: "부감 단서 인서트",
    cameraLabelEn: "High-angle clue insert",
  },
  "tactical-move": {
    coreLensId: "practical-playbook",
    lensIndex: 3,
    moodId: "afterglow",
    moodLabelKo: "우회 돌파",
    moodLabelEn: "Tactical bypass",
    cameraLabelKo: "원테이크 질주",
    cameraLabelEn: "One-take rush",
  },
  "hidden-cost": {
    coreLensId: "what-they-missed",
    lensIndex: 4,
    moodId: "humor",
    moodLabelKo: "사각지대 대가",
    moodLabelEn: "Hidden cost",
    cameraLabelKo: "하이앵글 고립",
    cameraLabelEn: "High-angle isolation",
  },
};

export interface StoryLabStudioHandoffBundle {
  readonly sourceTitle: string;
  readonly selectedLens: FreshIdeaLensCardV2;
  readonly storyboardPacket: FreshIdeasThreeCutStoryboardPacket;
  readonly sparkHandoff: SparkToFreshIdeasHandoffPacket;
  readonly ideaBankRow: StoryLabIdeaBankRow;
  readonly scriptSeedInput: Omit<PendingStudioScriptSeedPayload, "stagedAtIso">;
}

export interface StoryLabStudioHandoffResult extends StoryLabStudioHandoffBundle {
  readonly stagedScript: PendingStudioScriptSeedPayload;
  readonly bankSaved: boolean;
  readonly bankRecordCount: number | null;
}

export function buildStoryLabStudioHandoffBundle(
  story: Readonly<Partial<Record<StoryField, string>>>,
  angle: StoryLabRemixOption,
  cutCount: StoryboardCutCountOption,
  nowIso = new Date().toISOString(),
): StoryLabStudioHandoffBundle {
  const mapping = STORY_LAB_LENS_BRIDGE_MAP[angle.id];
  const titleText = story.title?.trim();
  const heroText = story.protagonist?.trim();
  const desireText = story.desire?.trim();
  const worldText = story.world?.trim();
  const sourceTitle = titleText || (heroText ? `${heroText} 1화 기획` : "스토리 연구실 1화 기획");

  const contentParts = [
    heroText ? `주인공: ${heroText}` : null,
    desireText ? `핵심 욕망: ${desireText}` : null,
    worldText ? `세계관 규칙: ${worldText}` : null,
    `선택 관점: ${angle.indexTag} ${angle.labelKo}`,
    `장애물: ${angle.obstacle}`,
    `실패 대가: ${angle.stakes}`,
    `중반 반전: ${angle.turn}`,
    `1화 엔딩: ${angle.ending}`,
  ].filter((part): part is string => Boolean(part));

  const sourceItem: FreshIdeasSourceItem = {
    id: `story-lab-${angle.id}-${cutCount}c`,
    title: sourceTitle,
    kind: "article",
    content: contentParts.join("\n"),
  };

  const bundle = ingestFreshIdeasSources([sourceItem]);
  const deconstruction = deconstructFreshIdeasThesis(bundle);
  const lenses = generateFiveOrthogonalLenses(bundle, deconstruction, {
    preferredLensId: mapping.coreLensId,
  });
  const selectedLens = lenses[mapping.lensIndex] ?? lenses[0]!;
  const storyboardPacket = buildThreeCutStoryboardSeedPacket({
    lens: selectedLens,
    sourceTitle,
    cutCountOption: cutCount,
    register: "haeyo",
  });

  const sparkHandoff: SparkToFreshIdeasHandoffPacket = Object.freeze({
    handoffId: `story-lab-${storyboardPacket.packetId}`,
    challengeId: "story-lab",
    challengeTitle: sourceTitle,
    challengeTheme: desireText || angle.obstacle,
    moodId: mapping.moodId,
    moodLabelKo: mapping.moodLabelKo,
    moodLabelEn: mapping.moodLabelEn,
    cameraLabelKo: mapping.cameraLabelKo,
    cameraLabelEn: mapping.cameraLabelEn,
    ratioLabelKo: cutCount === 4 ? "세로 9:16 · 4컷 기·승·전·결" : "세로 9:16 · 3컷 오프닝",
    seed: mapping.lensIndex + 1,
    sourceTitleKo: `[스토리 연구실] ${sourceTitle} · ${angle.indexTag} ${angle.labelKo}`,
    sourceContentKo: `${sourceItem.content}\n\n${storyboardPacket.scriptText}`,
    recommendedCoreLensId: mapping.coreLensId,
    recommendedLensIndex: mapping.lensIndex,
    recommendedCutCount: cutCount,
    createdAtIso: nowIso,
  });

  const ideaBankRow: StoryLabIdeaBankRow = Object.freeze({
    dateIso: nowIso.slice(0, 10),
    sourceTitleAndUrl: `${sourceTitle} (/story-lab)`,
    lensId: `${selectedLens.indexTag}-${selectedLens.id}`,
    headlineKo: selectedLens.headlineKo,
    targetPersonaAndChannel: `${bundle.targetPersonaKo} · story-lab-${cutCount}cut`,
    effortTagKo: selectedLens.effortTagKo,
    draftStatus: "Drafted",
  });

  const scriptSeedInput: Omit<PendingStudioScriptSeedPayload, "stagedAtIso"> = Object.freeze({
    packetId: storyboardPacket.packetId,
    sourceLabelKo: `${sourceTitle} (${selectedLens.indexTag} · ${storyboardPacket.v3LensAngleKo} · ${cutCount}컷)`,
    scriptText: storyboardPacket.scriptText,
    cutCount: storyboardPacket.canvasSeed.totalCutCount,
    dialogueCount: storyboardPacket.canvasSeed.totalDialogueCount,
  });

  return Object.freeze({
    sourceTitle,
    selectedLens,
    storyboardPacket,
    sparkHandoff,
    ideaBankRow,
    scriptSeedInput,
  });
}

export async function dispatchStoryLabToStudioClosedLoop(
  story: Readonly<Partial<Record<StoryField, string>>>,
  angle: StoryLabRemixOption,
  cutCount: StoryboardCutCountOption,
  nowIso = new Date().toISOString(),
): Promise<StoryLabStudioHandoffResult> {
  const handoffBundle = buildStoryLabStudioHandoffBundle(story, angle, cutCount, nowIso);
  publishSparkHandoffToFreshIdeas(handoffBundle.sparkHandoff);
  const stagedScript = stagePendingStudioScriptSeed({ ...handoffBundle.scriptSeedInput, publicTemplate: true });

  try {
    const records = await freshIdeasIdeaBank.append([handoffBundle.ideaBankRow]);
    return Object.freeze({
      ...handoffBundle,
      stagedScript,
      bankSaved: true,
      bankRecordCount: records.length,
    });
  } catch {
    return Object.freeze({
      ...handoffBundle,
      stagedScript,
      bankSaved: false,
      bankRecordCount: null,
    });
  }
}
