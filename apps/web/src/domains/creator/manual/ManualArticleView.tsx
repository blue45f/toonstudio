import { ArrowLeft, ArrowRight, Check, Link2, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { manualLeadSection, manualStepScene, splitManualStep } from "./manual-article-scenes";
import { manualArticleScreen, manualSectionTool, manualStepRegions, type ManualArticleScreen } from "./manual-article-screens";
import { manualSectionToolHref } from "./manual-deep-link";
import { manualRegionCopy, manualRegionNumber } from "./manual-screen-map";
import { ManualArticleAudioReader } from "./ManualArticleAudioReader";
import { ManualCrossToolTranslator, ManualExportSpecSimulator } from "./ManualInteractiveWorkbench";
import { ManualArticleStageBridge } from "./ManualPipelineCompassSection";
import { ManualScreenMap } from "./ManualScreenMap";
import { preserveManualReturnQuery } from "./manual-workbench-model";
import { MANUAL_SHORTCUTS, MANUAL_UPDATED, type ManualArticle, type ManualSection } from "./studio-manual-data";
import {
  adjacentManualArticles,
  findManualArticle,
  manualArticleHref,
  manualReadingMinutes,
} from "./studio-manual-search";

const ARTICLE_STEP_STORAGE_PREFIX = "toonstudio-manual-article-steps:";

function loadArticleStepProgress(articleId: string): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`${ARTICLE_STEP_STORAGE_PREFIX}${articleId}`);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (val === true) out[key] = true;
    }
    return out;
  } catch {
    return {};
  }
}

function saveArticleStepProgress(articleId: string, next: Record<string, boolean>): void {
  if (typeof window === "undefined") return;
  try {
    const key = `${ARTICLE_STEP_STORAGE_PREFIX}${articleId}`;
    if (Object.keys(next).length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(next));
    }
  } catch {
    // 시크릿 모드·저장소 차단 시에는 메모리 상태로만 유지한다.
  }
}

/** 단계가 일어나는 화면 영역 — 도식의 번호와 같은 번호·이름으로 "어디에서 하는지"를 단계 옆에 붙인다. */
function StepLocation({ screen, region }: { readonly screen: ManualArticleScreen; readonly region: string }) {
  const bt = useBilingual("StudioManualPage.screen");
  const language = useI18n((state) => state.lang);
  const copy = manualRegionCopy(screen, region);
  const number = manualRegionNumber(screen, region);
  if (!copy || !number) return null;
  return (
    <span className="manual-step-where" lang={language.startsWith("ko") ? "ko" : "en"}>
      <span className="manual-screen-badge" aria-hidden="true">{number}</span>
      <span className="manual-sr-only">{bt("화면 위치 ", "On screen: ")}</span>
      {bt(copy.name.ko, copy.name.en)}
    </span>
  );
}

/** 섹션을 바로 따라 할 수 있는 실제 화면 바로가기(새 탭이라 이 문서를 옆에 두고 따라 할 수 있다). */
function SectionToolLink({ articleId, sectionId }: { readonly articleId: string; readonly sectionId: string }) {
  const bt = useBilingual("StudioManualPage.section");
  const language = useI18n((state) => state.lang);
  const tool = manualSectionTool(articleId, sectionId);
  if (!tool) return null;
  return (
    <p className="manual-section-tool manual-no-print">
      <Link to={manualSectionToolHref(articleId, tool)} lang={language.startsWith("ko") ? "ko" : "en"}>
        {bt(tool.label.ko, tool.label.en)}
        <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </p>
  );
}

