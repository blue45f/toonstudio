import { useEffect, useMemo, useState, type ReactElement } from "react";
import { PLOTR_ART_STYLE_PRESETS } from "../planning/story-beats/story-beat-consistency-and-batch";
import type { PlotrArtStyleDna, PlotrArtStylePresetId } from "../planning/story-beats/story-beat-types";
import { StudioConsistencyAssetStrip, type ConsistencyAssetSlot, type ExternalProjectAssetCatalog } from "./StudioConsistencyAssetStrip";
import {
  buildCanonicalConsistencyPayload,
  createDefaultConsistencyStyleDna,
  emitCanonicalConsistencyPayload,
  loadConsistencyReferenceSession,
  saveConsistencyReferenceSession,
  type CanonicalConsistencyReferencePayload,
  type ConsistencyStyleTrainerDna,
} from "./studio-consistency-reference-store";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface StudioCanvasConsistencyDockProps {
  readonly projectId?: string;
  readonly slots?: readonly ConsistencyAssetSlot[];
  readonly activeCutId?: string | null;
  readonly externalProjects?: readonly ExternalProjectAssetCatalog[];
  readonly initialStylePresetId?: PlotrArtStylePresetId;
  readonly onChangeSlots?: (nextSlots: readonly ConsistencyAssetSlot[]) => void;
  readonly onEmitCanonicalPayload?: (payload: CanonicalConsistencyReferencePayload) => void;
  readonly onActivity?: (message: string) => void;
}

const DEFAULT_DOCK_SLOTS: readonly ConsistencyAssetSlot[] = [
  { id: "slot-char-1", category: "character", name: "주인공", pinnedCutIds: ["CUT-01"] },
  { id: "slot-bg-1", category: "background", name: "옥상 정원", pinnedCutIds: ["CUT-01"] },
  { id: "slot-prop-1", category: "prop", name: "스케치북", pinnedCutIds: [] },
];

