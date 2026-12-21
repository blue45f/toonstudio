/**
 * WorkFxPanel — 작성자 전용 "효과툰" 설정 패널. 작품에 배경음악·스크롤 모션·분위기
 * 오버레이, 컷별 SE 스팅어·BGM 무드 전환, 그리고 컷 연출 마크(요소 단위 시간차 오버레이,
 * 코미포식)를 붙인다. 설정은 작품 doc의 `fx` 키에 저장되므로 백엔드 스키마 변경이 없다.
 * StudioPage는 건드리지 않고, 상세 페이지에서 추가 게시 설정으로 동작한다.
 */
import { Music4, Target } from "lucide-react";
import { useState, type MouseEvent } from "react";

import { updateWork, type WorkDetail } from "@/platform/creator-client";
import { buttonClass } from "@/shared/components/ui/button-utils";

import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import {
  AMBIENT_PRESETS,
  CUT_BGM_SILENCE,
  EMPHASIS_PRESETS,
  REVEAL_PRESETS,
  SEQ_MARK_ANIMS,
  SEQ_MAX_DELAY_MS,
  SEQ_MAX_MARKS,
  SEQ_SUGGEST_BASE_DELAY_MS,
  SEQ_SUGGEST_STEP_MS,
  SFX_STINGER_PRESETS,
  createSeqMarkAtPoint,
  readWorkFx,
  suggestSeqMarksFromStudioDoc,
  type WorkCutFx,
  type WorkCutSeqMark,
  type WorkFxSettings,
} from "./timeline/motion-fx";
import {
  WorkFxBgmAuditionBar,
  WorkFxMarkDelayTrack,
  WorkFxMotionVisualGlyph,
  WorkFxStingerAuditionButton,
} from "./timeline/WorkFxVisualPreviews";
import { BGM_MOODS } from "./workspace/bgm";

const CUT_SELECT_CLASS =
  "min-h-11 min-w-0 rounded-lg border border-line bg-canvas px-2 text-xs text-fg outline-none focus:border-accent/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

