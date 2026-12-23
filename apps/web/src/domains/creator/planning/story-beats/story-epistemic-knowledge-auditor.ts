/**
 * 다중 에이전트 인식론적 지식 전이 오토마타(Epistemic Belief Tensor K[cut, actor, fact]) 기반
 * 캐릭터 알리바이·정보 누수 모순(미목격 비밀 발화) 탐지 · 극적 아이러니(독자 인지 ∧ 인물 미인지) 서스펜스 정량화 ·
 * 1클릭 목격/전달 연결 자동 보정 및 인물×비밀 인지 매트릭스(`.svg`) 출고 엔진.
 */
import { resolveJosa } from "@/shared/lib/resolve-josa";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface EpistemicFactProposition {
  readonly factId: string;
  readonly labelKo: string;
  readonly originCutNumber: number;
  readonly originCutId: string;
  readonly keywords: readonly string[];
}

export interface EpistemicLeakFinding {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly speaker: string;
  readonly factId: string;
  readonly factLabelKo: string;
  readonly messageKo: string;
}

export interface DramaticIronyWindow {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly factId: string;
  readonly unawareCharacters: readonly string[];
}

export interface EpistemicKnowledgeAuditReport {
  readonly characters: readonly string[];
  readonly facts: readonly EpistemicFactProposition[];
  /** 캐릭터별 최종 인지 상태 행렬 (characters.length × facts.length: 0=미인지, 1=목격, 2=전해들음) */
  readonly finalKnowledgeMatrix: readonly (readonly (0 | 1 | 2)[])[];
  readonly leakFindings: readonly EpistemicLeakFinding[];
  readonly dramaticIronyWindows: readonly DramaticIronyWindow[];
  readonly epistemicClean: boolean;
  readonly summaryKo: string;
}

const SECRET_MARKER_REGEX = /['"‘“]([^'"’”]{2,14})['"’”]|(비밀|봉인|배신|진범|계약서|회귀|독약|유언|열쇠|암호)/gu;

function resolveCutPresentCharacters(
  cut: PlotrCutCard,
  assetIdToCharName: ReadonlyMap<string, string>,
  knownCharacters: readonly string[],
): Set<string> {
  const present = new Set<string>();
  for (const aid of cut.referencedAssetIds) {
    const name = assetIdToCharName.get(aid);
    if (name) present.add(name);
  }
  for (const dlg of cut.dialogues) {
    if (dlg.kind === "speech" && dlg.speaker.trim()) {
      present.add(dlg.speaker.trim());
    }
  }
  for (const ch of knownCharacters) {
    if (ch.length >= 2 && cut.actionSummary.includes(ch)) {
      present.add(ch);
    }
  }
  return present;
}

function extractEpisodePropositions(doc: PlotrDocumentState): readonly EpistemicFactProposition[] {
  const facts: EpistemicFactProposition[] = [];
  const seenLabels = new Set<string>();

  doc.cuts.forEach((cut, idx) => {
    const tag = cut.foreshadowTag?.trim();
    if (tag && !seenLabels.has(tag)) {
      seenLabels.add(tag);
      facts.push({
        factId: `fact-tag-${facts.length + 1}`,
        labelKo: tag,
        originCutNumber: idx + 1,
        originCutId: cut.id,
        keywords: tag
          .split(/[\s·,/()-]+/u)
          .map((w) => w.trim())
          .filter((w) => w.length >= 2),
      });
    }

    const joined = `${cut.actionSummary} ${cut.dialogues.map((d) => d.text).join(" ")}`;
    for (const m of joined.matchAll(SECRET_MARKER_REGEX)) {
      const token = (m[1] ?? m[2] ?? "").trim();
      if (token.length >= 2 && !seenLabels.has(token) && facts.length < 8) {
        seenLabels.add(token);
        facts.push({
          factId: `fact-clue-${facts.length + 1}`,
          labelKo: token,
          originCutNumber: idx + 1,
          originCutId: cut.id,
          keywords: [token],
        });
      }
    }
  });

  // 명시적 비밀 태그가 전혀 없을 경우 소품(prop) 소재를 추적 단서로 등록
  if (facts.length === 0) {
    for (const asset of doc.assets) {
      if (asset.category === "prop" && asset.name.trim()) {
        const firstIdx = Math.max(
          0,
          doc.cuts.findIndex(
            (c) => c.referencedAssetIds.includes(asset.id) || c.actionSummary.includes(asset.name),
          ),
        );
        facts.push({
          factId: `fact-prop-${asset.id}`,
          labelKo: asset.name.trim(),
          originCutNumber: firstIdx + 1,
          originCutId: doc.cuts[firstIdx]?.id ?? "",
          keywords: [asset.name.trim()],
        });
      }
    }
  }

  return facts;
}

