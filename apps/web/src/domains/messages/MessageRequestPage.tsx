import {
  AlertTriangle,
  ArrowLeft,
  LoaderCircle,
  MailPlus,
  Send,
  ShieldCheck,
  Compass,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { getApiErrorMessage } from "@/platform/api";
import {
  messagingClient,
  type MessagingContextType,
  type MessagingRequestCategory,
} from "@/platform/messaging-client";
import { resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { Container } from "@/shared/components/section";
import { LoadingState } from "@/shared/components/LoadingState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./message-status-i18n";
import { readMarketMessageRequestDraft } from "./public/message-request-draft";

const CATEGORY_OPTIONS: ReadonlyArray<{
  value: MessagingRequestCategory;
  label: string;
  description: string;
}> = [
  { value: "feedback", label: "작품 피드백", description: "공개 댓글보다 자세하거나 비공개인 감상을 전해요." },
  { value: "collaboration", label: "협업 제안", description: "공동 창작, 편집, 제작 참여를 제안해요." },
  { value: "business", label: "비즈니스 문의", description: "연재, 외주, 라이선스 등 업무 목적의 문의예요." },
  { value: "general", label: "일반 문의", description: "위 항목에 해당하지 않는 개인 문의예요." },
];

const EXTERNAL_URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;

function isRequestCategory(value: string | null): value is MessagingRequestCategory {
  return value === "feedback" || value === "collaboration" || value === "business" || value === "general";
}

function contextType(value: string | null): MessagingContextType {
  return value === "work" || value === "project" || value === "general" ? value : "profile";
}

function buildStarterTemplates(
  category: MessagingRequestCategory,
  recipientName: string,
  contextLabel?: string,
): readonly { readonly label: string; readonly body: string }[] {
  const workPhrase = contextLabel ? `「${contextLabel}」` : "공개하신 작품";
  switch (category) {
    case "feedback":
      return [
        {
          label: "감상·연출 피드백",
          body: `안녕하세요 ${recipientName} 님, ${workPhrase} 연출과 감정선이 인상 깊어 인사드립니다. 특히 좋았던 장면 감상을 조심스럽게 전해드리고 싶어요.`,
        },
        {
          label: "상세 후기 전달",
          body: `안녕하세요 ${recipientName} 님, ${workPhrase} 정주행 후 공개 댓글에 남기기엔 스포일러가 될 수 있는 감상을 메시지로 드립니다.`,
        },
      ];
    case "collaboration":
      return [
        {
          label: "공동 작업 제안",
          body: `안녕하세요 ${recipientName} 님, ${workPhrase} 스타일을 인상 깊게 보았습니다. 단편 공동 제작(스토리·작화 분업) 가능 여부를 여쭙고 싶어요.`,
        },
        {
          label: "어시·배경 참여 문의",
          body: `안녕하세요 ${recipientName} 님, 현재 준비 중이신 작업에 선화·배경 어시스턴트 협업이 필요하신지 여쭙고자 연락드렸습니다.`,
        },
      ];
    case "business":
      return [
        {
          label: "연재·계약 문의",
          body: `안녕하세요 ${recipientName} 님, ${workPhrase} 관련 정식 연재 및 판권 검토 건으로 담당자 확인 요청드립니다. 수락해 주시면 세부 조건을 안내드리겠습니다.`,
        },
        {
          label: "외주·커미션 의뢰",
          body: `안녕하세요 ${recipientName} 님, 상업 일러스트·웹툰 제작 외주 일정과 단가 문의드리고자 연락드렸습니다.`,
        },
      ];
    case "general":
      return [
        {
          label: "가벼운 인사·문의",
          body: `안녕하세요 ${recipientName} 님, 프로필을 보고 반가운 마음에 인사드립니다. 편하실 때 확인 부탁드려요.`,
        },
        {
          label: "행사·인터뷰 문의",
          body: `안녕하세요 ${recipientName} 님, 창작자 커뮤니티 인터뷰 및 행사 초청 관련하여 간단히 여쭙고 싶은 내용이 있어 요청드립니다.`,
        },
      ];
  }
}

function MessageRequestForm() {
  useDocumentTitle("새 메시지 요청 · ToonStudio");
  const t = useT();
  const lang = useI18n((state) => state.lang) === "en" ? "en" : "ko";
  const bt = useBilingual("domains.messages.MessageRequestPage");
  const session = useSession();
  const senderId = session.status === "authenticated" ? session.data.user.id ?? null : null;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const recipientId = searchParams.get("to")?.trim() ?? "";
  const recipientName = searchParams.get("name")?.trim() || "회원";
  const linkedContextType = contextType(searchParams.get("contextType"));
  const linkedContextId = searchParams.get("contextId")?.trim() || undefined;
  const linkedContextLabel = searchParams.get("contextLabel")?.trim() || undefined;
  const marketDraft = readMarketMessageRequestDraft(searchParams);

  const defaultCategory: MessagingRequestCategory =
    linkedContextType === "work"
      ? "feedback"
      : linkedContextType === "project"
        ? "collaboration"
        : "general";
  const categoryParam = searchParams.get("category");
  const [category, setCategory] = useState<MessagingRequestCategory>(() =>
    isRequestCategory(categoryParam) ? categoryParam : defaultCategory,
  );
  const [text, setText] = useState(() => marketDraft ? bt(
    `안녕하세요. 아래 마켓 소재의 이용 조건과 호환성에 대해 문의드립니다.\n${marketDraft.href}\n\n문의 내용: `,
    `Hello, I have a question about the terms and compatibility of this marketplace material.\n${marketDraft.href}\n\nMy question: `,
  ) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionCheckTimedOut, setSessionCheckTimedOut] = useState(false);
  const pendingSubmit = useRef<symbol | null>(null);

  // 이미 보낸 요청을 취소하지 않고, 떠난 초안의 완료 응답이 다음 화면을 바꾸지 않게 한다.
  useEffect(() => () => { pendingSubmit.current = null; }, []);

  const templates = useMemo(
    () => buildStarterTemplates(category, recipientName, linkedContextLabel),
    [category, linkedContextLabel, recipientName],
  );
  const hasExternalUrl = useMemo(() => /\b(?:https?:\/\/|www\.)\S+/i.test(text), [text]);

  const selectCategory = (next: MessagingRequestCategory) => {
    setCategory(next);
    const params = new URLSearchParams(searchParams);
    if (next === defaultCategory) params.delete("category");
    else params.set("category", next);
    setSearchParams(params, { replace: true });
  };

  const stripExternalUrls = () => {
    setText((prev) => prev.replace(EXTERNAL_URL_RE, "").replace(/\s{2,}/g, " ").trim());
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = text.trim();
    if (!senderId || getAuthUserId() !== senderId || !recipientId || !normalized || busy || pendingSubmit.current !== null) return;
    const requestIdentity = Symbol("message-request-submit");
    pendingSubmit.current = requestIdentity;
    const active = () => pendingSubmit.current === requestIdentity && getAuthUserId() === senderId;
    setBusy(true);
    setError(null);
    try {
      const result = await messagingClient.createRequest({
        recipientId,
        category,
        text: normalized,
        contextType: linkedContextType,
        contextId: linkedContextId,
        contextLabel: linkedContextLabel,
      });
      if (active()) navigate(`/messages/${encodeURIComponent(result.thread.id)}`, { replace: true });
    } catch (requestError) {
      if (!active()) return;
      const message = await getApiErrorMessage(requestError, t("messages.status.request.sendFailed", "메시지 요청을 보내지 못했어요."));
      if (active()) setError(message);
    } finally {
      if (active()) {
        pendingSubmit.current = null;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    if (session.ready) {
      setSessionCheckTimedOut(false);
      return;
    }
    const timeoutId = window.setTimeout(() => setSessionCheckTimedOut(true), 4_500);
    return () => window.clearTimeout(timeoutId);
  }, [session.ready]);

  if (!session.ready && !sessionCheckTimedOut) {
    return (
      <div data-route-pending="" className="grid min-h-[55dvh] place-items-center px-6 text-center">
        <div>
          <LoadingState variant="pulse" label={t("messages.status.request.sessionChecking", "로그인 상태 확인 중")} className="justify-center" />
          <p className="mt-3 text-sm text-fg-2">로그인 상태를 확인하고 있어요.</p>
        </div>
      </div>
    );
  }

  if (!session.ready) {
    return (
      <Container size="prose" className="py-16 sm:py-24">
        <div role="alert" className="rounded-3xl border border-warn/35 bg-card p-8 text-center sm:p-12">
          <MailPlus size={36} className="mx-auto text-warn" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold">새 메시지</h1>
          <p className="mt-2 text-sm leading-relaxed text-fg-2">{t("messages.status.request.sessionCheckFailed", "로그인 상태를 확인하지 못했어요. 받는 회원과 작성 중인 주소는 유지돼요.")}</p>
          <button type="button" onClick={() => window.location.reload()} className={buttonClass({ size: "sm", variant: "outline", className: "mt-5 min-h-11" })}>다시 확인</button>
        </div>
      </Container>
    );
  }

  if (session.status !== "authenticated") {
    return (
      <Container size="prose" className="py-16 sm:py-24">
        <section aria-label="로그인 안내" className="rounded-3xl border border-line bg-card p-8 text-center shadow-sm sm:p-12">
          <MailPlus size={36} className="mx-auto text-accent" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold [word-break:keep-all]">로그인 후 메시지를 보낼 수 있어요.</h1>
          <p className="mt-2 text-sm text-fg-2 [word-break:keep-all]">스팸 방지를 위해 인증된 회원만 새 메시지 요청을 보낼 수 있어요.</p>
          <button
            type="button"
            onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "message-request", mode: "login" })}
            className={buttonClass({ size: "md", variant: "solid", className: "mt-6 min-h-11" })}
          >
            로그인하기
          </button>
        </section>
      </Container>
    );
  }

  if (!recipientId) {
    return (
      <Container size="prose" className="py-16 sm:py-24">
        <section aria-label={bt("받는 회원 확인 안내", "Recipient required")} className="rounded-3xl border border-line bg-card p-8 text-center sm:p-12">
          <MailPlus size={36} className="mx-auto text-fg-3" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold [word-break:keep-all]">{t("messages.status.request.recipientNotFound", "받는 회원을 확인할 수 없어요.")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt(
              "창작자 디렉터리나 회원 프로필에서 보낼 상대를 고른 뒤 메시지 버튼을 눌러 시작해 주세요.",
              "Choose a recipient from the creator directory or a member profile, then start from their Message button.",
            )}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <Link href="/creators" className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11" })}>
              {bt("창작자 찾아보기", "Browse creators")}
            </Link>
            <Link href="/messages" className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11" })}>
              {bt("메시지함으로", "Back to messages")}
            </Link>
          </div>
        </section>
      </Container>
    );
  }

  if (recipientId === session.data.user.id) {
    return <Container size="prose" className="py-16 sm:py-24"><p role="alert" className="text-sm text-fg [word-break:keep-all]">{bt("자신에게 메시지 요청을 보낼 수 없어요.", "You cannot send a message request to yourself.")}</p><Link href="/messages" className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11" })}>{bt("메시지함으로", "Back to messages")}</Link></Container>;
  }

  return (
    <Container size="prose" className="py-8 sm:py-12">
      <Link href={`/u/${encodeURIComponent(recipientId)}`} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-fg-2 hover:text-fg">
        <ArrowLeft size={15} /> 프로필로 돌아가기
      </Link>

      <div className="mt-4">
        <AtelierPageVisualHero {...resolveAtelierClarityHeroLocale("message-request-letter", lang)} testId="message-request-visual-hero" />
      </div>

      <section aria-label="메시지 요청 작성" className="mt-4 overflow-hidden rounded-3xl border border-line bg-card shadow-sm">
        <header className="border-b border-line bg-ledger px-5 py-6 sm:px-8 sm:py-8">
          <p className="eyebrow text-accent">메시지 요청</p>
          <h1 className="mt-2 text-2xl font-bold">{recipientName} 님에게 메시지 요청</h1>
          <PageExtra>
            <p className="m-0 text-sm leading-relaxed text-fg-2">
              상대가 수락하기 전에는 이 첫 메시지 한 건만 전달돼요.
            </p>
          </PageExtra>
          {marketDraft ? (
            <div className="mt-4 rounded-xl border border-line bg-card/80 px-4 py-3 text-sm [word-break:keep-all]">
              <p className="text-fg-2">{bt("문의할 마켓 소재", "Marketplace material for this inquiry")}</p>
              <Link href={marketDraft.href} className="mt-1 inline-flex min-h-11 min-w-0 max-w-full items-center break-words font-semibold text-accent underline-offset-2 hover:underline [overflow-wrap:anywhere]">{marketDraft.resourceName}</Link>
              <PageExtra>
                <p className="m-0 text-xs leading-5 text-fg-2">{bt("초안을 검토한 뒤 요청 보내기를 눌러 주세요. 수신 설정이나 차단 관계에 따라 전송이 제한될 수 있어요.", "Review the draft before sending. Recipient preferences or blocks may prevent delivery.")}</p>
              </PageExtra>
            </div>
          ) : linkedContextLabel && (
            <div className="mt-4 rounded-xl border border-line bg-card/80 px-4 py-3 text-sm">
              <span className="text-fg-2">연결된 {linkedContextType === "project" ? "프로젝트" : "작품"}</span>
              <strong className="ml-2 text-fg">{linkedContextLabel}</strong>
            </div>
          )}
        </header>

        <form onSubmit={submit} className="space-y-6 p-5 sm:p-8">
          {error && (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>
          )}

          <fieldset>
            <legend className="text-sm font-semibold">요청 목적</legend>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {CATEGORY_OPTIONS.map((option) => {
                const selected = category === option.value;
                return (
                  <label
                    key={option.value}
                    htmlFor={`message-category-${option.value}`}
                    aria-label={option.label}
                    className={`cursor-pointer rounded-2xl border p-4 transition ${selected ? "border-accent bg-accent-soft" : "border-line bg-bg hover:border-line-strong"}`}
                  >
                    <span className="flex items-start gap-2.5">
                      <input
                        id={`message-category-${option.value}`}
                        type="radio"
                        name="category"
                        value={option.value}
                        checked={selected}
                        onChange={() => selectCategory(option.value)}
                        className="mt-0.5 size-4 accent-accent"
                      />
                      <span>
                        <span className="block text-sm font-semibold">{option.label}</span>
                        <span className="mt-1 block text-xs leading-relaxed text-fg-2">{option.description}</span>
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
                <Compass size={13} className="text-accent" aria-hidden="true" />
                {bt("목적별 빠른 초안 템플릿", "Starter message templates")}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {templates.map((tpl, index) => (
                  <button
                    key={tpl.label}
                    type="button"
                    data-testid={`message-request-template-${index}`}
                    onClick={() => setText(tpl.body.slice(0, 300))}
                    className="inline-flex min-h-11 items-center rounded-full border border-line bg-panel px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:text-fg"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="block">
            <span className="text-sm font-semibold">첫 메시지</span>
            <span className="ml-2 text-xs text-fg-3">최대 300자</span>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value.slice(0, 300))}
              rows={7}
              required
              placeholder="간단한 소개와 연락 목적을 적어 주세요. 첫 요청에는 외부 링크를 넣을 수 없어요."
              className="mt-3 w-full resize-none rounded-2xl border border-line bg-bg px-4 py-3 text-sm leading-relaxed outline-none placeholder:text-fg-3 focus:border-accent"
            />
            <span className="mt-1.5 block text-right text-xs text-fg-3">{text.length}/300</span>
          </label>

          <SurfaceTelemetryAudioHud
            testId="message-request-telemetry-hud"
            audioButtonTestId="message-request-audio-btn"
            locale={bt("ko", "en") === "en" ? "en" : "ko"}
            title={bt("첫 메시지 분량·안전 점검", "First-message length & safety")}
            summaryBadge={`${text.length}/300`}
            segments={[
              { id: "written", label: bt("입력 글자", "Typed chars"), value: text.trim().length, tone: "good" },
              { id: "left", label: bt("남은 글자", "Chars left"), value: Math.max(0, 300 - text.length), tone: "muted" },
              { id: "url", label: bt("외부 링크", "External URL"), value: hasExternalUrl ? 1 : 0, tone: "warn" },
            ]}
          />

          {hasExternalUrl && (
            <div
              role="status"
              data-testid="message-request-link-warning"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warn/40 bg-warn/10 px-4 py-3 text-xs text-fg"
            >
              <span className="inline-flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0 text-warn" aria-hidden="true" />
                {bt(
                  "첫 메시지 요청에는 외부 링크(http/https/www)를 포함할 수 없어요. 상대가 수락한 뒤 대화창에서 공유해 주세요.",
                  "External URLs are not allowed in initial message requests. Remove links before sending.",
                )}
              </span>
              <button
                type="button"
                data-testid="message-request-strip-links"
                onClick={stripExternalUrls}
                className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11" })}
              >
                {bt("링크 제거", "Remove links")}
              </button>
            </div>
          )}

          <PageExtra>
            <section aria-label="안전 안내" className="rounded-2xl border border-line bg-panel px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-fg-2">
                <ShieldCheck size={18} className="shrink-0 text-accent" aria-hidden="true" />
                <p className="m-0"><strong className="text-fg">안전한 첫 연락:</strong> 수락 전 단건 전달만 허용되며 반복 전송은 자동 제한돼요.</p>
              </div>
            </section>
          </PageExtra>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Link href={`/u/${encodeURIComponent(recipientId)}`} className={buttonClass({ size: "md", variant: "outline", className: "min-h-11" })}>취소</Link>
            <button
              type="submit"
              disabled={!text.trim() || busy}
              className={buttonClass({ size: "md", variant: "solid", className: "min-h-11 gap-2" })}
            >
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}
              요청 보내기
            </button>
          </div>
        </form>
      </section>
    </Container>
  );
}

/** 계정·수신자·연결 소재가 바뀔 때만 새 초안을 만든다. 카테고리 변경은 작성문을 유지한다. */
export function MessageRequestPage() {
  const session = useSession();
  const [params] = useSearchParams();
  const owner = session.status === "authenticated" ? session.data.user.id : null;
  const identity = JSON.stringify([owner, params.get("to"), params.get("contextType"), params.get("contextId"), params.get("source"), params.get("marketResourceId")]);
  return <MessageRequestForm key={identity} />;
}
