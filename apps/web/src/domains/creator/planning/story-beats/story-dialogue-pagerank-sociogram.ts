/**
 * 마르코프 연쇄 감쇠 페이지랭크(Damped PageRank, d = 0.85) 서사 주도권 계측 ·
 * Brandes O(V·E) 최단경로 매개 중심성(Betweenness Centrality — 파벌 간 브로커/킹메이커 탐지) ·
 * 지니 불평등 계수(Gini Ensemble Inequality) 기반 조연 병풍화 진단 및
 * 원형 2차 베지어 코드 소시오그램(`.svg`) 출고 엔진.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export interface CharacterSociogramNode {
  readonly name: string;
  readonly pageRankPct: number;
  readonly betweennessCentrality: number;
  readonly weightedDegree: number;
  readonly roleArchetypeKo: "서사 주축" | "관계 브로커" | "조력 파트너" | "주변 인물";
}

export interface CharacterSociogramChord {
  readonly source: string;
  readonly target: string;
  readonly weight: number;
}

export interface DialoguePageRankSociogramReport {
  readonly nodes: readonly CharacterSociogramNode[];
  readonly chords: readonly CharacterSociogramChord[];
  readonly protagonistName: string | null;
  readonly topBrokerName: string | null;
  /** 대사·주도권 집중도 지니 계수 [0..1] — 0.62 초과 시 주인공 독백/조연 병풍화 경고 */
  readonly agencyGiniCoefficient: number;
  /** 주연 외 2인 이상 독립 인물 간 직접 상호작용 존재 여부 (앙상블 입체성 지표) */
  readonly multiAxisEnsembleActive: boolean;
  readonly summaryKo: string;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * 무가중 투영 인접 행렬 위에서 Brandes BFS 스택 역전파 알고리즘으로
 * 각 정점의 정규화 최단경로 매개 중심성(Betweenness Centrality)을 선할당 TypedArray로 계산한다.
 */
function computeBrandesBetweenness(n: number, adjWeights: Float64Array): Float64Array {
  const cb = new Float64Array(n);
  if (n <= 2) return cb;

  const queue = new Int32Array(n);
  const stack = new Int32Array(n);
  const dist = new Int32Array(n);
  const sigma = new Float64Array(n);
  const delta = new Float64Array(n);
  // predsFlat[v * n + k] = k번째 최단경로 선행 정점, predCount[v] = 개수
  const predsFlat = new Int32Array(n * n);
  const predCount = new Int32Array(n);

  for (let s = 0; s < n; s += 1) {
    dist.fill(-1);
    sigma.fill(0);
    predCount.fill(0);

    dist[s] = 0;
    sigma[s] = 1;
    let qHead = 0;
    let qTail = 0;
    let sTop = 0;
    queue[qTail++] = s;

    while (qHead < qTail) {
      const v = queue[qHead++]!;
      stack[sTop++] = v;
      const dv = dist[v]!;
      for (let w = 0; w < n; w += 1) {
        if ((adjWeights[v * n + w] ?? 0) <= 0) continue;
        if (dist[w] === -1) {
          dist[w] = dv + 1;
          queue[qTail++] = w;
        }
        if (dist[w] === dv + 1) {
          sigma[w] = (sigma[w] ?? 0) + (sigma[v] ?? 0);
          const pc = predCount[w]!;
          predsFlat[w * n + pc] = v;
          predCount[w] = pc + 1;
        }
      }
    }

    delta.fill(0);
    while (sTop > 0) {
      const w = stack[--sTop]!;
      const pc = predCount[w]!;
      const sw = sigma[w] ?? 0;
      if (sw > 0) {
        for (let k = 0; k < pc; k += 1) {
          const v = predsFlat[w * n + k]!;
          delta[v] = (delta[v] ?? 0) + ((sigma[v] ?? 0) / sw) * (1 + (delta[w] ?? 0));
        }
      }
      if (w !== s) {
        cb[w] = (cb[w] ?? 0) + (delta[w] ?? 0);
      }
    }
  }

  // 무방향 그래프 쌍 중복(1/2) 및 최대 가능 쌍 (n-1)(n-2)/2 정규화
  const normDenom = (n - 1) * (n - 2);
  if (normDenom > 0) {
    for (let i = 0; i < n; i += 1) {
      cb[i] = (cb[i] ?? 0) / normDenom;
    }
  }
  return cb;
}