export function StudioCanvasConsistencyDock({
  projectId = "studio-default",
  slots: controlledSlots,
  activeCutId = "CUT-01",
  externalProjects = [],
  initialStylePresetId = "anime",
  onChangeSlots,
  onEmitCanonicalPayload,
  onActivity,
}: StudioCanvasConsistencyDockProps): ReactElement {
  const [localSlots, setLocalSlots] = useState<readonly ConsistencyAssetSlot[]>(
    () => controlledSlots ?? DEFAULT_DOCK_SLOTS,
  );
  const [styleDna, setStyleDna] = useState<ConsistencyStyleTrainerDna>(() =>
    createDefaultConsistencyStyleDna(initialStylePresetId),
  );
  const [keywordDraft, setKeywordDraft] = useState(() =>
    createDefaultConsistencyStyleDna(initialStylePresetId).styleKeywords.join(", "),
  );
  const [persistenceLabel, setPersistenceLabel] = useState<"sqlite-opfs" | "workspace-local" | "memory">("workspace-local");
  const [emitNotice, setEmitNotice] = useState<string | null>(null);

  const isControlled = Boolean(controlledSlots && onChangeSlots);
  const effectiveSlots = isControlled ? controlledSlots! : localSlots;

  useEffect(() => {
    let cancelled = false;
    void loadConsistencyReferenceSession(projectId, controlledSlots).then((session) => {
      if (cancelled) return;
      setPersistenceLabel(session.persistenceBackend);
      if (!controlledSlots && session.slots.length > 0) {
        setLocalSlots(session.slots);
      }
      setStyleDna(session.styleDna);
      setKeywordDraft(session.styleDna.styleKeywords.join(", "));
    });
    return () => {
      cancelled = true;
    };
  }, [controlledSlots, projectId]);

  const canonicalPayload = useMemo(
    () => buildCanonicalConsistencyPayload(projectId, activeCutId, effectiveSlots, styleDna),
    [activeCutId, effectiveSlots, projectId, styleDna],
  );

  const persistAndEmit = async (
    nextSlots: readonly ConsistencyAssetSlot[],
    nextStyleDna: ConsistencyStyleTrainerDna,
  ) => {
    const saved = await saveConsistencyReferenceSession(projectId, nextSlots, nextStyleDna, activeCutId);
    setPersistenceLabel(saved.persistenceBackend);
    const payload = buildCanonicalConsistencyPayload(projectId, activeCutId, nextSlots, nextStyleDna);
    emitCanonicalConsistencyPayload(payload);
    onEmitCanonicalPayload?.(payload);
  };

  const handleChangeSlots = (nextSlots: readonly ConsistencyAssetSlot[]) => {
    if (!isControlled) setLocalSlots(nextSlots);
    onChangeSlots?.(nextSlots);
    void persistAndEmit(nextSlots, styleDna);
  };

  const handleSelectStylePreset = (preset: PlotrArtStyleDna) => {
    const nextKeywords = keywordDraft
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const mergedDna: ConsistencyStyleTrainerDna = {
      ...preset,
      styleKeywords: nextKeywords.length > 0 ? nextKeywords : [preset.labelKo, preset.coloringTone],
    };
    setStyleDna(mergedDna);
    void persistAndEmit(effectiveSlots, mergedDna);
    onActivity?.(resolveJosa(`화풍 DNA 프리셋을 "${preset.labelKo}"(으)로 전환했어요.`));
  };

  const updateStyleField = <K extends keyof ConsistencyStyleTrainerDna>(
    key: K,
    value: ConsistencyStyleTrainerDna[K],
  ) => {
    const nextDna: ConsistencyStyleTrainerDna = { ...styleDna, [key]: value };
    setStyleDna(nextDna);
    void persistAndEmit(effectiveSlots, nextDna);
  };

  const handleSendCanonicalPayload = async () => {
    await persistAndEmit(effectiveSlots, styleDna);
    const message = `정규 일관성 페이로드(인물 ${canonicalPayload.charAnchors.length} · 배경 ${canonicalPayload.bgAnchors.length} · 소품 ${canonicalPayload.propAnchors.length}, ${styleDna.labelKo})를 이미지 생성과 배치 컷 조립에 연결했어요.`;
    setEmitNotice(message);
    onActivity?.(message);
  };

  const backendBadgeText =
    persistenceLabel === "sqlite-opfs"
      ? "SQLite/OPFS 저장 연결"
      : persistenceLabel === "workspace-local"
        ? "작업공간 로컬 세션 동기화"
        : "세션 메모리 유지";

  return (
    <div
      data-testid="studio-canvas-consistency-dock"
      className="space-y-3 rounded-2xl border border-line bg-card p-3.5 text-fg [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">화풍 DNA 트레이너 · 3카테고리 일관성 도크</h3>
          <p className="text-xs text-fg-2">
            인물 · 배경 · 소품 참고 슬롯과 화풍 파라미터를 세션 전반에 저장하고 이미지 생성 · 연속 컷 조립으로 바로 넘겨요.
          </p>
        </div>
        <span
          data-testid="consistency-persistence-badge"
          className="rounded-md border border-line bg-panel px-2.5 py-1 text-[11px] font-medium text-fg-2"
        >
          {backendBadgeText}
        </span>
      </header>

      {/* 1. Style Trainer */}
      <section className="space-y-2 rounded-xl border border-line bg-panel p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-fg">화풍 DNA 프리셋 ({PLOTR_ART_STYLE_PRESETS.length}종)</span>
          <span className="text-[11px] text-fg-2 tabular-nums">
            선 두께 {styleDna.lineWeight} · 입자 {styleDna.textureGrain}% · {styleDna.coloringTone}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {PLOTR_ART_STYLE_PRESETS.map((preset) => {
            const active = styleDna.presetId === preset.presetId;
            return (
              <button
                key={preset.presetId}
                type="button"
                data-testid={`style-dna-preset-${preset.presetId}`}
                onClick={() => handleSelectStylePreset(preset)}
                className={`min-h-11 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                  active ? "border-accent bg-accent/10 text-accent font-semibold" : "border-line bg-card text-fg-2 hover:bg-raised"
                }`}
              >
                <span className="block truncate">{preset.labelKo}</span>
                <span className="block truncate text-[11px] opacity-80">{preset.coloringTone}</span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-2 pt-1 text-xs sm:grid-cols-3">
          <label className="space-y-1">
            <span className="block text-fg-2 tabular-nums">선 두께 ({styleDna.lineWeight})</span>
            <input
              type="range"
              min={1}
              max={3}
              step={1}
              data-testid="style-dna-line-weight"
              value={styleDna.lineWeight}
              onChange={(e) => updateStyleField("lineWeight", Number(e.target.value) as 1 | 2 | 3)}
              className="w-full accent-accent"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-fg-2 tabular-nums">질감 입자 ({styleDna.textureGrain}%)</span>
            <input
              type="range"
              min={0}
              max={60}
              step={5}
              data-testid="style-dna-texture-grain"
              value={styleDna.textureGrain}
              onChange={(e) => updateStyleField("textureGrain", Number(e.target.value))}
              className="w-full accent-accent"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-fg-2">스타일 키워드</span>
            <input
              type="text"
              data-testid="style-dna-keywords-input"
              value={keywordDraft}
              onChange={(e) => {
                const raw = e.target.value;
                setKeywordDraft(raw);
                const parsed = raw.split(",").map((s) => s.trim()).filter(Boolean);
                updateStyleField("styleKeywords", parsed);
              }}
              className="min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              placeholder="예: 또렷한 셀, 수채 번짐"
            />
          </label>
        </div>
      </section>

      {/* 2. 3-Category Consistency Asset Strip */}
      <StudioConsistencyAssetStrip
        slots={effectiveSlots}
        activeCutId={activeCutId}
        externalProjects={externalProjects}
        onChangeSlots={handleChangeSlots}
      />

      {/* 3. Canonical Reference Payload Bridge */}
      <div className="space-y-2 rounded-xl border border-line bg-panel p-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="tabular-nums text-fg-2">
            <strong className="text-fg">정규 참조 페이로드:</strong>{" "}
            인물 {canonicalPayload.charAnchors.length} · 배경 {canonicalPayload.bgAnchors.length} · 소품 {canonicalPayload.propAnchors.length} · {canonicalPayload.styleDna.labelKo}
          </div>
          <button
            type="button"
            data-testid="emit-canonical-consistency-btn"
            onClick={() => void handleSendCanonicalPayload()}
            className="min-h-11 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition-transform enabled:active:scale-[0.98]"
          >
            이미지 생성 · 배치 컷 조립에 참조 반영
          </button>
        </div>
        <p className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-[11px] text-fg-2">
          {canonicalPayload.batchCutPromptContext}
        </p>
        {emitNotice ? (
          <p role="status" aria-live="polite" data-testid="consistency-emit-status" className="text-xs font-medium text-good">
            {emitNotice}
          </p>
        ) : null}
      </div>
    </div>
  );
}
