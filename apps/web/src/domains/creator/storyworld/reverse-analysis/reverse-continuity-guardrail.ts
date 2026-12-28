/**
 * 실시간 역세계관 연속성 가드레일 엔진 (100% 온디바이스 · 순수 결정론).
 *
 * 역분석 보고서(`ReverseWorldviewReport`)를 기준으로 작성 중인 초고 텍스트 또는 캔버스 페이지 대사를
 * 즉시 점검해 3가지 범주의 이탈을 근거 회차·인용 문장과 함께 보고한다:
 * 1) `speech-style-drift`: 말투 어조·금지어·호칭 이탈 및 모바일 390px 말풍선 과밀
 * 2) `timeline-or-prop-conflict`: 사망·퇴장 인물 무회상 발화, 파손·소실 소품 재등장,
 *    후속 회차 소품 조기 등장, 회수 완료 복선의 순서 충돌
 * 3) `absent-character-reference`: 편집 거리 1 오타 인물명 vs 미등록 신규 화자
 */

import type { BubbleVariant } from "../../studio-assets";
import {
  detectCharacterVoiceMismatches,
  evaluateMobileBubbleCadence,
  type CharacterHonorificRule,
  type CharacterVoiceProfile,
  type DialogueUtteranceInput,
} from "../../writing-polish/dialogue-voice-cadence-guard";
import type {
  AnalysisEvidence,
  CharacterVoiceFingerprint,
  ExtractedCharacter,
  ReverseWorldviewReport,
} from "./reverse-analysis-types";
import { extractEpisodeLines } from "./reverse-episode-parser";
import { buildDialogueVoiceGuardProfiles } from "./reverse-worldview-export";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type ContinuityGuardrailSeverity = "warn" | "error";

export type ContinuityGuardrailKind =
  | "speech-style-drift"
  | "timeline-or-prop-conflict"
  | "absent-character-reference";

export interface ContinuityGuardrailIssue {
  readonly id: string;
  readonly severity: ContinuityGuardrailSeverity;
  readonly kind: ContinuityGuardrailKind;
  readonly titleKo: string;
  readonly detailKo: string;
  readonly pageId?: string;
  readonly elementId?: string;
  readonly lineIndex?: number;
  readonly speakerName?: string;
  readonly evidence: readonly AnalysisEvidence[];
  readonly suggestionKo: string;
}

export interface ContinuityGuardrailPageElement {
  readonly id: string;
  readonly type: string;
  readonly text?: string;
  readonly variant?: BubbleVariant;
  readonly speakerName?: string;
  readonly name?: string;
}

export interface ContinuityGuardrailPageInput {
  readonly id: string;
  readonly name?: string;
  readonly note?: string;
  readonly elements: readonly ContinuityGuardrailPageElement[];
}

export interface ReverseContinuityGuardrailInput {
  readonly report: ReverseWorldviewReport;
  readonly pages?: readonly ContinuityGuardrailPageInput[];
  readonly draftText?: string;
  readonly targetEpisodeNumber?: number;
  readonly speakerMap?: Readonly<Record<string, string>>;
}

export interface ReverseContinuityGuardrailResult {
  readonly targetEpisodeNumber: number;
  readonly checkedUtteranceCount: number;
  readonly errorCount: number;
  readonly warnCount: number;
  readonly issues: readonly ContinuityGuardrailIssue[];
  readonly summaryKo: string;
}

interface DraftSegment {
  readonly id: string;
  readonly text: string;
  readonly rawText: string;
  readonly isDialogue: boolean;
  readonly isFlashback: boolean;
  readonly speakerName?: string;
  readonly bubbleVariant?: BubbleVariant;
  readonly pageId?: string;
  readonly elementId?: string;
  readonly lineIndex?: number;
}

const NON_SPEAKER_LABELS = new Set([
  "장소", "배경", "시간", "소품", "효과음", "sfx", "내레이션", "해설", "나레이션",
  "지문", "액션", "카메라", "앵글", "샷", "컷", "cut", "scene", "int", "ext",
  "제목", "메모", "노트", "주석", "비고", "bgm", "음악", "자막", "캡션", "상태",
  "회상", "과거", "현재",
]);

