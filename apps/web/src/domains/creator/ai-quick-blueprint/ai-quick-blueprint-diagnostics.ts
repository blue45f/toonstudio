/**
 * 빠른 AI 콘티 설계실(AiQuickBlueprint) 고도화 진단·구조 편집·요소 추출 엔진.
 *
 * - 웹툰 5대 비트 구조 템플릿 적용
 * - 반복 등장 요소(인물·핵심 소품·주요 무대) 자동 추출 및 컷 번호 매핑
 * - 375px 모바일 세로 스크롤 여백(px)·긴장도 곡선·45자 말풍선 가독성 진단
 * - 컷 순서 이동·2컷 분할·삭제·행동 묘사 전환(Show, Don't Tell)·마크다운 내보내기
 */
import type { StudioStoryBeatKind } from "../planning/storyboard-planner";

import type {
  AiBlueprintCut,
  AiBlueprintLocale,
  AiQuickBlueprint,
} from "./ai-quick-blueprint-engine";

export type AiBlueprintBeatTemplateId =
  | "standard-arc"
  | "hook-first-cliffhanger"
  | "awakening-reversal"
  | "chemistry-zoom"
  | "mystery-clue-chain";

export interface AiBlueprintBeatTemplateSpec {
  readonly id: AiBlueprintBeatTemplateId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
}

export type ShotSilhouetteKind =
  | "wide-establishing"
  | "medium-two-shot"
  | "closeup-emotion"
  | "low-angle-hero"
  | "dutch-tension"
  | "full-bleed-reveal";

export interface ContinuityElementTag {
  readonly id: string;
  readonly kind: "character" | "prop" | "location";
  readonly label: string;
  readonly cutIndices: readonly number[];
}

export interface BlueprintCutScrollDiagnostic {
  readonly cutId: string;
  readonly index: number;
  readonly silhouette: ShotSilhouetteKind;
  readonly estimatedHeightPx: number;
  readonly scrollGapAfterPx: number;
  readonly tensionScore: number;
  readonly dialogueCharCount: number;
  readonly balloonBudgetLimit: number;
  readonly balloonOverflow: boolean;
  readonly recommendedBubbleCount: number;
}

export interface BlueprintScrollContiAudit {
  readonly cuts: readonly BlueprintCutScrollDiagnostic[];
  readonly elements: readonly ContinuityElementTag[];
  readonly totalEstimatedHeightPx: number;
  readonly estimatedReadSeconds: number;
  readonly overlongCutIds: readonly string[];
  readonly pacingAdviceKo: string;
  readonly pacingAdviceEn: string;
}

export const AI_BLUEPRINT_BEAT_TEMPLATES: readonly AiBlueprintBeatTemplateSpec[] = Object.freeze([
  {
    id: "standard-arc",
    labelKo: "표준 기승전결",
    labelEn: "Standard 4-Act",
    summaryKo: "도입 → 전개 → 고조 → 여운의 안정적인 회차 리듬",
    summaryEn: "Balanced setup, escalation, turn, and payoff rhythm",
  },
  {
    id: "hook-first-cliffhanger",
    labelKo: "첫 컷 훅·절단신공",
    labelEn: "Opening Hook & Cliffhanger",
    summaryKo: "1컷 강렬한 위기 제시 후 마지막 컷 대형 세로 여백 반전",
    summaryEn: "Immediate opening crisis with a tall cliffhanger reveal",
  },
  {
    id: "awakening-reversal",
    labelKo: "위기·각성 카타르시스",
    labelEn: "Crisis & Awakening",
    summaryKo: "압박 구도에서 로우앵글 역전 컷으로 터뜨리는 액션 호흡",
    summaryEn: "High-pressure framing into a low-angle hero reversal",
  },
  {
    id: "chemistry-zoom",
    labelKo: "감정선 밀착 줌인",
    labelEn: "Emotion Push-In",
    summaryKo: "투샷 거리감에서 눈빛 익스트림 클로즈업으로 좁혀 가는 연출",
    summaryEn: "Gradual push-in from two-shot distance to eye-line close-up",
  },
  {
    id: "mystery-clue-chain",
    labelKo: "단서 배치·반전 회수",
    labelEn: "Clue Trail & Twist",
    summaryKo: "소품 인서트와 시선 유도로 복선을 깔고 마지막에 회수",
    summaryEn: "Prop inserts and eye-line cues leading to a final reveal",
  },
]);

