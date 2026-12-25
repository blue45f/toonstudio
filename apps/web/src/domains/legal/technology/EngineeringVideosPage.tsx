import { formatI18nTemplate, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Captions, Check, Compass, FileVideo2, Film, Play, Presentation, ShieldCheck, Subtitles, Workflow } from "lucide-react";

import {
  useEngineeringPlaybookData,
  useEngineeringVideoFormats,
} from "./engineering-technology-hooks";
import { downloadEngineeringVideosCsv } from "./engineering-videos-csv";
import { EngineeringFold } from "./EngineeringFold";
import { csvItem } from "./engineering-page-menu";
import { EngineeringKeySummary, EngineeringMetaChip } from "./EngineeringLongform";
import {
  EngineeringPageFrame,
  EngineeringPageIntro,
  EngineeringStatusBadge,
} from "./EngineeringStoryUi";
import technologyFilmScript from "./technology-film-script.json";
import { useEngineeringLocale } from "./use-engineering-locale";

import Link from "@/shared/navigation/router-link";
import { cx } from "@/shared/lib/cx";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { ServiceStoryJourney } from "@/shared/components/service-story-journey";
import { MotionEmptyState } from "@/shared/motion-assets/motion-assets-empty";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringVideosPage", ko, en);

const OVERVIEW_FILM = technologyFilmScript.variants.overview;

