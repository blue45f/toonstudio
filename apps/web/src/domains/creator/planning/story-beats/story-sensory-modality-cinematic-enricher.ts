/**
 * 5감각 영화적 묘사(시각·명암 / 청각·폴리 / 촉각·온도 / 공간·원근 / 운동·무게중심) 분포 감사기,
 * '하얀 방 증후군(White-Room Syndrome: 감각 공백 지문)' 컷 검출,
 * 대사 원문 100% 보존 다감각 연출 지문 보강기 및 5축 감각 레이더·컷 히트맵(`.svg`) 익스포터.
 */
import type { PlotrOutputFormat } from "./story-beat-types";
import { readStorySpeaker } from "./story-script-parser";

export type SensoryModalityId =
  | "visual-light"
  | "auditory-foley"
  | "tactile-thermal"
  | "spatial-depth"
  | "kinetic-weight";

export interface SensoryModalityChannelStat {
  readonly id: SensoryModalityId;
  readonly labelKo: string;
  readonly hitCount: number;
  readonly sharePct: number;
  readonly strokeOklch: string;
}

export interface CutSensoryModalitySlice {
  readonly cutNumber: number;
  readonly activeChannelCount: number;
  readonly channelFlags: readonly [boolean, boolean, boolean, boolean, boolean];
  readonly isWhiteRoom: boolean;
}

export interface ScriptSensoryModalityReport {
  readonly cutCount: number;
  readonly totalSensoryHits: number;
  readonly normalizedShannonBalance: number;
  readonly immersionScore: number;
  readonly whiteRoomCutNumbers: readonly number[];
  readonly channels: readonly SensoryModalityChannelStat[];
  readonly cuts: readonly CutSensoryModalitySlice[];
  readonly summaryKo: string;
}

interface ModalityRuleSpec {
  readonly id: SensoryModalityId;
  readonly labelKo: string;
  readonly strokeOklch: string;
  readonly regex: RegExp;
  readonly enrichSnippets: readonly string[];
}

const MODALITY_SPECS: readonly ModalityRuleSpec[] = Object.freeze([
  {
    id: "visual-light",
    labelKo: "시각·명암",
    strokeOklch: "oklch(0.60 0.18 65)",
    regex: /(?:빛|그림자|역광|실루엣|어둠|네온|반사|시선|안개|번쩍|잔상|조명|노을|새벽빛|눈동자)/u,
    enrichSnippets: [
      "비스듬한 역광이 인물의 실루엣과 긴 그림자를 바닥에 가른다",
      "창가에서 스며든 서늘한 명암 대비가 시선 끝을 선명히 비춘다",
    ],
  },
  {
    id: "auditory-foley",
    labelKo: "청각·폴리",
    strokeOklch: "oklch(0.58 0.18 250)",
    regex: /(?:소리|초침|빗소리|정적|침묵|발걸음|숨소리|울리|속삭|쾅|콰앙|스윽|드드득|메아리|철컥)/u,
    enrichSnippets: [
      "낮은 발걸음 잔향 뒤로 숨소리마저 삼키는 팽팽한 정적이 흐른다",
      "미세한 시계 초침 소리와 옷자락 스치는 마찰음이 공간을 채운다",
    ],
  },
  {
    id: "tactile-thermal",
    labelKo: "촉각·온도",
    strokeOklch: "oklch(0.60 0.19 24)",
    regex: /(?:차가운|서늘|뜨거운|식은땀|거친|축축|떨리는|움켜|온기|바람|숨결|칼날|시린|서늘한|매끄러)/u,
    enrichSnippets: [
      "서늘한 공기가 손끝을 스치며 미세한 긴장감이 손마디에 맺힌다",
      "차가운 금속 질감과 대비되는 뜨거운 숨결이 거리감을 조인다",
    ],
  },
  {
    id: "spatial-depth",
    labelKo: "공간·원근",
    strokeOklch: "oklch(0.60 0.15 160)",
    regex: /(?:너머|전경|배경|복도|천장|창가|문틈|반보|계단|골목|유리|거리|구석|기둥|수평선)/u,
    enrichSnippets: [
      "흐릿한 전경 기둥 너머 깊은 원근 공간 끝에 피사체가 또렷이 잡힌다",
      "좁혀진 반보 거리와 등 뒤로 열린 깊은 복도 소실점이 대비된다",
    ],
  },
  {
    id: "kinetic-weight",
    labelKo: "운동·무게",
    strokeOklch: "oklch(0.58 0.18 312)",
    regex: /(?:다가서|물러서|멈춰|고개를|내려놓|돌리|쓰러|달리|부딪|기울|딛고|고쳐\s*쥐|몸을\s*낮)/u,
    enrichSnippets: [
      "무게중심을 앞발로 옮기며 반박자 멈춰 서서 고개를 천천히 든다",
      "손에 쥔 소품을 단호히 내려놓으며 상체를 반보 앞으로 기울인다",
    ],
  },
]);