const PROP_KEYWORDS_KO = [
  "일기장", "편지", "열쇠", "우산", "시계", "검", "반지", "지도", "계약서",
  "에스프레소", "커피", "명함", "사진", "휴대폰", "모니터", "이력서", "야식", "단서",
] as const;

const LOCATION_KEYWORDS_KO = [
  "헌책방", "던전", "카페", "옥상", "교실", "자취방", "수라간", "궁중",
  "정류장", "골목", "폐역", "우체국", "사무실", "복도", "성벽", "유적",
] as const;

const PROP_KEYWORDS_EN = [
  "diary", "letter", "key", "umbrella", "watch", "clock", "sword", "ring",
  "map", "contract", "espresso", "coffee", "resume", "monitor", "photo", "clue",
] as const;

const LOCATION_KEYWORDS_EN = [
  "bookshop", "dungeon", "cafe", "rooftop", "classroom", "apartment",
  "kitchen", "palace", "station", "alley", "office", "corridor", "gate",
] as const;

export function inferShotSilhouette(shotAngle: string, beatKind: StudioStoryBeatKind): ShotSilhouetteKind {
  const lower = shotAngle.toLowerCase();
  if (/풀블리드|full-bleed|세로 여백|vertical reveal/u.test(lower)) return "full-bleed-reveal";
  if (/로우\s*앵글|low-angle|히어로/u.test(lower)) return "low-angle-hero";
  if (/더치|dutch|tilted|긴장/u.test(lower)) return "dutch-tension";
  if (/클로즈업|close-up|초근접/u.test(lower)) return "closeup-emotion";
  if (/투샷|two-shot|오버\s*더\s*숄더|over-the-shoulder/u.test(lower)) return "medium-two-shot";
  if (/와이드|wide|전경|풀샷|full/u.test(lower)) return "wide-establishing";
  if (beatKind === "reveal") return "full-bleed-reveal";
  if (beatKind === "action") return "dutch-tension";
  if (beatKind === "reaction") return "closeup-emotion";
  if (beatKind === "dialogue") return "medium-two-shot";
  return "wide-establishing";
}

function estimateScrollMetrics(
  cut: AiBlueprintCut,
  totalCuts: number,
  silhouette: ShotSilhouetteKind,
): { readonly heightPx: number; readonly gapPx: number; readonly tension: number } {
  const isFinal = cut.index === totalCuts;
  switch (silhouette) {
    case "full-bleed-reveal":
      return { heightPx: 980, gapPx: isFinal ? 260 : 220, tension: 94 };
    case "low-angle-hero":
      return { heightPx: 860, gapPx: 190, tension: 88 };
    case "dutch-tension":
      return { heightPx: 760, gapPx: 170, tension: 82 };
    case "closeup-emotion":
      return { heightPx: 680, gapPx: 150, tension: 74 };
    case "medium-two-shot":
      return { heightPx: 620, gapPx: 110, tension: 52 };
    case "wide-establishing":
    default:
      return { heightPx: 720, gapPx: 130, tension: 38 };
  }
}

