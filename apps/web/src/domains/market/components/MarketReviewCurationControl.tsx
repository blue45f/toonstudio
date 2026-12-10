import { ArrowDown, LoaderCircle, Settings2, Star } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-store";
import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { getMarketplaceReviewCuration, setMarketplaceReviewCuration } from "@/platform/creator-marketplace-review-curation-client";
import { apiErrorMessage, isAppApiError } from "@/platform/api-error";
import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  SetCreatorMarketplaceReviewCurationSchema,
  type CreatorMarketplaceReviewCurationPublic,
  type CreatorMarketplaceReviewCurationState,
  type CreatorMarketplaceReviewPlacement,
} from "@/shared/lib/creator-marketplace-review-curation-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function MarketReviewCurationBadge({ curation }: { curation?: CreatorMarketplaceReviewCurationPublic }) {
  const t = useBilingual("MarketReviewCuration");
  if (curation?.placement !== "featured") return null;
  return <span className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-2 py-1 text-xs font-semibold text-fg [word-break:keep-all]">
    <Star className="size-3 shrink-0" aria-hidden="true" />
    {t("운영자 추천", "Featured by the team")}
  </span>;
}

interface Props {
  readonly reviewId: string;
  readonly ownerId: string;
  readonly onChanged: () => void;
}