const CUT_HEADER_RE = /^\[(?:컷|CUT|샷|SHOT)\s*(\d+)\]\s*(.*)$/iu;

interface ParsedScriptCutChunk {
  readonly cutNumber: number;
  readonly headerLineIndex: number;
  readonly stageDirectionText: string;
  readonly hasSpokenDialogue: boolean;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function parseScriptCutChunks(rawScript: string): readonly ParsedScriptCutChunk[] {
  const lines = rawScript.split("\n");
  const chunks: Array<{
    cutNumber: number;
    headerLineIndex: number;
    directions: string[];
    hasSpokenDialogue: boolean;
  }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? "").trim();
    if (!trimmed) continue;
    const header = CUT_HEADER_RE.exec(trimmed);
    if (header) {
      chunks.push({
        cutNumber: Number(header[1] ?? chunks.length + 1),
        headerLineIndex: i,
        directions: [header[2] ?? ""],
        hasSpokenDialogue: false,
      });
      continue;
    }

    const spk = readStorySpeaker(trimmed);
    if (chunks.length === 0) {
      chunks.push({
        cutNumber: 1,
        headerLineIndex: spk ? -1 : i,
        directions: spk ? [] : [trimmed],
        hasSpokenDialogue: Boolean(spk),
      });
    } else {
      const active = chunks[chunks.length - 1]!;
      if (spk) active.hasSpokenDialogue = true;
      else active.directions.push(trimmed);
    }
  }

  return chunks.map((c) => ({
    cutNumber: c.cutNumber,
    headerLineIndex: c.headerLineIndex,
    stageDirectionText: c.directions.join(" ").trim(),
    hasSpokenDialogue: c.hasSpokenDialogue,
  }));
}

/**
 * 원문 대본(`rawScript`)의 컷별 지문을 5대 감각 채널로 분해하여 감각 균형도(`0..1`)와
 * 감각 단서가 비어 있는 '하얀 방 증후군(White-Room)' 컷을 선할당 TypedArray로 진단한다.
 */