export function extractBlueprintElements(blueprint: AiQuickBlueprint): readonly ContinuityElementTag[] {
  const ko = blueprint.locale === "ko";
  const allIndices = blueprint.cuts.map((cut) => cut.index);
  const tags: ContinuityElementTag[] = [];

  for (const ch of blueprint.characters) {
    const cleanName = ch.name.replace(/\s*\([^)]*\)\s*/gu, "").trim() || ch.name;
    const matchedIndices = blueprint.cuts
      .filter((cut) => {
        const text = `${cut.scene} ${cut.dialogue} ${cut.narration}`;
        if (text.includes(cleanName)) return true;
        if (ch.id === "character-lead") {
          return cut.beatKind === "setup" || cut.beatKind === "action" || cut.beatKind === "reveal" || cut.index === 1;
        }
        return cut.beatKind === "dialogue" || cut.beatKind === "reaction";
      })
      .map((cut) => cut.index);

    tags.push({
      id: `el-${ch.id}`,
      kind: "character",
      label: ch.name,
      cutIndices: matchedIndices.length > 0 ? matchedIndices : [allIndices[0] ?? 1],
    });
  }

  const corpus = `${blueprint.idea} ${blueprint.cuts.map((c) => c.scene).join(" ")}`;
  const propCandidates = ko ? PROP_KEYWORDS_KO : PROP_KEYWORDS_EN;
  const locationCandidates = ko ? LOCATION_KEYWORDS_KO : LOCATION_KEYWORDS_EN;

  for (const prop of propCandidates) {
    if (corpus.toLowerCase().includes(prop.toLowerCase())) {
      const cutIndices = blueprint.cuts
        .filter((cut) => `${cut.scene} ${cut.dialogue} ${cut.stage3dHint}`.toLowerCase().includes(prop.toLowerCase()))
        .map((cut) => cut.index);
      tags.push({
        id: `el-prop-${prop}`,
        kind: "prop",
        label: ko ? `소품 · ${prop}` : `Prop · ${prop}`,
        cutIndices: cutIndices.length > 0 ? cutIndices : [1, blueprint.cuts.length],
      });
      break;
    }
  }

  for (const loc of locationCandidates) {
    if (corpus.toLowerCase().includes(loc.toLowerCase())) {
      const cutIndices = blueprint.cuts
        .filter((cut) => `${cut.scene} ${cut.stage3dHint}`.toLowerCase().includes(loc.toLowerCase()))
        .map((cut) => cut.index);
      tags.push({
        id: `el-loc-${loc}`,
        kind: "location",
        label: ko ? `무대 · ${loc}` : `Stage · ${loc}`,
        cutIndices: cutIndices.length > 0 ? cutIndices : [1],
      });
      break;
    }
  }

  if (!tags.some((tag) => tag.kind === "location")) {
    tags.push({
      id: "el-loc-primary",
      kind: "location",
      label: ko ? "무대 · 1화 중심 공간" : "Stage · Primary Scene",
      cutIndices: [1, blueprint.cuts.length],
    });
  }

  return tags;
}

export function analyzeBlueprintScrollConti(blueprint: AiQuickBlueprint): BlueprintScrollContiAudit {
  const ko = blueprint.locale === "ko";
  const budget = ko ? 45 : 90;
  const cutDiagnostics: BlueprintCutScrollDiagnostic[] = blueprint.cuts.map((cut) => {
    const silhouette = inferShotSilhouette(cut.shotAngle, cut.beatKind);
    const metrics = estimateScrollMetrics(cut, blueprint.cuts.length, silhouette);
    const charCount = Array.from(cut.dialogue.trim()).length;
    const overflow = charCount > budget;
    return {
      cutId: cut.id,
      index: cut.index,
      silhouette,
      estimatedHeightPx: metrics.heightPx,
      scrollGapAfterPx: metrics.gapPx,
      tensionScore: metrics.tension,
      dialogueCharCount: charCount,
      balloonBudgetLimit: budget,
      balloonOverflow: overflow,
      recommendedBubbleCount: charCount === 0 ? 0 : Math.max(1, Math.ceil(charCount / budget)),
    };
  });

  const totalHeightPx = cutDiagnostics.reduce(
    (sum, item) => sum + item.estimatedHeightPx + item.scrollGapAfterPx,
    0,
  );
  const totalDialogueChars = cutDiagnostics.reduce((sum, item) => sum + item.dialogueCharCount, 0);
  const estimatedReadSeconds = Math.max(
    8,
    Math.round(blueprint.cuts.length * 3.2 + totalDialogueChars * (ko ? 0.14 : 0.07)),
  );
  const overlongCutIds = cutDiagnostics.filter((item) => item.balloonOverflow).map((item) => item.cutId);
  const uniqueSilhouettes = new Set(cutDiagnostics.map((item) => item.silhouette)).size;

  const pacingAdviceKo = overlongCutIds.length > 0
    ? `${overlongCutIds.length}개 컷의 말풍선이 모바일 1버블 권장 길이(${budget}자)를 넘겼어요. 말풍선 호흡 분할을 권장해요.`
    : uniqueSilhouettes <= 2
      ? "샷 구도가 다소 단조로워요. 클로즈업이나 로우앵글 컷을 섞으면 스크롤 몰입도가 높아져요."
      : "전경·인물·클로즈업 완급과 세로 여백 리듬이 모바일 375px 화면에 안정적으로 배분됐어요.";

  const pacingAdviceEn = overlongCutIds.length > 0
    ? `${overlongCutIds.length} panel(s) exceed the ${budget}-char mobile single-balloon budget. Consider splitting long lines.`
    : uniqueSilhouettes <= 2
      ? "Shot framing is uniform—mixing a close-up or low-angle beat will sharpen vertical scroll rhythm."
      : "Shot variety and scroll gutter spacing are well balanced for a 375px mobile viewport.";

  return {
    cuts: cutDiagnostics,
    elements: extractBlueprintElements(blueprint),
    totalEstimatedHeightPx: totalHeightPx,
    estimatedReadSeconds,
    overlongCutIds,
    pacingAdviceKo,
    pacingAdviceEn,
  };
}

