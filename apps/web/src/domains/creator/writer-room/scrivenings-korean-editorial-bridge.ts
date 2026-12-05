/**
 * Writer Room · Scrivenings × 3-Stage Korean Editorial & Codex Voice Bridge
 *
 * 1) Scrivenings 연속 대본(`ScriptSceneCard[]`)에서 대사 줄("...", “...”, 화자: 대사)과
 *    지문·연출 노트(`cutNotes`)를 분리해 지문만 3단계 한국어 윤문·맞춤법·용어 통일을 수행하고,
 *    Codex 정본·별칭 고유명사와 LOCK 토큰을 100% 보호한다.
 * 2) 화자 표기 대사(`강유나: "..."`, 별칭 `은빛 검사: "..."`)를 Codex 캐릭터 말투 프로파일과 대조해
 *    존댓말/반말·하오체 불일치를 즉시 탐지한다.
 * 3) 적용 직전 수정 대상 씬마다 비파괴 스냅샷(`createSceneSnapshot`)을 자동 박제해 단어 Diff와 복원을 보장한다.
 * 4) Writer Room 7단계 문서(`StudioWriterRoomDocument`)의 산문 필드를 스캔해 `AI 제안 검토함` 대기 제안을 생성한다.
 */

import {
  admitStudioWriterRoomDocument,
  addStudioWriterRoomSuggestion,
  type StudioWriterRoomDocument,
} from "../studio-writer-room";
import {
  detectCharacterVoiceMismatches,
  type CharacterVoiceMismatch,
  type DialogueUtteranceInput,
} from "../writing-polish/dialogue-voice-cadence-guard";
import {
  applyTerminologyUnificationToText,
  auditKoreanAiAndTranslationese,
  inspectKoreanOrthography,
  inspectKoreanStyleConsistency,
  verifyLockTokensPreserved,
  type KoreanNaturalnessGrade,
  type TerminologyDriftItem,
} from "../writing-polish/korean-editorial-humanizer-style-engine";
import type { WritingPolishDocument } from "../writing-polish/studio-writing-polish";
import {
  buildVoiceProfilesFromCodexEntities,
  createSceneSnapshot,
  type CodexEntityEntry,
  type SceneSnapshotRecord,
  type ScriptSceneCard,
} from "./studio-scrivenings-snapshot-codex";

const STANDALONE_QUOTE_LINE_RE = /^\s*(?:["“”'‘’]|\[대사\])/u;
const SPEAKER_DIALOGUE_LINE_RE =
  /^\s*([가-힣A-Za-z0-9][가-힣A-Za-z0-9\s·_-]{0,18}?)(?:\s*\([^)\n]{1,20}\))?\s*[:：]\s*(.+)$/u;

export interface ScriveningsSceneEditorialSummary {
  readonly sceneId: string;
  readonly sceneTitle: string;
  readonly humanizerEditCount: number;
  readonly orthographyIssueCount: number;
  readonly nextBody: string;
  readonly nextCutNotes: string;
  readonly bodyChanged: boolean;
  readonly cutNotesChanged: boolean;
}

export interface ScriveningsKoreanEditorialReport {
  readonly worstGrade: KoreanNaturalnessGrade;
  readonly totalHumanizerEdits: number;
  readonly totalOrthographyIssues: number;
  readonly terminologyDrifts: readonly TerminologyDriftItem[];
  readonly codexVoiceMismatches: readonly CharacterVoiceMismatch[];
  readonly sceneSummaries: readonly ScriveningsSceneEditorialSummary[];
  readonly actionableSceneCount: number;
}

export interface ScriveningsEditorialApplyResult {
  readonly scenes: readonly ScriptSceneCard[];
  readonly snapshots: readonly SceneSnapshotRecord[];
  readonly changedSceneIds: readonly string[];
  readonly report: ScriveningsKoreanEditorialReport;
}

function collectCodexProtectedSurfaces(codexEntries: readonly CodexEntityEntry[]): readonly string[] {
  const seen = new Set<string>();
  for (const entry of codexEntries) {
    const names = [entry.canonical, ...entry.aliases];
    for (const raw of names) {
      const trimmed = raw.trim();
      if (trimmed.length >= 2) seen.add(trimmed);
    }
  }
  return [...seen].sort((a, b) => b.length - a.length);
}

function maskCodexSurfaces(
  text: string,
  surfaces: readonly string[],
): { readonly masked: string; readonly restore: (val: string) => string } {
  if (surfaces.length === 0 || !text) {
    return { masked: text, restore: (v) => v };
  }
  const vault: string[] = [];
  let current = text;
  for (const surface of surfaces) {
    const escaped = surface.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const re = new RegExp(escaped, "gu");
    current = current.replace(re, (m) => {
      const idx = vault.length;
      vault.push(m);
      return `"CODEXLOCK${idx}"`;
    });
  }
  const restore = (val: string): string =>
    val.replace(/"CODEXLOCK(\d+)"/gu, (_all, rawIdx: string) => vault[Number(rawIdx)] ?? _all);
  return { masked: current, restore };
}

export function isScriptDialogueLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (STANDALONE_QUOTE_LINE_RE.test(trimmed)) return true;
  const speakerMatch = SPEAKER_DIALOGUE_LINE_RE.exec(trimmed);
  if (!speakerMatch) return false;
  const label = (speakerMatch[1] ?? "").trim();
  if (/^(?:장소|시간|배경|효과음|SFX|카메라|연출|컷|메모|노트)$/iu.test(label)) return false;
  return true;
}

