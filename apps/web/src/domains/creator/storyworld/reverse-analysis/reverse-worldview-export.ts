import type {
  StoryworldCharacter,
  StoryworldFactDefinition,
  StoryworldMotifDefinition,
  StoryworldProject,
  StoryworldScene,
  StoryworldSetupContract,
} from "../studio-storyworld-causality";
import { STORYWORLD_DOCUMENT_LIMITS, normalizeStoryworldProject } from "../studio-storyworld-document";
import {
  SPEECH_REGISTER_LABELS,
  type CharacterVoiceProfile,
} from "../../writing-polish/dialogue-voice-cadence-guard";
import {
  CLIFFHANGER_LABELS,
  EVIDENCE_BASIS_LABELS,
  type EvidenceBasis,
  type ReverseWorldviewReport,
} from "./reverse-analysis-types";
import { foreshadowPosition } from "./reverse-foreshadows";

export interface StoryworldMergePatchResult {
  readonly merged: StoryworldProject;
  readonly addedCharacters: number;
  readonly addedFacts: number;
  readonly addedScenes: number;
  readonly addedSetups: number;
  readonly addedMotifs: number;
}

export interface OrgWorldviewCharacterDraft {
  readonly name: string;
  readonly roleTitle: string;
  readonly faction: string;
  readonly description: string;
  readonly basis: EvidenceBasis;
  readonly episodeCount: number;
}

export function buildStoryworldMergePatch(
  base: StoryworldProject,
  report: ReverseWorldviewReport,
): StoryworldMergePatchResult {
  const existingCharNames = new Set(
    base.characters.flatMap((c) => [c.name.toLowerCase(), ...(c.aliases ?? []).map((a) => a.toLowerCase())]),
  );
  const existingCharIds = new Set(base.characters.map((c) => c.id));
  const nextCharacters: StoryworldCharacter[] = [...base.characters];
  let addedCharacters = 0;

  for (const extracted of report.characters) {
    if (nextCharacters.length >= STORYWORLD_DOCUMENT_LIMITS.characters) break;
    if (existingCharIds.has(extracted.id) || existingCharNames.has(extracted.name.toLowerCase())) continue;
    nextCharacters.push({
      id: extracted.id,
      name: extracted.name,
      ...(extracted.aliases.length > 0 ? { aliases: extracted.aliases } : {}),
      description: `역분석 ${EVIDENCE_BASIS_LABELS[extracted.basis]} · 언급 ${extracted.mentionCount}회 · 대사 ${extracted.dialogueLineCount}줄`,
      tags: ["reverse-analysis", extracted.basis],
    });
    existingCharIds.add(extracted.id);
    existingCharNames.add(extracted.name.toLowerCase());
    addedCharacters += 1;
  }

  const existingFactIds = new Set(base.facts.map((fact) => fact.id));
  const nextFacts: StoryworldFactDefinition[] = [...base.facts];
  let addedFacts = 0;
  for (const faction of report.factions) {
    if (nextFacts.length >= STORYWORLD_DOCUMENT_LIMITS.facts) break;
    const factId = `fact-${faction.id}`;
    if (existingFactIds.has(factId)) continue;
    nextFacts.push({
      id: factId,
      label: `세력: ${faction.name}`,
      subjectId: faction.id,
      key: "faction-presence",
      description: `역분석 ${EVIDENCE_BASIS_LABELS[faction.basis]} · ${faction.episodeNumbers.join(", ")}화 등장(${faction.count}회)`,
      initialValue: true,
      tags: ["reverse-analysis", "faction", faction.basis],
    });
    existingFactIds.add(factId);
    addedFacts += 1;
  }
  for (const location of report.locations.slice(0, 20)) {
    if (nextFacts.length >= STORYWORLD_DOCUMENT_LIMITS.facts) break;
    const factId = `fact-${location.id}`;
    if (existingFactIds.has(factId)) continue;
    nextFacts.push({
      id: factId,
      label: `장소: ${location.name}`,
      subjectId: location.id,
      key: "location-recurring",
      description: `역분석 ${EVIDENCE_BASIS_LABELS[location.basis]} · ${location.episodeNumbers.join(", ")}화 등장(${location.count}회)`,
      initialValue: true,
      tags: ["reverse-analysis", "location", location.basis],
    });
    existingFactIds.add(factId);
    addedFacts += 1;
  }

  const existingSetupIds = new Set((base.setupContracts ?? []).map((setup) => setup.id));
  const nextSetups: StoryworldSetupContract[] = [...(base.setupContracts ?? [])];
  let addedSetups = 0;
  for (const foreshadow of report.foreshadows) {
    if (existingSetupIds.has(foreshadow.id)) continue;
    nextSetups.push({
      id: foreshadow.id,
      label: `${foreshadow.keyword} (${foreshadow.status === "open" ? "미회수 후보" : foreshadow.status === "paid" ? "회수 후보" : "순서 확인"})`,
    });
    existingSetupIds.add(foreshadow.id);
    addedSetups += 1;
  }

  const existingMotifIds = new Set((base.motifs ?? []).map((motif) => motif.id));
  const nextMotifs: StoryworldMotifDefinition[] = [...(base.motifs ?? [])];
  let addedMotifs = 0;
  for (const prop of report.props.slice(0, 16)) {
    if (existingMotifIds.has(prop.id)) continue;
    nextMotifs.push({ id: prop.id, label: prop.name, minOccurrences: 2 });
    existingMotifIds.add(prop.id);
    addedMotifs += 1;
  }

  const existingEpisodes = new Set(
    base.scenes.map((scene) => scene.episodeNumber).filter((ep): ep is number => typeof ep === "number"),
  );
  const nextScenes: StoryworldScene[] = [...base.scenes];
  let maxOrder = base.scenes.reduce((max, scene) => Math.max(max, scene.order), 0);
  let addedScenes = 0;
  for (const milestone of report.timeline) {
    if (nextScenes.length >= STORYWORLD_DOCUMENT_LIMITS.scenes) break;
    if (existingEpisodes.has(milestone.episodeNumber)) continue;
    maxOrder += 1;
    const participantIds = nextCharacters
      .filter((char) => milestone.characterNames.includes(char.name))
      .map((char) => char.id);
    nextScenes.push({
      id: `reverse-ep-${milestone.episodeNumber}`,
      title: milestone.episodeTitle,
      order: maxOrder,
      episodeNumber: milestone.episodeNumber,
      ...(milestone.locationNames[0] ? { locationId: milestone.locationNames[0] } : {}),
      ...(participantIds.length > 0 ? { participantIds } : {}),
      source: {
        excerpt: milestone.evidence[0]?.quote ?? `${milestone.episodeNumber}화 역분석 장면`,
        boundary: "heading",
        ...(milestone.timeCues.length > 0 ? { timeCues: milestone.timeCues.slice(0, 8) } : {}),
      },
    });
    addedScenes += 1;
  }

  const merged = normalizeStoryworldProject({
    ...base,
    characters: nextCharacters,
    facts: nextFacts,
    scenes: nextScenes,
    ...(nextSetups.length > 0 ? { setupContracts: nextSetups } : {}),
    ...(nextMotifs.length > 0 ? { motifs: nextMotifs } : {}),
  });

  return { merged, addedCharacters, addedFacts, addedScenes, addedSetups, addedMotifs };
}

