/**
 * 등장인물 대사 상호작용 네트워크(중심성 · 대화 점유율) 분석기,
 * 관계 방향별(A -> B) 한국어 화계(존댓말 합쇼/해요체 ↔ 반말 해라/해체) 일관성 이탈 감사·보정기 및
 * 성우 대본 리딩·영상 프로덕션 표준 `.fountain` 시나리오 출고 엔진.
 */
import type { ScriptSceneCard } from "../../writer-room/studio-scrivenings-snapshot-codex";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type KoreanHonorificRegister = "polite" | "casual" | "neutral";

export const HONORIFIC_REGISTER_LABELS_KO: Readonly<Record<KoreanHonorificRegister, string>> =
  Object.freeze({
    polite: "존댓말(합쇼·해요체)",
    casual: "반말(해라·해체)",
    neutral: "감탄·중립",
  });

export interface CharacterDialogueNodeStat {
  readonly name: string;
  readonly utteranceCount: number;
  readonly charVolume: number;
  readonly sharePct: number;
  readonly degreeCentrality: number;
}

export interface PairwiseRegisterDriftFinding {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly dialogueId: string;
  readonly speaker: string;
  readonly addressee: string;
  readonly dominantRegister: Exclude<KoreanHonorificRegister, "neutral">;
  readonly driftedRegister: Exclude<KoreanHonorificRegister, "neutral">;
  readonly originalText: string;
  readonly suggestedText: string;
  readonly messageKo: string;
}

export interface CharacterDialogueNetworkReport {
  readonly characters: readonly CharacterDialogueNodeStat[];
  readonly pairInteractionCount: number;
  readonly dominantLeadName: string | null;
  readonly registerDriftFindings: readonly PairwiseRegisterDriftFinding[];
  readonly summaryKo: string;
}

/**
 * 한국어 대사 종결어미로부터 화계(`polite` 존댓말 / `casual` 반말 / `neutral` 판단 유보)를 판별한다.
 */