export function WorkFxPanel({
  work,
  onUpdated,
}: {
  work: WorkDetail;
  onUpdated: (doc: Record<string, unknown>, revision?: number) => void;
}) {
  const initial = readWorkFx(work.doc);
  const [open, setOpen] = useState(false);
  const [fx, setFx] = useState<WorkFxSettings>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);
  const [markCutIndex, setMarkCutIndex] = useState(0);

  const patch = (p: Partial<WorkFxSettings>) => setFx((prev) => ({ ...prev, ...p }));

  const cutCount = work.pages.length;
  const cutAt = (index: number): WorkCutFx => fx.cuts[index] ?? { reveal: "", emphasis: "none" };
  const patchCut = (index: number, p: Partial<WorkCutFx>) =>
    setFx((prev) => {
      const cuts: WorkCutFx[] = Array.from({ length: cutCount }, (_, i) => prev.cuts[i] ?? { reveal: "", emphasis: "none" });
      cuts[index] = { ...cuts[index], ...p };
      return { ...prev, cuts };
    });

  const markCut = Math.min(markCutIndex, Math.max(0, cutCount - 1));
  const marks: WorkCutSeqMark[] = cutAt(markCut).seq?.marks ?? [];
  const seedMarks = suggestSeqMarksFromStudioDoc(work.doc, markCut);

  const setCutMarks = (index: number, next: WorkCutSeqMark[]) =>
    patchCut(index, { seq: next.length > 0 ? { marks: next } : undefined });

  const addMarkAtClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (marks.length >= SEQ_MAX_MARKS) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const keyboard = event.detail === 0;
    const px = keyboard ? rect.width / 2 : event.clientX - rect.left;
    const py = keyboard ? rect.height / 2 : event.clientY - rect.top;
    const delayMs = Math.min(SEQ_MAX_DELAY_MS, SEQ_SUGGEST_BASE_DELAY_MS + marks.length * SEQ_SUGGEST_STEP_MS);
    const mark = createSeqMarkAtPoint(px, py, rect.width, rect.height, delayMs);
    if (mark) setCutMarks(markCut, [...marks, mark]);
  };

  const updateMark = (markIndex: number, p: Partial<WorkCutSeqMark>) =>
    setCutMarks(
      markCut,
      marks.map((m, i) => (i === markIndex ? { ...m, ...p } : m)),
    );

  const removeMark = (markIndex: number) =>
    setCutMarks(markCut, marks.filter((_, i) => i !== markIndex));

  async function save() {
    if (saving) return;
    setSaving(true);
    setError(null);
    setSavedMsg(false);
    const nextDoc = { ...work.doc, fx };
    try {
      const saved = await updateWork(work.id, {
        doc: nextDoc,
        ...(work.revision ? { baseRevision: work.revision } : {}),
      });
      onUpdated(nextDoc, saved.revision);
      setSavedMsg(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : r3c07StatusText("studio.panelStatus.r3c07.workFx.saveFailed", "효과 설정을 저장하지 못했어요."));
    } finally {
      setSaving(false);
    }
  }

  const cutFxCount = fx.cuts.filter(
    (c) =>
      (c.reveal && c.reveal !== "none") ||
      c.emphasis !== "none" ||
      c.sfx != null ||
      c.bgmShift != null ||
      (c.seq != null && c.seq.marks.length > 0),
  ).length;
  const summary = [
    fx.bgmMood || fx.bgmUrl ? "BGM" : null,
    fx.reveal !== "none" ? "모션" : null,
    fx.ambient !== "none" ? "분위기" : null,
    cutFxCount > 0 ? `컷효과 ${cutFxCount}` : null,
  ].filter(Boolean);

  return (
    <div className="mt-4 rounded-xl border border-line bg-card/50">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-fg-2 transition-colors hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Music4 size={14} className="text-accent" aria-hidden="true" />
        <span>효과툰 연출 · 사운드</span>
        <span className="ml-auto font-mono text-xs text-fg-3">{summary.length ? summary.join(" · ") : "효과 없음"}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-3.5 border-t border-line px-3.5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <WorkFxMotionVisualGlyph reveal={fx.reveal} ambient={fx.ambient} />
            <a
              href={`/music?workId=${encodeURIComponent(work.id)}`}
              target="_blank"
              rel="noopener noreferrer"
              title="OST: 오리지널 사운드트랙(Original Soundtrack) — 작품의 주제가·삽입곡 등 공식 음원이에요."
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2 text-xs font-semibold text-accent hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Music4 size={14} aria-hidden="true" />
              AI BGM · OST 만들기
            </a>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              배경음악 무드
              <select
                value={fx.bgmMood}
                onChange={(e) => patch({ bgmMood: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-sm text-fg outline-none focus:border-accent/50"
              >
                <option value="">사용 안 함</option>
                {BGM_MOODS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} · {m.tempo}BPM
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              직접 오디오 URL (선택)
              <input
                type="url"
                value={fx.bgmUrl}
                onChange={(e) => patch({ bgmUrl: e.target.value.trim() })}
                placeholder="https://… .mp3 / .ogg"
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-sm text-fg outline-none focus:border-accent/50"
              />
            </label>
          </div>

          <WorkFxBgmAuditionBar bgmMood={fx.bgmMood} bgmUrl={fx.bgmUrl} volume={fx.bgmVolume} />

          {(fx.bgmMood || fx.bgmUrl) && (
            <label className="flex min-h-11 items-center gap-2.5 text-xs font-medium text-fg-2">
              기본 음량
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={fx.bgmVolume}
                onChange={(e) => patch({ bgmVolume: Number(e.target.value) })}
                className="min-h-11 flex-1 cursor-pointer accent-[var(--color-accent)]"
              />
              <span className="numeral w-9 text-right text-fg-3">{Math.round(fx.bgmVolume * 100)}%</span>
            </label>
          )}

          <div className="grid gap-2.5 border-t border-line/60 pt-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              스크롤 등장 모션
              <select
                value={fx.reveal}
                onChange={(e) => patch({ reveal: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-sm text-fg outline-none focus:border-accent/50"
              >
                {REVEAL_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              파티클 분위기
              <select
                value={fx.ambient}
                onChange={(e) => patch({ ambient: e.target.value })}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-sm text-fg outline-none focus:border-accent/50"
              >
                {AMBIENT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {cutCount > 0 && (
            <details className="border-t border-line/60 pt-3" open={cutFxCount > 0 || undefined}>
              <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2 hover:text-fg">
                <span>컷별 모션 · 효과음 전환</span>
                <span className="numeral text-fg-3">{cutFxCount}/{cutCount}컷</span>
              </summary>
              <div className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
                {Array.from({ length: cutCount }, (_, i) => {
                  const c = cutAt(i);
                  return (
                    <div key={i} className="flex items-start gap-1.5 border-b border-line/40 pb-2 last:border-b-0">
                      <span className="numeral w-9 shrink-0 pt-3 text-xs font-medium text-fg-3">{i + 1}컷</span>
                      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
                        <select
                          value={c.reveal}
                          onChange={(e) => patchCut(i, { reveal: e.target.value })}
                          className={CUT_SELECT_CLASS}
                          aria-label={`${i + 1}컷 등장 효과`}
                        >
                          <option value="">등장: 기본</option>
                          {REVEAL_PRESETS.filter((p) => p.id !== "none").map((p) => (
                            <option key={p.id} value={p.id}>
                              등장: {p.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={c.emphasis}
                          onChange={(e) => patchCut(i, { emphasis: e.target.value })}
                          className={CUT_SELECT_CLASS}
                          aria-label={`${i + 1}컷 강조 효과`}
                        >
                          {EMPHASIS_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>
                              강조: {p.label}
                            </option>
                          ))}
                        </select>
                        <div className="flex min-w-0 items-center gap-1">
                          <select
                            value={c.sfx?.preset ?? ""}
                            onChange={(e) =>
                              patchCut(i, { sfx: e.target.value ? { preset: e.target.value } : undefined })
                            }
                            className={`${CUT_SELECT_CLASS} flex-1`}
                            aria-label={`${i + 1}컷 효과음`}
                          >
                            <option value="">효과음: 없음</option>
                            {SFX_STINGER_PRESETS.map((p) => (
                              <option key={p.id} value={p.id}>
                                효과음: {p.label}
                              </option>
                            ))}
                          </select>
                          {c.sfx?.preset ? (
                            <WorkFxStingerAuditionButton
                              presetId={c.sfx.preset}
                              volume={fx.bgmVolume}
                              cutNumber={i + 1}
                            />
                          ) : null}
                        </div>
                        <select
                          value={c.bgmShift?.mood ?? ""}
                          onChange={(e) =>
                            patchCut(i, { bgmShift: e.target.value ? { mood: e.target.value } : undefined })
                          }
                          className={CUT_SELECT_CLASS}
                          aria-label={`${i + 1}컷 BGM 전환`}
                        >
                          <option value="">BGM 전환: 없음</option>
                          <option value={CUT_BGM_SILENCE}>BGM 전환: 멈춤</option>
                          {BGM_MOODS.map((m) => (
                            <option key={m.id} value={m.id}>
                              BGM 전환: {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          )}

          {cutCount > 0 && (
            <details className="border-t border-line/60 pt-3" open={marks.length > 0 || undefined}>
              <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2 hover:text-fg">
                <span className="inline-flex items-center gap-1.5">
                  <Target size={13} className="text-accent" aria-hidden="true" />
                  컷 시선 마크 타이밍
                </span>
                <span className="numeral text-fg-3">마크 {marks.length}/{SEQ_MAX_MARKS}</span>
              </summary>
              <div className="mt-2">
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs text-fg-2">
                    컷
                    <select
                      value={markCut}
                      onChange={(e) => setMarkCutIndex(Number(e.target.value))}
                      className={CUT_SELECT_CLASS}
                      aria-label="연출 마크를 편집할 컷"
                    >
                      {Array.from({ length: cutCount }, (_, i) => {
                        const count = cutAt(i).seq?.marks.length ?? 0;
                        return (
                          <option key={i} value={i}>
                            {i + 1}컷{count > 0 ? ` · ${count}` : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  {seedMarks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCutMarks(markCut, seedMarks)}
                      className="ml-auto min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-accent"
                    >
                      말풍선 자동 배치 ({seedMarks.length})
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto rounded-lg border border-line bg-canvas/60">
                  <button
                    type="button"
                    onClick={addMarkAtClick}
                    disabled={marks.length >= SEQ_MAX_MARKS}
                    aria-label={`${markCut + 1}컷 이미지 — 클릭한 위치에 연출 마크 추가`}
                    title={
                      marks.length >= SEQ_MAX_MARKS
                        ? `컷당 마크는 최대 ${SEQ_MAX_MARKS}개예요.`
                        : "클릭한 위치에 연출 마크를 추가해요."
                    }
                    className="relative block w-full cursor-crosshair disabled:cursor-not-allowed"
                  >
                    <img src={work.pages[markCut]} alt="" draggable={false} className="block w-full" />
                    {marks.map((m, idx) => (
                      <span
                        key={idx}
                        aria-hidden
                        className="pointer-events-none absolute rounded border-2 border-accent bg-accent/10"
                        style={{
                          left: `${m.x * 100}%`,
                          top: `${m.y * 100}%`,
                          width: `${m.w * 100}%`,
                          height: `${m.h * 100}%`,
                        }}
                      >
                        <span className="numeral absolute left-0 top-0 rounded-br bg-accent px-1 text-xs font-semibold leading-4 text-on-accent">
                          {idx + 1}
                        </span>
                      </span>
                    ))}
                  </button>
                </div>
                <WorkFxMarkDelayTrack marks={marks} />
                {marks.length === 0 ? (
                  <p className="mt-2 text-xs text-fg-3">
                    {r3c07StatusText("studio.panelStatus.r3c07.workFx.marksEmpty", "아직 마크가 없어요. 위 컷 이미지를 클릭해 첫 마크를 찍어보세요.")}
                  </p>
                ) : (
                  <div className="mt-2 space-y-1.5">
                    {marks.map((m, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <span className="numeral w-5 shrink-0 text-center text-xs font-semibold text-accent">
                          {idx + 1}
                        </span>
                        <select
                          value={m.anim}
                          onChange={(e) => {
                            const next = SEQ_MARK_ANIMS.find((a) => a.id === e.target.value);
                            if (next) updateMark(idx, { anim: next.id });
                          }}
                          className={`${CUT_SELECT_CLASS} flex-1`}
                          aria-label={`${markCut + 1}컷 마크 ${idx + 1} 연출 종류`}
                        >
                          {SEQ_MARK_ANIMS.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                        <label className="flex shrink-0 items-center gap-1 text-xs text-fg-3">
                          <input
                            type="number"
                            min={0}
                            max={SEQ_MAX_DELAY_MS}
                            step={100}
                            value={m.delayMs}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              updateMark(idx, {
                                delayMs: Number.isFinite(v)
                                  ? Math.round(Math.min(SEQ_MAX_DELAY_MS, Math.max(0, v)))
                                  : 0,
                              });
                            }}
                            className="numeral min-h-11 w-[4.5rem] rounded-lg border border-line bg-canvas px-1.5 text-xs text-fg outline-none focus:border-accent/50"
                            aria-label={`${markCut + 1}컷 마크 ${idx + 1} 지연 시간 (밀리초)`}
                          />
                          ms
                        </label>
                        <button
                          type="button"
                          onClick={() => removeMark(idx)}
                          className="min-h-11 shrink-0 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-3 transition-colors hover:border-bad/50 hover:text-bad"
                          aria-label={`${markCut + 1}컷 마크 ${idx + 1} 삭제`}
                        >
                          삭제
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          )}

          {error && <p className="text-xs text-bad">{error}</p>}
          {savedMsg && !error && (
            <p className="text-xs text-good">
              효과 설정을 저장했어요.
            </p>
          )}
          <div className="flex justify-end border-t border-line/60 pt-3">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className={buttonClass({ size: "sm", variant: "solid" })}
            >
              효과 설정 저장
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