export function buildOrgWorldviewCharacterDrafts(
  report: ReverseWorldviewReport,
): readonly OrgWorldviewCharacterDraft[] {
  const defaultFaction = report.factions[0]?.name ?? "";
  return report.characters.map((character) => {
    const voice = report.voiceFingerprints.find((item) => item.characterId === character.id);
    const registerText = voice && voice.dominantRegister !== "neutral"
      ? `말투: ${SPEECH_REGISTER_LABELS[voice.dominantRegister]}`
      : "말투: 판단 유보";
    const sampleQuote = character.evidence[0]?.quote ? `근거: "${character.evidence[0].quote}"` : "";
    return {
      name: character.name,
      roleTitle: character.dialogueLineCount >= 3 ? "주요 등장인물(역분석)" : "등장인물 초안(역분석)",
      faction: defaultFaction,
      description: [
        `${EVIDENCE_BASIS_LABELS[character.basis]} · 언급 ${character.mentionCount}회 · 대사 ${character.dialogueLineCount}줄`,
        registerText,
        sampleQuote,
      ].filter(Boolean).join(" / "),
      basis: character.basis,
      episodeCount: character.episodeNumbers.length,
    };
  });
}

export function buildDialogueVoiceGuardProfiles(
  report: ReverseWorldviewReport,
): readonly CharacterVoiceProfile[] {
  return report.voiceFingerprints
    .filter((voice) => voice.dominantRegister !== "neutral")
    .map((voice) => ({
      characterId: voice.characterId,
      name: voice.characterName,
      speechRegister: voice.dominantRegister === "neutral" ? "haeyo" : voice.dominantRegister,
      preferredEndings: voice.topEndings.slice(0, 4).map((item) => item.term),
      forbiddenWords: [...voice.suggestedForbiddenWords],
      honorificRules: [],
    }));
}

