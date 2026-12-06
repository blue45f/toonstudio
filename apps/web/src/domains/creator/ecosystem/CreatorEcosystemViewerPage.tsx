import { Check, ChevronLeft, ChevronRight, Copy, Download, FileUp, MessageSquareText, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { copyText } from "@/shared/lib/copy-text";
import { creatorSub2StatusText } from "../status-i18n/studio-creator-sub2-status-i18n-r3c13b";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Container } from "@/shared/components/section";
import { SectionArt } from "@/shared/components/section-art";

import { BETA_FEEDBACK_PACKAGE_SCHEMA, BETA_PACKAGE_SCHEMA, BETA_REVIEW_PACKAGE_SCHEMA, PROCESS_PACKAGE_SCHEMA, type BetaPackage, type BetaReviewPackageFile, type ProcessPackage } from "./ecosystem-record";
import { downloadEcosystemJson, readEcosystemJson } from "./ecosystem-preview";
import type { KnownFeedbackTarget } from "./reader-feedback-draft";
import { ReaderFeedbackForm } from "./ReaderFeedbackForm";

const CONTROL = "min-h-11 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-bold hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";

type LoadedPackage =
  | { kind: "beta"; value: BetaPackage }
  | { kind: "review"; value: BetaReviewPackageFile }
  | { kind: "process"; value: ProcessPackage };

function parsePackage(raw: unknown): LoadedPackage | null {
  const beta = BETA_PACKAGE_SCHEMA.safeParse(raw);
  if (beta.success) return { kind: "beta", value: beta.data };
  const review = BETA_REVIEW_PACKAGE_SCHEMA.safeParse(raw);
  if (review.success) return { kind: "review", value: review.data };
  const process = PROCESS_PACKAGE_SCHEMA.safeParse(raw);
  return process.success ? { kind: "process", value: process.data } : null;
}

/** 열어 둔 패키지에서 독자 피드백 폼이 미리 아는 대상(작품 이름·전체 컷 수)을 뽑는다. 제작 과정 패키지에는 피드백을 받지 않는다. */
function feedbackTarget(loaded: LoadedPackage | null): KnownFeedbackTarget | null {
  if (loaded?.kind === "beta") {
    const cuts = loaded.value.pages.reduce((sum, page) => sum + page.panels.length, 0);
    return { kind: "package", id: loaded.value.id, title: loaded.value.title, episode: null, cutCount: cuts > 0 ? cuts : null };
  }
  if (loaded?.kind === "review") {
    return { kind: "package", id: loaded.value.packageId, title: loaded.value.title, episode: null, cutCount: loaded.value.pages.length };
  }
  return null;
}

