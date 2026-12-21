import { TaskScreenNavigation } from "@/shared/components/task-screen-navigation";
import { useTaskScreen } from "@/shared/components/use-task-screen";
import { Download, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { PROMOTION_GENRES, PROMOTION_KINDS, PROMOTION_STAGES, validatePromotion } from "@toonstudio/contracts/promotion";
import type { PromotionPost } from "@toonstudio/contracts/promotion";
import { PromotionCard } from "./PromotionCard";
import { PromotionCoverDropzone } from "./PromotionCoverDropzone";
import { PromotionReadiness } from "./PromotionReadiness";
import { PromotionVideo } from "./PromotionVideo";
import {
  buildPromotionDraftChecklistCsv,
  downloadPromotionEditorCsv,
  parsePromotionKindPresetParam,
} from "./promotion-editor-csv";
import { preparePromotionCover } from "./promotion-media";
import { clearPromotionDraft, initialPromotionDraft, readPromotionDraft, savePromotionDraft } from "./promotion-draft";
import type { PromotionDraft as Draft } from "./promotion-draft";
import "./promotion-community.css";

import { promotionClient } from "@/platform/promotion-client";
import { getApiErrorMessage } from "@/platform/api";
import { isNotFoundError } from "@/platform/api-error";
import { NotFoundPage } from "@/shared/components/feedback/NotFoundPage";
import { LoadingState } from "@/shared/components/LoadingState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp, useHydrated } from "@/shared/lib/store";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { formatNumber } from "@/shared/lib/format";

const SCOPE = "domains.promotion.PromotionEditorPage";

const KIND_EN: Record<keyof typeof PROMOTION_KINDS, string> = {
  series: "Series · new work",
  trailer: "Promo video",
  process: "Work in progress",
  feedback: "Feedback request",
};
const STAGE_EN: Record<keyof typeof PROMOTION_STAGES, string> = {
  amateur: "Amateur",
  debut: "Debut · new work",
  serializing: "Serializing creator",
};
const GENRE_EN: Record<string, string> = {
  "판타지": "Fantasy",
  "로맨스": "Romance",
  "드라마": "Drama",
  "액션": "Action",
  "일상": "Slice of life",
  "코미디": "Comedy",
  "스릴러": "Thriller",
  "SF": "Sci-fi",
  "무협": "Martial arts",
  "기타": "Other",
};

export function PromotionEditorPage() {
  const bt = useBilingual(SCOPE);
  const { id } = useParams(), userId = useApp((state) => state.userId), hydrated = useHydrated();
  useDocumentTitle(id ? bt("작품 소개 수정 · ToonStudio", "Edit work introduction · ToonStudio") : bt("내 작품 소개하기 · ToonStudio", "Introduce my work · ToonStudio"));
  if (!hydrated || !userId) return <div className="pc-shell pc-narrow"><Link className="inline-flex min-h-11 items-center px-2" to="/community/promote">{bt("← 홍보 커뮤니티", "← Promotion community")}</Link><div className="pc-empty"><h1>{hydrated ? bt("로그인 후 작품을 소개해 주세요", "Sign in to introduce your work") : bt("로그인 상태 확인 중", "Checking sign-in status")}</h1><p>{bt("상단 로그인 버튼을 이용해 주세요. 작품 감상은 로그인 없이 이용할 수 있어요.", "Use the sign-in button above. Browsing works is available without sign-in.")}</p></div></div>;
  return <PromotionEditor key={`${userId}:${id ?? "new"}`} id={id} userId={userId} />;
}

function PromotionEditor({ id, userId }: { id?: string; userId: string }) {
  const bt = useBilingual(SCOPE);
  const [searchParams] = useSearchParams();
  const { activeScreen } = useTaskScreen({ ids: ["write", "preview"] as const, defaultScreen: "write" });
  const [recovery] = useState(() => id ? null : readPromotionDraft(userId));
  const [draft, setDraft] = useState<Draft>(() => {
    if (recovery?.status === "restored") return recovery.value.draft;
    const base = initialPromotionDraft();
    const kindPreset = !id ? parsePromotionKindPresetParam(searchParams.get("kindPreset")) : null;
    return kindPreset ? { ...base, kind: kindPreset } : base;
  });
  const [tags, setTags] = useState(() => recovery?.status === "restored" ? recovery.value.tags : "");
  const [draftStatus, setDraftStatus] = useState(() => bt("이 탭에 초안을 자동 임시 저장해요. 탭을 닫으면 없어질 수 있어요.", "Drafts auto-save in this tab. They may be lost if you close the tab."));
  const published = useRef(false);
  const [version, setVersion] = useState<number | null>(null), [loading, setLoading] = useState(!!id);
  const [error, setError] = useState(""), [sending, setSending] = useState(false), [coverBusy, setCoverBusy] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [origin, setOrigin] = useState<{ author: { id: string; name: string }; createdAt: string } | null>(null);
  const [previewNow] = useState(() => new Date().toISOString());
  const busy = useRef(false), live = useRef(true), imageGeneration = useRef(0);
  const navigate = useNavigate();

  const handleExportReadinessCsv = () => {
    const csv = buildPromotionDraftChecklistCsv(draft, tags);
    downloadPromotionEditorCsv("toonstudio-promotion-draft-check.csv", csv);
  };

  useEffect(() => {
    if (id) return;
    const save = () => {
      if (published.current || useApp.getState().userId !== userId) return;
      const result = savePromotionDraft(userId, { draft, tags });
      setDraftStatus(result === "unavailable" ? bt("이 브라우저에서는 임시 저장하지 못했어요. 화면을 닫기 전에 입력 내용을 복사해 주세요.", "Temporary saving isn't available in this browser. Copy your input before closing.") : result === "saved" ? bt("이 탭에 초안 저장됨 · 아직 공개되지 않았어요. 탭을 닫으면 없어질 수 있어요.", "Draft saved in this tab · not published yet. It may be lost if you close the tab.") : bt("이 탭에 초안을 자동 임시 저장해요. 탭을 닫으면 없어질 수 있어요.", "Drafts auto-save in this tab. They may be lost if you close the tab."));
    };
    const timer = window.setTimeout(save, 300);
    window.addEventListener("pagehide", save);
    return () => { window.clearTimeout(timer); window.removeEventListener("pagehide", save); };
  }, [draft, tags, id, userId, bt]);
  useEffect(() => { live.current = true; return () => { live.current = false; imageGeneration.current += 1; }; }, []);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    promotionClient.detail(id, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      if (!data.canManage) throw new Error(bt("작성자만 수정할 수 있어요.", "Only the author can edit."));
      const parsed = validatePromotion(data.post);
      if (!parsed.value) throw new Error(bt("기존 글을 확인하지 못했어요. 빈 양식으로 덮어쓰지 않아요.", "Couldn't verify the existing post. It won't be overwritten with an empty form."));
      setDraft({ ...parsed.value, rightsConfirmed: false }); setTags(parsed.value.tags.join(", ")); setVersion(data.post.version);
      setOrigin({ author: data.post.author, createdAt: data.post.createdAt });
    }).catch(async (cause: unknown) => {
      if (controller.signal.aborted) return;
      if (isNotFoundError(cause)) {
        setNotFound(true);
        return;
      }
      setError(await getApiErrorMessage(cause, bt("게시물을 불러오지 못했어요.", "Couldn't load the post.")));
    })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, bt]);
  const field = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((previous) => ({ ...previous, [key]: value }));
  const upload = async (file: File | undefined) => {
    if (!file) return;
    const generation = ++imageGeneration.current; setCoverBusy(true); setError("");
    try { const cover = await preparePromotionCover(file); if (live.current && generation === imageGeneration.current) field("cover", cover); }
    catch (cause) { if (live.current && generation === imageGeneration.current) setError(cause instanceof Error ? cause.message : bt("표지를 변환하지 못했어요.", "Couldn't convert the cover.")); }
    finally { if (live.current && generation === imageGeneration.current) setCoverBusy(false); }
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy.current || coverBusy || useApp.getState().userId !== userId) return;
    const parsed = validatePromotion({ ...draft, tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean) });
    if (!parsed.value) { setError(parsed.error); return; }
    if (id && version === null) { setError(bt("기존 게시물을 먼저 불러와 주세요.", "Load the existing post first.")); return; }
    busy.current = true; setSending(true); setError("");
    try {
      let targetId = id;
      if (id && version !== null) await promotionClient.update(id, parsed.value, version);
      else targetId = (await promotionClient.create(parsed.value)).id;
      if (live.current && useApp.getState().userId === userId && targetId) {
        published.current = true;
        if (!id) clearPromotionDraft(userId);
        navigate(`/community/promote/${encodeURIComponent(targetId)}`);
      }
    } catch (cause) { const message = await getApiErrorMessage(cause, bt("등록하지 못했어요. 입력 내용은 유지돼요.", "Couldn't publish. Your input is kept.")); if (live.current) setError(message); }
    finally { busy.current = false; if (live.current) setSending(false); }
  };

  const previewPost: PromotionPost = {
    kind: draft.kind, stage: draft.stage, genre: draft.genre,
    title: draft.title, seriesTitle: draft.seriesTitle, description: draft.description,
    readingUrl: draft.readingUrl, videoUrl: draft.videoUrl, cover: draft.cover,
    tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
    contentWarning: draft.contentWarning, rightsConfirmed: true,
    id: id ?? "preview",
    author: origin?.author ?? { id: userId, name: bt("작성자 본인", "You (the author)") },
    createdAt: origin?.createdAt ?? previewNow,
    updatedAt: origin?.createdAt ?? previewNow,
    version: version ?? 1,
    hidden: false, archived: false, saved: false,
  };
  const hasPreviewContent = [draft.seriesTitle, draft.title, draft.description, draft.cover].some((value) => value.trim().length > 0);
  if (notFound) return <NotFoundPage />;
  return (
    <div className="pc-shell">
      <div className="pc-editor-top">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link className="inline-flex min-h-11 items-center" to={id ? `/community/promote/${encodeURIComponent(id)}` : "/community/promote"}>← {id ? bt("게시물로 돌아가기", "Back to post") : bt("홍보 커뮤니티", "Promotion community")}</Link>
        <button
          type="button"
          onClick={handleExportReadinessCsv}
          className="pc-button inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold"
        >
          <Download size={15} aria-hidden="true" />
          {bt("홍보 작성 점검표 CSV", "Export readiness CSV")}
        </button>
      </div>
      <header className="pc-editor-heading">
        <p className="pc-eyebrow">{bt("내 이야기 시작하기", "YOUR STORY STARTS HERE")}</p>
        <h1>{id ? bt("작품 소개 수정", "Edit work introduction") : bt("내 작품 소개하기", "Introduce my work")}</h1>
        <p>{bt("첫 독자에게 작품의 매력과 만나러 갈 곳을 알려주세요.", "Tell your first readers what makes your work special and where to find it.")}</p>
      </header>
      <TaskScreenNavigation label={bt("홍보 작성 화면", "Promotion authoring screen")} items={[{ id: "write", label: bt("작품 소개 작성", "Write introduction") }, { id: "preview", label: bt("게시 전 미리보기", "Preview before publishing") }]} activeScreen={activeScreen} defaultScreen="write" />
      <SurfaceTelemetryAudioHud
        testId="promotion-editor-telemetry-hud"
        audioButtonTestId="promotion-editor-audio-btn"
        locale={bt("ko", "en") === "en" ? "en" : "ko"}
        className="mt-3"
        title={bt("홍보 초안 입력 현황", "Promotion draft readiness")}
        summaryBadge={bt(`${[draft.seriesTitle.trim().length >= 2, draft.title.trim().length >= 3, draft.description.trim().length >= 20, Boolean(draft.cover)].filter(Boolean).length}/4 준비`, `${[draft.seriesTitle.trim().length >= 2, draft.title.trim().length >= 3, draft.description.trim().length >= 20, Boolean(draft.cover)].filter(Boolean).length}/4 ready`)}
        segments={[
          { id: "fields", label: bt("핵심 입력", "Core fields"), value: [draft.seriesTitle.trim().length >= 2, draft.title.trim().length >= 3, draft.description.trim().length >= 20, Boolean(draft.cover)].filter(Boolean).length, tone: "good" },
          { id: "tags", label: bt("등록 태그", "Tags"), value: tags.split(",").map((t) => t.trim()).filter(Boolean).length, tone: "accent" },
          { id: "rights", label: bt("권리 확인", "Rights check"), value: draft.rightsConfirmed ? 1 : 0, tone: "cool" },
        ]}
      />
      {!id && (
        <aside className="pc-notice" aria-label={bt("홍보 초안 저장 안내", "Draft saving notice")}>
          {recovery?.status === "restored" && <p>{bt("이 탭에 임시 저장한 초안을 불러왔어요. 게시 권한은 공개 전에 다시 확인해 주세요.", "Restored your auto-saved draft from this tab. Re-check publishing rights before posting.")}</p>}
          <p role="status">{draftStatus}</p>
        </aside>
      )}
      {error && <p className="pc-error" role="alert">{error}</p>}
      </div>
      {loading && <LoadingState variant="skeleton" label={bt("기존 내용을 불러오고 있어요.", "Loading the existing content…")} />}
      {!loading && (!id || version !== null) && (
        <div className="pc-editor-task-layout">
        <form hidden={activeScreen !== "write"} className="pc-form" onSubmit={(event) => void submit(event)}>
          <fieldset disabled={sending}>
            <legend className="sr-only">{bt("작품 소개 작성", "Write a work introduction")}</legend>
            <section aria-labelledby="pc-form-basics-title">
              <h2 id="pc-form-basics-title" className="pc-form-section-title">{bt("작품 정보", "About the work")}</h2>
              <div className="pc-form-row">
                <label>{bt("소개 유형", "Introduction type")}
                  <select className="min-h-11" value={draft.kind} onChange={(event) => field("kind", event.target.value as Draft["kind"])}>
                    {Object.entries(PROMOTION_KINDS).map(([value, label]) => <option key={value} value={value}>{bt(label, KIND_EN[value as keyof typeof PROMOTION_KINDS] ?? label)}</option>)}
                  </select>
                </label>
                <label>{bt("활동 단계", "Creator stage")}
                  <select className="min-h-11" value={draft.stage} onChange={(event) => field("stage", event.target.value as Draft["stage"])}>
                    {Object.entries(PROMOTION_STAGES).map(([value, label]) => <option key={value} value={value}>{bt(label, STAGE_EN[value as keyof typeof PROMOTION_STAGES] ?? label)}</option>)}
                  </select>
                </label>
                <label>{bt("장르", "Genre")}
                  <select className="min-h-11" value={draft.genre} onChange={(event) => field("genre", event.target.value as Draft["genre"])}>
                    {PROMOTION_GENRES.map((genre) => <option key={genre}>{bt(genre, GENRE_EN[genre] ?? genre)}</option>)}
                  </select>
                </label>
              </div>
              <label>{bt("작품명", "Work title")}
                <input className="min-h-11" required minLength={2} maxLength={100} value={draft.seriesTitle} onChange={(event) => field("seriesTitle", event.target.value)} placeholder={bt("내가 만들고 있는 웹툰의 이름", "The name of the webtoon you're making")} />
              </label>
              <label>{bt("소개 제목", "Introduction headline")}
                <input className="min-h-11" required minLength={3} maxLength={100} value={draft.title} onChange={(event) => field("title", event.target.value)} placeholder={bt("독자에게 전하고 싶은 한 문장", "One line for your readers")} />
              </label>
              <label>{bt("작품·작업 소개", "About the work & process")}
                <textarea required minLength={20} maxLength={4000} rows={9} value={draft.description} onChange={(event) => field("description", event.target.value)} placeholder={bt("줄거리, 작품의 매력, 연재 일정, 함께 이야기하고 싶은 부분을 적어 주세요. 피드백 요청은 궁금한 점을 구체적으로 적어 주세요.", "Story, highlights, schedule, and what you'd like to talk about. For feedback requests, be specific about your questions.")} />
              </label>
              <p className="pc-caption">{formatNumber(draft.description.length)} / 4,000{bt("자 · 연락처·비공개 원고·스포일러 공개에 주의해 주세요.", " characters · avoid contact info, unpublished manuscripts, and spoilers.")}</p>
              <label>{bt("작품 보러 가기 주소", "Where to read")}
                <input className="min-h-11" type="url" maxLength={1000} value={draft.readingUrl} onChange={(event) => field("readingUrl", event.target.value)} placeholder={bt("공개 연재 작품 주소 (https://...)", "Public reading URL (https://...)")} />
              </label>
              <label>{bt("홍보 영상 주소", "Promo video URL")}
                <input className="min-h-11" type="url" required={draft.kind === "trailer"} maxLength={1000} value={draft.videoUrl} onChange={(event) => field("videoUrl", event.target.value)} placeholder={bt("YouTube·Shorts 또는 공개 Vimeo 영상 링크", "YouTube · Shorts or public Vimeo link")} />
              </label>
              <p className="pc-notice [word-break:keep-all]">{bt("영상은 URL 링크로만 연결되며 YouTube·Vimeo의 외부 재생 허용 여부를 확인해 주세요.", "Videos connect by URL only; check public embed permissions on YouTube or Vimeo.")}</p>
              <PromotionVideo url={draft.videoUrl} title={draft.seriesTitle || bt("미리보기", "Preview")} />
            </section>
            <section aria-labelledby="pc-form-cover-title">
              <h2 id="pc-form-cover-title" className="pc-form-section-title">{bt("표지와 공개 확인", "Cover & publishing checks")}</h2>
              <PromotionCoverDropzone cover={draft.cover} busy={coverBusy} disabled={sending}
                onSelect={(file) => { void upload(file); }}
                onRemove={() => { imageGeneration.current += 1; field("cover", ""); }} />
              <label>{bt("태그", "Tags")}
                <input className="min-h-11" maxLength={200} value={tags} onChange={(event) => setTags(event.target.value)} placeholder={bt("성장물, 학원물, 첫연재 (쉼표로 구분, 최대 8개)", "Growth, school life, debut (comma-separated, up to 8)")} />
              </label>
              <label>{bt("콘텐츠 안내", "Content notes")}
                <input className="min-h-11" maxLength={150} value={draft.contentWarning} onChange={(event) => field("contentWarning", event.target.value)} placeholder={bt("예: 일부 전투 장면, 초반 줄거리 스포일러", "E.g. some fight scenes, early-story spoilers")} />
              </label>
              <div className="pc-notice">
                <strong>{bt("공개 전에 확인해 주세요", "Before you publish")}</strong>
                <p>{bt("권리를 보유한 작품만 게시 가능하며 24시간 5건·계정당 최대 100건까지 등록돼요.", "Publish only works you hold rights to (up to 5 per 24h, 100 per account).")}</p>
              </div>
              <label className="pc-check min-h-11">
                <input type="checkbox" checked={draft.rightsConfirmed} onChange={(event) => field("rightsConfirmed", event.target.checked)} required />
                <span>{bt("작품·표지·영상·사용 음원의 게시 권한이 있으며, 공개 가능한 콘텐츠임을 확인했어요.", "I confirm I hold publishing rights for the work, cover, video, and audio, and that the content is safe to publish.")}</span>
              </label>
              <PromotionReadiness draft={draft} tags={tags} />
              <button className="pc-button pc-primary min-h-11" type="submit" disabled={sending || coverBusy}>
                <Save size={17} aria-hidden="true" />
                {sending ? bt("저장 중…", "Saving…") : id ? bt("변경 사항 저장", "Save changes") : bt("작품 소개 공개하기", "Publish introduction")}
              </button>
            </section>
          </fieldset>
        </form>
        <aside hidden={activeScreen !== "preview"} className="pc-preview pc-preview-task" aria-labelledby="pc-preview-title">
          <h2 id="pc-preview-title" className="[word-break:keep-all]">{bt("홍보 보드 미리보기", "Promotion board preview")}</h2>
          <p className="pc-caption [word-break:keep-all]">{bt("입력하는 내용이 홍보 보드에 게시될 카드에 바로 반영돼요. 눌러도 이동하지 않는 미리보기 전용 표시예요.", "Your input appears right away on the card as it will be posted on the promotion board. This preview does not navigate when clicked.")}</p>
          <div className="mb-3 rounded-xl border border-line bg-card p-2.5">
            <p className="mb-1.5 text-[11px] font-semibold text-fg-2 [word-break:keep-all]">
              {bt("카드 상단 미니 배지 구성", "Card top mini badge preview")}
            </p>
            <svg viewBox="0 0 280 40" className="h-auto w-full text-fg-2" aria-hidden="true">
              <g className="text-accent">
                <rect x="2" y="4" width="84" height="32" rx="16" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="1.2" />
                <circle cx="18" cy="20" r="4" fill="currentColor" />
                <rect x="28" y="16" width="46" height="8" rx="4" fill="currentColor" fillOpacity="0.7" />
              </g>
              <g className={draft.videoUrl.trim() ? "text-accent" : "text-fg-2"}>
                <rect x="94" y="4" width="78" height="32" rx="16" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.2" />
                <polygon points="108,14 108,26 119,20" fill="currentColor" />
                <rect x="125" y="16" width="36" height="8" rx="4" fill="currentColor" fillOpacity={draft.videoUrl.trim() ? 0.75 : 0.35} />
              </g>
              <g className={draft.cover ? "text-accent" : "text-fg-2"}>
                <rect x="180" y="4" width="96" height="32" rx="16" fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.2" />
                <circle cx="196" cy="20" r="4.5" fill="currentColor" fillOpacity={draft.cover ? 0.85 : 0.35} />
                <rect x="207" y="16" width="56" height="8" rx="4" fill="currentColor" fillOpacity={draft.cover ? 0.65 : 0.3} />
              </g>
            </svg>
          </div>
          {hasPreviewContent ? (
            <PromotionCard post={previewPost} interactive={false} />
          ) : (
            <div className="pc-preview-empty">
              <p>{bt("아직 입력된 내용이 없어요.", "Nothing entered yet.")}</p>
              <ul>
                <li>{bt("작품명·장르 → 표지가 없을 때 보이는 타이포그래피 커버", "Work title & genre → the typographic cover shown when there is no cover image")}</li>
                <li>{bt("표지 이미지 → 카드 커버", "Cover image → the card cover")}</li>
                <li>{bt("소개 제목·소개글 → 카드 제목과 본문", "Headline & introduction → the card title and body")}</li>
                <li>{bt("소개 유형·활동 단계 → 카드 상단 칩", "Introduction type & creator stage → the chips at the top of the card")}</li>
                <li>{bt("홍보 영상 주소 → 카드의 영상 배지", "Promo video URL → the video badge on the card")}</li>
              </ul>
            </div>
          )}
        </aside>
        </div>
      )}
    </div>
  );
}