export function auditScriptSensoryModalities(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): ScriptSensoryModalityReport {
  const chunks = parseScriptCutChunks(rawScript);
  const cutCount = chunks.length;
  const channelTotals = new Int32Array(5);
  const matrix = new Uint8Array(Math.max(1, cutCount * 5));

  let totalSensoryHits = 0;
  const cuts: CutSensoryModalitySlice[] = [];
  const whiteRoomCutNumbers: number[] = [];

  for (let c = 0; c < cutCount; c += 1) {
    const chunk = chunks[c]!;
    const text = chunk.stageDirectionText;
    let activeChannels = 0;
    for (let m = 0; m < 5; m += 1) {
      const hit = MODALITY_SPECS[m]!.regex.test(text);
      if (hit) {
        matrix[c * 5 + m] = 1;
        channelTotals[m] = (channelTotals[m] ?? 0) + 1;
        activeChannels += 1;
        totalSensoryHits += 1;
      }
    }
    const minRequired = format === "cuttoon" ? 1 : 2;
    const isWhiteRoom = activeChannels < minRequired;
    if (isWhiteRoom) whiteRoomCutNumbers.push(chunk.cutNumber);

    cuts.push({
      cutNumber: chunk.cutNumber,
      activeChannelCount: activeChannels,
      channelFlags: [
        matrix[c * 5] === 1,
        matrix[c * 5 + 1] === 1,
        matrix[c * 5 + 2] === 1,
        matrix[c * 5 + 3] === 1,
        matrix[c * 5 + 4] === 1,
      ],
      isWhiteRoom,
    });
  }

  let entropy = 0;
  if (totalSensoryHits > 0) {
    for (let m = 0; m < 5; m += 1) {
      const cnt = channelTotals[m] ?? 0;
      if (cnt > 0) {
        const p = cnt / totalSensoryHits;
        entropy -= p * Math.log2(p);
      }
    }
  }
  const normalizedShannonBalance = Number(
    Math.max(0, Math.min(1, totalSensoryHits > 0 ? entropy / Math.log2(5) : 0)).toFixed(3),
  );
  const densityRatio = cutCount > 0 ? Math.min(1, totalSensoryHits / (cutCount * 2.5)) : 0;
  const whiteRoomPenalty = cutCount > 0 ? (whiteRoomCutNumbers.length / cutCount) * 38 : 0;
  const immersionScore =
    cutCount === 0
      ? 0
      : Math.max(
          12,
          Math.min(
            100,
            Math.round(normalizedShannonBalance * 52 + densityRatio * 48 - whiteRoomPenalty + 10),
          ),
        );

  const channels: SensoryModalityChannelStat[] = MODALITY_SPECS.map((spec, idx) => {
    const cnt = channelTotals[idx] ?? 0;
    return {
      id: spec.id,
      labelKo: spec.labelKo,
      hitCount: cnt,
      sharePct: totalSensoryHits > 0 ? Math.round((cnt / totalSensoryHits) * 100) : 0,
      strokeOklch: spec.strokeOklch,
    };
  });

  const summaryKo =
    cutCount === 0
      ? "대본을 입력하면 5감각 연출 밀도가 분석돼요."
      : whiteRoomCutNumbers.length > 0
        ? `감각 몰입 ${immersionScore}점 · 하얀방 공백 ${whiteRoomCutNumbers.length}컷(${whiteRoomCutNumbers.map((n) => `${n}컷`).join("·")})`
        : `감각 몰입 ${immersionScore}점 · 5감각 균형 ${(normalizedShannonBalance * 100).toFixed(0)}% 클린`;

  return {
    cutCount,
    totalSensoryHits,
    normalizedShannonBalance,
    immersionScore,
    whiteRoomCutNumbers,
    channels,
    cuts,
    summaryKo,
  };
}

export interface SensoryEnrichmentResult {
  readonly transformedScript: string;
  readonly enrichedCutCount: number;
  readonly beforeReport: ScriptSensoryModalityReport;
  readonly afterReport: ScriptSensoryModalityReport;
}

/**
 * 대사 줄(`화자: "..."` 및 나레이션)은 한 글자도 바꾸지 않고 100% 보존하면서,
 * 감각 단서가 부족한 White-Room 컷의 지문에 전체 대본에서 가장 희소한 감각 채널 2종을 보강한다.
 */
export function enrichWhiteRoomSensoryStageDirections(
  rawScript: string,
  format: PlotrOutputFormat = "webtoon",
): SensoryEnrichmentResult {
  const beforeReport = auditScriptSensoryModalities(rawScript, format);
  if (beforeReport.whiteRoomCutNumbers.length === 0 || !rawScript.trim()) {
    return {
      transformedScript: rawScript,
      enrichedCutCount: 0,
      beforeReport,
      afterReport: beforeReport,
    };
  }

  const lines = rawScript.split("\n");
  const chunks = parseScriptCutChunks(rawScript);
  const runningCounts = new Int32Array(beforeReport.channels.map((ch) => ch.hitCount));
  let enrichedCutCount = 0;

  chunks.forEach((chunk, idx) => {
    const slice = beforeReport.cuts[idx];
    if (!slice || !slice.isWhiteRoom) return;

    // 현재 해당 컷에 없고 전체 대본에서도 가장 희소한 감각 채널 2개를 선택
    const candidateModalities = [0, 1, 2, 3, 4]
      .filter((m) => !slice.channelFlags[m])
      .sort((a, b) => (runningCounts[a] ?? 0) - (runningCounts[b] ?? 0))
      .slice(0, 2);
    if (candidateModalities.length === 0) return;

    const additions = candidateModalities.map((m) => {
      runningCounts[m] = (runningCounts[m] ?? 0) + 1;
      const pool = MODALITY_SPECS[m]!.enrichSnippets;
      return pool[(idx + m) % pool.length]!;
    });
    const suffix = `${additions.join(". ")}.`;

    if (chunk.headerLineIndex >= 0) {
      const baseLine = (lines[chunk.headerLineIndex] ?? "").trim().replace(/[.]+$/u, "");
      lines[chunk.headerLineIndex] = `${baseLine}. ${suffix}`;
      enrichedCutCount += 1;
    } else if (idx === 0 && lines.length > 0) {
      lines.unshift(`[컷 1] ${suffix}`);
      enrichedCutCount += 1;
    }
  });

  const transformedScript = lines.join("\n");
  return {
    transformedScript,
    enrichedCutCount,
    beforeReport,
    afterReport: auditScriptSensoryModalities(transformedScript, format),
  };
}