function computeGini(values: Float64Array): number {
  const n = values.length;
  if (n <= 1) return 0;
  const sorted = Float64Array.from(values).sort();
  let total = 0;
  let weighted = 0;
  for (let i = 0; i < n; i += 1) {
    const v = Math.max(0, sorted[i] ?? 0);
    total += v;
    weighted += (i + 1) * v;
  }
  if (total <= 1e-12) return 0;
  return Math.max(0, Math.min(1, (2 * weighted) / (n * total) - (n + 1) / n));
}

/**
 * 회차 컷의 연속 대화 턴 전이와 동석 공기(Co-occurrence) 가중 그래프 위에서
 * 48회 감쇠 거듭제곱법 PageRank와 Brandes 매개 중심성, 앙상블 지니 불균형도를 분석한다.
 */
export function analyzeDialoguePageRankSociogram(
  doc: PlotrDocumentState,
): DialoguePageRankSociogramReport {
  const charSet = new Set<string>();
  const assetIdToChar = new Map<string, string>();
  for (const a of doc.assets) {
    if (a.category === "character" && a.name.trim()) {
      const clean = a.name.trim();
      charSet.add(clean);
      assetIdToChar.set(a.id, clean);
    }
  }
  for (const cut of doc.cuts) {
    for (const d of cut.dialogues) {
      if (d.kind === "speech" && d.speaker.trim()) {
        charSet.add(d.speaker.trim());
      }
    }
  }

  const names = Array.from(charSet);
  const n = names.length;
  if (n === 0) {
    return {
      nodes: [],
      chords: [],
      protagonistName: null,
      topBrokerName: null,
      agencyGiniCoefficient: 0,
      multiAxisEnsembleActive: false,
      summaryKo: "인물 대사가 입력되면 PageRank 서사 주도권과 관계 브로커 소시오그램을 분석해요.",
    };
  }

  const idxByName = new Map(names.map((nm, i) => [nm, i]));
  // 방향성 응답 전이 행렬(PageRank용) 및 대칭 결합 행렬(소시오그램·매개 중심성용) 선할당
  const directed = new Float64Array(n * n);
  const symWeights = new Float64Array(n * n);
  const selfActivity = new Float64Array(n);

  for (const cut of doc.cuts) {
    const presentSet = new Set<number>();
    for (const aid of cut.referencedAssetIds) {
      const nm = assetIdToChar.get(aid);
      const idx = nm ? idxByName.get(nm) : undefined;
      if (idx !== undefined) presentSet.add(idx);
    }

    let prevSpeakerIdx = -1;
    for (const dlg of cut.dialogues) {
      if (dlg.kind !== "speech") continue;
      const sp = idxByName.get(dlg.speaker.trim());
      if (sp === undefined) continue;
      presentSet.add(sp);
      selfActivity[sp] = (selfActivity[sp] ?? 0) + 1;

      if (prevSpeakerIdx >= 0 && prevSpeakerIdx !== sp) {
        // 직전 발화자에게 응답이 이어지므로 상호 전이 가중치 부여
        directed[sp * n + prevSpeakerIdx] = (directed[sp * n + prevSpeakerIdx] ?? 0) + 1.5;
        directed[prevSpeakerIdx * n + sp] = (directed[prevSpeakerIdx * n + sp] ?? 0) + 1.0;
        symWeights[prevSpeakerIdx * n + sp] = (symWeights[prevSpeakerIdx * n + sp] ?? 0) + 2.0;
        symWeights[sp * n + prevSpeakerIdx] = (symWeights[sp * n + prevSpeakerIdx] ?? 0) + 2.0;
      }
      prevSpeakerIdx = sp;
    }

    const presentArr = Array.from(presentSet);
    for (let i = 0; i < presentArr.length; i += 1) {
      for (let j = i + 1; j < presentArr.length; j += 1) {
        const u = presentArr[i]!;
        const v = presentArr[j]!;
        directed[u * n + v] = (directed[u * n + v] ?? 0) + 0.5;
        directed[v * n + u] = (directed[v * n + u] ?? 0) + 0.5;
        symWeights[u * n + v] = (symWeights[u * n + v] ?? 0) + 1.0;
        symWeights[v * n + u] = (symWeights[v * n + u] ?? 0) + 1.0;
      }
    }
  }

  // 감쇠 PageRank (d = 0.85, 48회 거듭제곱 반복, 힙 할당 0B)
  const damping = 0.85;
  const outSum = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let j = 0; j < n; j += 1) s += directed[i * n + j] ?? 0;
    outSum[i] = s;
  }

  let totalAct = 0;
  for (let i = 0; i < n; i += 1) totalAct += (selfActivity[i] ?? 0) + 0.25;
  const tele = new Float64Array(n);
  const pr = new Float64Array(n);
  const nextPr = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const p0 = ((selfActivity[i] ?? 0) + 0.25) / totalAct;
    tele[i] = p0;
    pr[i] = 1 / n;
  }

  for (let iter = 0; iter < 48; iter += 1) {
    let danglingMass = 0;
    for (let i = 0; i < n; i += 1) {
      if ((outSum[i] ?? 0) <= 1e-9) danglingMass += pr[i] ?? 0;
    }
    for (let j = 0; j < n; j += 1) {
      nextPr[j] = (1 - damping + damping * danglingMass) * (tele[j] ?? 1 / n);
    }
    for (let i = 0; i < n; i += 1) {
      const denom = outSum[i] ?? 0;
      if (denom <= 1e-9) continue;
      const mass = damping * ((pr[i] ?? 0) / denom);
      for (let j = 0; j < n; j += 1) {
        const w = directed[i * n + j] ?? 0;
        if (w > 0) nextPr[j] = (nextPr[j] ?? 0) + mass * w;
      }
    }
    pr.set(nextPr);
  }

  const betweenness = computeBrandesBetweenness(n, symWeights);
  const gini = round2(computeGini(pr));

  const order = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => (pr[b] ?? 0) - (pr[a] ?? 0),
  );
  const leadIdx = order[0] ?? 0;
  let brokerIdx = -1;
  let maxBw = 0;
  for (let i = 0; i < n; i += 1) {
    if ((betweenness[i] ?? 0) > maxBw) {
      maxBw = betweenness[i]!;
      brokerIdx = i;
    }
  }

  let secondaryEdgeExists = false;
  const chords: CharacterSociogramChord[] = [];
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const w = symWeights[i * n + j] ?? 0;
      if (w > 0) {
        chords.push({ source: names[i]!, target: names[j]!, weight: round2(w) });
        if (i !== leadIdx && j !== leadIdx) secondaryEdgeExists = true;
      }
    }
  }

  const nodes: CharacterSociogramNode[] = order.map((idx, rank) => {
    const bw = round2(betweenness[idx] ?? 0);
    let deg = 0;
    for (let j = 0; j < n; j += 1) deg += symWeights[idx * n + j] ?? 0;
    const roleArchetypeKo: CharacterSociogramNode["roleArchetypeKo"] =
      rank === 0
        ? "서사 주축"
        : idx === brokerIdx && bw > 0
          ? "관계 브로커"
          : rank <= 2
            ? "조력 파트너"
            : "주변 인물";
    return {
      name: names[idx]!,
      pageRankPct: round2((pr[idx] ?? 0) * 100),
      betweennessCentrality: bw,
      weightedDegree: round2(deg),
      roleArchetypeKo,
    };
  });

  const protagonistName = nodes[0]?.name ?? null;
  const topBrokerName = brokerIdx >= 0 ? names[brokerIdx]! : protagonistName;
  const balanceText = gini > 0.62 ? "주인공 편중 주의" : "앙상블 균형 양호";

  return {
    nodes,
    chords,
    protagonistName,
    topBrokerName,
    agencyGiniCoefficient: gini,
    multiAxisEnsembleActive: secondaryEdgeExists,
    summaryKo: `PageRank 주축 '${protagonistName ?? "-"}' (${nodes[0]?.pageRankPct ?? 0}%) · 지니 ${gini} (${balanceText})`,
  };
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