function filmTime(seconds: number): string {
  const totalSeconds = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(totalSeconds / 60);
  const remainder = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

const STORYBOARD = OVERVIEW_FILM.scenes.map((scene, index) => {
  const duration = OVERVIEW_FILM.durationSeconds / OVERVIEW_FILM.scenes.length;
  return {
    id: scene.id,
    time: `${filmTime(index * duration)}–${filmTime((index + 1) * duration)}`,
    title: scene.title,
    body: scene.body,
    points: scene.points,
  };
});

const RENDER_PIPELINE = [
  { ko: "기술 스토리 콘텐츠와 장면 구성을 코드 리뷰", en: "Review engineering content and scene composition in code" },
  { ko: "수동 제작 작업에서 원하는 영상 형식 선택", en: "Choose a format in a manual render job" },
  { ko: "영상 구성을 점검한 뒤 H.264 MP4 영상·대표 이미지·목록 파일 생성", en: "Verify the composition and generate H.264 MP4 video, poster and manifest" },
  { ko: "자동 게시 없이 30일 검수용 임시 파일로 보관", en: "Store as a 30-day review file without automatic publishing" },
  { ko: "사람이 자막과 권리, 실제 화면과 맞는지 검수한 뒤 배포", en: "A person reviews captions, rights and product accuracy before distribution" },
] as const;

const PREVIEW_ARCHITECTURE_TOPICS = [
  { ko: "프로젝트 원본 관리", en: "Project authority" },
  { ko: "로컬 우선 제작", en: "Local-first creation" },
  { ko: "실시간 미디어 연동", en: "WebRTC media" },
  { ko: "AI · 음성 · 영상", en: "AI · voice · video" },
  { ko: "저작권 · 검증 기록", en: "Rights · evidence" },
] as const;

export function EngineeringVideosPage() {
  useBilingualI18nRevision();
  const locale = useEngineeringLocale();
  const videoFormats = useEngineeringVideoFormats();
  const { filmCuts } = useEngineeringPlaybookData();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedFormat, setSelectedFormat] = useState(() => searchParams.get("format") ?? "all");
  // 접기는 주소로 형식을 받아 들어왔을 때만 펴 둔다. 고르고 푸는 동안 다시 접히지 않게 처음 값을 지킨다.
  const [formatsOpen] = useState(() => selectedFormat !== "all");
  const [videoFailed, setVideoFailed] = useState(false);

  const selectFormat = (nextId: string) => {
    setSelectedFormat(nextId);
    const next = new URLSearchParams(searchParams);
    if (nextId === "all") next.delete("format");
    else next.set("format", nextId);
    setSearchParams(next, { replace: true });
  };

  useDocumentTitle(
    bi("ToonStudio 기술 영상 · Remotion 제작 구조", "ToonStudio engineering film · Remotion production structure"),
  );

  return (
    <EngineeringPageFrame
      pageId="videos"
      className="[word-break:keep-all]"
      action={{ label: bi("제품 투어", "Product tour"), icon: Play, to: "/product-tour" }}
      more={[
        csvItem(() => downloadEngineeringVideosCsv(STORYBOARD, locale)),
        { label: bi("발표 모드", "Presentation mode"), icon: Presentation, to: "/about/technology/deck" },
      ]}
    >
      <EngineeringPageIntro
        pageId="videos"
        title={
          bi("서비스 설명, 발표 화면, 자막과 영상이 같은 장면 원본을 사용합니다.", "Service copy, presentation screens, captions and film share one scene source.")
        }
        description={
          bi("장면 JSON에서 웹 스토리보드, 영상 구성, 한국어·영어 자막(VTT)과 대본을 함께 생성합니다. 영상은 자동 게시하지 않고 수동으로 생성한 검수 파일을 사람이 확인한 뒤 배포합니다.", "One scene JSON drives the web storyboard, video composition, Korean and English VTT captions and transcripts. Nothing is auto-published: a person reviews generated outputs before distribution.")
        }
        aside={(
          <>
            <div className="grid gap-2">
              <EngineeringStatusBadge status="configured" className="justify-self-start" />
              <p>{bi("공개 MP4는 검수 후 별도 배포하므로 페이지가 아직 없는 파일을 성공 영상처럼 재생하지 않습니다.", "Public MP4s are distributed only after review, so the page never pretends a missing file is a successful film.")}</p>
            </div>
            <EngineeringKeySummary
              points={[
                bi("장면 JSON 하나가 웹 스토리보드, Remotion 컴포지션, 한국어·영어 자막(VTT)과 대본의 공통 원본입니다.", "One scene JSON is the shared source for the web storyboard, the Remotion composition, Korean and English captions (VTT) and the transcript."),
                bi("영상은 자동 게시하지 않습니다. 렌더 결과물을 사람이 검수한 뒤 배포하고, 파일이 없으면 성공한 영상처럼 재생하지 않습니다.", "Nothing is auto-published: a person reviews the render before distribution, and a missing file is never played as if it were a finished film."),
                bi("이 페이지의 공개 영상은 같은 파이프라인이 실제로 렌더한 결과물이라 자막과 나레이션 처리 방식을 그대로 확인할 수 있습니다.", "The public film on this page is an actual render from the same pipeline, so its caption and narration handling can be checked exactly as shipped."),
              ]}
              meta={(
                <>
                  <EngineeringMetaChip>{formatI18nTemplate(String(bi("개요 {value0}장면", "{value0} overview scenes")), { value0: STORYBOARD.length })}</EngineeringMetaChip>
                  <EngineeringMetaChip>{formatI18nTemplate(String(bi("포맷 {value0}종", "{value0} formats")), { value0: videoFormats.length })}</EngineeringMetaChip>
                </>
              )}
            />
          </>
        )}
      />

      <section aria-labelledby="rendered-sample-title" className="mt-6">
        <h2 id="rendered-sample-title" className="sr-only">{bi("같은 파이프라인이 만든 공개 영상", "A public film made by the same pipeline")}</h2>
        {videoFailed ? (
          <MotionEmptyState
            kind="empty"
            title={bi("렌더 결과물을 아직 열 수 없습니다", "The rendered artifact is not available yet")}
            description={bi(
              "같은 파이프라인의 렌더 결과물은 검수 후 별도 배포됩니다. 위 웹 스토리보드와 발표 모드에서 같은 내용을 확인할 수 있습니다.",
              "Renders from this pipeline are distributed separately after review. The same content is available in the web storyboard and presentation mode above.",
            )}
            action={(
              <Link href="/about/technology/deck" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-accent hover:underline">
                {bi("발표 모드 열기", "Open presentation mode")}
              </Link>
            )}
          />
        ) : (
          <video
            className="aspect-video w-full rounded-2xl border border-line bg-scrim object-contain"
            controls
            preload="metadata"
            poster="/brand/toonstudio-product-tour-poster.jpg"
            aria-label={bi("Remotion으로 렌더된 제품 투어 영상", "Product tour film rendered with Remotion")}
            onError={() => setVideoFailed(true)}
          >
            <source src="/brand/toonstudio-product-tour.mp4" type="video/mp4" onError={() => setVideoFailed(true)} />
            <track kind="captions" src="/brand/toonstudio-product-tour.ko.vtt" srcLang="ko" label="한국어" default />
            <track kind="captions" src="/brand/toonstudio-product-tour.en.vtt" srcLang="en" label="English" />
          </video>
        )}
      </section>

      <div className="mt-6 grid gap-3">
        <EngineeringFold titleId="rendered-note-title" title={bi("이 영상에 대해", "About this film")} icon={Film}>
          <p className="text-sm leading-7 text-fg-2">
            {bi(
              "같은 파이프라인에서 구성 점검을 거쳐 H.264 MP4 영상, 대표 이미지, 한국어·영어 자막(VTT)으로 렌더한 제품 투어 영상입니다. 실제 출력 품질과 자막·내레이션 처리 방식을 보여 주는 예시이며, 기술 스토리 영상은 검수한 뒤 따로 배포합니다.",
              "A product-tour film rendered through the same pipeline with composition verification, H.264 MP4 video, poster and Korean/English subtitle (VTT) output. This sample shows the pipeline's actual output quality and caption/narration handling; the engineering story film itself is distributed separately after review.",
            )}
          </p>
          <p className="mt-2 text-xs font-bold tabular-nums text-fg-3">{bi("9:18 · 30fps · 합성 내레이션과 자막 포함", "9:18 · 30fps · synthesized narration with captions")}</p>
        </EngineeringFold>

        <EngineeringFold
          id="film-formats"
          titleId="film-formats-title"
          title={bi("영상 형식", "Film formats")}
          badge={videoFormats.length}
          icon={FileVideo2}
          open={formatsOpen}
          bodyClassName="grid gap-6"
        >
          <div className="relative isolate aspect-video overflow-hidden rounded-2xl border border-line bg-panel p-6 text-fg sm:p-9">
            <div
              className="pointer-events-none absolute inset-0 -z-10 opacity-40"
              style={{ backgroundImage: "radial-gradient(color-mix(in oklab, var(--color-accent) 22%, transparent) 1px, transparent 1px)", backgroundSize: "18px 18px" }}
              aria-hidden="true"
            />

            <header className="flex items-start justify-between gap-4">
              <div>
                <p className="font-display text-xs font-bold tracking-[-0.03em]">ToonStudio<span className="text-accent">✳</span></p>
                <p className="mt-2 text-xs font-semibold text-fg-3">{bi("기술 스토리 영상", "Engineering story film")}</p>
              </div>
              <span className="rounded-full border border-line bg-raised/70 px-3 py-1.5 text-xs font-bold tabular-nums text-fg">
                {formatI18nTemplate(String(bi("{value0}초 · {value1}fps", "{value0} sec · {value1} fps")), {
                  value0: OVERVIEW_FILM.durationSeconds,
                  value1: technologyFilmScript.fps,
                })}
              </span>
            </header>

            <div className="my-auto grid h-[70%] items-center gap-6 lg:grid-cols-[1fr_0.9fr]">
              <div>
                <p className="text-xs font-bold text-accent">{bi("이유 · 방식 · 검증", "Why · How · Proof")}</p>
                <h3 id="film-preview-title" className="mt-4 max-w-xl text-balance text-2xl font-bold leading-[1.16] tracking-[-0.04em] sm:text-4xl">
                  {bi("브라우저 제작실을 만든 판단과 검증", "Decisions and evidence behind a browser studio")}
                </h3>
                <p className="mt-4 max-w-lg text-xs leading-6 text-fg-2 sm:text-sm sm:leading-7">
                  {bi("문제, 도메인 경계, 로컬 실행, 전문 엔진, 데이터, 검증, 재사용 순서", "Problem → domain boundary → local execution → specialist engines → data → verification → reuse")}
                </p>
              </div>
              <div className="rounded-3xl border border-line bg-raised/75 p-4">
                <div className="flex items-center justify-between text-xs text-fg-2">
                  <span>{bi("기술 구조 지도", "Architecture map")}</span>
                  <span className="tabular-nums">{`01 / ${String(STORYBOARD.length).padStart(2, "0")}`}</span>
                </div>
                <div className="mt-4 space-y-2">
                  {PREVIEW_ARCHITECTURE_TOPICS.map((topic, index) => (
                    <div key={topic.en} className="flex items-center gap-3 rounded-xl border border-line/70 bg-card/70 px-3 py-2">
                      <span className="grid size-6 shrink-0 place-items-center rounded-lg bg-accent-soft text-xs font-bold tabular-nums text-accent">{index + 1}</span>
                      <span className="text-xs font-bold text-fg">{bi(topic.ko, topic.en)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="absolute inset-x-0 bottom-0 h-1.5 bg-line" aria-hidden="true">
              <div
                className="h-full bg-accent"
                style={{ width: `${100 / STORYBOARD.length}%` }}
              />
            </div>
            <span className="absolute bottom-5 right-6 text-xs text-fg-3">toonstudio.cloud</span>
          </div>

          <div className="grid gap-6">
            {videoFormats.map((format) => {
              const active = selectedFormat === format.id;
              return (
                <article
                  key={format.id}
                  className={cx(
                    "border-l-2 pl-4 transition-colors",
                    active ? "rounded-r-xl border-accent bg-accent-soft/20 py-2 pr-3" : "border-line",
                  )}
                >
                  <div className="flex items-start justify-between gap-4">
                    <span className="grid size-10 place-items-center text-accent">
                      <FileVideo2 size={19} aria-hidden="true" />
                    </span>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectFormat(active ? "all" : format.id)}
                      className={cx(
                        "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-display text-xs font-bold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                        active
                          ? "border-accent bg-accent text-on-accent"
                          : "border-line bg-raised text-fg-2 hover:border-accent/40 hover:text-fg",
                      )}
                    >
                      {active ? <Check size={14} aria-hidden="true" /> : null}
                      <span>{format.duration}</span>
                    </button>
                  </div>
                  <h3 className="mt-2 text-lg font-bold text-fg">{bi((format.title).ko, (format.title).en)}</h3>
                  <p className="mt-2 text-sm leading-7 text-fg-3">{bi((format.purpose).ko, (format.purpose).en)}</p>
                  <code className="mt-4 block max-w-full whitespace-pre-wrap break-words rounded-xl bg-panel px-3 py-2 text-xs text-fg-2">
                    {format.composition}
                  </code>
                </article>
              );
            })}
          </div>
        </EngineeringFold>

        <EngineeringFold
          id="storyboard"
          titleId="storyboard-title"
          title={formatI18nTemplate(String(bi("{value0}초 스토리보드", "{value0}-second storyboard")), { value0: OVERVIEW_FILM.durationSeconds })}
          badge={STORYBOARD.length}
          icon={Compass}
        >
          <ol className="grid gap-6 md:grid-cols-2">
            {STORYBOARD.map((scene, index) => (
              <li key={scene.id}>
                <div className="flex items-center justify-between gap-3">
                  <span className="grid size-9 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{index + 1}</span>
                  <span className="font-display text-xs font-bold text-fg-3">{scene.time}</span>
                </div>
                <h3 className="mt-3 text-base font-bold text-fg">{bi((scene.title).ko, (scene.title).en)}</h3>
                <p className="mt-1.5 text-sm leading-7 text-fg-2">{bi((scene.body).ko, (scene.body).en)}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {scene.points.map((point) => (
                    <span key={point} className="rounded-full bg-raised px-2.5 py-1 text-xs font-bold text-fg-2">
                      {point}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </EngineeringFold>

        <EngineeringFold id="render-pipeline" titleId="render-pipeline-title" title={bi("만드는 과정", "Render pipeline")} badge={RENDER_PIPELINE.length} icon={Workflow} bodyClassName="grid gap-8 lg:grid-cols-2">
          <ol className="space-y-3">
            {RENDER_PIPELINE.map((step, index) => (
              <li key={step.ko} className="flex items-start gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{index + 1}</span>
                <p className="pt-1 text-sm leading-6 text-fg-2">{bi((step).ko, (step).en)}</p>
              </li>
            ))}
          </ol>
          <div className="grid content-start gap-6">
            <article>
              <Captions size={22} className="text-accent" aria-hidden="true" />
              <h3 className="mt-2 text-base font-bold text-fg">{bi("무음으로도 이해", "Understandable without sound")}</h3>
              <p className="mt-1.5 text-sm leading-7 text-fg-2">
                {bi("모든 핵심 메시지는 화면 글자로 전달하고, 한국어·영어 자막(VTT)과 전체 대본을 영상 결과물과 함께 생성하도록 설계합니다.", "Every key message appears on screen, with Korean and English VTT captions and a complete transcript designed to ship with the video output.")}
              </p>
            </article>
            <article>
              <ShieldCheck size={22} className="text-accent" aria-hidden="true" />
              <h3 className="mt-2 text-base font-bold text-fg">{bi("자동 공개 없음", "No automatic publication")}</h3>
              <p className="mt-1.5 text-sm leading-7 text-fg-2">
                {bi("자동 작업은 읽기 전용 권한으로만 실행해 원본을 직접 바꾸지 못하게 막고, 렌더 결과는 검수용 임시 파일로만 저장합니다. 운영 사이트 반영은 사람이 확인한 파일만 별도 변경으로 제출합니다.", "Render jobs run with read-only permissions and store outputs only as review files. Publishing requires a separate reviewed change.")}
              </p>
            </article>
            <article>
              <Subtitles size={22} className="text-accent" aria-hidden="true" />
              <h3 className="mt-2 text-base font-bold text-fg">{bi("접근성 폴백", "Accessible fallback")}</h3>
              <p className="mt-1.5 text-sm leading-7 text-fg-2">
                {bi("영상이 없거나 모션 감소가 설정돼도 스토리 페이지와 웹 발표 모드에서 동일한 내용을 읽을 수 있습니다.", "When film is unavailable or reduced motion is preferred, the story page and web deck expose the same content.")}
              </p>
            </article>
          </div>
        </EngineeringFold>

        <EngineeringFold id="film-treatments" titleId="film-treatments-title" title={bi("영상 구성안", "Film treatments")} badge={filmCuts.length} icon={Play}>
          <p className="text-sm leading-7 text-fg-2">
            {bi("영상 구성안입니다. 실제 렌더 결과는 검수 후 배포하며, 아래 항목이 모두 완성된 영상이라는 뜻은 아닙니다.", "These are film plans. Rendered results ship only after review; the list does not mean every film is finished.")}
          </p>
          {filmCuts.map((cut) => (
            <EngineeringFold
              key={cut.id}
              as="article"
              nested
              id={`film-${cut.id}`}
              titleId={`film-${cut.id}-title`}
              level={3}
              title={bi(cut.promise.ko, cut.promise.en)}
              badge={cut.duration}
            >
              <p className="text-xs font-bold text-fg-3">{bi(cut.audience.ko, cut.audience.en)}</p>
              <dl className="mt-4 grid gap-3 lg:grid-cols-3">
                {([
                  [bi("구성", "Beats"), cut.beats],
                  [bi("증거", "Proof"), cut.proof],
                  [bi("피할 것", "Avoid"), cut.avoid],
                ] as const).map(([term, items]) => (
                  <div key={term}>
                    <dt className="text-xs font-bold text-accent">{term}</dt>
                    <dd className="mt-2">
                      <ul className="grid gap-1.5 text-xs leading-6 text-fg-2">
                        {items.map((item) => (
                          <li key={item.ko} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />{bi(item.ko, item.en)}</li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                ))}
              </dl>
            </EngineeringFold>
          ))}
        </EngineeringFold>

        <EngineeringFold titleId="video-next-title" title={bi("이어 보기", "Watch and read next")} icon={Presentation} bodyClassName="grid gap-4">
          <p className="text-sm leading-7 text-fg-2">
            {bi("발표 모드는 같은 콘텐츠를 사용하며 키보드, 전체 화면, 발표자 노트와 인쇄·PDF를 지원합니다.", "Presentation mode uses the same content with keyboard controls, fullscreen, speaker notes and print or PDF.")}
          </p>
          <ServiceStoryJourney current="film" />
        </EngineeringFold>
      </div>
    </EngineeringPageFrame>
  );
}