function polishSingleProseBlock(
  docId: string,
  label: string,
  rawText: string,
  protectedSurfaces: readonly string[],
  drifts: readonly TerminologyDriftItem[],
): {
  readonly nextText: string;
  readonly humanizerEdits: number;
  readonly orthographyIssues: number;
  readonly grade: KoreanNaturalnessGrade;
} {
  if (!rawText.trim()) {
    return { nextText: rawText, humanizerEdits: 0, orthographyIssues: 0, grade: "A" };
  }
  const { masked, restore } = maskCodexSurfaces(rawText, protectedSurfaces);
  const baseDoc: WritingPolishDocument = {
    id: docId,
    label,
    kind: "synopsis",
    text: masked,
  };
  const r1 = auditKoreanAiAndTranslationese(baseDoc);
  const afterStage1 = r1.lockTokensVerified && !r1.overEditBlocked ? r1.humanizedText : masked;

  const r2 = inspectKoreanOrthography({ ...baseDoc, text: afterStage1 });
  let current = verifyLockTokensPreserved(masked, r2.correctedText).preserved
    ? r2.correctedText
    : afterStage1;

  for (const drift of drifts) {
    const unified = applyTerminologyUnificationToText(current, drift);
    if (verifyLockTokensPreserved(masked, unified).preserved) {
      current = unified;
    }
  }

  const restored = restore(current);
  const finalSafe = verifyLockTokensPreserved(rawText, restored).preserved ? restored : rawText;
  return {
    nextText: finalSafe,
    humanizerEdits: r1.overEditBlocked ? 0 : r1.edits.length,
    orthographyIssues: r2.issues.length,
    grade: r1.grade === "D" ? "C" : r1.grade,
  };
}

