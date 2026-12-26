/**
 * 연속 대본 스트림(Scrivenings) · 비파괴 스냅샷 단어 Diff · 실시간 설정 자동 탐지(Codex) 뷰.
 *
 * `writer-room/studio-scrivenings-snapshot-codex.ts` 엔진을 실제 화면에 마운트해
 * 여러 장면을 한 페이지에서 연속 편집·분할·병합하고, 대수술 전 스냅샷을 남긴 뒤
 * 단어 단위 변경점 비교·안전 복원(자동 백업 포함) 및 폐기 설정 경고까지 실시간 처리한다.
 */
import {
  AlertTriangle,
  BookOpen,
  Camera,
  Compass,
  Download,
  GitCompare,
  Layers,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  applyScriveningsCompositeEdit,
  buildScriveningsCompositeStream,
  compileCodexMatcher,
  computeWordDiff,
  createSceneSnapshot,
  mergeAdjacentScenes,
  restoreSceneFromSnapshot,
  scanTextForCodexMatches,
  splitSceneAtOffset,
  type CodexEntityEntry,
  type SceneSnapshotRecord,
  type ScriptSceneCard,
} from "../../writer-room/studio-scrivenings-snapshot-codex";
import {
  applyScriveningsKoreanEditorialWithSnapshots,
  auditScriveningsKoreanEditorial,
} from "../../writer-room/scrivenings-korean-editorial-bridge";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  analyzeScriveningsCodexAffinityAndDrift,
  canonicalizeScriveningsLoreWithSnapshots,
  exportCodexWorldbuildingCompendiumMarkdown,
} from "./story-scrivenings-codex-continuity-resolver";
import {
  analyzeScriveningsScenePacing,
  exportScriveningsSceneRhythmChartSvg,
  rebalanceScriveningsSceneHooksWithSnapshots,
} from "./story-scrivenings-scene-pacing-balancer";
import {
  auditScenesShowDontTell,
  exportScenesShowDontTellMarkdown,
  externalizeStageTellsWithSnapshots,
} from "./story-scene-show-dont-tell-externalizer";
import {
  analyzeScriveningsStylometryAndEchoes,
  diversifyScriveningsProximityEchoes,
} from "./story-scrivenings-stylometry-cliche";
import { StoryScriveningsInMediasResToolbar } from "./StoryScriveningsInMediasResToolbar";
import { StoryScriveningsMruToolbar } from "./StoryScriveningsMruToolbar";
import "./story-beat-story-atelier.css";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface PlotrScriveningsCodexViewProps {
  readonly scenes: readonly ScriptSceneCard[];
  readonly snapshots: readonly SceneSnapshotRecord[];
  readonly codexEntries: readonly CodexEntityEntry[];
  readonly onPullFromCuts?: () => void;
  readonly onSyncToCuts?: () => void;
  readonly onChange: (patch: {
    readonly scenes: readonly ScriptSceneCard[];
    readonly snapshots: readonly SceneSnapshotRecord[];
  }) => void;
}

