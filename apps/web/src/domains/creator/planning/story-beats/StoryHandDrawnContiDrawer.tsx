/**
 * 다중 손그림 콘티 이미지 + 원본 위 크롭 박스(Bounding Box) 시각 편집 + 캐릭터 시트 + 동반 대본 통합 분석 드로어.
 */
import { ArrowDown, ArrowUp, CheckCircle2, FileImage, Merge, Scissors, Trash2, UserPlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  adjustContiPageCutRect,
  editContiPageCut,
  synthesizeHandDrawnContiToStory,
  updateContiPageSensitivity,
  type CharacterSheetAttachment,
  type HandDrawnContiPageDraft,
  type SynthesizedContiResult,
} from "./story-hand-drawn-conti-analysis";
import { cropContiPanelDataUrl, decodeContiPageToDraft } from "./story-hand-drawn-conti-raster";
import { readStoryImageFileDetails } from "./story-image-raster";
import type { PlotrDocumentState } from "./story-beat-types";

export interface StoryHandDrawnContiDrawerProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onApplySynthesizedConti: (result: SynthesizedContiResult) => void;
  readonly onClose: () => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryHandDrawnContiDrawer({
  document: storyDoc,
  disabled = false,
  onApplySynthesizedConti,
  onClose,
}: StoryHandDrawnContiDrawerProps) {
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [onClose]);
  const pageInputRef = useRef<HTMLInputElement>(null);
  const sheetInputRef = useRef<HTMLInputElement>(null);
  const scriptFileInputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(1);

  const [pages, setPages] = useState<readonly HandDrawnContiPageDraft[]>([]);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [focusedCutId, setFocusedCutId] = useState<string | null>(null);
  const [characterSheets, setCharacterSheets] = useState<readonly CharacterSheetAttachment[]>([]);
  const [companionScript, setCompanionScript] = useState<string>(storyDoc.rawScript);
  const [attachSketchAsCutImage, setAttachSketchAsCutImage] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const activePage = pages.find((p) => p.pageId === activePageId) ?? pages[0] ?? null;
  const focusedCut = activePage?.cuts.find((c) => c.id === focusedCutId) ?? activePage?.cuts[0] ?? null;
  const totalDetectedCuts = pages.reduce((sum, p) => sum + p.cuts.length, 0);

  const croppedThumbs = useMemo(() => {
    if (!activePage) return new Map<string, string>();
    const map = new Map<string, string>();
    for (const cut of activePage.cuts) {
      const thumb = cropContiPanelDataUrl(activePage, cut);
      if (thumb) map.set(cut.id, thumb);
    }
    return map;
  }, [activePage]);

  const handleUploadPages = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0 || busy || disabled) return;
    if (pages.length + files.length > 12) {
      setStatusMessage("손그림 콘티는 한 번에 최대 12쪽까지 올릴 수 있어요.");
      return;
    }
    setBusy(true);
    setStatusMessage("손그림 콘티 이미지의 컷 경계를 기기에서 감지하고 있어요…");
    try {
      const loaded: HandDrawnContiPageDraft[] = [];
      for (const file of files) {
        loaded.push(await decodeContiPageToDraft(file, seqRef.current++));
      }
      setPages((prev) => [...prev, ...loaded]);
      if (!activePageId && loaded[0]) {
        setActivePageId(loaded[0].pageId);
        setFocusedCutId(loaded[0].cuts[0]?.id ?? null);
      }
      const count = loaded.reduce((acc, p) => acc + p.cuts.length, 0);
      setStatusMessage(`콘티 ${loaded.length}쪽에서 컷 후보 ${count}개를 찾았어요. 박스를 눌러 경계를 다듬은 뒤 적용해 주세요.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "콘티 이미지를 읽지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const handleUploadCharacterSheets = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length === 0 || busy || disabled) return;
    try {
      const nextSheets: CharacterSheetAttachment[] = [];
      for (const file of files.slice(0, 6)) {
        const { dataUrl } = await readStoryImageFileDetails(file, new AbortController().signal);
        const cleanName = file.name.replace(/\.[^.]+$/u, "").trim() || `등장인물 ${characterSheets.length + nextSheets.length + 1}`;
        nextSheets.push({ id: `sheet-${Date.now().toString(36)}-${nextSheets.length + 1}`, name: cleanName, dataUrl });
      }
      setCharacterSheets((prev) => [...prev, ...nextSheets]);
      setStatusMessage(`캐릭터 시트 ${nextSheets.length}장을 연결했어요.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "캐릭터 시트를 읽지 못했어요.");
    }
  };

  const handleUploadScriptText = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      setCompanionScript((await file.text()).slice(0, 80_000));
      setStatusMessage(`동반 대본 '${file.name}'을 불러왔어요.`);
    } catch {
      setStatusMessage("대본 텍스트 파일을 읽지 못했어요.");
    }
  };

  const movePage = (pageId: string, dir: -1 | 1) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.pageId === pageId);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      if (!item) return prev;
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const nudgeFocusedRect = (patch: { dx?: number; dy?: number; dw?: number; dh?: number }) => {
    if (!activePage || !focusedCut) return;
    setPages((prev) =>
      prev.map((p) =>
        p.pageId === activePage.pageId
          ? adjustContiPageCutRect(p, focusedCut.id, {
              x: focusedCut.rect.x + (patch.dx ?? 0),
              y: focusedCut.rect.y + (patch.dy ?? 0),
              width: focusedCut.rect.width + (patch.dw ?? 0),
              height: focusedCut.rect.height + (patch.dh ?? 0),
            })
          : p,
      ),
    );
  };

  const handleApply = () => {
    if (pages.length === 0 || totalDetectedCuts === 0 || disabled || busy) return;
    onApplySynthesizedConti(
      synthesizeHandDrawnContiToStory({
        doc: storyDoc,
        pages,
        companionScript,
        characterSheets,
        cropCutImageDataUrl: cropContiPanelDataUrl,
        attachSketchAsCutImage,
      }),
    );
  };

  return (
    <section
      ref={sectionRef}
      aria-label="손그림 콘티 · 대본 통합 분석"
      data-testid="story-hand-drawn-conti-drawer"
      className="space-y-3 rounded-xl border border-accent/45 bg-panel p-3.5 text-xs [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div>
          <h4 className="text-sm font-bold text-fg">손그림 콘티 · 대본 통합 분석</h4>
          <p className="mt-0.5 text-xs text-fg-2">
            종이·태블릿 러프 콘티(다중 페이지)에서 컷 경계를 자동 감지하고, 대본·캐릭터 시트와 묶어 장면별 프롬프트까지 한 번에 만들어요.
          </p>
        </div>
        <button type="button" onClick={onClose} className={`${BTN} border-line bg-card text-fg-2 hover:bg-raised hover:text-fg`}>
          닫기
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <input ref={pageInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label="손그림 콘티 페이지 업로드" data-testid="conti-drawer-page-file-input" className="sr-only" onChange={(e) => { void handleUploadPages(e); }} />
        <button type="button" data-testid="conti-drawer-upload-pages-btn" disabled={disabled || busy} onClick={() => pageInputRef.current?.click()} className={`${BTN} border-accent bg-accent text-on-accent`}>
          <FileImage className="size-3.5" aria-hidden="true" />
          <span>{busy ? "컷 감지 중…" : "손그림 콘티 이미지 올리기 (다중 가능)"}</span>
        </button>

        <input ref={sheetInputRef} type="file" multiple accept="image/png,image/jpeg,image/webp" aria-label="캐릭터 시트 이미지 업로드" data-testid="conti-drawer-sheet-file-input" className="sr-only" onChange={(e) => { void handleUploadCharacterSheets(e); }} />
        <button type="button" disabled={disabled || busy} onClick={() => sheetInputRef.current?.click()} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
          <UserPlus className="size-3.5 text-accent" aria-hidden="true" />
          <span>캐릭터 시트 첨부 ({characterSheets.length}장)</span>
        </button>

        <input ref={scriptFileInputRef} type="file" accept=".txt,.md,text/plain,text/markdown" aria-label="동반 대본 텍스트 파일 업로드" className="sr-only" onChange={(e) => { void handleUploadScriptText(e); }} />
        <button type="button" disabled={disabled || busy} onClick={() => scriptFileInputRef.current?.click()} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
          <span>대본 파일(.txt/.md) 불러오기</span>
        </button>
      </div>

      {statusMessage ? <p role="status" className="rounded-lg border border-line bg-card px-3 py-2 text-xs text-fg">{statusMessage}</p> : null}

      {pages.length > 0 && activePage ? (
        <div className="space-y-3 rounded-xl border border-line bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {pages.map((p, idx) => (
                <div key={p.pageId} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={p.pageId === activePage.pageId}
                    onClick={() => {
                      setActivePageId(p.pageId);
                      setFocusedCutId(p.cuts[0]?.id ?? null);
                    }}
                    className={`${BTN} ${p.pageId === activePage.pageId ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2"}`}
                  >
                    <span>콘티 {idx + 1}쪽 ({p.cuts.length}컷)</span>
                  </button>
                  {pages.length > 1 ? (
                    <>
                      <button type="button" aria-label={`콘티 ${idx + 1}쪽 앞으로`} disabled={idx === 0} onClick={() => movePage(p.pageId, -1)} className="min-h-11 rounded border border-line bg-panel px-1.5 text-fg-2 disabled:opacity-40">
                        <ArrowUp className="size-3" aria-hidden="true" />
                      </button>
                      <button type="button" aria-label={`콘티 ${idx + 1}쪽 뒤로`} disabled={idx === pages.length - 1} onClick={() => movePage(p.pageId, 1)} className="min-h-11 rounded border border-line bg-panel px-1.5 text-fg-2 disabled:opacity-40">
                        <ArrowDown className="size-3" aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                </div>
              ))}
            </div>

            <label className="inline-flex min-h-11 items-center gap-2 text-xs text-fg-2">
              <span>선 감지 민감도</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                aria-label="손그림 콘티 선 감지 민감도"
                value={activePage.sensitivity}
                onChange={(e) => {
                  const nextVal = Number(e.target.value);
                  setPages((prev) => prev.map((p) => (p.pageId === activePage.pageId ? updateContiPageSensitivity(p, nextVal) : p)));
                }}
                className="w-24 accent-accent"
              />
              <span className="tabular-nums">{activePage.sensitivity}</span>
            </label>
          </div>

          {/* 원본 페이지 위 실시간 크롭 박스(Bounding Box) 오버레이 뷰어 + 잘린 컷 썸네일 목록 */}
          <div className="grid gap-3 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
            <div className="space-y-2">
              <div
                data-testid="conti-drawer-visual-stage"
                className="relative overflow-hidden rounded-xl border border-line bg-panel"
              >
                <img
                  src={activePage.pageDataUrl}
                  alt={`${activePage.fileName} 손그림 콘티 원본`}
                  className="block max-h-80 w-full object-contain"
                />
                {activePage.cuts.map((cut, idx) => {
                  const isFocused = focusedCut?.id === cut.id;
                  return (
                    <button
                      key={cut.id}
                      type="button"
                      data-testid={`conti-bbox-overlay-${cut.id}`}
                      aria-label={`감지된 손그림 컷 ${idx + 1} 경계 선택`}
                      aria-pressed={isFocused}
                      onClick={() => setFocusedCutId(cut.id)}
                      style={{
                        left: `${Math.round(cut.rect.x * 100)}%`,
                        top: `${Math.round(cut.rect.y * 100)}%`,
                        width: `${Math.round(cut.rect.width * 100)}%`,
                        height: `${Math.round(cut.rect.height * 100)}%`,
                      }}
                      className={`absolute flex items-start justify-start rounded border-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        isFocused
                          ? "border-accent bg-accent-soft/25"
                          : "border-line-strong bg-panel/10 hover:border-accent/70"
                      }`}
                    >
                      <span className="rounded-br bg-accent px-1.5 py-0.5 text-xs font-bold text-on-accent tabular-nums">
                        {idx + 1}
                      </span>
                    </button>
                  );
                })}
              </div>

              {focusedCut ? (
                <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-panel p-2">
                  <span className="w-full font-semibold text-fg tabular-nums">
                    선택 컷 경계 미세 조정 ({Math.round(focusedCut.rect.width * 100)}×{Math.round(focusedCut.rect.height * 100)}%)
                  </span>
                  <button type="button" data-testid="conti-bbox-expand-h" onClick={() => nudgeFocusedRect({ dy: -0.02, dh: 0.04 })} className="min-h-11 rounded border border-line bg-card px-2 text-fg hover:bg-raised">세로 넓히기</button>
                  <button type="button" data-testid="conti-bbox-shrink-h" onClick={() => nudgeFocusedRect({ dy: 0.02, dh: -0.04 })} className="min-h-11 rounded border border-line bg-card px-2 text-fg hover:bg-raised">세로 줄이기</button>
                  <button type="button" onClick={() => nudgeFocusedRect({ dx: -0.02, dw: 0.04 })} className="min-h-11 rounded border border-line bg-card px-2 text-fg hover:bg-raised">가로 넓히기</button>
                  <button type="button" onClick={() => nudgeFocusedRect({ dx: 0.02, dw: -0.04 })} className="min-h-11 rounded border border-line bg-card px-2 text-fg hover:bg-raised">가로 줄이기</button>
                </div>
              ) : null}
            </div>

            <ol aria-label="감지된 손그림 컷 후보 목록" data-testid="conti-drawer-detected-cuts" className="grid content-start gap-2 sm:grid-cols-2">
              {activePage.cuts.map((cut, idx) => {
                const thumb = croppedThumbs.get(cut.id);
                const isFocused = focusedCut?.id === cut.id;
                return (
                  <li
                    key={cut.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 ${
                      isFocused ? "border-accent bg-accent-soft/35" : "border-line bg-panel"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setFocusedCutId(cut.id)}
                      className="inline-flex min-h-11 items-center gap-2 text-left"
                    >
                      {thumb ? (
                        <img src={thumb} alt={`컷 ${idx + 1} 크롭 미리보기`} className="size-10 shrink-0 rounded border border-line object-cover" />
                      ) : null}
                      <div>
                        <strong className="font-semibold text-fg tabular-nums">컷 {idx + 1}</strong>
                        <span className="ml-1.5 block text-fg-2 tabular-nums">
                          {Math.round(cut.rect.width * 100)}×{Math.round(cut.rect.height * 100)}%
                        </span>
                      </div>
                    </button>
                    <div className="flex flex-wrap items-center gap-1">
                      <button type="button" title="위아래로 나누기" onClick={() => setPages((prev) => prev.map((p) => (p.pageId === activePage.pageId ? editContiPageCut(p, cut.id, "split-h") : p)))} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg hover:bg-raised">
                        <Scissors className="inline size-3" aria-hidden="true" /> 상하
                      </button>
                      <button type="button" title="좌우로 나누기" onClick={() => setPages((prev) => prev.map((p) => (p.pageId === activePage.pageId ? editContiPageCut(p, cut.id, "split-v") : p)))} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg hover:bg-raised">
                        좌우
                      </button>
                      <button type="button" disabled={idx >= activePage.cuts.length - 1} title="다음 컷과 합치기" onClick={() => setPages((prev) => prev.map((p) => (p.pageId === activePage.pageId ? editContiPageCut(p, cut.id, "merge-next") : p)))} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg hover:bg-raised disabled:opacity-40">
                        <Merge className="inline size-3" aria-hidden="true" /> 합치기
                      </button>
                      <button type="button" aria-label={`손그림 컷 ${idx + 1} 제외`} onClick={() => setPages((prev) => prev.map((p) => (p.pageId === activePage.pageId ? editContiPageCut(p, cut.id, "delete") : p)))} className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg-2 hover:text-fg">
                        <Trash2 className="inline size-3" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      ) : null}

      <label className="grid gap-1 text-xs font-semibold text-fg-2">
        <span>동반 스토리 대본 (선택 — 넣으면 컷 순서대로 대사·화자·감정 비트를 자동 매칭해요)</span>
        <textarea
          rows={3}
          data-testid="conti-drawer-companion-script"
          value={companionScript}
          onChange={(e) => setCompanionScript(e.target.value)}
          placeholder="[컷 1] 지문과 화자: 대사를 적어 두면 감지된 손그림 컷과 순서대로 결합돼요."
          className="w-full rounded-lg border border-line bg-card p-2.5 text-xs font-normal text-fg"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
        <label className="inline-flex min-h-11 items-center gap-2 text-xs text-fg">
          <input type="checkbox" checked={attachSketchAsCutImage} onChange={(e) => setAttachSketchAsCutImage(e.target.checked)} />
          <span>손그림 컷을 밑그림 레이어로 함께 배치(끄면 AI 생성용 구도 참조로만 연결해요)</span>
        </label>

        <button type="button" data-testid="conti-drawer-apply-btn" disabled={disabled || busy || totalDetectedCuts === 0} onClick={handleApply} className={`${BTN} border-accent bg-accent text-on-accent`}>
          <CheckCircle2 className="size-3.5" aria-hidden="true" />
          <span className="tabular-nums">검토한 {totalDetectedCuts}컷 분석 시작 · 장면 프롬프트 생성</span>
        </button>
      </div>
    </section>
  );
}