/** 서버가 허용한 관리자에게만 부모가 표시하며 API가 매 요청의 실제 권한을 다시 확인한다. */
export function MarketReviewCurationControl({ reviewId, ownerId, onChanged }: Props) {
  const t = useBilingual("MarketReviewCuration");
  const id = useId();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<CreatorMarketplaceReviewCurationState | null>(null);
  const [placement, setPlacement] = useState<CreatorMarketplaceReviewPlacement>("normal");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<"read" | "write" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [saved, setSaved] = useState(false);
  const mounted = useRef(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; request.current?.abort(); request.current = null; };
  }, []);

  function current(controller: AbortController, revision: number): boolean {
    return mounted.current && request.current === controller && !controller.signal.aborted
      && getAuthUserId() === ownerId && getAuthSessionRevision() === revision;
  }

  async function load(): Promise<void> {
    if (getAuthUserId() !== ownerId || pending === "write") return;
    const reconcilePublicReviews = needsReload;
    request.current?.abort();
    const controller = new AbortController();
    const revision = getAuthSessionRevision();
    request.current = controller;
    setOpen(true); setPending("read"); setError(null); setSaved(false); setState(null);
    try {
      const result = await getMarketplaceReviewCuration(reviewId, controller.signal);
      if (!current(controller, revision)) return;
      setState(result); setPlacement(result.placement); setReason("");
      setNeedsReload(false);
      if (reconcilePublicReviews) onChanged();
    } catch (cause) {
      if (current(controller, revision)) setError(apiErrorMessage(cause, t("후기 배치를 불러오지 못했어요.", "Unable to load the review placement.")));
    } finally {
      if (current(controller, revision)) { setPending(null); request.current = null; }
    }
  }

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!state || pending || request.current || needsReload || getAuthUserId() !== ownerId) return;
    const parsed = SetCreatorMarketplaceReviewCurationSchema.safeParse({ placement, expectedRevision: state.revision, reason });
    if (!parsed.success) {
      setError(t("변경 사유를 1~1,000자로 입력해 주세요.", "Enter a reason between 1 and 1,000 characters."));
      return;
    }
    const controller = new AbortController();
    const revision = getAuthSessionRevision();
    request.current = controller;
    setPending("write"); setError(null); setSaved(false);
    try {
      const result = await setMarketplaceReviewCuration(reviewId, parsed.data, controller.signal);
      if (!current(controller, revision)) return;
      setState(result); setPlacement(result.placement); setReason(""); setSaved(true);
      onChanged();
    } catch (cause) {
      if (!current(controller, revision)) return;
      const conflict = isAppApiError(cause) && cause.status === 409;
      // 쓰기 응답을 받지 못한 경우에도 적용 여부를 추정하지 않고 최신 상태를 다시 읽는다.
      setNeedsReload(true);
      setError(conflict
        ? t("다른 관리자가 후기 배치를 변경했어요. 최신 상태를 확인한 뒤 다시 선택해 주세요.", "Another administrator changed this review. Reload its current placement before choosing again.")
        : t("저장 결과를 확인하지 못했어요. 최신 배치를 다시 불러와 적용 여부를 확인해 주세요.", "The save result could not be confirmed. Reload the current placement to check whether it was applied."));
    } finally {
      if (current(controller, revision)) { setPending(null); request.current = null; }
    }
  }

  function close(): void {
    if (pending === "write") return;
    request.current?.abort(); request.current = null;
    setOpen(false); setState(null); setReason(""); setPending(null); setError(null); setSaved(false);
  }

  if (!open) return <button type="button" onClick={() => void load()} className={buttonClass({ variant: "ghost", size: "sm", className: "mt-2 min-h-11 gap-1 text-fg-2 [word-break:keep-all]" })}>
    <Settings2 className="size-3.5" aria-hidden="true" />{t("후기 배치 관리", "Manage review placement")}
  </button>;

  return <form onSubmit={(event) => void save(event)} aria-label={t("후기 배치 관리", "Manage review placement")} className="mt-3 space-y-3 rounded-xl border border-line bg-panel p-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
    <p>{t("추천 후기는 상단에, 하단 표시는 목록 아래에 배치해요. 별점과 후기 내용은 그대로 유지해요.", "Featured reviews appear first and deprioritized reviews appear last. Ratings and review text stay as written.")}</p>
    {pending === "read" ? <p role="status" className="flex items-center gap-2"><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{t("현재 배치를 확인하는 중…", "Loading current placement…")}</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {saved ? <p role="status">{t("후기 배치와 변경 이력을 저장했어요.", "Review placement and its change record have been saved.")}</p> : null}
    {state ? <>
      <label htmlFor={`${id}-placement`} className="block font-semibold text-fg">{t("배치", "Placement")}</label>
      <select id={`${id}-placement`} value={placement} disabled={pending !== null || needsReload} onChange={(event) => { setPlacement(event.target.value as CreatorMarketplaceReviewPlacement); setSaved(false); }} className="min-h-11 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg">
        <option value="featured">{t("운영자 추천 · 상단", "Featured · first")}</option>
        <option value="normal">{t("기본 위치", "Normal position")}</option>
        <option value="deprioritized">{t("하단 표시", "Show last")}</option>
      </select>
      <label htmlFor={`${id}-reason`} className="block font-semibold text-fg">{t("변경 사유 · 관리자 기록", "Reason · administrator record")}</label>
      <textarea id={`${id}-reason`} value={reason} disabled={pending !== null || needsReload} onChange={(event) => { setReason(event.target.value); setSaved(false); }} maxLength={1000} rows={3} aria-describedby={`${id}-privacy`} className="min-h-24 w-full resize-y rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg" />
      <p id={`${id}-privacy`}>{t("변경 사유는 일반 이용자에게 공개되지 않아요.", "The reason is not shown to public viewers.")}</p>
      {state.reason ? <p className="whitespace-pre-wrap break-words">{t("직전 변경 사유: ", "Previous reason: ")}{state.reason}</p> : null}
    </> : null}
    <div className="flex flex-wrap items-center gap-2">
      {state && !needsReload ? <button type="submit" disabled={pending !== null || !reason.trim() || placement === state.placement} className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 gap-1 [word-break:keep-all]" })}>
        {pending === "write" ? <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ArrowDown className="size-3.5" aria-hidden="true" />}
        {pending === "write" ? t("저장 중…", "Saving…") : t("배치 저장", "Save placement")}
      </button> : pending !== "read" ? <button type="button" onClick={() => void load()} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}>{t("최신 배치 다시 불러오기", "Reload current placement")}</button> : null}
      <button type="button" disabled={pending === "write"} onClick={close} className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 [word-break:keep-all]" })}>{t("닫기", "Close")}</button>
    </div>
  </form>;
}