function reindexCuts(cuts: readonly AiBlueprintCut[], locale: AiBlueprintLocale): readonly AiBlueprintCut[] {
  return cuts.map((cut, idx) => {
    const nextNumber = idx + 1;
    const strippedLabel = cut.beatLabel
      .replace(/^\d+컷\s*·\s*/u, "")
      .replace(/^Panel\s+\d+\s*·\s*/iu, "");
    const beatLabel = locale === "ko"
      ? `${nextNumber}컷 · ${strippedLabel}`
      : `Panel ${nextNumber} · ${strippedLabel}`;
    return {
      ...cut,
      id: `cut-${nextNumber}`,
      index: nextNumber,
      beatLabel,
    };
  });
}

export function applyBeatTemplateToBlueprint(
  blueprint: AiQuickBlueprint,
  templateId: AiBlueprintBeatTemplateId,
): AiQuickBlueprint {
  const ko = blueprint.locale === "ko";
  const total = blueprint.cuts.length;
  const updatedCuts = blueprint.cuts.map((cut, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === total - 1;
    const isMid = idx === Math.floor(total / 2);

    if (templateId === "hook-first-cliffhanger") {
      if (isFirst) {
        return {
          ...cut,
          beatKind: "reveal" as const,
          beatLabel: ko ? "1컷 · 강렬한 오프닝 훅" : "Panel 1 · Cold-Open Hook",
          shotAngle: ko ? "익스트림 클로즈업 · 위기 순간 선제시" : "Extreme close-up · crisis cold open",
          sfx: ko ? "콰앙—!" : "CRASH—!",
        };
      }
      if (isLast) {
        return {
          ...cut,
          beatKind: "transition" as const,
          beatLabel: ko ? `${cut.index}컷 · 세로 여백 절단신공` : `Panel ${cut.index} · Tall Scroll Cliffhanger`,
          shotAngle: ko ? "세로 풀블리드 임팩트 컷 · 하단 260px 여백" : "Full-bleed vertical reveal · 260px bottom pause",
        };
      }
    }

    if (templateId === "awakening-reversal") {
      if (isMid) {
        return {
          ...cut,
          beatKind: "action" as const,
          beatLabel: ko ? `${cut.index}컷 · 한계 압박` : `Panel ${cut.index} · Breaking Point`,
          shotAngle: ko ? "더치 앵글 하이샷 · 압박 구도" : "Tilted high-angle pressure shot",
        };
      }
      if (isLast) {
        return {
          ...cut,
          beatKind: "reveal" as const,
          beatLabel: ko ? `${cut.index}컷 · 각성 카타르시스` : `Panel ${cut.index} · Awakening Reversal`,
          shotAngle: ko ? "로우 앵글 히어로 풀블리드 샷" : "Low-angle hero full-bleed shot",
          sfx: ko ? "파아아앙—!" : "SURGE—!",
        };
      }
    }

    if (templateId === "chemistry-zoom") {
      if (isFirst) {
        return {
          ...cut,
          shotAngle: ko ? "여백 있는 와이드 투샷 · 거리감 제시" : "Breathing wide two-shot · initial distance",
        };
      }
      if (isMid) {
        return {
          ...cut,
          beatKind: "reaction" as const,
          shotAngle: ko ? "오버 더 숄더 미디엄 샷 · 시선 교차" : "Over-the-shoulder medium · eye-line cross",
        };
      }
      if (isLast) {
        return {
          ...cut,
          beatKind: "reveal" as const,
          shotAngle: ko ? "초근접 눈빛 클로즈업 · 정적 여백" : "Extreme eye close-up · quiet scroll hold",
          sfx: ko ? "두근…" : "Ba-dump…",
        };
      }
    }

    if (templateId === "mystery-clue-chain") {
      if (idx === 1 || isMid) {
        return {
          ...cut,
          beatKind: "setup" as const,
          beatLabel: ko ? `${cut.index}컷 · 결정적 단서 인서트` : `Panel ${cut.index} · Key Clue Insert`,
          shotAngle: ko ? "소품 익스트림 클로즈업 · 그림자 대비" : "Prop macro insert · shadow contrast",
        };
      }
      if (isLast) {
        return {
          ...cut,
          beatKind: "reveal" as const,
          beatLabel: ko ? `${cut.index}컷 · 진실 회수 반전` : `Panel ${cut.index} · Clue Payoff Twist`,
          shotAngle: ko ? "더치 앵글 클로즈업 → 세로 풀블리드 반전" : "Tilted close-up → full-bleed twist reveal",
        };
      }
    }

    return cut;
  });

  return {
    ...blueprint,
    cuts: reindexCuts(updatedCuts, blueprint.locale),
  };
}