/** 인물별 PageRank 반경과 대화 결합 2차 베지어 현(Chord)으로 구성된 원형 소시오그램 `.svg`를 직렬화한다. */
export function exportCharacterSociogramSvg(
  projectTitle: string,
  report: DialoguePageRankSociogramReport,
): string {
  const size = 480;
  const cx = 240;
  const cy = 256;
  const ringR = 148;
  const n = Math.max(1, report.nodes.length);

  const posByName = new Map<string, readonly [number, number, number]>();
  report.nodes.forEach((nd, idx) => {
    const angle = -Math.PI * 0.5 + (2 * Math.PI * idx) / n;
    const x = Number((cx + ringR * Math.cos(angle)).toFixed(2));
    const y = Number((cy + ringR * Math.sin(angle)).toFixed(2));
    posByName.set(nd.name, [x, y, angle]);
  });

  const maxW = Math.max(1, ...report.chords.map((c) => c.weight));
  const chordPaths = report.chords
    .map((ch) => {
      const pA = posByName.get(ch.source);
      const pB = posByName.get(ch.target);
      if (!pA || !pB) return "";
      const sw = Number((1.4 + (ch.weight / maxW) * 5.2).toFixed(2));
      return `  <path d="M ${pA[0]} ${pA[1]} Q ${cx} ${cy} ${pB[0]} ${pB[1]}" fill="none" stroke="oklch(0.58 0.16 252)" stroke-opacity="0.45" stroke-width="${sw}" stroke-linecap="round" />`;
    })
    .filter(Boolean)
    .join("\n");

  const nodeCircles = report.nodes
    .map((nd, idx) => {
      const pos = posByName.get(nd.name)!;
      const r = Number(Math.max(14, Math.min(32, 11 + nd.pageRankPct * 0.42)).toFixed(1));
      const hue = (255 + idx * 58) % 360;
      const fill = `oklch(0.56 0.17 ${hue})`;
      const isBroker = nd.name === report.topBrokerName && nd.betweennessCentrality > 0;
      const halo = isBroker
        ? `  <circle cx="${pos[0]}" cy="${pos[1]}" r="${r + 4.5}" fill="none" stroke="oklch(0.72 0.17 75)" stroke-width="2.2" stroke-dasharray="3 2" />`
        : "";
      return [
        halo,
        `  <circle cx="${pos[0]}" cy="${pos[1]}" r="${r}" fill="${fill}" />`,
        `  <text x="${pos[0]}" y="${pos[1] + 4}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="10.5" font-weight="700" fill="oklch(0.99 0.002 255)">${escapeXml(nd.name.slice(0, 5))}</text>`,
        `  <text x="${pos[0]}" y="${pos[1] + r + 14}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="10" fill="oklch(0.28 0.02 255)">${nd.pageRankPct}% (${nd.roleArchetypeKo})</text>`,
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" data-generator="toonstudio-pagerank-sociogram">`,
    `  <rect width="${size}" height="${size}" fill="oklch(0.99 0.002 255)" />`,
    `  <text x="20" y="28" font-family="Pretendard, sans-serif" font-size="14" font-weight="700" fill="oklch(0.18 0.02 255)">${escapeXml(projectTitle.trim() || "스토리 아틀리에")} — 인물 PageRank 주도권 &amp; 매개 소시오그램</text>`,
    `  <text x="20" y="46" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.42 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <circle cx="${cx}" cy="${cy}" r="${ringR}" fill="none" stroke="oklch(0.9 0.01 255)" stroke-dasharray="4 4" />`,
    chordPaths,
    nodeCircles,
    `</svg>\n`,
  ].join("\n");
}