function textMentionsFact(text: string, fact: EpistemicFactProposition): boolean {
  if (text.includes(fact.labelKo)) return true;
  return fact.keywords.some((kw) => kw.length >= 2 && text.includes(kw));
}

/**
 * 컷 순서에 따른 인물별·독자별 지식 습득(목격=1, 전달=2) 전이를 추적하여
 * 미목격 비밀 발화 모순(정보 누수)과 극적 아이러니 구간을 진단한다.
 */
export function auditEpistemicKnowledgeAndIrony(
  doc: PlotrDocumentState,
): EpistemicKnowledgeAuditReport {
  const assetIdToChar = new Map<string, string>();
  const charSet = new Set<string>();
  for (const asset of doc.assets) {
    if (asset.category === "character" && asset.name.trim()) {
      assetIdToChar.set(asset.id, asset.name.trim());
      charSet.add(asset.name.trim());
    }
  }
  for (const cut of doc.cuts) {
    for (const dlg of cut.dialogues) {
      if (dlg.kind === "speech" && dlg.speaker.trim()) {
        charSet.add(dlg.speaker.trim());
      }
    }
  }

  const characters = Array.from(charSet);
  const facts = extractEpisodePropositions(doc);
  const nChars = characters.length;
  const nFacts = facts.length;

  if (doc.cuts.length === 0 || nChars === 0 || nFacts === 0) {
    return {
      characters,
      facts,
      finalKnowledgeMatrix: characters.map(() => facts.map(() => 0)),
      leakFindings: [],
      dramaticIronyWindows: [],
      epistemicClean: true,
      summaryKo: "인물 간 비밀·단서 인지 흐름에 모순이 없어요.",
    };
  }

  const charIndex = new Map(characters.map((name, i) => [name, i]));
  // 선할당 지식 행렬: 0=미인지, 1=현장 직접 목격, 2=대화 전달 습득
  const knowledge = new Uint8Array(nChars * nFacts);
  const audienceKnows = new Uint8Array(nFacts);

  const leakFindings: EpistemicLeakFinding[] = [];
  const dramaticIronyWindows: DramaticIronyWindow[] = [];

  doc.cuts.forEach((cut, cIdx) => {
    const cutNum = cIdx + 1;
    const present = resolveCutPresentCharacters(cut, assetIdToChar, characters);

    // 1) 기원 컷(originCutNumber === cutNum)인 사실은 현재 컷 현장 인물들과 독자가 직접 목격(1)
    facts.forEach((fact, fIdx) => {
      if (fact.originCutNumber === cutNum || cut.foreshadowTag?.trim() === fact.labelKo) {
        audienceKnows[fIdx] = 1;
        for (const actor of present) {
          const aIdx = charIndex.get(actor);
          if (aIdx !== undefined && knowledge[aIdx * nFacts + fIdx] === 0) {
            knowledge[aIdx * nFacts + fIdx] = 1;
          }
        }
      }
    });

    // 2) 대사에서 특정 사실이 언급될 때 발화자가 이미 알고 있는지 검증 후 동석자에게 전달(2)
    for (const dlg of cut.dialogues) {
      if (dlg.kind === "narration") {
        facts.forEach((fact, fIdx) => {
          if (textMentionsFact(dlg.text, fact)) audienceKnows[fIdx] = 1;
        });
        continue;
      }
      const speaker = dlg.speaker.trim();
      const sIdx = charIndex.get(speaker);
      if (sIdx === undefined) continue;

      facts.forEach((fact, fIdx) => {
        if (cutNum <= fact.originCutNumber) return;
        if (!textMentionsFact(dlg.text, fact)) return;

        const speakerKnew = (knowledge[sIdx * nFacts + fIdx] ?? 0) > 0;
        const coPresentKnower = Array.from(present).some((other) => {
          const oIdx = charIndex.get(other);
          return oIdx !== undefined && oIdx !== sIdx && (knowledge[oIdx * nFacts + fIdx] ?? 0) > 0;
        });

        if (!speakerKnew && !coPresentKnower) {
          leakFindings.push({
            cutNumber: cutNum,
            cutId: cut.id,
            speaker,
            factId: fact.factId,
            factLabelKo: fact.labelKo,
            messageKo: resolveJosa(`#${cutNum}컷에서 '${speaker}'이(가) 목격·전달받지 못한 단서('${fact.labelKo}', #${fact.originCutNumber}컷 발생)를 언급해요.`),
          });
        }

        // 발화 이후 현장 동석자 전원과 독자에게 지식 전파
        audienceKnows[fIdx] = 1;
        for (const listener of present) {
          const lIdx = charIndex.get(listener);
          if (lIdx !== undefined && knowledge[lIdx * nFacts + fIdx] === 0) {
            knowledge[lIdx * nFacts + fIdx] = 2;
          }
        }
      });
    }

    // 3) 극적 아이러니 계측: 독자는 이미 알고 있으나(audienceKnows=1) 현재 컷 등장인물 중 모르는 인물이 존재
    facts.forEach((fact, fIdx) => {
      if (audienceKnows[fIdx] === 0) return;
      const unaware: string[] = [];
      for (const actor of present) {
        const aIdx = charIndex.get(actor);
        if (aIdx !== undefined && knowledge[aIdx * nFacts + fIdx] === 0) {
          unaware.push(actor);
        }
      }
      if (unaware.length > 0) {
        dramaticIronyWindows.push({
          cutNumber: cutNum,
          cutId: cut.id,
          factId: fact.factId,
          unawareCharacters: unaware,
        });
      }
    });
  });

  const finalKnowledgeMatrix: (0 | 1 | 2)[][] = characters.map((_, aIdx) =>
    facts.map((__, fIdx) => (knowledge[aIdx * nFacts + fIdx] ?? 0) as 0 | 1 | 2),
  );

  const epistemicClean = leakFindings.length === 0;
  const summaryKo = epistemicClean
    ? `단서 ${nFacts}건 인지 무결 · 극적 아이러니 서스펜스 ${dramaticIronyWindows.length}구간`
    : `미목격 정보 누수 ${leakFindings.length}건 감지 · 극적 아이러니 ${dramaticIronyWindows.length}구간`;

  return {
    characters,
    facts,
    finalKnowledgeMatrix,
    leakFindings,
    dramaticIronyWindows,
    epistemicClean,
    summaryKo,
  };
}