export function moveBlueprintCut(
  blueprint: AiQuickBlueprint,
  cutId: string,
  direction: "up" | "down",
): AiQuickBlueprint {
  const idx = blueprint.cuts.findIndex((cut) => cut.id === cutId);
  if (idx < 0) return blueprint;
  const targetIdx = direction === "up" ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= blueprint.cuts.length) return blueprint;
  const next = [...blueprint.cuts];
  const current = next[idx];
  const swapWith = next[targetIdx];
  if (!current || !swapWith) return blueprint;
  next[idx] = swapWith;
  next[targetIdx] = current;
  return {
    ...blueprint,
    cuts: reindexCuts(next, blueprint.locale),
  };
}

export function removeBlueprintCut(blueprint: AiQuickBlueprint, cutId: string): AiQuickBlueprint {
  if (blueprint.cuts.length <= 2) return blueprint;
  const filtered = blueprint.cuts.filter((cut) => cut.id !== cutId);
  if (filtered.length === blueprint.cuts.length) return blueprint;
  return {
    ...blueprint,
    cuts: reindexCuts(filtered, blueprint.locale),
  };
}

function splitDialogueInTwo(text: string, locale: AiBlueprintLocale): readonly [string, string] {
  const trimmed = text.trim();
  const budget = locale === "ko" ? 45 : 90;
  if (!trimmed) {
    return locale === "ko"
      ? ["잠깐, 방금 그 움직임 봤어?", "그냥 넘길 수 있는 신호가 아니야."]
      : ["Wait—did you just see that?", "That wasn't something we can ignore."];
  }
  const sentenceBreak = trimmed.search(/[.?!…]+\s+/u);
  if (sentenceBreak > 6 && sentenceBreak < trimmed.length - 4) {
    const first = trimmed.slice(0, sentenceBreak + 1).trim();
    const second = trimmed.slice(sentenceBreak + 1).trim();
    if (first && second && Array.from(first).length <= budget && Array.from(second).length <= budget) {
      return [first, second];
    }
  }
  const commaBreak = trimmed.indexOf(",", Math.floor(trimmed.length * 0.3));
  if (commaBreak > 5 && commaBreak < trimmed.length - 4) {
    const first = trimmed.slice(0, commaBreak + 1).trim();
    const second = trimmed.slice(commaBreak + 1).trim();
    if (first && second && Array.from(first).length <= budget && Array.from(second).length <= budget) {
      return [first, second];
    }
  }
  const chars = Array.from(trimmed);
  const mid = Math.ceil(chars.length / 2);
  let splitCharIdx = mid;
  for (let offset = 0; offset <= 10; offset += 1) {
    if (chars[mid - offset] === " ") {
      splitCharIdx = mid - offset;
      break;
    }
    if (chars[mid + offset] === " ") {
      splitCharIdx = mid + offset;
      break;
    }
  }
  return [
    chars.slice(0, splitCharIdx).join("").trim(),
    chars.slice(splitCharIdx).join("").trim() || (locale === "ko" ? "…지금 바로 확인해 보자." : "…Let's check it right now."),
  ];
}