function SectionAnchorCopyButton({ sectionId, sectionTitle }: { readonly sectionId: string; readonly sectionTitle: string }) {
  const bt = useBilingual("StudioManualPage.sectionCopy");
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const base = window.location.href.split("#")[0] ?? window.location.href;
    const targetUrl = `${base}#${encodeURIComponent(sectionId)}`;
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // 클립보드 미지원 환경에서는 쪽 머리 더보기의 주소 복사가 폴백을 제공한다.
    }
  }

  return (
    <button
      type="button"
      onClick={() => { void handleCopy(); }}
      className="manual-section-copy-btn manual-no-print"
      aria-label={bt(`${sectionTitle} 섹션 링크 복사`, `Copy link to ${sectionTitle}`)}
      title={copied ? bt("복사됨", "Copied") : bt("섹션 링크 복사", "Copy section link")}
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
    </button>
  );
}

function useScrollToKnownAnchor(article: ManualArticle) {
  const { hash } = useLocation();
  useEffect(() => {
    let anchor: string;
    try {
      anchor = decodeURIComponent(hash.slice(1));
    } catch {
      return;
    }
    const knownAnchor = article.sections.some((section) => section.id === anchor)
      || (article.id === "shortcuts" && (anchor === "shortcut-table" || anchor === "manual-translator-title"));
    if (!knownAnchor) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(anchor);
      // 접힌 섹션을 가리키는 주소면 먼저 편다.
      const fold = target?.closest("details");
      if (fold) fold.open = true;
      target?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [article, hash]);
}

/** 인쇄할 때는 접어 둔 섹션까지 모두 종이에 싣고, 끝나면 되돌린다. */
function useOpenFoldsForPrint() {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const open = () => {
      opened = [...(body.current?.querySelectorAll<HTMLDetailsElement>("details:not([open])") ?? [])];
      opened.forEach((fold) => { fold.open = true; });
    };
    const restore = () => {
      opened.forEach((fold) => { fold.open = false; });
      opened = [];
    };
    window.addEventListener("beforeprint", open);
    window.addEventListener("afterprint", restore);
    return () => {
      window.removeEventListener("beforeprint", open);
      window.removeEventListener("afterprint", restore);
    };
  }, []);
  return body;
}

/** 섹션 하나. 먼저 볼 섹션은 펼쳐 두고, 나머지는 제목 한 줄로 접는다. */
function SectionShell({ id, title, lead, children }: { readonly id: string; readonly title: string; readonly lead: boolean; readonly children: ReactNode }) {
  const body = (
    <>
      {children}
      <SectionAnchorCopyButton sectionId={id} sectionTitle={title} />
    </>
  );
  return (
    <section className="manual-section" data-lead={lead ? "true" : undefined} aria-labelledby={id}>
      {lead ? <><h2 id={id}>{title}</h2>{body}</> : (
        <details className="manual-fold">
          <summary><h2 id={id}>{title}</h2></summary>
          {body}
        </details>
      )}
    </section>
  );
}