/**
 * 5축 감각 밸런스 오각형 레이더와 컷×감각 매트릭스를 순수 OKLCH 벡터(`.svg`)로 출고한다.
 */
export function exportSensoryModalityRadarSvg(
  episodeTitle: string,
  report: ScriptSensoryModalityReport,
): string {
  const width = 760;
  const height = 260;
  const cx = 142;
  const cy = 148;
  const maxR = 76;
  const maxHit = Math.max(1, ...report.channels.map((c) => c.hitCount));

  const ringPolys: string[] = [];
  for (const ratio of [0.5, 1.0]) {
    const pts: string[] = [];
    for (let m = 0; m < 5; m += 1) {
      const ang = -Math.PI * 0.5 + (m * 2 * Math.PI) / 5;
      pts.push(`${(cx + Math.cos(ang) * maxR * ratio).toFixed(1)},${(cy + Math.sin(ang) * maxR * ratio).toFixed(1)}`);
    }
    ringPolys.push(`<polygon points="${pts.join(" ")}" fill="none" stroke="oklch(0.84 0.01 255)" stroke-width="1" />`);
  }

  const dataPts: string[] = [];
  const axisLabels: string[] = [];
  for (let m = 0; m < 5; m += 1) {
    const ch = report.channels[m]!;
    const ang = -Math.PI * 0.5 + (m * 2 * Math.PI) / 5;
    const norm = Math.max(0.16, ch.hitCount / maxHit);
    dataPts.push(`${(cx + Math.cos(ang) * maxR * norm).toFixed(1)},${(cy + Math.sin(ang) * maxR * norm).toFixed(1)}`);
    const lx = (cx + Math.cos(ang) * (maxR + 24)).toFixed(1);
    const ly = (cy + Math.sin(ang) * (maxR + 18) + 4).toFixed(1);
    axisLabels.push(`<text x="${lx}" y="${ly}" text-anchor="middle" font-size="10" font-weight="600" fill="${ch.strokeOklch}">${escapeXml(ch.labelKo)}(${ch.hitCount})</text>`);
  }

  const gridX0 = 310;
  const gridW = 416;
  const cols = Math.max(1, Math.min(16, report.cuts.length));
  const cellW = gridW / cols;
  const cells: string[] = [];
  for (let c = 0; c < cols; c += 1) {
    const cut = report.cuts[c]!;
    const x = Number((gridX0 + c * cellW).toFixed(1));
    for (let m = 0; m < 5; m += 1) {
      const y = 74 + m * 28;
      const active = cut.channelFlags[m];
      const fill = active ? report.channels[m]!.strokeOklch : "oklch(0.93 0.005 255)";
      cells.push(`<rect x="${x}" y="${y}" width="${Math.max(6, cellW - 4).toFixed(1)}" height="20" rx="3" fill="${fill}" opacity="${active ? "0.88" : "0.7"}" />`);
    }
    cells.push(`<text x="${(x + (cellW - 4) * 0.5).toFixed(1)}" y="228" text-anchor="middle" font-size="9.5" fill="oklch(0.40 0.02 255)">#${cut.cutNumber}</text>`);
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-sensory-modality-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.98 0.005 255)" />`,
    `<text x="28" y="28" font-size="14" font-weight="700" fill="oklch(0.20 0.02 255)">${escapeXml(episodeTitle || "회차 대본")} · 5감각 시네마틱 연출 밸런스 레이더</text>`,
    `<text x="28" y="46" font-size="11" fill="oklch(0.44 0.02 255)">${escapeXml(report.summaryKo)} · 섀넌 균형 지수 ${report.normalizedShannonBalance}</text>`,
    ...ringPolys,
    `<polygon points="${dataPts.join(" ")}" fill="oklch(0.60 0.16 255)" fill-opacity="0.24" stroke="oklch(0.52 0.18 255)" stroke-width="2.2" />`,
    ...axisLabels,
    ...cells,
    `</svg>`,
  ].join("\n");
}