export function splitBlueprintCut(blueprint: AiQuickBlueprint, cutId: string): AiQuickBlueprint {
  if (blueprint.cuts.length >= 10) return blueprint;
  const idx = blueprint.cuts.findIndex((cut) => cut.id === cutId);
  if (idx < 0) return blueprint;
  const target = blueprint.cuts[idx];
  if (!target) return blueprint;
  const ko = blueprint.locale === "ko";
  const [firstDialogue, secondDialogue] = splitDialogueInTwo(target.dialogue, blueprint.locale);

  const firstHalf: AiBlueprintCut = {
    ...target,
    dialogue: firstDialogue,
  };
  const secondHalf: AiBlueprintCut = {
    ...target,
    id: `${target.id}-split`,
    beatKind: "reaction",
    beatLabel: ko ? `${target.index + 1}컷 · 호흡 분할 리액션` : `Panel ${target.index + 1} · Split Reaction Beat`,
    shotAngle: ko ? "클로즈업 리액션 컷 · 시선 여백" : "Close-up reaction panel · breathing pause",
    scene: ko
      ? `${target.scene} — 직후 표정과 손끝의 미세한 변화를 클로즈업으로 잡는다.`
      : `${target.scene} — tight reaction follow-up focusing on expression and gesture.`,
    dialogue: secondDialogue,
    sfx: ko ? "움찔" : "Pause",
    remixRevision: target.remixRevision + 1,
  };

  const next = [
    ...blueprint.cuts.slice(0, idx),
    firstHalf,
    secondHalf,
    ...blueprint.cuts.slice(idx + 1),
  ];
  return {
    ...blueprint,
    cuts: reindexCuts(next, blueprint.locale),
  };
}

export function splitOverlongBlueprintDialogues(blueprint: AiQuickBlueprint): AiQuickBlueprint {
  const audit = analyzeBlueprintScrollConti(blueprint);
  if (audit.overlongCutIds.length === 0) return blueprint;
  let next = blueprint;
  for (const cutId of audit.overlongCutIds) {
    if (next.cuts.length >= 10) break;
    next = splitBlueprintCut(next, cutId);
  }
  return next;
}

export function convertCutToShowDontTell(
  blueprint: AiQuickBlueprint,
  cutId: string,
): AiQuickBlueprint {
  const ko = blueprint.locale === "ko";
  return {
    ...blueprint,
    cuts: blueprint.cuts.map((cut) => {
      if (cut.id !== cutId) return cut;
      const rev = cut.remixRevision + 1;
      return {
        ...cut,
        shotAngle: ko
          ? "손끝·시선 인서트 클로즈업 · 대사 최소화 연출"
          : "Hand & eye-line macro insert · visual subtext framing",
        scene: ko
          ? `설명 대사를 덜어내고 행동으로 보여준다 — ${cut.scene.replace(/\s*—\s*설명 대사를.*$/u, "")} (말없이 멈칫하는 손끝과 흔들리는 동공 포착)`
          : `Show through visible action instead of exposition — ${cut.scene.replace(/\s*—\s*Show through.*$/u, "")} (lingering focus on hesitant hands and shifting gaze)`,
        dialogue: ko ? "……." : "……",
        narration: ko
          ? "굳이 말로 꺼내지 않아도, 떨리는 손끝이 대답을 대신하고 있었다."
          : "No spoken explanation was needed; the hesitation in their hands said everything.",
        sfx: ko ? "스윽…" : "Still…",
        remixRevision: rev,
      };
    }),
  };
}