const DEATH_CUE_PATTERN = /(?:사망했|죽었|숨졌|목숨을\s*잃|세상을\s*떠났)/u;
const PROP_DESTROYED_PATTERN = /(?:부서진|부서졌|사라진|사라졌|불탄|불탔|파괴된|파괴됐|망가진|망가졌|깨진|깨졌|소실된)/u;
const PROP_RECOVERY_OR_ACKNOWLEDGED_PATTERN = /(?:수리|복원|되찾|다시\s*찾|찾고|찾아야|새로|대신|복제|부서진|사라진|불탄|깨진|망가진|파괴된)/u;
const FORESHADOW_REOPEN_PATTERN = /(?:비밀|숨긴|숨겨|정체|의문|수상한|모르겠|무엇인지|누구인지|단서|봉인|알\s*수\s*없|아직\s*몰라|뭘까|왜\s*숨|\?)/u;
const FORESHADOW_PAYOFF_PATTERN = /(?:밝혀|드러나|드러났|회수|해결|진실|정체는|알고\s*보니|기억해|열렸|돌려받)/u;
const FLASHBACK_NEGATION_PATTERN = /회상(?:이|은)?\s*아니/u;
const FLASHBACK_MARKER_PATTERN =
  /[[(（]\s*(?:회상|과거|플래시백|flashback|꿈|환상)\s*[\])）]|(?:^|\s)(?:회상|과거)(?:\s*[:：-]|의|\s*장면|\s*시점)/iu;

const RESPECTFUL_ADDRESS_TERMS = new Set([
  "선배", "선생님", "교수님", "팀장님", "부장님", "대표님", "사장님", "주인님", "전하", "폐하",
]);
const HISTORICAL_ADDRESS_TERMS = new Set(["전하", "폐하", "그대", "자네"]);
const MODERN_TITLE_TERMS: readonly string[] = ["사장님", "팀장님", "대표님", "부장님", "선배"];
const BLUNT_SHORT_ADDRESS_REGEX = /(?:^|[\s"'“「])(?:야(?=[,!?\s])|너(?=[,!?\s]|야|는|가|한테))/u;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function hasFlashbackMarker(text: string | undefined): boolean {
  if (!text) return false;
  if (FLASHBACK_NEGATION_PATTERN.test(text)) return false;
  return FLASHBACK_MARKER_PATTERN.test(text);
}

/** 코드포인트 기준 Levenshtein 편집 거리 (한국어 음절·영문 모두 결정론적 계산). */
export function computeLevenshteinDistance(left: string, right: string): number {
  const a = [...left];
  const b = [...right];
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const curr = new Array<number>(b.length + 1);
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    prev = curr;
  }
  return prev[b.length] ?? 0;
}

function resolveTargetEpisodeNumber(
  report: ReverseWorldviewReport,
  requested?: number,
): number {
  if (typeof requested === "number" && Number.isFinite(requested) && requested >= 1) {
    return Math.floor(requested);
  }
  const maxTimelineEp = report.timeline.reduce(
    (max, item) => Math.max(max, item.episodeNumber),
    0,
  );
  return Math.max(1, maxTimelineEp > 0 ? maxTimelineEp + 1 : report.episodeCount + 1);
}