export function buildReverseWorldviewBibleMarkdown(report: ReverseWorldviewReport): string {
  const lines: string[] = [
    `# ${report.projectTitle} — 역분석 세계관 바이블`,
    "",
    `- 생성 시각: ${report.generatedAtIso}`,
    `- 분석 범위: ${report.episodeCount}화 (${report.totalChars.toLocaleString("ko-KR")}자)`,
    `- 표기 기준: \`실측\`은 원문 직접 출현·집계 값이며, \`추정\`은 패턴/AI 기반 후보예요.`,
    "",
    "## 1. 인물",
  ];
  if (report.characters.length === 0) {
    lines.push("- 감지된 인물이 없어요.");
  } else {
    for (const c of report.characters) {
      const sample = c.evidence[0] ? ` (근거 ${c.evidence[0].episodeNumber}화: "${c.evidence[0].quote}")` : "";
      lines.push(`- **${c.name}** [${EVIDENCE_BASIS_LABELS[c.basis]}] — 언급 ${c.mentionCount}회, 대사 ${c.dialogueLineCount}줄, 회차 [${c.episodeNumbers.join(", ")}]${sample}`);
    }
  }

  lines.push("", "## 2. 동시 출현 관계망");
  if (report.relations.length === 0) {
    lines.push("- 같은 장면에서 함께 등장한 인물 쌍이 없어요.");
  } else {
    for (const r of report.relations) {
      lines.push(`- ${r.fromName} ↔ ${r.toName} [실측]: ${r.coOccurrenceCount}회 (회차 [${r.episodeNumbers.join(", ")}])`);
    }
  }

  lines.push("", "## 3. 세력 · 로케이션 · 소품 빈도");
  const pushFreqSection = (label: string, items: typeof report.locations) => {
    lines.push(`### ${label}`);
    if (items.length === 0) lines.push("- 없음");
    else items.forEach((item) => lines.push(`- ${item.name} [${EVIDENCE_BASIS_LABELS[item.basis]}]: ${item.count}회 (${item.episodeNumbers.join(", ")}화)`));
  };
  pushFreqSection("세력", report.factions);
  pushFreqSection("로케이션", report.locations);
  pushFreqSection("소품", report.props);

  lines.push("", "## 4. 타임라인 · 복선 · 설정 충돌 후보");
  for (const t of report.timeline) {
    lines.push(`- ${t.episodeNumber}화 ${t.episodeTitle} [${EVIDENCE_BASIS_LABELS[t.basis]}]: 시간 표지 [${t.timeCues.join(", ") || "없음"}] · 장소 [${t.locationNames.join(", ") || "없음"}]`);
  }
  lines.push("", "### 복선 후보");
  if (report.foreshadows.length === 0) lines.push("- 감지된 복선 키워드가 없어요.");
  for (const f of report.foreshadows) {
    const statusKo = f.status === "open" ? "미회수" : f.status === "paid" ? "회수 후보" : "순서 확인";
    lines.push(`- **${f.keyword}** (${statusKo}, 추정) — 열림 [${f.openEpisodes.join(", ") || "-"}] / 회수 [${f.payoffEpisodes.join(", ") || "-"}]`);
    const positions = f.evidence.filter(hit => hit.phase).map(foreshadowPosition);
    if (positions.length) lines.push(`  - ${positions.join(" → ")}`);
  }
  lines.push("", "### 설정 충돌 후보");
  if (report.conflicts.length === 0) lines.push("- 감지된 충돌 후보가 없어요.");
  for (const c of report.conflicts) {
    lines.push(`- [추정] ${c.summary}`);
  }

  lines.push("", "## 5. 캐릭터 말투 지문");
  for (const v of report.voiceFingerprints) {
    const reg = v.dominantRegister === "neutral" ? "판단 유보(중립)" : SPEECH_REGISTER_LABELS[v.dominantRegister];
    lines.push(`- **${v.characterName}** [${EVIDENCE_BASIS_LABELS[v.basis]}] — ${reg}, 대사 ${v.lineCount}줄, 평균 ${v.averageLengthChars}자, 어미 [${v.topEndings.map((e) => e.term).join(", ") || "-"}]`);
  }

  lines.push("", "## 6. 연출·페이싱 DNA 및 다음 화 콘티 지침");
  lines.push(`- 최다 엔딩 패턴: ${report.directingDna.cliffhangerDistribution[0] ? CLIFFHANGER_LABELS[report.directingDna.cliffhangerDistribution[0].kind] : "없음"}`);
  lines.push("", "```text", report.directingPromptHint, "```");

  if (report.aiEnrichment) {
    lines.push("", "## 7. AI 심층 해석 후보 (비파괴 · 추정)");
    lines.push(`- 공급자: ${report.aiEnrichment.providerLabel} (${report.aiEnrichment.model})`);
    lines.push(`- 개인정보 가림 건수: ${report.aiEnrichment.redactedCount}건`);
    for (const item of report.aiEnrichment.candidates) {
      lines.push(`- **[${item.category}] ${item.title}**: ${item.summary}`);
    }
  }
  return lines.join("\n");
}
