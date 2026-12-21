/**
 * 연속 대본 지문 추상 감정 설명("Tell") → 구체 물리 행동·카메라 연기("Show") 외재화 엔진(`.show-dont-tell.md`).
 *
 * - 선할당 `Int32Array(n * 3)` `[abstractTellCount, sensoryActionCount, dialogueLineCount]` 위에서
 *   인물 대사 줄(`화자: "..."`)은 절대 건드리지 않고, 지문 속 추상 심리 서술(`불안했다`, `슬펐다`, `화가 났다`, `초조해했다`, `충격을 받았다`)만
 *   구체적인 손끝·시선·호흡 물리 연기로 치환하며 개고 전 `SceneSnapshotRecord` 자동 백업을 남긴다.
 */
import {
  createSceneSnapshot,
  type SceneSnapshotRecord,
  type ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";

export interface SceneShowDontTellAudit {
  readonly abstractTellCount: number;
  readonly actionableSceneIds: readonly string[];
  readonly visualShowRatioPct: number;
  readonly summaryKo: string;
}

const DIALOGUE_LINE_RE = /^\s*[가-힣A-Za-z0-9_·\s]{1,16}\s*[:：]/u;

const TELL_TO_SHOW_RULES: readonly {
  readonly pattern: RegExp;
  readonly replacementKo: string;
}[] = [
  {
    pattern: /매우\s*불안했다|불안해했다|불안했다/gu,
    replacementKo: "마른입술을 깨물며 시계 초침에서 눈을 떼지 못했다",
  },
  {
    pattern: /화가\s*치밀었다|화가\s*났다|분노했다/gu,
    replacementKo: "하얗게 질린 손마디에서 우드득 소리가 날 만큼 주먹을 쥐었다",
  },
  {
    pattern: /너무\s*슬펐다|슬퍼했다|슬펐다/gu,
    replacementKo: "고개를 떨군 채 떨리는 숨을 삼키며 옷자락을 움켜쥐었다",
  },
  {
    pattern: /초조해\s*보였다|초조해했다|초조했다/gu,
    replacementKo: "구두 굽으로 차가운 바닥을 잘게 두드리며 문고리를 고쳐 잡았다",
  },
  {
    pattern: /큰\s*충격을\s*받았다|충격을\s*받았다/gu,
    replacementKo: "동공이 급격히 흔들리며 반 걸음 뒷걸음질 쳤다",
  },
];

const CONCRETE_ACTION_RE =
  /시선|손끝|동공|숨을|걸음|주먹|문고리|그림자|돌아보|움켜쥐|클로즈업/gu;

function countStageDirectionTells(body: string): readonly [number, number, number] {
  let tells = 0;
  let shows = 0;
  let dlgLines = 0;

  for (const line of body.split("\n")) {
    if (DIALOGUE_LINE_RE.test(line) || /^\s*["“「]/u.test(line)) {
      dlgLines += 1;
      continue;
    }
    for (const rule of TELL_TO_SHOW_RULES) {
      const m = line.match(rule.pattern);
      if (m) tells += m.length;
    }
    const sm = line.match(CONCRETE_ACTION_RE);
    if (sm) shows += sm.length;
  }
  return [tells, shows, dlgLines];
}

export function auditScenesShowDontTell(
  scenes: readonly ScriptSceneCard[],
): SceneShowDontTellAudit {
  const n = scenes.length;
  if (n === 0) {
    return {
      abstractTellCount: 0,
      actionableSceneIds: [],
      visualShowRatioPct: 100,
      summaryKo: "시각 행동 묘사(Show) 100%",
    };
  }

  // 선할당 Int32Array(n * 3): [tells, shows, dlgLines]
  const counts = new Int32Array(n * 3);
  const actionableSceneIds: string[] = [];
  let totalTells = 0;
  let totalShows = 0;

  for (let i = 0; i < n; i += 1) {
    const sc = scenes[i]!;
    const [tells, shows, dlg] = countStageDirectionTells(sc.body);
    const base = i * 3;
    counts[base] = tells;
    counts[base + 1] = shows;
    counts[base + 2] = dlg;
    totalTells += tells;
    totalShows += shows;
    if (tells > 0) actionableSceneIds.push(sc.id);
  }

  const denom = Math.max(1, totalShows + totalTells);
  const visualShowRatioPct =
    totalTells === 0 ? 100 : Math.round((totalShows / denom) * 100);

  const summaryKo =
    totalTells > 0
      ? `추상 감정 지문(Tell) ${totalTells}곳 · 시각 외재화율 ${visualShowRatioPct}%`
      : `시각 행동 외재화(Show) 100% (구체 동작 단서 ${totalShows}곳)`;

  return {
    abstractTellCount: totalTells,
    actionableSceneIds,
    visualShowRatioPct,
    summaryKo,
  };
}

export function externalizeStageTellsWithSnapshots(
  scenes: readonly ScriptSceneCard[],
  snapshots: readonly SceneSnapshotRecord[],
  timestampIso: string,
): {
  readonly nextScenes: readonly ScriptSceneCard[];
  readonly nextSnapshots: readonly SceneSnapshotRecord[];
  readonly convertedCount: number;
  readonly afterAudit: SceneShowDontTellAudit;
} {
  const createdSnaps: SceneSnapshotRecord[] = [];
  let convertedCount = 0;

  const nextScenes = scenes.map((sc) => {
    let sceneChanged = false;
    const nextLines = sc.body.split("\n").map((line) => {
      if (DIALOGUE_LINE_RE.test(line) || /^\s*["“「]/u.test(line)) {
        return line;
      }
      let nextLine = line;
      for (const rule of TELL_TO_SHOW_RULES) {
        nextLine = nextLine.replace(rule.pattern, () => {
          convertedCount += 1;
          sceneChanged = true;
          return rule.replacementKo;
        });
      }
      return nextLine;
    });

    if (!sceneChanged) return sc;
    createdSnaps.push(
      createSceneSnapshot(sc, "추상 감정 시각 외재화 전 자동 백업", timestampIso),
    );
    return {
      ...sc,
      body: nextLines.join("\n"),
    };
  });

  const newIds = new Set(createdSnaps.map((s) => s.snapshotId));
  const nextSnapshots = [
    ...createdSnaps,
    ...snapshots.filter((s) => !newIds.has(s.snapshotId)),
  ];

  return {
    nextScenes,
    nextSnapshots,
    convertedCount,
    afterAudit: auditScenesShowDontTell(nextScenes),
  };
}

export function exportScenesShowDontTellMarkdown(
  title: string,
  scenes: readonly ScriptSceneCard[],
): string {
  const audit = auditScenesShowDontTell(scenes);
  return [
    `# ${title || "연속 대본"} · 추상 심리 지문 시각 외재화(Show, Don't Tell) 점검표`,
    ``,
    `- 진단 요약: ${audit.summaryKo}`,
    `- 추상 심리 서술(Tell) 잔여 건수: ${audit.abstractTellCount}곳`,
    `- 보정 권장 장면 수: ${audit.actionableSceneIds.length}개`,
    ``,
  ].join("\n");
}