export function CreatorEcosystemViewerPage() {
  const bt = useBilingual("CreatorEcosystemViewerPage");
  useDocumentTitle(bt("검토·제작 과정 패키지 · ToonStudio", "Review & Process Package Viewer · ToonStudio"));
  const [loaded, setLoaded] = useState<LoadedPackage | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [panelId, setPanelId] = useState("");
  const [clarity, setClarity] = useState(3);
  const [readability, setReadability] = useState(3);
  const [curiosity, setCuriosity] = useState(3);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [summaryCopied, setSummaryCopied] = useState(false);
  const [notice, setNotice] = useState(() =>
    bt(
      "패키지는 이 브라우저에서만 읽으며 서버에 업로드하지 않아요.",
      "Packages are read locally in this browser and are never uploaded to a server.",
    ),
  );
  const [manualFeedback, setManualFeedback] = useState(false);

  const load = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      const next = parsePackage(await readEcosystemJson(file));
      if (!next) {
        throw new Error(
          bt(
            "지원하는 베타 검토 또는 제작 과정 패키지가 아니에요.",
            "This file is not a supported beta review or process package.",
          ),
        );
      }
      setLoaded(next);
      setPageIndex(0);
      setPanelId("");
      setSummaryCopied(false);
      setNotice(
        creatorSub2StatusText(
          "studio.creatorSub2.status.ecosystem.viewer.packageOpened",
          "패키지를 검증해 열었어요. 편집 원본이나 API 키는 포함되지 않아요.",
        ),
      );
    } catch (cause) {
      setLoaded(null);
      setError(
        cause instanceof Error
          ? cause.message
          : creatorSub2StatusText(
              "studio.creatorSub2.status.ecosystem.viewer.packageReadFailed",
              "패키지를 읽지 못했어요.",
            ),
      );
    }
  };

  const resetPackage = () => {
    setLoaded(null);
    setPageIndex(0);
    setPanelId("");
    setComment("");
    setError("");
    setSummaryCopied(false);
    setNotice(
      bt(
        "패키지를 닫았어요. 다른 JSON 패키지를 열 수 있어요.",
        "Closed the package. You can open another JSON package.",
      ),
    );
  };

  const copyPackageSummary = async () => {
    if (!loaded) return;
    const summaryText =
      loaded.kind === "beta"
        ? `[Beta Package] ${loaded.value.title} (${loaded.value.pages.length} pages / ${loaded.value.pages.reduce((s, p) => s + p.panels.length, 0)} cuts)`
        : loaded.kind === "review"
          ? `[Review Outline] ${loaded.value.title} (${loaded.value.pages.length} sections / ${loaded.value.questions.length} questions)`
          : `[Process Package] ${loaded.value.title} (${loaded.value.checkpoints.length} checkpoints · ${loaded.value.credit})`;
    const copied = await copyText(summaryText);
    setSummaryCopied(copied);
    setNotice(
      copied
        ? ""
        : bt(
            "요약을 복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.",
            "Could not copy the summary. Check your browser’s clipboard permissions.",
          ),
    );
    if (copied) window.setTimeout(() => setSummaryCopied(false), 1800);
  };

  const exportFeedback = () => {
    if (!loaded || loaded.kind !== "beta") return;
    const page = loaded.value.pages[pageIndex];
    if (!page) return;
    const feedback = {
      id: crypto.randomUUID(), packageId: loaded.value.id, pageId: page.id, panelId: panelId || null,
      clarity, readability, curiosity, comment: comment.trim(), createdAt: new Date().toISOString(),
    };
    const result = BETA_FEEDBACK_PACKAGE_SCHEMA.parse({
      kind: "toonstudio-beta-feedback", version: 1, packageId: loaded.value.id,
      documentId: loaded.value.documentId, feedback: [feedback],
    });
    downloadEcosystemJson(`${loaded.value.id}-feedback.json`, result);
    setNotice(
      bt(
        "검토 응답 파일을 만들었어요. 원고 제작자에게 직접 전달하세요.",
        "Created the feedback file. Share it directly with the creator.",
      ),
    );
  };

  const known = feedbackTarget(loaded);

  return <Container size="wide" className="py-8 sm:py-12">
    <Link to="/studio/ecosystem" className="inline-flex min-h-11 items-center text-sm font-bold text-accent">
      {bt("← 제작 생태계", "← Creator ecosystem")}
    </Link>
    <header className="mt-3 flex gap-6">
      <div className="min-w-0 max-w-3xl flex-1"><p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">PORTABLE REVIEW</p>
        <h1 className="mt-2 text-3xl font-bold text-fg sm:text-5xl">
          {bt("검토와 제작 과정을 파일 하나로 여세요.", "Open review and process packages from a single file.")}
        </h1>
        <p className="mt-3 text-sm leading-7 text-fg-2">
          {bt(
            "로그인이나 공개 링크 없이, 제작자가 보낸 축소 미리보기 패키지를 로컬에서 검토해요. 파일 자체의 출처와 권리를 별도로 확인하세요.",
            "Review compact preview packages shared by a creator locally without signing in or exposing a public link. Verify file provenance and rights separately.",
          )}
        </p>
      </div>
      <div className="hidden w-60 shrink-0 self-center lg:block xl:w-72" aria-hidden="true">
        <SectionArt image="community" className="aspect-[16/10] w-full rounded-2xl border border-line object-cover" />
      </div>
    </header>
    <section className="mt-8 rounded-2xl border border-line bg-card p-5">
      <label className="flex min-h-16 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-panel text-sm font-bold text-fg-2 hover:bg-raised">
        <FileUp size={18} aria-hidden /> {bt("검토·제작 과정 JSON 열기", "Open review or process JSON")}
        <input type="file" accept="application/json,.json" className="sr-only" onChange={event => void load(event.target.files?.[0])} />
      </label>
      {loaded ? (
        <div
          data-testid="ecosystem-viewer-summary"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-xs text-fg-2"
        >
          <span>
            {loaded.kind === "beta"
              ? bt(
                  `이미지 검토 패키지 · ${loaded.value.pages.length}페이지 · ${loaded.value.pages.reduce((s, p) => s + p.panels.length, 0)}컷`,
                  `Image review package · ${loaded.value.pages.length} pages · ${loaded.value.pages.reduce((s, p) => s + p.panels.length, 0)} cuts`,
                )
              : loaded.kind === "review"
                ? bt(
                    `텍스트 검토 패키지 · ${loaded.value.pages.length}개 구성 · 질문 ${loaded.value.questions.length}개`,
                    `Text review package · ${loaded.value.pages.length} sections · ${loaded.value.questions.length} questions`,
                  )
                : bt(
                    `제작 과정 패키지 · 체크포인트 ${loaded.value.checkpoints.length}단계`,
                    `Process package · ${loaded.value.checkpoints.length} checkpoints`,
                  )}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="ecosystem-viewer-copy-summary"
              onClick={() => void copyPackageSummary()}
              className={BUTTON}
            >
              {summaryCopied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
              {summaryCopied ? bt("요약 복사됨", "Summary copied") : bt("패키지 요약 복사", "Copy summary")}
            </button>
            <button
              type="button"
              data-testid="ecosystem-viewer-reset"
              onClick={resetPackage}
              className={BUTTON}
            >
              <X size={14} aria-hidden />
              {bt("패키지 닫기", "Close package")}
            </button>
          </div>
        </div>
      ) : null}
      {error ? <p className="mt-3 text-sm text-bad" role="alert">{error}</p> : null}
      <p className="mt-3 text-sm text-fg-2" role="status">{notice}</p>
    </section>
    {loaded?.kind === "beta" ? <section className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="rounded-2xl border border-line bg-panel/50 p-4"><h2 className="text-xl font-bold text-fg">{loaded.value.title}</h2>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {loaded.value.pages.map((page, index) => (
              <button
                key={page.id}
                type="button"
                className={`${BUTTON} ${index === pageIndex ? "border-accent text-accent" : ""}`}
                onClick={() => { setPageIndex(index); setPanelId(""); }}
              >
                {bt(`${index + 1}페이지`, `Page ${index + 1}`)}
              </button>
            ))}
          </div>
          {loaded.value.pages.length > 1 ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="ecosystem-viewer-prev-page"
                disabled={pageIndex <= 0}
                onClick={() => { setPageIndex((prev) => Math.max(0, prev - 1)); setPanelId(""); }}
                className={BUTTON}
              >
                <ChevronLeft size={15} aria-hidden />
                {bt("이전", "Prev")}
              </button>
              <button
                type="button"
                data-testid="ecosystem-viewer-next-page"
                disabled={pageIndex >= loaded.value.pages.length - 1}
                onClick={() => { setPageIndex((prev) => Math.min(loaded.value.pages.length - 1, prev + 1)); setPanelId(""); }}
                className={BUTTON}
              >
                {bt("다음", "Next")}
                <ChevronRight size={15} aria-hidden />
              </button>
            </div>
          ) : null}
        </div>
        {loaded.value.pages[pageIndex] ? <img className="mt-4 max-h-[70vh] w-full rounded-xl border border-line bg-card object-contain" src={loaded.value.pages[pageIndex]!.image} alt={bt(`${loaded.value.title} ${pageIndex + 1}페이지 검토 미리보기`, `${loaded.value.title} page ${pageIndex + 1} review preview`)} /> : null}
      </div>
      <form className="rounded-2xl border border-line bg-card p-5" onSubmit={event => { event.preventDefault(); exportFeedback(); }}>
        <h2 className="flex items-center gap-2 text-lg font-bold text-fg"><MessageSquareText size={18} className="text-accent" /> {bt("독자 검토", "Reader review")}</h2>
        <p className="mt-2 text-xs leading-5 text-fg-3">{bt("이해도와 가독성을 물어요. 그림 수정 지시나 작가 평가 대신 독자로서 실제로 느낀 점을 적어 주세요.", "Rate clarity and readability. Share your honest impression as a reader rather than art direction.")}</p>
        <label className="mt-4 block text-sm font-bold text-fg-2">{bt("검토 컷", "Target panel")}
          <select className={`${CONTROL} mt-1`} value={panelId} onChange={event => setPanelId(event.target.value)}><option value="">{bt("페이지 전체", "Entire page")}</option>
            {loaded.value.pages[pageIndex]?.panels.map(panel => <option key={panel.id} value={panel.id}>{panel.label}</option>)}</select></label>
        <Rating label={bt("장면 이해도", "Scene clarity")} value={clarity} onChange={setClarity} />
        <Rating label={bt("글자 가독성", "Text legibility")} value={readability} onChange={setReadability} />
        <Rating label={bt("다음 장면 기대", "Curiosity for next scene")} value={curiosity} onChange={setCuriosity} />
        <label className="mt-4 block text-sm font-bold text-fg-2">{bt("한 줄 의견", "Short comment")}
          <textarea className={`${CONTROL} mt-1`} rows={4} maxLength={2000} value={comment} onChange={event => setComment(event.target.value)} placeholder={bt("어디에서 멈추거나 다시 읽었는지 적어 주세요.", "Note where you paused or re-read.")} /></label>
        <button type="submit" className={`${BUTTON} mt-4 w-full bg-accent text-on-accent`}><Download size={16} /> {bt("검토 응답 저장", "Export review response")}</button>
      </form>
    </section> : null}
    {loaded?.kind === "review" ? <section className="mt-8 rounded-2xl border border-line bg-panel/50 p-4" aria-labelledby="ecosystem-review-heading">
      <h2 id="ecosystem-review-heading" className="text-xl font-bold text-fg"><bdi>{loaded.value.title}</bdi></h2>
      <p className="mt-2 text-sm leading-6 text-fg-2">{bt("텍스트 검토 패키지예요. 작품 본문은 작가에게서 따로 받아 읽고, 아래 구성을 기준으로 의견을 남겨 주세요.", "This is a text review package. Read the story itself separately from the author, then leave feedback based on the outline below.")}</p>
      <ol className="mt-3 grid gap-1 text-sm text-fg-2 sm:grid-cols-2">{loaded.value.pages.map((page, index) => <li key={page.id}><span className="tabular-nums text-fg-3">{index + 1}.</span> <bdi>{page.label}</bdi></li>)}</ol>
      {loaded.value.questions.length ? <ul className="mt-3 list-disc pl-5 text-sm text-fg-2">{loaded.value.questions.map(question => <li key={question}><bdi>{question}</bdi></li>)}</ul> : null}
    </section> : null}
    {/* 폼 자신이 이름 있는 region(제목이 이름)이다. 바깥에 이름 비슷한 region 을 한 겹 더 두지 않는다(중첩된 landmark 이름 중복). */}
    {known ? <div className="mt-8"><ReaderFeedbackForm key={known.id} target={known} /></div> : null}
    {loaded?.kind !== "process" && !known ? <div className="mt-8">
      <button type="button" className={BUTTON} aria-expanded={manualFeedback} aria-controls="ecosystem-manual-feedback" onClick={() => setManualFeedback(open => !open)}>
        <MessageSquareText size={16} aria-hidden /> {bt("패키지 없이 회차 피드백만 남기기", "Leave episode feedback without a package")}
      </button>
      {manualFeedback ? <div id="ecosystem-manual-feedback" className="mt-4"><ReaderFeedbackForm headingLevel={2} /></div> : null}
    </div> : null}
    {loaded?.kind === "process" ? <section className="mt-8">
      <div className="max-w-3xl"><h2 className="text-2xl font-bold text-fg">{loaded.value.title}</h2><p className="mt-2 text-sm leading-6 text-fg-2">{loaded.value.credit}</p></div>
      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {loaded.value.checkpoints.map((checkpoint, index) => <figure key={checkpoint.id} className="rounded-2xl border border-line bg-card p-4">
          <figcaption><span className="text-xs font-bold text-accent">{String(index + 1).padStart(2, "0")}</span><h3 className="mt-1 text-lg font-bold text-fg">{checkpoint.label}</h3></figcaption>
          <img className="mt-3 max-h-[36rem] w-full rounded-xl border border-line bg-panel object-contain" src={checkpoint.preview} alt={bt(`${loaded.value.title} ${checkpoint.label} 단계`, `${loaded.value.title} ${checkpoint.label} stage`)} />
          <p className="mt-3 break-all text-xs text-fg-3">{bt("변경 확인값", "Checkpoint digest")} {checkpoint.fingerprint}</p>
        </figure>)}
      </div>
    </section> : null}
  </Container>;
}

function Rating({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <label className="mt-4 block text-sm font-bold text-fg-2">{label} · {value}/5
    <input className="mt-2 w-full accent-[var(--color-accent)]" type="range" min={1} max={5} step={1} value={value} onChange={event => onChange(Number(event.target.value))} />
  </label>;
}