export function classifyKoreanUtteranceRegister(rawText: string): KoreanHonorificRegister {
  const cleaned = rawText.trim().replace(/["'”’)\]]+$/gu, "").trim();
  if (!cleaned) return "neutral";
  const core = cleaned.replace(/[.!?…~—]+$/gu, "").trim();
  if (core.length < 2) return "neutral";

  // 합쇼체·해요체·존칭 조사/어미 패턴
  if (
    /(?:습니다|습니까|십니까|세요|셔요|시죠|지요|군요|네요|래요|대요|까요|인가요|건가요|어요|아요|여요|해요|예요|이에요|입니다|입니까|드리죠|드려요|보아요|봐요)$/u.test(
      core,
    )
  ) {
    return "polite";
  }

  // 해라체·해체(반말) 전형 종결어미 패턴 (위에서 존댓말 -요/-습니다가 먼저 걸러진 뒤 평가)
  if (
    /(?:았어|었어|했어|겠어|였어|왔어|갔어|봤어|줬어|됐어|있어|없어|몰라|알아|잖아|거야|건가|할게|갈게|줄게|볼게|할래|갈래|구나|구만|더군|냐고|다고|라고|자고|마라|해라|거라|너라|란다|단다|는다|인다|한다)$/u.test(
      core,
    ) ||
    /[가-힣](?:야|니|냐|지|자|마|렴|어|아|래|대|군|네)$/u.test(core)
  ) {
    return "casual";
  }

  return "neutral";
}

/** 관계 방향의 주류 화계로 어미를 자연스럽게 보정한 제안을 생성한다. */
export function convertUtteranceToTargetRegister(
  text: string,
  target: Exclude<KoreanHonorificRegister, "neutral">,
): string {
  const trailMatch = text.match(/([.!?…~—]*["'”’)\]]*)$/u);
  const trail = trailMatch?.[1] ?? "";
  const stem = text.slice(0, text.length - trail.length).trimEnd();
  if (!stem) return text;

  if (target === "polite") {
    if (/(?:해|했어|할게|할래)$/u.test(stem)) {
      return `${stem.replace(/해$/u, "해요").replace(/했어$/u, "했어요").replace(/할게$/u, "할게요").replace(/할래$/u, "할래요")}${trail}`;
    }
    if (/(?:야|이야)$/u.test(stem)) {
      return `${stem.replace(/이야$/u, "이에요").replace(/야$/u, "예요")}${trail}`;
    }
    if (/(?:어|아|지|잖아|거야)$/u.test(stem)) {
      return `${stem.replace(/거야$/u, "거예요")}${/거야$/u.test(stem) ? "" : "요"}${trail}`;
    }
    if (/다$/u.test(stem)) {
      return `${stem.slice(0, -1)}니다${trail}`;
    }
    return `${stem}요${trail}`;
  }

  // target === "casual"
  if (/습니다$/u.test(stem)) {
    return `${stem.slice(0, -3)}다${trail}`;
  }
  if (/입니다$/u.test(stem)) {
    return `${stem.slice(0, -3)}야${trail}`;
  }
  if (/예요$/u.test(stem)) {
    return `${stem.slice(0, -2)}야${trail}`;
  }
  if (/이에요$/u.test(stem)) {
    return `${stem.slice(0, -3)}이야${trail}`;
  }
  if (/요$/u.test(stem)) {
    return `${stem.slice(0, -1)}${trail}`;
  }
  return text;
}

interface DirectedSpeechSample {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly dialogueId: string;
  readonly speaker: string;
  readonly addressee: string;
  readonly text: string;
  readonly register: Exclude<KoreanHonorificRegister, "neutral">;
  readonly tensionScore: number;
}

function inferAddresseeInCut(
  cut: PlotrCutCard,
  dialogueIndex: number,
  speaker: string,
  prevCutSpeaker: string | null,
): string | null {
  for (let d = dialogueIndex - 1; d >= 0; d -= 1) {
    const cand = cut.dialogues[d];
    if (cand?.kind === "speech" && cand.speaker.trim() && cand.speaker.trim() !== speaker) {
      return cand.speaker.trim();
    }
  }
  for (let d = dialogueIndex + 1; d < cut.dialogues.length; d += 1) {
    const cand = cut.dialogues[d];
    if (cand?.kind === "speech" && cand.speaker.trim() && cand.speaker.trim() !== speaker) {
      return cand.speaker.trim();
    }
  }
  if (prevCutSpeaker && prevCutSpeaker !== speaker) return prevCutSpeaker;
  return null;
}

/**
 * 전체 컷의 대사 상호작용 그래프와 인물 쌍(A -> B)별 존댓말·반말 일관성 이탈을 분석한다.
 */
export function analyzeCharacterDialogueNetwork(
  doc: PlotrDocumentState,
): CharacterDialogueNetworkReport {
  const utterancesByChar = new Map<string, { count: number; chars: number }>();
  const neighborsByChar = new Map<string, Set<string>>();
  const pairSet = new Set<string>();
  const directedSamples = new Map<string, DirectedSpeechSample[]>();

  let totalUtterances = 0;
  let lastCutLeadSpeaker: string | null = null;
  let lastLocation = "";

  doc.cuts.forEach((cut, cIdx) => {
    const sameLoc = cut.locationName.trim() !== "" && cut.locationName.trim() === lastLocation;
    const prevSpeaker = sameLoc ? lastCutLeadSpeaker : null;

    cut.dialogues.forEach((dlg, dIdx) => {
      if (dlg.kind !== "speech") return;
      const speaker = dlg.speaker.trim();
      if (!speaker) return;
      totalUtterances += 1;
      const cur = utterancesByChar.get(speaker) ?? { count: 0, chars: 0 };
      utterancesByChar.set(speaker, { count: cur.count + 1, chars: cur.chars + dlg.text.trim().length });
      if (!neighborsByChar.has(speaker)) neighborsByChar.set(speaker, new Set());

      const addressee = inferAddresseeInCut(cut, dIdx, speaker, prevSpeaker);
      if (!addressee) return;
      neighborsByChar.get(speaker)!.add(addressee);
      if (!neighborsByChar.has(addressee)) neighborsByChar.set(addressee, new Set());
      neighborsByChar.get(addressee)!.add(speaker);

      const undirectedKey = speaker < addressee ? `${speaker}::${addressee}` : `${addressee}::${speaker}`;
      pairSet.add(undirectedKey);

      // 극한 감정 폭발(텐션 >= 88점)이나 회상 장면은 의도적 말투 변화일 수 있으므로 드리프트 판정에서 제외
      if (cut.tensionScore >= 88 || cut.isFlashback) return;
      const reg = classifyKoreanUtteranceRegister(dlg.text);
      if (reg === "neutral") return;

      const dirKey = `${speaker}->${addressee}`;
      const list = directedSamples.get(dirKey) ?? [];
      list.push({
        cutNumber: cIdx + 1,
        cutId: cut.id,
        dialogueId: dlg.id,
        speaker,
        addressee,
        text: dlg.text,
        register: reg,
        tensionScore: cut.tensionScore,
      });
      directedSamples.set(dirKey, list);
    });

    const firstSpeech = cut.dialogues.find((d) => d.kind === "speech" && d.speaker.trim());
    lastCutLeadSpeaker = firstSpeech ? firstSpeech.speaker.trim() : null;
    lastLocation = cut.locationName.trim();
  });

  const totalNodes = Math.max(1, utterancesByChar.size);
  const characters: CharacterDialogueNodeStat[] = [...utterancesByChar.entries()]
    .map(([name, stat]) => {
      const deg = neighborsByChar.get(name)?.size ?? 0;
      return {
        name,
        utteranceCount: stat.count,
        charVolume: stat.chars,
        sharePct: Number(((stat.count / Math.max(1, totalUtterances)) * 100).toFixed(1)),
        degreeCentrality: totalNodes > 1 ? Number((deg / (totalNodes - 1)).toFixed(2)) : 1,
      };
    })
    .sort((a, b) => b.utteranceCount - a.utteranceCount || b.charVolume - a.charVolume);

  const registerDriftFindings: PairwiseRegisterDriftFinding[] = [];
  for (const samples of directedSamples.values()) {
    if (samples.length < 3) continue;
    let politeCnt = 0;
    let casualCnt = 0;
    for (const s of samples) {
      if (s.register === "polite") politeCnt += 1;
      else casualCnt += 1;
    }
    if (politeCnt === 0 || casualCnt === 0) continue;
    const dominant: Exclude<KoreanHonorificRegister, "neutral"> =
      politeCnt >= casualCnt ? "polite" : "casual";
    const majorityRatio = Math.max(politeCnt, casualCnt) / samples.length;
    if (majorityRatio < 0.65) continue;

    for (const s of samples) {
      if (s.register !== dominant) {
        const suggestedText = convertUtteranceToTargetRegister(s.text, dominant);
        registerDriftFindings.push({
          cutNumber: s.cutNumber,
          cutId: s.cutId,
          dialogueId: s.dialogueId,
          speaker: s.speaker,
          addressee: s.addressee,
          dominantRegister: dominant,
          driftedRegister: s.register,
          originalText: s.text,
          suggestedText,
          messageKo: resolveJosa(`#${s.cutNumber}컷 ${s.speaker}→${s.addressee} 대사가 평소 ${HONORIFIC_REGISTER_LABELS_KO[dominant]}에서 ${HONORIFIC_REGISTER_LABELS_KO[s.register]}(으)로 흔들렸어요.`),
        });
      }
    }
  }

  const lead = characters[0]?.name ?? null;
  const summaryKo =
    registerDriftFindings.length > 0
      ? `화자 ${characters.length}명 · 관계망 ${pairSet.size}쌍 중 말투(존댓말↔반말) 이탈 ${registerDriftFindings.length}건을 찾았어요.`
      : `화자 ${characters.length}명 · 관계망 ${pairSet.size}쌍의 관계별 화계(존댓말·반말)가 일관되게 유지되고 있어요.`;

  return {
    characters,
    pairInteractionCount: pairSet.size,
    dominantLeadName: lead,
    registerDriftFindings,
    summaryKo,
  };
}

/** 검출된 관계 방향별(A -> B) 화계 이탈 대사를 주류 화계 어미로 1클릭 일괄 교정한다. */
export function harmonizePairwiseKoreanRegisterDrifts(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly fixedCount: number;
} {
  const report = analyzeCharacterDialogueNetwork(doc);
  if (report.registerDriftFindings.length === 0) {
    return { nextDocument: doc, fixedCount: 0 };
  }
  const patchByDialogueKey = new Map<string, string>();
  for (const f of report.registerDriftFindings) {
    patchByDialogueKey.set(`${f.cutId}::${f.dialogueId}`, f.suggestedText);
  }
  let fixedCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    let changed = false;
    const nextDialogues = cut.dialogues.map((dlg) => {
      const replacement = patchByDialogueKey.get(`${cut.id}::${dlg.id}`);
      if (replacement && replacement !== dlg.text) {
        changed = true;
        fixedCount += 1;
        return { ...dlg, text: replacement };
      }
      return dlg;
    });
    return changed ? { ...cut, dialogues: nextDialogues } : cut;
  });

  return {
    nextDocument: fixedCount > 0 ? { ...doc, cuts: nextCuts } : doc,
    fixedCount,
  };
}

/**
 * 컷 스트립 또는 연속 대본 장면 카드(`scenes`)로부터
 * 성우 대본 리딩·영상 프리프로덕션 표준 Fountain(`.fountain`) 시나리오 문서를 생성한다.
 */
export function buildEpisodeFountainScreenplay(
  title: string,
  cuts: readonly PlotrCutCard[],
  scenes?: readonly ScriptSceneCard[],
): string {
  const cleanTitle = title.trim() || "제목 없는 회차";
  const lines: string[] = [
    `Title: ${cleanTitle}`,
    `Credit: Written in ToonStudio Story Atelier`,
    `Draft date: 2026-12-21`,
    "",
  ];

  if (cuts.length > 0) {
    let currentSlug = "";
    cuts.forEach((cut, idx) => {
      const loc = (cut.locationName.trim() || cut.sceneTitle.trim() || "무대").toUpperCase();
      const timeCue = cut.lightingMood === "neon-night" ? "NIGHT" : cut.lightingMood === "sunset" ? "DUSK" : "DAY";
      const slug = `INT./EXT. ${loc} - ${timeCue}${cut.isFlashback ? " (FLASHBACK)" : ""}`;
      if (slug !== currentSlug) {
        lines.push(slug, "");
        currentSlug = slug;
      }
      lines.push(`/* [컷 ${idx + 1}] ${cut.cameraShot} | 텐션 ${cut.tensionScore} */`);
      if (cut.actionSummary.trim()) {
        lines.push(cut.actionSummary.trim(), "");
      }
      if (cut.sfxText.trim()) {
        lines.push(`> SFX: ${cut.sfxText.trim()} <`, "");
      }
      for (const dlg of cut.dialogues) {
        if (dlg.kind === "narration") {
          lines.push("NARRATOR (V.O.)", dlg.text.trim(), "");
        } else {
          lines.push((dlg.speaker.trim() || "화자").toUpperCase(), dlg.text.trim(), "");
        }
      }
    });
    return lines.join("\n").trimEnd() + "\n";
  }

  for (const sc of [...(scenes ?? [])].sort((a, b) => a.orderIndex - b.orderIndex)) {
    lines.push(`INT./EXT. ${sc.title.trim().toUpperCase()} - DAY`, "");
    if (sc.body.trim()) lines.push(sc.body.trim(), "");
  }
  return lines.join("\n").trimEnd() + "\n";
}