const BTN_BASE =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function PlotrScriveningsCodexView({
  scenes,
  snapshots,
  codexEntries,
  onPullFromCuts,
  onSyncToCuts,
  onChange,
}: PlotrScriveningsCodexViewProps) {
  const composite = useMemo(() => buildScriveningsCompositeStream(scenes), [scenes]);
  const [draftComposite, setDraftComposite] = useState<string | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState<string>(scenes[0]?.id ?? "");
  const [snapshotLabel, setSnapshotLabel] = useState("개고 전 보관본");
  const [compareSnapshotId, setCompareSnapshotId] = useState<string | null>(null);
  const [undoScenes, setUndoScenes] = useState<readonly ScriptSceneCard[] | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const editorText = draftComposite !== null ? draftComposite : composite.text;
  const activeScene =
    scenes.find((scene) => scene.id === selectedSceneId) ?? scenes[0] ?? null;

  const matcher = useMemo(() => compileCodexMatcher(codexEntries), [codexEntries]);
  const codexMatches = useMemo(
    () => scanTextForCodexMatches(editorText, matcher),
    [editorText, matcher],
  );
  const retiredWarnings = useMemo(
    () => codexMatches.filter((m) => m.severity === "warning"),
    [codexMatches],
  );

  const editorialAudit = useMemo(
    () => auditScriveningsKoreanEditorial(scenes, codexEntries),
    [scenes, codexEntries],
  );
  const stylometry = useMemo(
    () => analyzeScriveningsStylometryAndEchoes(scenes),
    [scenes],
  );
  const codexContinuity = useMemo(
    () => analyzeScriveningsCodexAffinityAndDrift(scenes, codexEntries),
    [scenes, codexEntries],
  );
  const scenePacing = useMemo(
    () => analyzeScriveningsScenePacing(scenes),
    [scenes],
  );
  const showDontTell = useMemo(() => auditScenesShowDontTell(scenes), [scenes]);

  const sceneSnapshots = useMemo(
    () =>
      activeScene
        ? snapshots.filter((snap) => snap.sceneId === activeScene.id)
        : [],
    [snapshots, activeScene],
  );
  const activeCompareSnap =
    sceneSnapshots.find((s) => s.snapshotId === compareSnapshotId) ??
    sceneSnapshots[0] ??
    null;

  const wordDiff = useMemo(() => {
    if (!activeScene || !activeCompareSnap) return null;
    return computeWordDiff(activeCompareSnap.body, activeScene.body);
  }, [activeScene, activeCompareSnap]);

  const handleApplyComposite = () => {
    const result = applyScriveningsCompositeEdit(scenes, editorText);
    if (!result.ok) {
      setStatusMessage(result.errorKo ?? "장면 구분선을 확인해 주세요.");
      return;
    }
    onChange({ scenes: result.scenes, snapshots });
    setDraftComposite(null);
    setStatusMessage(
      result.changedSceneIds.length > 0
        ? `연속 대본에서 수정한 ${result.changedSceneIds.length}개 장면을 바로 반영했어요.`
        : "변경된 내용이 없어요.",
    );
  };

  const handleSplitActiveScene = () => {
    if (!activeScene) return;
    const mid = Math.max(1, Math.floor(activeScene.body.length / 2));
    const payload = splitSceneAtOffset(
      scenes,
      activeScene.id,
      mid,
      `scene-split-${Date.now()}`,
      `${activeScene.title} (후반)`,
    );
    setUndoScenes(payload.previousScenes);
    onChange({ scenes: payload.nextScenes, snapshots });
    setDraftComposite(null);
    setStatusMessage(`'${activeScene.title}' 장면을 둘로 나눴어요.`);
  };

  const handleMergeWithNext = () => {
    if (!activeScene) return;
    const sorted = [...scenes].sort((a, b) => a.orderIndex - b.orderIndex);
    const idx = sorted.findIndex((s) => s.id === activeScene.id);
    const nextScene = idx >= 0 ? sorted[idx + 1] : undefined;
    if (!nextScene) return;
    const payload = mergeAdjacentScenes(scenes, activeScene.id, nextScene.id);
    setUndoScenes(payload.previousScenes);
    onChange({ scenes: payload.nextScenes, snapshots });
    setDraftComposite(null);
    setStatusMessage(resolveJosa`'${activeScene.title}'과(와) '${nextScene.title}'을(를) 하나로 합쳤어요.`);
  };

  const handleUndoSplitMerge = () => {
    if (!undoScenes) return;
    onChange({ scenes: undoScenes, snapshots });
    setUndoScenes(null);
    setDraftComposite(null);
    setStatusMessage("직전 장면 분할·병합을 되돌렸어요.");
  };

  const handleCaptureSnapshot = () => {
    if (!activeScene) return;
    const snap = createSceneSnapshot(
      activeScene,
      snapshotLabel,
      new Date().toISOString(),
    );
    const deduped = snapshots.filter((s) => s.snapshotId !== snap.snapshotId);
    onChange({ scenes, snapshots: [snap, ...deduped] });
    setCompareSnapshotId(snap.snapshotId);
    setStatusMessage(`'${activeScene.title}' 보관본을 남겼어요.`);
  };

  const handleApplyKoreanEditorial = () => {
    const applied = applyScriveningsKoreanEditorialWithSnapshots(
      scenes,
      snapshots,
      codexEntries,
      new Date().toISOString(),
    );
    if (applied.changedSceneIds.length === 0) {
      setStatusMessage("지문과 연출 노트에 교정할 AI 번역투나 맞춤법 오류가 없어요.");
      return;
    }
    setUndoScenes(scenes);
    onChange({ scenes: applied.scenes, snapshots: applied.snapshots });
    setDraftComposite(null);
    const firstSnap = applied.snapshots[0];
    if (firstSnap && activeScene && firstSnap.sceneId === activeScene.id) {
      setCompareSnapshotId(firstSnap.snapshotId);
    }
    setStatusMessage(
      `${applied.changedSceneIds.length}개 장면의 지문·연출 노트를 3단계 한국어 교열로 다듬고 교열 전 원본을 자동 보관했어요.`,
    );
  };

  const handleRestoreSnapshot = (snap: SceneSnapshotRecord) => {
    if (!activeScene || activeScene.id !== snap.sceneId) return;
    const { restoredScene, autoBackupSnapshot } = restoreSceneFromSnapshot(
      activeScene,
      snap,
      new Date().toISOString(),
    );
    const nextScenes = scenes.map((s) => (s.id === restoredScene.id ? restoredScene : s));
    const nextSnapshots = [
      autoBackupSnapshot,
      ...snapshots.filter((s) => s.snapshotId !== autoBackupSnapshot.snapshotId),
    ];
    onChange({ scenes: nextScenes, snapshots: nextSnapshots });
    setDraftComposite(null);
    setStatusMessage("현재 본문을 자동 백업한 뒤 선택한 보관본으로 안전하게 복원했어요.");
  };

  const sortedScenes = useMemo(
    () => [...scenes].sort((a, b) => a.orderIndex - b.orderIndex),
    [scenes],
  );
  const canMergeNext =
    activeScene !== null &&
    sortedScenes.findIndex((s) => s.id === activeScene.id) < sortedScenes.length - 1;

  return (
    <section
      aria-label="연속 대본과 버전 보관·설정 탐지"
      data-testid="plotr-scrivenings-codex-view"
      className="space-y-4 rounded-xl border border-line bg-panel p-4 text-fg [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
            <BookOpen className="size-4 text-accent" aria-hidden="true" />
            <span>연속 대본 편집 · 바뀐 글자 비교 · 설정 자동 탐지</span>
          </h3>
          <p className="mt-0.5 text-xs text-fg-2">
            여러 장면을 한 번에 고치고, 크게 고치기 전에 지금 버전을 보관해 바뀐 글자와 설정 오류를 즉시 확인해요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onPullFromCuts ? (
            <button type="button" data-testid="scrivenings-pull-from-cuts-btn" onClick={onPullFromCuts} className={`${BTN_BASE} border-line bg-card text-fg hover:bg-raised`}>
              컷에서 대본 가져오기
            </button>
          ) : null}
          {onSyncToCuts ? (
            <button type="button" data-testid="scrivenings-sync-to-cuts-btn" disabled={scenes.length === 0} onClick={onSyncToCuts} className={`${BTN_BASE} border-accent/50 bg-accent-soft text-accent disabled:opacity-40`}>
              편집본을 컷·원고에 동기화
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleApplyComposite}
            disabled={draftComposite === null}
            title={draftComposite === null ? "본문을 수정하면 반영 버튼이 켜져요" : undefined}
            className={`${BTN_BASE} border-accent bg-accent text-on-accent disabled:opacity-40`}
          >
            연속 대본 반영하기
          </button>
          {undoScenes ? (
            <button
              type="button"
              onClick={handleUndoSplitMerge}
              className={`${BTN_BASE} border-line bg-card text-fg hover:bg-raised`}
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
              <span>분할·병합 되돌리기</span>
            </button>
          ) : null}
        </div>
      </header>

      {statusMessage ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="scrivenings-status-message"
          className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg-2"
        >
          {statusMessage}
        </p>
      ) : null}

      {retiredWarnings.length > 0 ? (
        <div
          role="alert"
          data-testid="codex-retired-warning"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-warn/50 bg-warn/10 px-3 py-2.5 text-xs text-warn"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>{retiredWarnings[0]!.warningKo}</span>
        </div>
      ) : null}

      {scenes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-card px-4 py-6 text-center text-xs text-fg-2">
          아직 장면 카드가 없어요. 장르 샘플을 고르거나 대본을 컷으로 나누면 여기서 연속 편집할 수 있어요.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(17rem,1fr)]">
          {/* 왼쪽: 연속 편집 에디터 + 장면 분할/병합 */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {sortedScenes.map((scene) => {
                const isSelected = activeScene?.id === scene.id;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedSceneId(scene.id)}
                    className={`${BTN_BASE} ${
                      isSelected
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                    }`}
                  >
                    {scene.orderIndex + 1}. {scene.title}
                  </button>
                );
              })}
            </div>

            <label className="block text-xs font-semibold text-fg-2">
              연속 대본 편집창 (장면 구분선 `=== [SCENE:…] ===`은 유지해 주세요)
              <textarea
                rows={9}
                data-testid="scrivenings-composite-textarea"
                value={editorText}
                onChange={(e) => setDraftComposite(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-line bg-card p-3 font-sans text-xs leading-relaxed text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSplitActiveScene}
                disabled={!activeScene}
                title={!activeScene ? "분할할 장면을 먼저 골라 주세요" : undefined}
                className={`${BTN_BASE} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
              >
                <Scissors className="size-3.5" aria-hidden="true" />
                <span>선택 장면 둘로 나누기</span>
              </button>
              <button
                type="button"
                onClick={handleMergeWithNext}
                disabled={!canMergeNext}
                title={!canMergeNext ? "뒤에 이어진 장면이 있어야 합칠 수 있어요" : undefined}
                className={`${BTN_BASE} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
              >
                <Layers className="size-3.5" aria-hidden="true" />
                <span>다음 장면과 합치기</span>
              </button>
            </div>
          </div>

          {/* 오른쪽: 스냅샷 + 단어 Diff + 실시간 설정(Codex) 감지 */}
          <div className="space-y-3">
            <section className="space-y-2.5 rounded-xl border border-line bg-card p-3">
              <h4 className="flex items-center gap-1.5 text-xs font-bold text-fg">
                <Camera className="size-3.5 text-accent" aria-hidden="true" />
                <span>장면 버전 보관 · 바뀐 글자 비교</span>
              </h4>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.target.value)}
                  aria-label="보관 버전 이름"
                  placeholder="예: 대사 수정 전"
                  className="min-h-11 flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
                />
                <button
                  type="button"
                  data-testid="capture-scene-snapshot-btn"
                  onClick={handleCaptureSnapshot}
                  disabled={!activeScene}
                  title={!activeScene ? "보관할 장면을 선택해 주세요" : undefined}
                  className={`${BTN_BASE} border-accent/50 bg-accent-soft text-accent disabled:opacity-40`}
                >
                  지금 버전 보관
                </button>
              </div>

              {sceneSnapshots.length > 0 ? (
                <ul className="space-y-1.5">
                  {sceneSnapshots.map((snap) => (
                    <li
                      key={snap.snapshotId}
                      className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setCompareSnapshotId(snap.snapshotId)}
                        className="min-h-11 flex-1 text-left font-semibold text-fg hover:text-accent"
                      >
                        {snap.label}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRestoreSnapshot(snap)}
                        className={`${BTN_BASE} border-line bg-card text-fg-2 hover:text-fg`}
                      >
                        <RotateCcw className="size-3" aria-hidden="true" />
                        <span>복원</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-fg-3">
                  수정 전에 지금 버전을 보관해 두면 언제든 바뀐 글자를 비교하고 안전하게 되돌릴 수 있어요.
                </p>
              )}

              {wordDiff && activeCompareSnap ? (
                <div
                  data-testid="scrivenings-word-diff"
                  className="space-y-1.5 rounded-lg border border-line bg-panel p-2.5 text-xs"
                >
                  <p className="flex items-center justify-between font-semibold text-fg-2 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <GitCompare className="size-3.5 text-accent" aria-hidden="true" />
                      <span>‘{activeCompareSnap.label}’ 대비</span>
                    </span>
                    <span>
                      +{wordDiff.addedTokens} / -{wordDiff.removedTokens}어절
                    </span>
                  </p>
                  <p className="leading-relaxed text-fg">
                    {wordDiff.chunks.map((chunk, idx) =>
                      chunk.op === "insert" ? (
                        <ins key={idx} className="plotr-diff-ins no-underline">
                          {chunk.text}
                        </ins>
                      ) : chunk.op === "delete" ? (
                        <del key={idx} className="plotr-diff-del">
                          {chunk.text}
                        </del>
                      ) : (
                        <span key={idx}>{chunk.text}</span>
                      ),
                    )}
                  </p>
                </div>
              ) : null}
            </section>

            {/* 3단계 한국어 교열 · Codex 말투 일관성 검수 */}
            <section
              data-testid="scrivenings-korean-editorial-card"
              className="space-y-2 rounded-xl border border-line bg-card p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-bold text-fg">
                  <Compass className="size-3.5 text-accent" aria-hidden="true" />
                  <span>지문 3단계 한국어 교열 · 대사 말투 보호</span>
                </h4>
                <span className="inline-flex items-center gap-1 rounded border border-line bg-panel px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2">
                  <ShieldCheck className="size-3 text-good" aria-hidden="true" />
                  <span>
                    자연도 {editorialAudit.worstGrade} · 윤문 {editorialAudit.totalHumanizerEdits} · 어문{" "}
                    {editorialAudit.totalOrthographyIssues} · 용어 {editorialAudit.terminologyDrifts.length}
                  </span>
                </span>
              </div>
              <p data-testid="scrivenings-stylometry-badge" className="text-xs tabular-nums text-fg-2">
                {stylometry.summaryKo}
              </p>
              <p data-testid="scrivenings-scene-pacing-badge" className="text-xs tabular-nums text-fg-2">
                {scenePacing.summaryKo}
              </p>
              <p data-testid="scrivenings-show-dont-tell-badge" className="text-xs tabular-nums text-fg-2">
                {showDontTell.summaryKo}
              </p>
              <p className="text-xs text-fg-3">
                고유명사와 캐릭터 대사 줄은 건드리지 않고, 지문·연출 노트만 교열 전 자동 보관본과 함께 다듬어요.
              </p>
              {editorialAudit.actionableSceneCount > 0 ? (
                <button
                  type="button"
                  data-testid="scrivenings-apply-korean-editorial-btn"
                  onClick={handleApplyKoreanEditorial}
                  className={`${BTN_BASE} w-full border-accent bg-accent-soft text-accent hover:bg-raised`}
                >
                  지문·연출노트 3단계 교열 반영 ({editorialAudit.actionableSceneCount}개 장면 · 원본 자동 보관)
                </button>
              ) : null}
              {stylometry.actionableClicheSceneCount > 0 ? (
                <button
                  type="button"
                  data-testid="scrivenings-diversify-echoes-btn"
                  onClick={() => {
                    const res = diversifyScriveningsProximityEchoes(scenes, snapshots, new Date().toISOString());
                    if (res.replacedCount > 0) {
                      setUndoScenes(scenes);
                      onChange({ scenes: res.nextScenes, snapshots: res.nextSnapshots });
                      setDraftComposite(null);
                      setStatusMessage(`지문 속 근접 상투어 반복 ${res.replacedCount}곳을 시각 행동 묘사로 변주하고 원본을 자동 보관했어요.`);
                    }
                  }}
                  className={`${BTN_BASE} w-full border-line bg-panel text-fg hover:bg-raised`}
                >
                  근접 상투어 시각 변주 ({stylometry.actionableClicheSceneCount}개 장면 · 원본 자동 보관)
                </button>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                {scenePacing.needsSceneHookPolish ? (
                  <button
                    type="button"
                    data-testid="scrivenings-polish-scene-hooks-btn"
                    onClick={() => {
                      const res = rebalanceScriveningsSceneHooksWithSnapshots(scenes, snapshots, new Date().toISOString());
                      if (res.polishedSceneCount > 0) {
                        setUndoScenes(scenes);
                        onChange({ scenes: res.nextScenes, snapshots: res.nextSnapshots });
                        setDraftComposite(null);
                        setStatusMessage(`${res.polishedSceneCount}개 장면 말미에 시각 전환 후크를 보강하고 원본을 자동 보관했어요.`);
                      }
                    }}
                    className={`${BTN_BASE} flex-1 border-accent/50 bg-accent-soft text-accent`}
                  >
                    장면 전환 후크 보강 ({scenePacing.flatEndingSceneIds.length}곳 · 원본 보관)
                  </button>
                ) : null}
                <button
                  type="button"
                  data-testid="scrivenings-export-rhythm-svg-btn"
                  disabled={scenes.length === 0}
                  onClick={() => {
                    triggerStoryTextDownload(
                      "scrivenings-scene-rhythm.svg",
                      exportScriveningsSceneRhythmChartSvg("연속 대본", scenePacing),
                      "image/svg+xml;charset=utf-8",
                    );
                    setStatusMessage("장면 분량·정서 각성도 리듬표(.svg)를 내려받았어요.");
                  }}
                  className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
                >
                  <Download className="size-3.5 text-accent" aria-hidden="true" />
                  <span>정서 리듬표(.svg)</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {showDontTell.abstractTellCount > 0 ? (
                  <button
                    type="button"
                    data-testid="scrivenings-externalize-tells-btn"
                    onClick={() => {
                      const res = externalizeStageTellsWithSnapshots(scenes, snapshots, new Date().toISOString());
                      if (res.convertedCount > 0) {
                        setUndoScenes(scenes);
                        onChange({ scenes: res.nextScenes, snapshots: res.nextSnapshots });
                        setDraftComposite(null);
                        setStatusMessage(`대사 줄은 그대로 보존하고 추상 감정 지문 ${res.convertedCount}곳을 구체 물리 행동으로 외재화했어요.`);
                      }
                    }}
                    className={`${BTN_BASE} flex-1 border-accent/50 bg-accent-soft text-accent`}
                  >
                    추상 감정 물리 행동 외재화 ({showDontTell.abstractTellCount}곳 · 원본 보관)
                  </button>
                ) : null}
                <button
                  type="button"
                  data-testid="scrivenings-export-showdonttell-md-btn"
                  disabled={scenes.length === 0}
                  onClick={() => {
                    triggerStoryTextDownload(
                      "scrivenings-show-dont-tell.show-dont-tell.md",
                      exportScenesShowDontTellMarkdown("연속 대본", scenes),
                      "text/markdown;charset=utf-8",
                    );
                    setStatusMessage("추상 심리 지문 시각 외재화 점검표(.md)를 내려받았어요.");
                  }}
                  className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
                >
                  <Download className="size-3.5 text-accent" aria-hidden="true" />
                  <span>외재화 점검표(.md)</span>
                </button>
              </div>
              <StoryScriveningsMruToolbar
                scenes={scenes}
                snapshots={snapshots}
                onApply={(patch) => {
                  setUndoScenes(scenes);
                  onChange({ scenes: patch.scenes, snapshots: patch.snapshots });
                  setDraftComposite(null);
                  setStatusMessage(patch.messageKo);
                }}
              />
              <StoryScriveningsInMediasResToolbar
                scenes={scenes}
                snapshots={snapshots}
                onApply={(patch) => {
                  setUndoScenes(scenes);
                  onChange({ scenes: patch.scenes, snapshots: patch.snapshots });
                  setDraftComposite(null);
                  setStatusMessage(patch.messageKo);
                }}
              />
              {editorialAudit.codexVoiceMismatches.length > 0 ? (
                <ul data-testid="scrivenings-codex-voice-warnings" className="space-y-1 pt-1">
                  {editorialAudit.codexVoiceMismatches.slice(0, 3).map((mismatch) => (
                    <li
                      key={mismatch.utteranceId}
                      className="rounded-lg border border-warn/45 bg-warn/10 px-2.5 py-1.5 text-xs text-warn"
                    >
                      <strong>{mismatch.characterName}</strong> 말투 주의: {mismatch.reasonKo}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            {/* 실시간 Codex 별칭 감지 · PPMI 친화도 · 폐기 설정 정본화 */}
            <section className="space-y-2 rounded-xl border border-line bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <h4 className="text-xs font-bold text-fg tabular-nums">
                  대본 속 설정 자동 감지 ({codexMatches.length}건)
                </h4>
                <button
                  type="button"
                  data-testid="scrivenings-export-codex-compendium-btn"
                  disabled={codexEntries.length === 0}
                  onClick={() => {
                    const md = exportCodexWorldbuildingCompendiumMarkdown("세계관 코덱스", scenes, codexEntries);
                    triggerStoryTextDownload("worldbuilding-codex-compendium.md", md, "text/markdown;charset=utf-8");
                    setStatusMessage("세계관 코덱스 백과와 PPMI 결속 표(.md)를 내려받았어요.");
                  }}
                  className={`${BTN_BASE} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
                >
                  <Download className="size-3.5 text-accent" aria-hidden="true" />
                  <span>설정 백과(.md)</span>
                </button>
              </div>
              <p data-testid="scrivenings-codex-ppmi-badge" className="text-xs tabular-nums text-fg-2">
                {codexContinuity.summaryKo}
              </p>
              {codexContinuity.actionableSceneIds.length > 0 ? (
                <button
                  type="button"
                  data-testid="scrivenings-canonicalize-codex-btn"
                  onClick={() => {
                    const res = canonicalizeScriveningsLoreWithSnapshots(
                      scenes,
                      snapshots,
                      codexEntries,
                      new Date().toISOString(),
                    );
                    if (res.migratedMentionCount > 0) {
                      setUndoScenes(scenes);
                      onChange({ scenes: res.nextScenes, snapshots: res.nextSnapshots });
                      setDraftComposite(null);
                      setStatusMessage(
                        `폐기 설정 및 지문 별칭 혼용 ${res.migratedMentionCount}건을 조사 호응에 맞춰 정본화하고 원본을 자동 보관했어요.`,
                      );
                    }
                  }}
                  className={`${BTN_BASE} w-full border-accent/50 bg-accent-soft text-accent`}
                >
                  폐기 설정·별칭 자동 정본화 ({codexContinuity.actionableSceneIds.length}개 장면 · 원본 보관)
                </button>
              ) : null}
              {codexMatches.length === 0 ? (
                <p className="text-xs text-fg-3">
                  등록된 인물·장소 이름이나 별칭을 대본에 적으면 자동으로 인식해 표시해요.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {codexMatches.slice(0, 6).map((match, idx) => (
                    <li
                      key={`${match.entityId}-${match.startOffset}-${idx}`}
                      className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="font-semibold text-fg">
                          {match.canonical}
                          {match.matchedSurface !== match.canonical
                            ? ` (표기: ${match.matchedSurface})`
                            : ""}
                        </strong>
                        <span
                          className={
                            match.severity === "warning"
                              ? "font-semibold text-warn"
                              : "text-fg-3"
                          }
                        >
                          {match.severity === "warning" ? "폐기·주의" : "확인됨"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-fg-2">{match.summary}</p>
                      {match.voiceTone ? (
                        <p className="mt-0.5 text-xs text-fg-3">말투: {match.voiceTone}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </section>
  );
}

export default PlotrScriveningsCodexView;