function parseInlineSpeaker(rawText: string): { readonly speakerName?: string; readonly text: string } {
  const trimmed = rawText.trim();
  const colonMatch = /^([가-힣A-Za-z][가-힣A-Za-z0-9\s]{0,14})\s*[:：]\s*(.+)$/u.exec(trimmed);
  if (colonMatch) {
    const speaker = (colonMatch[1] ?? "").trim();
    if (!NON_SPEAKER_LABELS.has(speaker.toLowerCase())) {
      const cleanDialogue = (colonMatch[2] ?? "").trim().replace(/^["“「『']+|[”」』"']+$/gu, "").trim();
      return { speakerName: speaker, text: cleanDialogue };
    }
  }
  const bracketMatch = /^\[([가-힣A-Za-z][가-힣A-Za-z0-9\s]{0,12})\]\s*(.+)$/u.exec(trimmed);
  if (bracketMatch) {
    const speaker = (bracketMatch[1] ?? "").trim();
    if (!NON_SPEAKER_LABELS.has(speaker.toLowerCase()) && !speaker.startsWith("소품")) {
      const cleanDialogue = (bracketMatch[2] ?? "").trim().replace(/^["“「『']+|[”」』"']+$/gu, "").trim();
      return { speakerName: speaker, text: cleanDialogue };
    }
  }
  return { text: trimmed };
}

function collectDraftSegments(
  input: ReverseContinuityGuardrailInput,
  targetEpisodeNumber: number,
): readonly DraftSegment[] {
  const segments: DraftSegment[] = [];
  const speakerMap = input.speakerMap ?? {};

  for (const page of input.pages ?? []) {
    const pageFlashback = hasFlashbackMarker(page.name) || hasFlashbackMarker(page.note);
    for (const element of page.elements) {
      if (typeof element.text !== "string" || !element.text.trim()) continue;
      const mappedSpeaker =
        speakerMap[`${page.id}:${element.id}`]?.trim()
        || speakerMap[element.id]?.trim()
        || element.speakerName?.trim();
      const inline = parseInlineSpeaker(element.text);
      const speakerName = mappedSpeaker || inline.speakerName;
      const isBubble = element.type === "bubble";
      segments.push({
        id: `page:${page.id}:${element.id}`,
        text: inline.text,
        rawText: element.text.trim(),
        isDialogue: isBubble || Boolean(speakerName),
        isFlashback: pageFlashback || hasFlashbackMarker(element.text),
        speakerName,
        bubbleVariant: isBubble ? (element.variant ?? "speech") : undefined,
        pageId: page.id,
        elementId: element.id,
      });
    }
  }

  if (input.draftText?.trim()) {
    const { lines } = extractEpisodeLines({
      episodeNumber: targetEpisodeNumber,
      title: `${targetEpisodeNumber}화 초고`,
      rawText: input.draftText,
    });
    let activeFlashback = false;
    for (const line of lines) {
      if (line.kind === "blank") continue;
      if (line.kind === "header" && /[[(（]\s*(?:현재|복귀)\s*[\])）]/u.test(line.rawText)) {
        activeFlashback = false;
      }
      if (hasFlashbackMarker(line.rawText)) {
        activeFlashback = true;
      }
      const mappedSpeaker = speakerMap[`line:${line.lineIndex}`]?.trim();
      const speakerName = mappedSpeaker || line.speakerName;
      const lineFlashback =
        !FLASHBACK_NEGATION_PATTERN.test(line.rawText)
        && (line.isFlashback || activeFlashback || hasFlashbackMarker(line.rawText));
      segments.push({
        id: `line:${line.lineIndex}`,
        text: line.text || line.rawText.trim(),
        rawText: line.rawText.trim(),
        isDialogue: line.kind === "dialogue" || Boolean(speakerName),
        isFlashback: lineFlashback,
        speakerName,
        bubbleVariant: line.kind === "dialogue" ? "speech" : undefined,
        lineIndex: line.lineIndex,
      });
    }
  }

  return segments;
}

function buildDerivedHonorificRules(
  fingerprint: CharacterVoiceFingerprint,
): readonly CharacterHonorificRule[] {
  const recordedTerms = new Set(fingerprint.addressTerms.map((item) => item.term));
  const rules: CharacterHonorificRule[] = [];

  if (recordedTerms.has("선배")) {
    rules.push({
      targetName: "선배",
      expectedAddress: "선배",
      disallowedAddresses: ["형님", "사장님", "자네", "그대", "임마", "이 녀석"],
    });
  } else {
    const politeTitle = ["선생님", "교수님", "대표님", "팀장님", "부장님", "사장님", "주인님"]
      .find((term) => recordedTerms.has(term));
    if (politeTitle) {
      rules.push({
        targetName: politeTitle,
        expectedAddress: politeTitle,
        disallowedAddresses: ["자네", "그대", "임마", "이 녀석"],
      });
    }
  }
  const hasHistorical = [...recordedTerms].some((term) => HISTORICAL_ADDRESS_TERMS.has(term));
  if (hasHistorical || fingerprint.dominantRegister === "archaic" || fingerprint.dominantRegister === "haoche") {
    const preferred = fingerprint.addressTerms[0]?.term ?? "그대";
    rules.push({
      targetName: "상대",
      expectedAddress: preferred,
      disallowedAddresses: MODERN_TITLE_TERMS.filter((term) => !recordedTerms.has(term)),
    });
  } else if (fingerprint.dominantRegister === "banmal" && recordedTerms.has("너")) {
    const disallowed = ["전하", "폐하", "주인님", "대표님", "사장님"].filter((term) => !recordedTerms.has(term));
    if (disallowed.length > 0) {
      rules.push({
        targetName: "상대",
        expectedAddress: "너",
        disallowedAddresses: disallowed,
      });
    }
  }
  return rules;
}

function containsPropMention(text: string, propName: string): boolean {
  const clean = propName.trim();
  if (!clean) return false;
  if (/^[A-Za-z0-9]+$/u.test(clean)) {
    return new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(clean)}(?![A-Za-z0-9])`, "iu").test(text);
  }
  return text.includes(clean);
}

interface DeathRecord {
  readonly character: ExtractedCharacter;
  readonly deathEpisode: number;
  readonly evidence: readonly AnalysisEvidence[];
}

function extractDeceasedCharacterRecords(report: ReverseWorldviewReport): ReadonlyMap<string, DeathRecord> {
  const records = new Map<string, DeathRecord>();
  const register = (character: ExtractedCharacter, deathEpisode: number, evidence: readonly AnalysisEvidence[]) => {
    const prev = records.get(character.id);
    if (!prev || deathEpisode < prev.deathEpisode) {
      records.set(character.id, {
        character,
        deathEpisode,
        evidence: evidence.slice(0, 2),
      });
    }
  };

  for (const conflict of report.conflicts) {
    if (conflict.kind !== "status-reversal") continue;
    const deathEpisode = conflict.episodeNumbers.length > 0
      ? Math.min(...conflict.episodeNumbers)
      : (conflict.evidence[0]?.episodeNumber ?? 1);
    for (const character of report.characters) {
      const names = [character.name, ...character.aliases];
      const matched = names.some(
        (alias) => conflict.summary.includes(alias) || conflict.id.toLowerCase().includes(alias.toLowerCase()),
      );
      if (matched) {
        register(character, deathEpisode, conflict.evidence);
      }
    }
  }

  const globalEvidence: AnalysisEvidence[] = [
    ...report.characters.flatMap((character) => character.evidence),
    ...report.timeline.flatMap((milestone) => milestone.evidence),
    ...report.foreshadows.flatMap((item) => item.evidence),
  ];

  for (const character of report.characters) {
    const names = [character.name, ...character.aliases].filter((value) => value.trim().length > 0);
    for (const ev of globalEvidence) {
      if (!DEATH_CUE_PATTERN.test(ev.quote)) continue;
      const explicitlyTargeted = names.some((alias) =>
        new RegExp(
          `${escapeRegExp(alias)}(?:은|는|이|가|도)?\\s*(?:결국|이미|결말에|그날)?\\s*(?:사망했|죽었|숨졌|목숨을\\s*잃|세상을\\s*떠났)`,
          "u",
        ).test(ev.quote),
      );
      if (explicitlyTargeted) {
        register(character, ev.episodeNumber, [ev]);
      }
    }
  }

  return records;
}

interface DestroyedPropRecord {
  readonly propName: string;
  readonly destroyedEpisode: number;
  readonly evidence: readonly AnalysisEvidence[];
}

function extractDestroyedPropRecords(report: ReverseWorldviewReport): readonly DestroyedPropRecord[] {
  const byProp = new Map<string, DestroyedPropRecord>();
  const sharedEvidence: AnalysisEvidence[] = [
    ...report.characters.flatMap((item) => item.evidence),
    ...report.timeline.flatMap((item) => item.evidence),
    ...report.conflicts.flatMap((item) => item.evidence),
  ];
  for (const prop of report.props) {
    const candidates: AnalysisEvidence[] = [
      ...prop.evidence,
      ...report.foreshadows
        .filter((item) => item.keyword === prop.name || item.keyword.includes(prop.name))
        .flatMap((item) => item.evidence),
      ...sharedEvidence,
    ];
    for (const ev of candidates) {
      if (!containsPropMention(ev.quote, prop.name)) continue;
      if (!PROP_DESTROYED_PATTERN.test(ev.quote)) continue;
      const existing = byProp.get(prop.id);
      if (!existing || ev.episodeNumber > existing.destroyedEpisode) {
        byProp.set(prop.id, {
          propName: prop.name,
          destroyedEpisode: ev.episodeNumber,
          evidence: [ev],
        });
      }
    }
  }
  return [...byProp.values()];
}

export function evaluateReverseContinuityGuardrail(
  input: ReverseContinuityGuardrailInput,
): ReverseContinuityGuardrailResult {
  const { report } = input;
  const targetEpisodeNumber = resolveTargetEpisodeNumber(report, input.targetEpisodeNumber);
  const segments = collectDraftSegments(input, targetEpisodeNumber);
  const issues: ContinuityGuardrailIssue[] = [];
  const seenIssueIds = new Set<string>();

  const pushIssue = (issue: ContinuityGuardrailIssue) => {
    if (seenIssueIds.has(issue.id)) return;
    seenIssueIds.add(issue.id);
    issues.push(issue);
  };

  // 인물 인덱스(정규 이름 + 별칭)
  const charByLowerAlias = new Map<string, ExtractedCharacter>();
  const knownAliasEntries: { readonly candidate: string; readonly character: ExtractedCharacter }[] = [];
  for (const character of report.characters) {
    const lowerName = character.name.trim().toLowerCase();
    if (lowerName) {
      charByLowerAlias.set(lowerName, character);
      knownAliasEntries.push({ candidate: character.name.trim(), character });
    }
    for (const alias of character.aliases) {
      const cleanAlias = alias.trim();
      if (!cleanAlias) continue;
      charByLowerAlias.set(cleanAlias.toLowerCase(), character);
      knownAliasEntries.push({ candidate: cleanAlias, character });
    }
  }

  const fingerprintByCharId = new Map(
    report.voiceFingerprints.map((item) => [item.characterId, item]),
  );

  // 1) 말투 가드 프로파일 보강 (buildDialogueVoiceGuardProfiles 재사용)
  const baseVoiceProfiles = buildDialogueVoiceGuardProfiles(report);
  const enrichedProfiles: CharacterVoiceProfile[] = baseVoiceProfiles.map((profile) => {
    const fingerprint = fingerprintByCharId.get(profile.characterId);
    const derivedRules = fingerprint ? buildDerivedHonorificRules(fingerprint) : [];
    return {
      ...profile,
      honorificRules: [...(profile.honorificRules ?? []), ...derivedRules],
    };
  });
  const profileByCharId = new Map(enrichedProfiles.map((profile) => [profile.characterId, profile]));

  const voiceUtterances: DialogueUtteranceInput[] = [];
  const segmentByUtteranceId = new Map<string, DraftSegment>();

  // 2) 사망 인물 / 파손 소품 사전 추출
  const deceasedByCharId = extractDeceasedCharacterRecords(report);
  const destroyedProps = extractDestroyedPropRecords(report);

  for (const segment of segments) {
    const locFields = {
      ...(segment.pageId ? { pageId: segment.pageId } : {}),
      ...(segment.elementId ? { elementId: segment.elementId } : {}),
      ...(typeof segment.lineIndex === "number" ? { lineIndex: segment.lineIndex } : {}),
      ...(segment.speakerName ? { speakerName: segment.speakerName } : {}),
    };

    if (segment.isDialogue && segment.speakerName) {
      const cleanSpeaker = segment.speakerName.trim();
      const matchedChar = charByLowerAlias.get(cleanSpeaker.toLowerCase());

      if (matchedChar) {
        // 말투 점검 큐에 추가
        if (profileByCharId.has(matchedChar.id)) {
          voiceUtterances.push({
            id: segment.id,
            characterId: matchedChar.id,
            text: segment.text,
            bubbleVariant: segment.bubbleVariant,
          });
          segmentByUtteranceId.set(segment.id, segment);
        }

        // 경계 안전 존칭 호칭 이탈 추가 점검 ('야,' / '너 ' 등 짧은 반말 호칭)
        const fingerprint = fingerprintByCharId.get(matchedChar.id);
        if (fingerprint) {
          const usesRespectfulAddress = fingerprint.addressTerms.some((item) =>
            RESPECTFUL_ADDRESS_TERMS.has(item.term),
          );
          if (usesRespectfulAddress && BLUNT_SHORT_ADDRESS_REGEX.test(segment.text)) {
            const expectedTerm = fingerprint.addressTerms[0]?.term ?? "존칭 호칭";
            pushIssue({
              id: `${segment.id}:address-casual:${matchedChar.id}`,
              severity: "warn",
              kind: "speech-style-drift",
              titleKo: `${matchedChar.name} 호칭 이탈 의심`,
              detailKo: `${matchedChar.name} 캐릭터는 기존 연재에서 '${expectedTerm}' 등 존칭 호칭을 써 왔지만, 이번 대사에서 반말 호칭이 감지됐어요.`,
              ...locFields,
              evidence: fingerprint.sampleQuotes.slice(0, 2),
              suggestionKo: `관계 변화가 의도된 장면이 아니라면 '${expectedTerm}' 호칭으로 맞춰 주세요.`,
            });
          }
        }

        // 사망·퇴장 이후 회상 없는 발화 점검
        const deathRecord = deceasedByCharId.get(matchedChar.id);
        if (deathRecord && targetEpisodeNumber > deathRecord.deathEpisode && !segment.isFlashback) {
          pushIssue({
            id: `${segment.id}:deceased-speaker:${matchedChar.id}`,
            severity: "error",
            kind: "timeline-or-prop-conflict",
            titleKo: `${matchedChar.name} 사망·퇴장 이후 회상 표기 없는 대사`,
            detailKo: `${deathRecord.deathEpisode}화에서 사망·퇴장이 확인된 ${matchedChar.name} 캐릭터가 ${targetEpisodeNumber}화에서 회상 표기 없이 말하고 있어요.`,
            ...locFields,
            evidence: deathRecord.evidence,
            suggestionKo: "회상 장면이라면 장면 머리말이나 컷 메모에 '[회상]' 표기를 넣고, 현재 시점이라면 화자를 바꿔 주세요.",
          });
        }
      } else {
        // 3) 편집 거리 1 오타 vs 미등록 신규 화자
        const typoMatches = knownAliasEntries
          .filter(
            (entry) =>
              cleanSpeaker.length >= 2
              && entry.candidate.length >= 2
              && computeLevenshteinDistance(cleanSpeaker.toLowerCase(), entry.candidate.toLowerCase()) === 1,
          )
          .sort((a, b) => {
            const lenDiffA = Math.abs(a.candidate.length - cleanSpeaker.length);
            const lenDiffB = Math.abs(b.candidate.length - cleanSpeaker.length);
            return lenDiffA - lenDiffB
              || b.character.mentionCount - a.character.mentionCount
              || a.character.name.localeCompare(b.character.name, "ko");
          });
        const bestTypo = typoMatches[0];
        if (bestTypo) {
          pushIssue({
            id: `${segment.id}:speaker-typo:${cleanSpeaker}`,
            severity: "error",
            kind: "absent-character-reference",
            titleKo: `인물 이름 오타 의심: '${cleanSpeaker}' → '${bestTypo.character.name}'`,
            detailKo: resolveJosa`화자 '${cleanSpeaker}'은(는) 역분석 인물 목록에 없지만 기존 인물 '${bestTypo.character.name}'과(와) 한 글자만 달라요.`,
            ...locFields,
            evidence: bestTypo.character.evidence.slice(0, 2),
            suggestionKo: resolveJosa`기존 인물 '${bestTypo.character.name}'의 오타라면 화자 이름을 '${bestTypo.character.name}'(으)로 고쳐 주세요.`,
          });
        } else {
          pushIssue({
            id: `${segment.id}:speaker-unregistered:${cleanSpeaker}`,
            severity: "warn",
            kind: "absent-character-reference",
            titleKo: `미등록 신규 화자: '${cleanSpeaker}'`,
            detailKo: resolveJosa`'${cleanSpeaker}'은(는) 역분석 세계관 인물 목록(${report.characters.length}명)에 없는 새 화자예요.`,
            ...locFields,
            evidence: [],
            suggestionKo: "새 등장인물이라면 스토리월드 인물 목록에 추가하고, 기존 인물의 별명이라면 별칭으로 등록해 주세요.",
          });
        }
      }
    }

    // 모바일 390px 말풍선 길이 과밀 점검
    if (segment.isDialogue) {
      const cadence = evaluateMobileBubbleCadence({
        utteranceId: segment.id,
        text: segment.text,
        bubbleVariant: segment.bubbleVariant ?? "speech",
      });
      if (cadence.needsSplit) {
        const avgHint = report.directingDna.averageBalloonChars > 0
          ? ` 기존 연재 평균은 ${report.directingDna.averageBalloonChars}자예요.`
          : "";
        const splitHint = cadence.splitProposal
          ? `2개 말풍선 분할 제안: "${cadence.splitProposal.firstBubble}" / "${cadence.splitProposal.secondBubble}"`
          : "대사를 두 말풍선으로 나눠 모바일 가독성을 확보해 주세요.";
        pushIssue({
          id: `${segment.id}:bubble-length`,
          severity: "warn",
          kind: "speech-style-drift",
          titleKo: `말풍선 글자 수 과밀 (${cadence.visualCharCount}자)`,
          detailKo: `${cadence.guidanceKo}${avgHint}`,
          ...locFields,
          evidence: [],
          suggestionKo: splitHint,
        });
      }
    }

    // 파손·소실 소품 재등장 점검
    if (!segment.isFlashback && !PROP_RECOVERY_OR_ACKNOWLEDGED_PATTERN.test(segment.rawText)) {
      for (const destroyed of destroyedProps) {
        if (targetEpisodeNumber <= destroyed.destroyedEpisode) continue;
        if (!containsPropMention(segment.rawText, destroyed.propName)) continue;
        pushIssue({
          id: `${segment.id}:destroyed-prop:${destroyed.propName}`,
          severity: "error",
          kind: "timeline-or-prop-conflict",
          titleKo: `소실·파손 소품 '${destroyed.propName}' 재등장 의심`,
          detailKo: `${destroyed.destroyedEpisode}화에서 파손·소실로 기록된 '${destroyed.propName}' 소품이 ${targetEpisodeNumber}화에 복구·회상 표기 없이 다시 나와요.`,
          ...locFields,
          evidence: destroyed.evidence,
          suggestionKo: "회상 장면이라면 '[회상]'을 붙이고, 현재 시점이라면 소품을 되찾거나 수리한 경위를 먼저 적어 주세요.",
        });
      }
    }

    // 후속 회차 최초 등장 소품 조기 언급 점검
    for (const prop of report.props) {
      const firstEpisode = prop.episodeNumbers[0];
      if (typeof firstEpisode !== "number" || firstEpisode <= targetEpisodeNumber) continue;
      if (!containsPropMention(segment.rawText, prop.name)) continue;
      pushIssue({
        id: `${segment.id}:future-prop:${prop.id}`,
        severity: "error",
        kind: "timeline-or-prop-conflict",
        titleKo: `후속 회차 소품 '${prop.name}' 조기 등장`,
        detailKo: `'${prop.name}' 소품은 역분석 기준 ${firstEpisode}화에 처음 등장하지만, ${targetEpisodeNumber}화 초고에서 먼저 언급됐어요.`,
        ...locFields,
        evidence: prop.evidence.slice(0, 2),
        suggestionKo: `${targetEpisodeNumber}화로 앞당길 계획이 아니라면 소품 직접 등장은 ${firstEpisode}화에 맞춰 주세요.`,
      });
    }

    // 회수 완료 복선(paid) 순서 충돌 점검
    for (const foreshadow of report.foreshadows) {
      if (foreshadow.status !== "paid" || foreshadow.payoffEpisodes.length === 0) continue;
      if (!segment.rawText.includes(foreshadow.keyword)) continue;
      const lastPayoffEp = Math.max(...foreshadow.payoffEpisodes);
      const firstOpenEp = foreshadow.openEpisodes[0];

      if (
        targetEpisodeNumber > lastPayoffEp
        && !segment.isFlashback
        && FORESHADOW_REOPEN_PATTERN.test(segment.rawText)
        && !FORESHADOW_PAYOFF_PATTERN.test(segment.rawText)
      ) {
        pushIssue({
          id: `${segment.id}:foreshadow-reopened:${foreshadow.id}`,
          severity: "warn",
          kind: "timeline-or-prop-conflict",
          titleKo: `회수 완료 복선 '${foreshadow.keyword}' 재개방 의심`,
          detailKo: `'${foreshadow.keyword}' 복선은 ${foreshadow.payoffEpisodes.join(", ")}화에서 이미 회수 후보로 정리됐는데, ${targetEpisodeNumber}화에서 미해결 상태로 다시 열렸어요.`,
          ...locFields,
          evidence: foreshadow.evidence.slice(0, 2),
          suggestionKo: "이미 풀린 복선이라면 회상 표기를 붙이거나, 후속 파생 의문임을 대사에 분명히 적어 주세요.",
        });
      } else if (
        typeof firstOpenEp === "number"
        && targetEpisodeNumber < firstOpenEp
        && FORESHADOW_PAYOFF_PATTERN.test(segment.rawText)
      ) {
        pushIssue({
          id: `${segment.id}:foreshadow-early-payoff:${foreshadow.id}`,
          severity: "warn",
          kind: "timeline-or-prop-conflict",
          titleKo: `복선 '${foreshadow.keyword}' 설치 전 조기 회수`,
          detailKo: `'${foreshadow.keyword}' 복선은 ${firstOpenEp}화에 열렸지만, ${targetEpisodeNumber}화 초고에서 먼저 회수 표현이 나왔어요.`,
          ...locFields,
          evidence: foreshadow.evidence.slice(0, 2),
          suggestionKo: `${firstOpenEp}화 이후에 회수되도록 회차 순서를 조정해 주세요.`,
        });
      }
    }
  }

  // dialogue-voice-cadence-guard 통합 실행 (어조 이탈 · 금지어 · 호칭 규칙)
  const voiceReport = detectCharacterVoiceMismatches(voiceUtterances, enrichedProfiles);
  for (const mismatch of voiceReport.mismatches) {
    const seg = segmentByUtteranceId.get(mismatch.utteranceId);
    const fingerprint = fingerprintByCharId.get(mismatch.characterId);
    const kindTitle = mismatch.kind === "register-mismatch"
      ? `${mismatch.characterName} 말투 어조 이탈`
      : mismatch.kind === "forbidden-word"
        ? `${mismatch.characterName} 금지어 후보 사용`
        : mismatch.kind === "honorific-mismatch"
          ? `${mismatch.characterName} 호칭 이탈`
          : `${mismatch.characterName} 종결어미 변화`;
    pushIssue({
      id: `voice:${mismatch.id}`,
      severity: "warn",
      kind: "speech-style-drift",
      titleKo: kindTitle,
      detailKo: mismatch.kind === "honorific-mismatch"
        ? `${mismatch.reasonKo} (${mismatch.detectedSummaryKo})`
        : mismatch.reasonKo,
      ...(seg?.pageId ? { pageId: seg.pageId } : {}),
      ...(seg?.elementId ? { elementId: seg.elementId } : {}),
      ...(typeof seg?.lineIndex === "number" ? { lineIndex: seg.lineIndex } : {}),
      speakerName: seg?.speakerName ?? mismatch.characterName,
      evidence: fingerprint?.sampleQuotes.slice(0, 2) ?? [],
      suggestionKo: `수정 제안: "${mismatch.suggestionKo}" (${mismatch.expectedSummaryKo})`,
    });
  }

  issues.sort((a, b) => {
    const sevOrder = (a.severity === "error" ? 0 : 1) - (b.severity === "error" ? 0 : 1);
    if (sevOrder !== 0) return sevOrder;
    const lineA = a.lineIndex ?? Number.MAX_SAFE_INTEGER;
    const lineB = b.lineIndex ?? Number.MAX_SAFE_INTEGER;
    return lineA - lineB || a.id.localeCompare(b.id);
  });

  const errorCount = issues.filter((item) => item.severity === "error").length;
  const warnCount = issues.filter((item) => item.severity === "warn").length;
  const checkedUtteranceCount = segments.filter((item) => item.isDialogue).length;

  const summaryKo = segments.length === 0
    ? "점검할 초고나 컷 대사를 입력하면 실시간으로 설정 이탈을 확인해 드려요."
    : issues.length === 0
      ? `${targetEpisodeNumber}화 기준 대사 ${checkedUtteranceCount}건에서 설정·말투 이탈이 발견되지 않았어요.`
      : `${targetEpisodeNumber}화 기준 오류 ${errorCount}건 · 주의 ${warnCount}건이 감지됐어요.`;

  return Object.freeze({
    targetEpisodeNumber,
    checkedUtteranceCount,
    errorCount,
    warnCount,
    issues: Object.freeze(issues),
    summaryKo,
  });
}
