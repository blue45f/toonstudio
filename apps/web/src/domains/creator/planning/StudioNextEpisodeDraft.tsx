import { useEffect, useMemo, useRef, useState } from "react";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { readPlannedScript } from "./studio-episode-continuation";
import { buildStudioStoryAdaptationPlan } from "./story-adaptation";
import {
  draftStoryContinuation, readLastStoryScene, requestStoryContinuation, storyEnding, suggestStoryDirection,
  type StoryContinuationSource, type StoryDirection, type StoryDraft,
} from "./story-continuation";

const field = "mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-panel px-3 py-2 text-sm font-normal text-fg focus-visible:outline-2 focus-visible:outline-accent";
const action = { className: "min-h-11 h-auto whitespace-normal py-2" };

// 경고가 새로 나타날 때만 보이도록 한다. 초안을 고치는 중에는 스크롤을 옮기지 않는다.
function revealDraftError(element: HTMLParagraphElement | null) {
  element?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

type DraftPreview = { readonly draft: StoryDraft; readonly input: string } & (
  | { readonly kind: "device"; readonly alternatives: Partial<Record<StoryDirection, StoryDraft>> }
  | { readonly kind: "ai" | "plan" }
);

interface Props {
  readonly source: StoryContinuationSource;
  readonly projectId?: string;
  readonly onCreate: (draft: StoryDraft) => boolean;
  readonly onCancel: () => void;
  readonly synopsis?: {
    readonly format: (draft: StoryDraft) => StoryDraft;
    readonly saveCurrent: boolean;
    readonly canAppend: boolean;
  };
}

export function StudioNextEpisodeDraft({ projectId, source, onCreate, onCancel, synopsis }: Props) {
  const t = useBilingual("StudioNextEpisodeDraft");
  const ko = useI18n(state => state.lang).startsWith("ko");
  const plan = useMemo(() => projectId ? readPlannedScript(projectId, source.number, ko) : null, [projectId, source.number, ko]);
  const [direction, setDirection] = useState<StoryDirection>(() => suggestStoryDirection(source));
  const [idea, setIdea] = useState("");
  const [lead, setLead] = useState("");
  const [preview, setPreview] = useState<DraftPreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const ending = storyEnding(source);
  const lastSpeaker = useMemo(() => readLastStoryScene(source.body).speaker, [source.body]);
  const input = { source, idea, lead, direction, ko };
  const fingerprint = JSON.stringify(input);
  const stale = preview && preview.input !== fingerprint;
  const analysis = preview && buildStudioStoryAdaptationPlan(preview.draft.body);
  const ready = Boolean(ending || idea.trim());

  useEffect(() => {
    setBusy(false);
    return () => { request.current?.abort(); request.current = null; };
  }, [fingerprint]);

  const format = (draft: StoryDraft) => synopsis ? synopsis.format(draft) : draft;
  const selectDirection = (next: StoryDirection) => {
    if (busy || stale || direction === next) return;
    if (preview) {
      if (preview.kind !== "device") return;
      const selection = { ...input, direction: next };
      const saved = preview.alternatives[next];
      const draft = saved ?? draftStoryContinuation(selection);
      if (!draft) return;
      setPreview({
        kind: "device", input: JSON.stringify(selection), draft: saved ?? format(draft),
        alternatives: { ...preview.alternatives, [direction]: preview.draft },
      });
    }
    setError("");
    setDirection(next);
  };

  const generate = async (ai: boolean) => {
    if (!ready || request.current) return;
    setError("");
    const controller = new AbortController();
    request.current = controller;
    setBusy(ai);
    try {
      const result = ai ? await requestStoryContinuation(input, controller.signal) : { ok: true as const, draft: draftStoryContinuation(input) };
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setError(result.code === "login_required"
          ? t("AI로 이어 쓰려면 로그인해 주세요. ‘초안 미리보기’는 로그인 없이도 쓸 수 있어요.", "Sign in for AI, or preview a draft on this device without signing in.")
          : t("지금은 AI로 이어 쓸 수 없어요. 기기에서 초안을 만들거나 잠시 후 다시 시도해 주세요.", "AI is unavailable. Draft on this device or retry later."));
        return;
      }
      const { draft } = result;
      if (draft) setPreview(ai
        ? { draft: format(draft), input: fingerprint, kind: "ai" }
        : { draft: format(draft), input: fingerprint, kind: "device", alternatives: {} });
      else setError(t("장면을 구분한 대본을 받지 못했어요. 다시 요청하거나 기기에서 만들어 보세요.", "No usable scenes came back. Retry or create a draft on this device."));
    } catch {
      if (!controller.signal.aborted) setError(t("초안을 만들지 못했어요. 입력한 내용을 확인하고 다시 시도해 주세요.", "Could not draft the episode. Check your input and try again."));
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  };

  const directions = (
    <div role="group" aria-label={t("전개 방향", "Story direction")} className="flex flex-wrap gap-2">
      {([
        ["clue", t("단서 추적", "Follow a clue")],
        ["relationship", t("마음의 변화", "A change of heart")],
        ["reversal", t("반전", "Twist")],
      ] as const).map(([id, label]) =>
        <button key={id} type="button" disabled={Boolean(stale)} aria-pressed={id === direction}
          className={buttonClass({ variant: "outline", className: "min-h-11 px-3 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-bold" })}
          onClick={() => selectDirection(id)}>{label}</button>)}
    </div>
  );

  return (
    <section aria-label={t("다음 화 초안", "Next episode draft")} className="mt-2 min-w-0 space-y-2 rounded-xl border border-line-strong bg-card p-3 text-sm text-fg [overflow-wrap:anywhere] [word-break:keep-all] sm:space-y-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{source.title} → {t(`${source.number}화 초안`, `Episode ${source.number} draft`)}</h3>
        <button type="button" className={buttonClass({ ...action, variant: "quiet" })} onClick={onCancel}>{t("취소", "Cancel")}</button>
      </div>
      {!preview ? <>
        {plan && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
          <p className="min-w-0 grow text-fg-2">{t(`‘이야기 짜기’에 저장된 기획 · ${plan.title}`, `From episode planning · ${plan.title}`)}</p>
          <button type="button" className={buttonClass({ ...action, variant: "outline" })} disabled={busy}
            onClick={() => { setError(""); setPreview({ draft: plan, input: fingerprint, kind: "plan" }); }}>
            {t("이 기획으로 대본 만들기", "Use planned synopsis")}
          </button>
        </div>}
        {ending && <blockquote className="border-s-2 border-accent ps-3 text-fg-2">
          <span className="block text-xs font-semibold">{t("이어 쓸 대목", "Pick up from")}</span>
          <p className="mt-1">{ending}</p>
        </blockquote>}
        <fieldset className="min-w-0 space-y-3" disabled={busy}>
          <label className="block font-semibold">
            {t("이번 화 중심인물", "Lead character")} <span className="text-xs font-normal text-fg-2">{t("(선택)", "(optional)")}</span>
            <input className={`${field} min-h-11`} maxLength={80} value={lead}
              placeholder={lastSpeaker ? t(`비워 두면 ${lastSpeaker}`, `Defaults to ${lastSpeaker}`) : t("예) 소연", "e.g. Soyeon")}
              onChange={event => { setLead(event.target.value); setError(""); }} />
          </label>
          <label className="block font-semibold">
            {t("다음 화에 담을 일", "What happens next")} {ending && <span className="text-xs font-normal text-fg-2">{t("(선택)", "(optional)")}</span>}
            <textarea className={`${field} min-h-24 max-h-56 [field-sizing:content]`} rows={3} maxLength={1200} value={idea}
              placeholder={t("예) 해나가 무전기에서 아버지의 목소리를 듣는다. 한 줄에 사건 하나씩 적어 보세요.", "One event per line, e.g. Hana hears her father’s voice on the radio.")}
              onChange={event => { setIdea(event.target.value); setError(""); }} />
          </label>
          {directions}
        </fieldset>
        {!ready && <p className="text-fg-2">{t("이어 쓸 내용이 없어요. 다음 화에 담을 사건을 하나 적어 주세요.", "Add an event to start the next episode.")}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={buttonClass(action)} disabled={busy || !ready} onClick={() => { void generate(false); }}>
            {t("초안 미리보기", "Preview draft")}
          </button>
          {busy ? <button type="button" className={buttonClass({ ...action, variant: "outline" })}
            onClick={() => { request.current?.abort(); request.current = null; setBusy(false); }}>{t("AI 요청 중단", "Stop AI request")}</button> :
            <button type="button" className={buttonClass({ ...action, variant: "outline" })} disabled={!ready} onClick={() => { void generate(true); }}>
              {t("AI로 이어 쓰기", "Continue with AI")}
            </button>}
        </div>
        {busy ? <p role="status">{t("다음 화 대본을 작성하고 있어요.", "Writing the next episode…")}</p> :
          <p className="text-xs leading-relaxed text-fg-2">{t("미리보기는 이 기기에서 3장면으로 만들어요. AI로 이어 쓰면 회차 제목과 끝부분, 도입부, 작품 소개와 줄거리, 입력한 중심인물과 사건을 AI 서비스로 보내요. 통합 AI 설정에서 유료 키를 허용했다면 비용이 들 수 있어요.", "Preview builds three scenes on this device. Continue with AI sends the title, ending, opening notes, logline, synopsis, lead character and your instructions to your AI service. Charges may apply if you enabled a paid key.")}</p>}
      </> : <>
        {preview.kind === "device" && <div className="space-y-2">
          {directions}
          <p className="text-xs leading-relaxed text-fg-2">
            {t("방향별로 고친 내용은 창을 닫기 전까지 남아요.", "Edit each direction separately. Unsaved drafts are lost when you close this panel.")}
          </p>
        </div>}
        <p role="status" className="text-fg-2">
          {preview.kind === "plan" ? t("회차 기획에서 가져온 대본", "Script from the episode plan") : preview.kind === "ai" ? t("AI가 쓴 초안", "AI draft") : t("이 기기에서 만든 초안", "On-device draft")}
          {analysis && t(` · ${analysis.scenes.length}장면 · 예상 ${analysis.estimatedPanels}컷`, ` · ${analysis.scenes.length} scenes · about ${analysis.estimatedPanels} panels`)}
        </p>
        <label className="block font-semibold">{t("새 회차 제목", "New episode title")}
          <input className={`${field} min-h-11`} maxLength={240} value={preview.draft.title}
            onChange={event => setPreview({ ...preview, draft: { ...preview.draft, title: event.target.value } })} />
        </label>
        <label className="block font-semibold">{synopsis ? t("초안 줄거리", "Draft synopsis") : t("초안 대본", "Draft script")}
          <textarea className={`${field} font-serif leading-6 [field-sizing:content] min-h-48 max-h-[56svh] sm:leading-7`} rows={12} maxLength={120_000} value={preview.draft.body}
            onChange={event => setPreview({ ...preview, draft: { ...preview.draft, body: event.target.value } })} />
        </label>
        <p className="text-xs text-fg-2">{synopsis
          ? synopsis.saveCurrent
            ? t("수정한 현재 화의 줄거리를 함께 저장하고 시즌 끝에 새 회차를 추가해요.", "Save your edits to this episode and add the new one at the end of the season.")
            : t("시즌 끝에 새 줄거리를 추가해요. 첫 줄은 도입으로, 마지막 줄은 마무리 훅으로 넣어요.", "Add a synopsis at the end of the season. The first and last lines become the opening and closing hook.")
          : t("새 회차는 목록 끝에 추가해요. 기존 대본과 컷 계획은 그대로 둬요.", "Adds a new episode at the end. Your existing scripts and panel plan stay as they are.")}</p>
        {stale && <p role="alert">{t("기준 대본이 바뀌었어요. 필요한 내용을 복사한 뒤 초안을 다시 만들어 주세요.", "The source changed. Copy your edits and rebuild the draft.")}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass(action)}
            disabled={synopsis?.canAppend === false || Boolean(stale) || !preview.draft.title.trim() || !preview.draft.body.trim()}
            onClick={() => {
              if (projectId && preview.draft.episodeId && JSON.stringify(plan) !== JSON.stringify(readPlannedScript(projectId, source.number, ko))) {
                setError(t("회차 기획이 바뀌었어요. 고친 대본을 복사한 뒤 초안 도구를 다시 열어 주세요.", "The episode plan changed. Copy your script and reopen the draft tool."));
                return;
              }
              if (!onCreate(preview.draft)) setError(t("새 회차를 저장하지 못했어요. 다른 탭의 변경이나 저장 공간을 확인해 주세요. 이 초안은 그대로 있어요.", "Could not add the episode. Check other tabs and device storage. Your draft is still here."));
            }}>{synopsis?.saveCurrent ? t("현재 화 저장하고 새 회차 추가", "Save this episode and add the next") : t("새 회차로 추가", "Add as new episode")}</button>
          <button type="button" className={buttonClass({ ...action, variant: "quiet" })} onClick={() => { setPreview(null); setError(""); }}>
            {preview.kind === "device" && Object.keys(preview.alternatives).length
              ? t("초안 모두 버리고 다시 설정", "Discard all drafts and start over")
              : t("초안 버리고 다시 설정", "Discard draft and start over")}
          </button>
        </div>
      </>}
      {error && <p key={error} ref={revealDraftError} role="alert" className="scroll-mt-20 scroll-mb-40 text-bad">{error}</p>}
    </section>
  );
}
