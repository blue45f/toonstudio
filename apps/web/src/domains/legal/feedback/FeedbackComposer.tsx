import { ArrowUpRight, Globe2, Send } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import type { FeedbackEntry, FeedbackKind } from "@toonstudio/contracts/feedback";

import { useApp } from "@/shared/lib/store";
import {
  FEEDBACK_AREAS, FEEDBACK_AREA_LABELS, FEEDBACK_KINDS, FEEDBACK_KIND_LABELS, validateFeedbackInput,
} from "@toonstudio/contracts/feedback";
import { isFeedbackEntry } from "./feedback-response";
import { api, getApiErrorMessage } from "@/platform/api";
import { formatNumber } from "@/shared/lib/format";
import { legalStatusText } from "../legal-status-i18n";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("feedback-composer", ko, en);
const KIND_EN: Record<FeedbackKind, string> = {
  bug: "Bug report", idea: "Idea", request: "Feature request", question: "Question",
};
const AREA_EN: Record<string, string> = {
  studio: "Studio", drawing: "Brush & filters", "3d": "3D & characters",
  assets: "Templates & materials", ai: "AI creation", account: "Account & sign-in", other: "Other",
};

interface Props {
  kind: FeedbackKind;
  onKindChange: (kind: FeedbackKind) => void;
  userId: string | null;
  hydrated: boolean;
  apiReady: boolean;
  onCreated: (entry: FeedbackEntry) => void;
  onSearch: (query: string) => void;
  /** 보내지 않은 제목·본문이 생기거나 사라질 때만 부른다(글자마다 부르지 않는다). */
  onDraftChange?: (hasDraft: boolean) => void;
}
export function FeedbackComposer({ kind, onKindChange, userId, hydrated, apiReady, onCreated, onSearch, onDraftChange }: Props) {
  const id = useId();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [area, setArea] = useState("studio");
  const [tags, setTags] = useState("");
  const [steps, setSteps] = useState("");
  const [expected, setExpected] = useState("");
  const [actual, setActual] = useState("");
  const [publicConfirmed, setPublicConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const hasDraft = title.trim().length > 0 || text.trim().length > 0;
  useEffect(() => {
    onDraftChange?.(hasDraft);
    return () => onDraftChange?.(false);
  }, [hasDraft, onDraftChange]);
  const errorElement = useRef<HTMLParagraphElement | null>(null);
  const showError = (message: string) => {
    setError(message);
    window.requestAnimationFrame(() => errorElement.current?.focus());
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!userId || !apiReady || busy.current) return;
    const parsed = validateFeedbackInput({
      category: kind, title, text, tags: tags.split(/[,\n]/),
      metadata: { area, ...(kind === "bug" ? { steps, expected, actual } : {}) },
    });
    if (!parsed.value) { showError(parsed.error ?? bi("입력 내용을 확인해 주세요.", "Check what you entered.")); return; }
    if (!publicConfirmed) { showError(bi("제보 내용의 공개 여부를 확인해 주세요.", "Confirm that your report will be public.")); return; }
    busy.current = true;
    setSending(true);
    setError("");
    try {
      const entry = await api.post<unknown>("/feedback/posts", parsed.value, { timeout: 30_000, referrerPolicy: "no-referrer" });
      if (useApp.getState().userId !== userId) return;
      if (!isFeedbackEntry(entry) || entry.category !== parsed.value.category) {
        throw new Error(legalStatusText("legal.status.feedbackComposer.submitUnconfirmed", "등록 결과를 확인하지 못했어요. 입력 내용은 유지돼요. 중복 제보를 피하려면 내 제보 목록을 먼저 확인해 주세요."));
      }
      setTitle(""); setText(""); setTags(""); setSteps(""); setExpected(""); setActual(""); setPublicConfirmed(false);
      onCreated(entry);
    } catch (cause) {
      showError(await getApiErrorMessage(cause, bi("제보가 등록되지 않았어요. 입력 내용은 그대로 있어요.", "Your report wasn't posted. What you wrote is still here.")));
    } finally { busy.current = false; setSending(false); }
  };

  if (!hydrated) return <p className="fb-notice" role="status">{bi("로그인 상태를 확인하고 있어요.", "Checking your sign-in status.")}</p>;
  if (!userId) return (
    <div className="fb-guest">
      <Globe2 size={26} aria-hidden="true" />
      <h3>{bi("읽기는 누구나, 참여는 로그인 후에", "Anyone can read. Sign in to take part.")}</h3>
      <p>{bi("상단의 로그인 버튼으로 로그인하면 제보, 공감, 댓글에 참여할 수 있어요.", "Sign in with the button above to post reports, vote and comment.")}</p>
      <a href="/support" className="fb-button">{bi("로그인 없이 공개 문의", "Public inquiry without signing in")} <ArrowUpRight size={16} aria-hidden="true" /></a>
      <p className="fb-caption">{bi("기존 공개 문의 게시판으로 이동해요. 개인정보와 미공개 작품은 남기지 마세요.", "This opens the public inquiry board. Don't leave personal details or unpublished work.")}</p>
    </div>
  );
  return (
    <form className="fb-form" onSubmit={submit} aria-label={bi("공개 제보 작성", "Write a public report")} noValidate aria-busy={sending}>
      <p className="fb-notice"><Globe2 size={16} aria-hidden="true" /> {bi("제목과 내용, 재현 정보는 모두 공개돼요.", "Your title, details and reproduction steps are all public.")}</p>
      {!apiReady && <p className="fb-notice" role="status">{bi("목록 연결이 확인되면 등록할 수 있어요. 그동안 작성은 계속할 수 있어요.", "You can post once the list connection is confirmed. Keep writing meanwhile.")}</p>}
      <fieldset disabled={sending}>
        <div className="fb-form-pair">
          <div><label htmlFor={`${id}-kind`}>{bi("제보 유형", "Report type")}</label><select id={`${id}-kind`} value={kind} onChange={(event) => onKindChange(event.target.value as FeedbackKind)}>{FEEDBACK_KINDS.map((key) => <option key={key} value={key}>{bi(FEEDBACK_KIND_LABELS[key], KIND_EN[key])}</option>)}</select></div>
          <div><label htmlFor={`${id}-area`}>{bi("관련 기능", "Related feature")}</label><select id={`${id}-area`} value={area} onChange={(event) => setArea(event.target.value)}>{FEEDBACK_AREAS.map((key) => <option key={key} value={key}>{bi(FEEDBACK_AREA_LABELS[key], AREA_EN[key] ?? FEEDBACK_AREA_LABELS[key])}</option>)}</select></div>
        </div>
        <label htmlFor={`${id}-title`}>{bi("제목", "Title")} <span>{bi("필수", "Required")}</span></label>
        <input id={`${id}-title`} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} placeholder={kind === "bug" ? bi("예: 필터 적용 후 브러시가 멈춰요", "e.g. Brush stops after applying a filter") : bi("어떤 기능이 있으면 좋을까요?", "What feature would help?")} required minLength={2} />
        <button className="fb-text-button" type="button" disabled={title.trim().length < 2} onClick={() => onSearch(title.trim())}>{bi("제목으로 기존 제보 찾아보기", "Search existing reports by title")} <ArrowUpRight size={13} aria-hidden="true" /></button>
        <label htmlFor={`${id}-text`}>{kind === "bug" ? bi("어떤 문제가 있었나요?", "What went wrong?") : bi("의견과 요청 내용", "Your idea or request")} <span>{bi("필수", "Required")}</span></label>
        <textarea id={`${id}-text`} value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} minLength={5} rows={5} placeholder={kind === "bug" ? bi("문제가 생긴 상황과 작업에 미친 영향을 알려주세요.", "Tell us what happened and how it affected your work.") : bi("원하는 동작과 이 기능이 필요한 상황을 알려주세요.", "Tell us what you want and when you need it.")} required aria-describedby={`${id}-privacy ${id}-length`} />
        <p id={`${id}-length`} className="fb-counter">{formatNumber(text.length)} / 2,000</p>
        {kind === "bug" && <details className="fb-reproduction" open>
          <summary>{bi("재현 정보를 더하면 확인이 빨라져요", "Reproduction details help us check faster")}</summary>
          <label htmlFor={`${id}-steps`}>{bi("재현 순서", "Steps to reproduce")} <span>{bi("선택", "Optional")}</span></label><textarea id={`${id}-steps`} value={steps} onChange={(event) => setSteps(event.target.value)} maxLength={1200} rows={3} placeholder={bi("1. 스튜디오 열기\n2. 필터 적용\n3. 브러시 사용", "1. Open the studio\n2. Apply a filter\n3. Use the brush")} />
          <label htmlFor={`${id}-expected`}>{bi("기대했던 동작", "Expected behavior")} <span>{bi("선택", "Optional")}</span></label><textarea id={`${id}-expected`} value={expected} onChange={(event) => setExpected(event.target.value)} maxLength={1200} rows={2} />
          <label htmlFor={`${id}-actual`}>{bi("실제로 발생한 동작", "Actual behavior")} <span>{bi("선택", "Optional")}</span></label><textarea id={`${id}-actual`} value={actual} onChange={(event) => setActual(event.target.value)} maxLength={1200} rows={2} />
        </details>}
        <label htmlFor={`${id}-tags`}>{bi("태그", "Tags")} <span>{bi("선택 · 최대 5개", "Optional · up to 5")}</span></label><input id={`${id}-tags`} value={tags} onChange={(event) => setTags(event.target.value)} maxLength={104} placeholder={bi("브러시, 모바일 (쉼표로 구분)", "brush, mobile (comma separated)")} />
        <p id={`${id}-privacy`} className="fb-caption">{bi("비밀번호, 이메일, 연락처, 결제 정보, 미공개 작품은 입력하지 마세요. 브라우저 정보나 현재 URL은 자동으로 모으지 않아요.", "Don't enter passwords, email, contact or payment details, or unpublished work. We don't collect your browser info or current URL.")}</p>
        <div className="fb-consent"><input id={`${id}-public`} type="checkbox" checked={publicConfirmed} onChange={(event) => setPublicConfirmed(event.target.checked)} /><label htmlFor={`${id}-public`}>{bi("제보 내용이 공개된다는 것을 확인했어요.", "I understand this report will be public.")}</label></div>
      </fieldset>
      {error && <p className="fb-error" role="alert" tabIndex={-1} ref={errorElement}>{error}</p>}
      <button type="submit" disabled={sending || !apiReady} className="fb-button fb-primary fb-full"><Send size={16} aria-hidden="true" />{sending ? legalStatusText("legal.status.feedbackComposer.submitting", "등록 중…") : bi("공개 제보 등록", "Post public report")}</button>
      <p className="fb-caption">{bi("공감 수는 참고 자료예요. 반영 여부나 일정을 보장하지 않아요.", "Vote counts are a reference only. They don't guarantee implementation or timing.")}</p>
    </form>
  );
}