/**
 * 미목격 비밀 발화 모순(정보 누수)이 발생한 인물을 해당 단서 기원 컷의 현장 목격자(`referencedAssetIds` 또는 지문 목격 메모)로
 * 자동 연결해 알리바이·정보 전이 정합성을 복원한다.
 */
export function repairEpistemicKnowledgeLeaks(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: EpistemicKnowledgeAuditReport;
  readonly afterReport: EpistemicKnowledgeAuditReport;
} {
  const beforeReport = auditEpistemicKnowledgeAndIrony(doc);
  if (beforeReport.leakFindings.length === 0) {
    return { nextDocument: doc, beforeReport, afterReport: beforeReport };
  }

  const charNameToAssetId = new Map<string, string>();
  for (const asset of doc.assets) {
    if (asset.category === "character" && asset.name.trim()) {
      charNameToAssetId.set(asset.name.trim(), asset.id);
    }
  }

  const factById = new Map(beforeReport.facts.map((f) => [f.factId, f]));
  const witnessesToAddByCutId = new Map<string, Set<string>>();

  for (const leak of beforeReport.leakFindings) {
    const fact = factById.get(leak.factId);
    if (!fact) continue;
    const bucket = witnessesToAddByCutId.get(fact.originCutId) ?? new Set<string>();
    bucket.add(leak.speaker);
    witnessesToAddByCutId.set(fact.originCutId, bucket);
  }

  const nextCuts = doc.cuts.map((cut) => {
    const witnesses = witnessesToAddByCutId.get(cut.id);
    if (!witnesses || witnesses.size === 0) return cut;

    const nextRefs = new Set(cut.referencedAssetIds);
    const noteNames: string[] = [];
    for (const speakerName of witnesses) {
      const aid = charNameToAssetId.get(speakerName);
      if (aid) nextRefs.add(aid);
      if (!cut.actionSummary.includes(speakerName)) {
        noteNames.push(speakerName);
      }
    }

    const suffix =
      noteNames.length > 0 ? ` (${noteNames.join("·")} 동석 목격)` : "";
    return {
      ...cut,
      referencedAssetIds: Array.from(nextRefs),
      actionSummary: `${cut.actionSummary.trim()}${suffix}`,
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    beforeReport,
    afterReport: auditEpistemicKnowledgeAndIrony(nextDocument),
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/** 인물 × 단서 인지 상태(목격 · 전달 · 미인지) 매트릭스를 출판용 `.svg` 다이어그램으로 내보낸다. */
export function exportEpistemicKnowledgeMatrixSvg(
  projectTitle: string,
  report: EpistemicKnowledgeAuditReport,
): string {
  const cols = Math.max(1, report.facts.length);
  const rows = Math.max(1, report.characters.length);
  const leftW = 148;
  const cellW = 112;
  const cellH = 36;
  const topH = 84;
  const width = Math.max(460, leftW + cols * cellW + 32);
  const height = topH + rows * cellH + 40;

  const colHeaders = report.facts
    .map(
      (f, c) =>
        `  <text x="${leftW + c * cellW + cellW * 0.5}" y="${topH - 12}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="11" font-weight="700" fill="oklch(0.24 0.02 255)">${escapeXml(f.labelKo.slice(0, 9))} (#${f.originCutNumber})</text>`,
    )
    .join("\n");

  const cells: string[] = [];
  report.characters.forEach((ch, r) => {
    const y = topH + r * cellH;
    cells.push(
      `  <text x="${leftW - 12}" y="${y + 22}" text-anchor="end" font-family="Pretendard, sans-serif" font-size="11.5" font-weight="700" fill="oklch(0.22 0.02 255)">${escapeXml(ch.slice(0, 10))}</text>`,
    );
    report.facts.forEach((_, c) => {
      const state = report.finalKnowledgeMatrix[r]?.[c] ?? 0;
      const x = leftW + c * cellW;
      const fill =
        state === 1
          ? "oklch(0.62 0.16 155)"
          : state === 2
            ? "oklch(0.66 0.13 245)"
            : "oklch(0.94 0.01 255)";
      const textFill = state === 0 ? "oklch(0.48 0.02 255)" : "white";
      const label = state === 1 ? "직접 목격" : state === 2 ? "전달 인지" : "미인지";
      cells.push(
        `  <rect x="${x + 3}" y="${y + 3}" width="${cellW - 6}" height="${cellH - 6}" rx="6" fill="${fill}" />`,
        `  <text x="${x + cellW * 0.5}" y="${y + 22}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="10.5" font-weight="700" fill="${textFill}">${label}</text>`,
      );
    });
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-epistemic-matrix">`,
    `  <rect width="${width}" height="${height}" fill="white" />`,
    `  <text x="20" y="28" font-family="Pretendard, sans-serif" font-size="14.5" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(projectTitle.trim() || "스토리 아틀리에")} — 인물별 단서·비밀 인지 매트릭스</text>`,
    `  <text x="20" y="47" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.42 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    colHeaders,
    ...cells,
    `</svg>\n`,
  ].join("\n");
}