function extractCodexBoundUtterances(
  scenes: readonly ScriptSceneCard[],
  codexEntries: readonly CodexEntityEntry[],
): readonly DialogueUtteranceInput[] {
  const speakerMap = new Map<string, string>();
  for (const entry of codexEntries) {
    if (entry.kind !== "character") continue;
    if (entry.status === "deprecated" || entry.status === "quarantined") continue;
    speakerMap.set(entry.canonical.trim().toLowerCase(), entry.id);
    for (const alias of entry.aliases) {
      if (alias.trim()) speakerMap.set(alias.trim().toLowerCase(), entry.id);
    }
  }
  if (speakerMap.size === 0) return Object.freeze([]);

  const utterances: DialogueUtteranceInput[] = [];
  for (const scene of scenes) {
    const lines = scene.body.split("\n");
    lines.forEach((line, lineIdx) => {
      const trimmed = line.trim();
      const colonIdx = trimmed.search(/[:：]/u);
      if (colonIdx <= 0 || colonIdx > 28) return;
      const rawHead = trimmed.slice(0, colonIdx).replace(/\([^)\n]*\)/gu, "").trim().toLowerCase();
      const charId = speakerMap.get(rawHead);
      if (!charId) return;
      const cleanedSpeech = trimmed.slice(colonIdx + 1).trim().replace(/^["“”'‘’]+|["“”'‘’]+$/gu, "").trim();
      if (!cleanedSpeech) return;
      utterances.push({
        id: `${scene.id}:L${lineIdx + 1}`,
        documentId: scene.id,
        characterId: charId,
        text: cleanedSpeech,
      });
    });
  }
  return Object.freeze(utterances);
}

/**
 * Scrivenings 전체 씬의 지문·컷 노트를 3단계 한국어 교열 기준으로 감사하고 Codex 말투 일관성을 함께 점검한다.
 */
export function auditScriveningsKoreanEditorial(
  scenes: readonly ScriptSceneCard[],
  codexEntries: readonly CodexEntityEntry[] = [],
): ScriveningsKoreanEditorialReport {
  const protectedSurfaces = collectCodexProtectedSurfaces(codexEntries);

  const proseOnlyDocs: WritingPolishDocument[] = scenes.map((scene) => {
    const narrationLines = scene.body
      .split("\n")
      .filter((line) => !isScriptDialogueLine(line))
      .join("\n");
    const combined = [narrationLines, scene.cutNotes].filter(Boolean).join("\n");
    return {
      id: scene.id,
      label: scene.title,
      kind: "synopsis",
      text: maskCodexSurfaces(combined, protectedSurfaces).masked,
    };
  });

  const consistency = inspectKoreanStyleConsistency(proseOnlyDocs);
  const gradeOrder = { A: 0, B: 1, C: 2, D: 3 } as const;
  let worstGrade: KoreanNaturalnessGrade = "A";
  let totalHumanizerEdits = 0;
  let totalOrthographyIssues = 0;

  const sceneSummaries: ScriveningsSceneEditorialSummary[] = scenes.map((scene) => {
    let sceneHumanizer = 0;
    let sceneOrtho = 0;
    const bodyLines = scene.body.split("\n");
    const nextBodyLines = bodyLines.map((line, idx) => {
      if (isScriptDialogueLine(line) || !line.trim()) return line;
      const res = polishSingleProseBlock(
        `${scene.id}-body-${idx}`,
        scene.title,
        line,
        protectedSurfaces,
        consistency.terminologyDrifts,
      );
      sceneHumanizer += res.humanizerEdits;
      sceneOrtho += res.orthographyIssues;
      if (gradeOrder[res.grade] > gradeOrder[worstGrade]) worstGrade = res.grade;
      return res.nextText;
    });

    const notesRes = polishSingleProseBlock(
      `${scene.id}-notes`,
      `${scene.title} 연출 노트`,
      scene.cutNotes,
      protectedSurfaces,
      consistency.terminologyDrifts,
    );
    sceneHumanizer += notesRes.humanizerEdits;
    sceneOrtho += notesRes.orthographyIssues;
    if (gradeOrder[notesRes.grade] > gradeOrder[worstGrade]) worstGrade = notesRes.grade;

    totalHumanizerEdits += sceneHumanizer;
    totalOrthographyIssues += sceneOrtho;

    const nextBody = nextBodyLines.join("\n");
    const nextCutNotes = notesRes.nextText;
    return Object.freeze({
      sceneId: scene.id,
      sceneTitle: scene.title,
      humanizerEditCount: sceneHumanizer,
      orthographyIssueCount: sceneOrtho,
      nextBody,
      nextCutNotes,
      bodyChanged: nextBody !== scene.body,
      cutNotesChanged: nextCutNotes !== scene.cutNotes,
    });
  });

  const voiceProfiles = buildVoiceProfilesFromCodexEntities(codexEntries);
  const utterances = extractCodexBoundUtterances(scenes, codexEntries);
  const voiceReport = detectCharacterVoiceMismatches(utterances, voiceProfiles);

  const actionableSceneCount = sceneSummaries.filter(
    (s) => s.bodyChanged || s.cutNotesChanged,
  ).length;

  return Object.freeze({
    worstGrade,
    totalHumanizerEdits,
    totalOrthographyIssues,
    terminologyDrifts: consistency.terminologyDrifts,
    codexVoiceMismatches: voiceReport.mismatches,
    sceneSummaries: Object.freeze(sceneSummaries),
    actionableSceneCount,
  });
}

/**
 * 수정될 모든 씬의 원본을 비파괴 스냅샷으로 먼저 박제한 뒤 3단계 한국어 교열 본문을 원자 반영한다.
 */
export function applyScriveningsKoreanEditorialWithSnapshots(
  scenes: readonly ScriptSceneCard[],
  snapshots: readonly SceneSnapshotRecord[],
  codexEntries: readonly CodexEntityEntry[],
  capturedAtIso: string,
): ScriveningsEditorialApplyResult {
  const report = auditScriveningsKoreanEditorial(scenes, codexEntries);
  if (report.actionableSceneCount === 0) {
    return Object.freeze({
      scenes,
      snapshots,
      changedSceneIds: Object.freeze([]),
      report,
    });
  }

  const summaryById = new Map(report.sceneSummaries.map((s) => [s.sceneId, s]));
  const changedSceneIds: string[] = [];
  const autoSnapshots: SceneSnapshotRecord[] = [];

  const nextScenes = scenes.map((scene) => {
    const summary = summaryById.get(scene.id);
    if (!summary || (!summary.bodyChanged && !summary.cutNotesChanged)) return scene;
    changedSceneIds.push(scene.id);
    autoSnapshots.push(
      createSceneSnapshot(scene, "3단계 한국어 교열 전 보관본", capturedAtIso),
    );
    return Object.freeze({
      ...scene,
      body: summary.nextBody,
      cutNotes: summary.nextCutNotes,
    });
  });

  const autoIds = new Set(autoSnapshots.map((s) => s.snapshotId));
  const mergedSnapshots = [
    ...autoSnapshots,
    ...snapshots.filter((s) => !autoIds.has(s.snapshotId)),
  ];

  return Object.freeze({
    scenes: Object.freeze(nextScenes),
    snapshots: Object.freeze(mergedSnapshots),
    changedSceneIds: Object.freeze(changedSceneIds),
    report,
  });
}

export interface WriterRoomEditorialQueueResult {
  readonly document: StudioWriterRoomDocument;
  readonly enqueuedCount: number;
}

/**
 * Writer Room 7단계 정규 문서의 산문 필드(기획·시놉시스·개요·비트·장면·컷 액션)를 점검해
 * 승인 전까지 원고를 덮어쓰지 않는 `AI 제안 검토함` 대기 제안으로 안전하게 적재한다.
 */
export function enqueueWriterRoomKoreanEditorialSuggestions(
  document: StudioWriterRoomDocument,
  createdAtIso: string,
): WriterRoomEditorialQueueResult {
  const targets: { readonly id: string; readonly label: string; readonly targetPath: string; readonly text: string }[] = [];

  if (document.stages.premise.text.trim()) {
    targets.push({
      id: "premise",
      label: "1단계 기획 전제",
      targetPath: "stages.premise.text",
      text: document.stages.premise.text,
    });
  }
  if (document.stages.synopsis.text.trim()) {
    targets.push({
      id: "synopsis",
      label: "2단계 시놉시스",
      targetPath: "stages.synopsis.text",
      text: document.stages.synopsis.text,
    });
  }
  if (document.stages["episode-outline"].summary.trim()) {
    targets.push({
      id: "outline-summary",
      label: "3단계 회차 개요",
      targetPath: "stages.episode-outline.summary",
      text: document.stages["episode-outline"].summary,
    });
  }
  for (const beat of document.stages.beats.items) {
    if (beat.summary.trim()) {
      targets.push({
        id: `beat-${beat.id}`,
        label: `비트 · ${beat.title || beat.id}`,
        targetPath: `stages.beats.items.${beat.id}.summary`,
        text: beat.summary,
      });
    }
  }
  for (const scene of document.stages.scenes.items) {
    if (scene.summary.trim()) {
      targets.push({
        id: `scene-${scene.id}`,
        label: `장면 · ${scene.heading || scene.id}`,
        targetPath: `stages.scenes.items.${scene.id}.summary`,
        text: scene.summary,
      });
    }
  }
  for (const panel of document.stages["panel-plan"].items) {
    if (panel.action.trim()) {
      targets.push({
        id: `panel-${panel.id}`,
        label: `컷 · ${panel.id}`,
        targetPath: `stages.panel-plan.items.${panel.id}.action`,
        text: panel.action,
      });
    }
  }

  if (targets.length === 0) {
    return Object.freeze({ document, enqueuedCount: 0 });
  }

  const consistency = inspectKoreanStyleConsistency(
    targets.map((t) => ({ id: t.id, label: t.label, kind: "synopsis" as const, text: t.text })),
  );

  let working = document;
  let enqueuedCount = 0;

  for (const item of targets) {
    const polished = polishSingleProseBlock(
      item.id,
      item.label,
      item.text,
      [],
      consistency.terminologyDrifts,
    );
    if (polished.nextText === item.text) continue;

    let hash = 2166136261;
    for (let i = 0; i < polished.nextText.length; i += 1) {
      hash ^= polished.nextText.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const suggestionId = `ked-${item.id}-${(hash >>> 0).toString(36)}`.slice(0, 48);
    if (working.suggestions.some((s) => s.id === suggestionId)) continue;

    const reasons: string[] = [];
    if (polished.humanizerEdits > 0) reasons.push(`AI·번역투 ${polished.humanizerEdits}건`);
    if (polished.orthographyIssues > 0) reasons.push(`어문·조사 교열 ${polished.orthographyIssues}건`);
    if (consistency.terminologyDrifts.length > 0) reasons.push("표준 용어 일원화");

    try {
      const candidate = addStudioWriterRoomSuggestion(working, {
        id: suggestionId,
        targetPath: item.targetPath,
        proposedValue: polished.nextText,
        rationale: `3단계 한국어 교열 (${reasons.join(" · ") || "표기 통일"}) — LOCK 수치·인용 보존 확인됨`,
        provenanceRef: "korean-editorial:3stage",
        createdAt: createdAtIso,
      });
      const receipt = admitStudioWriterRoomDocument(candidate, working);
      if (receipt.kind === "accepted" && receipt.document !== working) {
        working = receipt.document;
        enqueuedCount += 1;
      }
    } catch {
      // 동일 값·예산 초과 시 기존 문서를 무결하게 유지한다.
    }
  }

  return Object.freeze({ document: working, enqueuedCount });
}