/** 단계마다 움직이는 그림 한 장과 한 줄. 그림을 누르면 "했어요" 표시가 된다. */
function StepPictures({ articleId, section, doneSteps, onToggle }: {
  readonly articleId: string;
  readonly section: ManualSection;
  readonly doneSteps: Readonly<Record<string, boolean>>;
  readonly onToggle: (stepKey: string) => void;
}) {
  const bt = useBilingual("StudioManualPage.article");
  const screen = manualArticleScreen(articleId);
  const regions = manualStepRegions(screen, section.id);
  return (
    <ol className="manual-step-pictures">
      {section.steps?.map((text, index) => {
        const stepKey = `${section.id}:${index}`;
        const done = Boolean(doneSteps[stepKey]);
        const scene = manualStepScene(articleId, section.id, index);
        const region = regions[index];
        const { name, body } = splitManualStep(text);
        return (
          <li key={text} data-done={done ? "true" : "false"}>
            <button
              type="button"
              className="manual-step-picture"
              aria-pressed={done}
              aria-label={bt(
                `${section.title} ${index + 1}번 단계 완료 표시`,
                `Mark ${section.title} step ${index + 1} complete`,
              )}
              onClick={() => onToggle(stepKey)}
            >
              {scene ? <ScenePanel scene={scene} ratio="photo" playback="hover" decorative /> : null}
              <span className="manual-step-count" aria-hidden="true">{done ? <Check size={18} strokeWidth={3} /> : index + 1}</span>
            </button>
            <span className="manual-step-text">
              <span>{name ? <><strong>{name}</strong>: </> : null}{body}</span>
              {screen && region ? <StepLocation screen={screen} region={region} /> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** 문서 한 편: 따라 하기 그림을 먼저 펼치고, 설명 섹션은 접어 둔다. 요약·듣기·공정·목차는 쪽 머리의 ⓘ로 간다. */
export function ManualArticleView({ article }: { readonly article: ManualArticle }) {
  const bt = useBilingual("StudioManualPage.article");
  const location = useLocation();
  useScrollToKnownAnchor(article);
  const printBody = useOpenFoldsForPrint();
  const [doneSteps, setDoneSteps] = useState<Record<string, boolean>>(() =>
    loadArticleStepProgress(article.id),
  );

  useEffect(() => {
    setDoneSteps(loadArticleStepProgress(article.id));
  }, [article.id]);

  const { previous, next } = adjacentManualArticles(article.id);
  const minutes = manualReadingMinutes(article);
  const screen = manualArticleScreen(article.id);
  const lead = manualLeadSection(article);
  const sections = lead ? [lead, ...article.sections.filter((section) => section !== lead)] : article.sections;
  const contents = [
    ...article.sections.map((section) => ({ id: section.id, title: section.title })),
    ...(article.id === "shortcuts" ? [{ id: "shortcut-table", title: "기본 단축키 표" }] : []),
  ];

  const allStepKeys = article.sections.flatMap((section) =>
    (section.steps ?? []).map((_, index) => `${section.id}:${index}`),
  );
  const completedStepCount = allStepKeys.filter((key) => doneSteps[key]).length;

  function toggleStep(stepKey: string) {
    setDoneSteps((prev) => {
      const nextMap = { ...prev, [stepKey]: !prev[stepKey] };
      if (!nextMap[stepKey]) delete nextMap[stepKey];
      saveArticleStepProgress(article.id, nextMap);
      return nextMap;
    });
  }

  function resetAllSteps() {
    setDoneSteps({});
    saveArticleStepProgress(article.id, {});
  }

  const progressLabel = bt(
    `따라하기 체크 ${completedStepCount}/${allStepKeys.length}단계`,
    `Follow-along ${completedStepCount}/${allStepKeys.length} steps`,
  );

  return (
    <>
      <PageExtra>
        <p className="manual-summary" lang="ko">{article.summary}</p>
        <p className="manual-meta">
          {bt(`읽는 시간 약 ${minutes}분`, `About ${minutes} min read`)} · <time dateTime={MANUAL_UPDATED}>{bt(`${MANUAL_UPDATED.replaceAll("-", ".")} 업데이트`, `Updated ${MANUAL_UPDATED}`)}</time>
        </p>
        <p className="manual-meta">{bt("작업 공간이나 기기, 사용자 설정에 따라 쓸 수 있는 기능이 다를 수 있어요.", "Available features depend on the workspace, device and settings.")}</p>
        <nav className="manual-toc" aria-label={bt("문서 내 목차", "On this page")}>
          <ol>
            {contents.map((entry, index) => (
              <li key={entry.id}><a href={`#${entry.id}`} lang="ko"><span aria-hidden="true">{index + 1}</span>{entry.title}</a></li>
            ))}
          </ol>
        </nav>
        <ManualArticleAudioReader
          article={article}
          completedStepCount={completedStepCount}
          totalSteps={allStepKeys.length}
          doneSteps={doneSteps}
          minutes={minutes}
        />
        <ManualArticleStageBridge article={article} currentSearch={location.search} />
      </PageExtra>

      <div ref={printBody} className="manual-article-body">
        {allStepKeys.length > 0 ? (
          <div className="manual-follow-progress manual-no-print" data-testid="manual-article-step-progress">
            <span className="manual-sr-only">{progressLabel}</span>
            <span className="manual-follow-dots" aria-hidden="true">
              {allStepKeys.map((key) => <span key={key} data-done={doneSteps[key] ? "true" : undefined} />)}
            </span>
            {completedStepCount > 0 ? (
              <button type="button" onClick={resetAllSteps} className="manual-pipeline-reset">
                <RotateCcw size={13} aria-hidden="true" />
                {bt("체크 초기화", "Reset steps")}
              </button>
            ) : null}
          </div>
        ) : null}
        <div lang="ko">
          {sections.map((section) => (
            <SectionShell key={section.id} id={section.id} title={section.title} lead={section === lead}>
              {section.paragraphs.map((text) => <p key={text}>{text}</p>)}
              {section.steps ? <StepPictures articleId={article.id} section={section} doneSteps={doneSteps} onToggle={toggleStep} /> : null}
              {section.note ? <aside className="manual-note"><strong>{bt("확인하세요", "Good to know")}</strong><p>{section.note}</p></aside> : null}
              <SectionToolLink articleId={article.id} sectionId={section.id} />
              {article.id === "export" && section.id === "platform-slicer-rights-bom" ? (
                <ManualExportSpecSimulator />
              ) : null}
            </SectionShell>
          ))}
          {article.id === "shortcuts" ? (
            <>
              <SectionShell id="shortcut-table" title="기본 단축키 표" lead={false}>
                <div className="manual-table-wrap">
                  <table>
                    <caption>스튜디오 기본 단축키 일부. 사용자 지정 키맵은 스튜디오의 단축키 도움말에서 확인하세요.</caption>
                    <thead><tr><th scope="col">키</th><th scope="col">동작</th></tr></thead>
                    <tbody>{MANUAL_SHORTCUTS.map((row) => <tr key={row.keys}><th scope="row"><kbd>{row.keys}</kbd></th><td>{row.action}</td></tr>)}</tbody>
                  </table>
                </div>
              </SectionShell>
              <ManualCrossToolTranslator
                currentSearch={location.search}
                onNavigate={() => undefined}
              />
            </>
          ) : null}
        </div>
        {screen ? (
          <details className="manual-fold">
            <summary><strong>{bt("화면 어디에 있나요?", "Where is it on screen?")}</strong></summary>
            <ManualScreenMap screen={screen} />
          </details>
        ) : null}
        <details className="manual-fold manual-no-print">
          <summary><strong>{bt("함께 보면 좋은 문서", "Related articles")}</strong></summary>
          <div className="manual-tags">{article.related.map((id) => {
            const related = findManualArticle(id);
            return related ? (
              <Link
                key={id}
                to={preserveManualReturnQuery(manualArticleHref(id), location.search)}
                lang="ko"
              >
                {related.title}<ArrowRight size={13} aria-hidden="true" />
              </Link>
            ) : null;
          })}</div>
        </details>
      </div>
      <nav className="manual-pagination manual-no-print" aria-label={bt("이전 다음 문서", "Previous and next articles")}>
        <div>
          {previous ? (
            <Link to={preserveManualReturnQuery(manualArticleHref(previous.id), location.search)}>
              <span><ArrowLeft size={13} aria-hidden="true" />{bt("이전 문서", "Previous")}</span>
              <strong lang="ko">{previous.title}</strong>
            </Link>
          ) : null}
        </div>
        <div>
          {next ? (
            <Link to={preserveManualReturnQuery(manualArticleHref(next.id), location.search)}>
              <span>{bt("다음 문서", "Next")}<ArrowRight size={13} aria-hidden="true" /></span>
              <strong lang="ko">{next.title}</strong>
            </Link>
          ) : null}
        </div>
      </nav>
    </>
  );
}
