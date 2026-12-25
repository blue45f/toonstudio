import { Check, Copy, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useInRouterContext } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  buildCodeInviteFragment,
  renderEntryCodeQrDataUrl,
  type StudioEntryCodeRecord,
} from "./studio-virtual-space-entry-code";
import type { StudioVirtualInviteIssuanceStatus } from "./use-studio-virtual-space-invite-code";

export interface StudioVirtualSpaceInviteSheetProps {
  /** 게스트 초대 링크 (예: https://…/vspace#invite=<토큰>). */
  readonly inviteLink: string;
  /** 발급된 입장코드 기록. */
  readonly codeRecord: StudioEntryCodeRecord;
  /** 입장 URL 베이스 (QR에 인코딩, 예: https://toonstudio.cloud/vspace). */
  readonly spaceUrlBase: string;
  /** 개인 스튜디오 여부. true이면 로컬 안내와 팀 프로젝트 생성 CTA를 보여 준다. */
  readonly personal?: boolean;
  /** 서버 입장코드 발급 상태. */
  readonly inviteStatus?: StudioVirtualInviteIssuanceStatus;
  /** 실시간 초대 발급 가능 여부. false이면 팀 프로젝트 안내를 보여 준다. */
  readonly hostedEligible?: boolean;
  /** 팝오버·모달 내부 삽입 여부. true이면 중복 제목과 중첩 카드 테두리를 생략한다. */
  readonly embedded?: boolean;
  /** 온라인 입장코드 재발급 콜백. 주어지면 시트 안에서 바로 새 코드를 발급할 수 있다. */
  readonly onReissue?: () => void;
}

/**
 * 초대 3종 통합 시트: 링크 복사 / 6자리 코드 표시 / QR 표시.
 * 개인 스튜디오나 미발급 환경에서는 가짜 초대 코드를 숨기고 정직한 안내를 보여 준다.
 */
export function StudioVirtualSpaceInviteSheet({
  inviteLink,
  codeRecord,
  spaceUrlBase,
  personal = false,
  inviteStatus,
  hostedEligible,
  embedded = false,
  onReissue,
}: StudioVirtualSpaceInviteSheetProps) {
  const bt = useBilingual("StudioVirtualSpaceInviteSheet");
  const inRouter = useInRouterContext();
  const [tab, setTab] = useState<"link" | "code" | "qr">("link");
  const [copied, setCopied] = useState(false);
  const [qrState, setQrState] = useState<{ readonly link: string; readonly url: string | null; readonly error: boolean }>({
    link: "",
    url: null,
    error: false,
  });

  const inviteUnavailable = personal || hostedEligible === false;
  const codeLink = `${spaceUrlBase}${buildCodeInviteFragment(codeRecord.code)}`;
  const qrUrl = qrState.link === codeLink ? qrState.url : null;
  const qrError = qrState.link === codeLink ? qrState.error : false;
  const containerClass = embedded
    ? "space-y-3 text-xs text-fg [word-break:keep-all]"
    : "space-y-3 rounded-xl border border-line bg-panel p-4 text-xs text-fg [word-break:keep-all]";

  useEffect(() => {
    if (inviteUnavailable || tab !== "qr" || qrUrl || qrError) return;
    let cancelled = false;
    renderEntryCodeQrDataUrl(codeLink)
      .then((url) => {
        if (!cancelled) setQrState({ link: codeLink, url, error: false });
      })
      .catch(() => {
        if (!cancelled) setQrState({ link: codeLink, url: null, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [inviteUnavailable, tab, qrUrl, qrError, codeLink]);

  const selectTab = (nextTab: "link" | "code" | "qr") => {
    setTab(nextTab);
    setCopied(false);
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const tabClass = (active: boolean) =>
    `inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] ${
      active
        ? "border-accent bg-accent-soft text-accent"
        : "border-transparent bg-transparent text-fg-2 hover:bg-raised hover:text-fg"
    }`;

  const primaryBtnClass =
    "inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-4 text-xs font-semibold text-on-accent transition-colors enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all]";

  const secondaryBtnClass =
    "inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-4 text-xs font-semibold text-fg transition-colors hover:border-line-strong hover:bg-raised enabled:active:scale-[0.98] disabled:opacity-50 motion-reduce:transition-none motion-reduce:transform-none [word-break:keep-all]";

  if (inviteUnavailable) {
    const ctaClass = "inline-flex min-h-11 items-center justify-center rounded-xl border border-accent bg-accent-soft px-4 text-xs font-semibold text-accent [word-break:keep-all]";
    const ctaLabel = bt("팀 프로젝트 만들기", "Create a team project");
    return (
      <section data-testid="space-invite-sheet" aria-label={bt("스페이스 초대", "Invite to space")} className={containerClass}>
        {!embedded ? <h2 className="text-sm font-semibold text-fg">{bt("스페이스 초대", "Invite to space")}</h2> : null}
        <p role="status" className="leading-relaxed text-fg-2">
          {personal
            ? bt(
                "개인 스튜디오는 나만의 로컬 작업 공간이에요. 팀 프로젝트를 만들면 실시간 초대 링크·입장코드·QR을 발급할 수 있어요.",
                "Your personal studio is a local solo workspace. Create a team project to issue live invite links, entry codes, and QR codes.",
              )
            : bt(
                "로그인한 팀 프로젝트 공간에서만 실시간 초대 링크·입장코드·QR을 발급할 수 있어요.",
                "Live invite links, entry codes, and QR codes are issued only in signed-in team project spaces.",
              )}
        </p>
        {inRouter ? (
          <Link href="/studio/new" className={ctaClass}>{ctaLabel}</Link>
        ) : (
          <a href="/studio/new" className={ctaClass}>{ctaLabel}</a>
        )}
      </section>
    );
  }

  return (
    <section data-testid="space-invite-sheet" aria-label={bt("스페이스 초대", "Invite to space")} className={containerClass}>
      {!embedded ? <h2 className="text-sm font-semibold text-fg">{bt("스페이스 초대", "Invite to space")}</h2> : null}
      {inviteStatus === "local-fallback" ? (
        <div className="space-y-2 rounded-lg border border-line-strong bg-raised px-3 py-2.5">
          <p role="alert" className="text-xs leading-relaxed text-fg [word-break:keep-all]">
            {bt(
              "지금은 오프라인 또는 서버 미연결 상태라 임시 코드만 보여 드려요. 온라인에서 다시 발급해야 게스트가 입장할 수 있어요.",
              "Offline or server unavailable — showing a temporary local code only. Reissue once online so guests can join.",
            )}
          </p>
          {onReissue ? (
            <button
              type="button"
              data-testid="space-invite-reissue-btn"
              onClick={onReissue}
              className={secondaryBtnClass}
            >
              <RefreshCw size={14} aria-hidden />
              <span>{bt("온라인에서 다시 발급", "Reissue online")}</span>
            </button>
          ) : null}
        </div>
      ) : null}
      <div role="tablist" aria-label={bt("초대 방식", "Invite method")} className="flex gap-1 rounded-xl border border-line bg-card p-1">
        <button type="button" role="tab" aria-selected={tab === "link"} onClick={() => selectTab("link")} className={tabClass(tab === "link")}>{bt("링크", "Link")}</button>
        <button type="button" role="tab" aria-selected={tab === "code"} onClick={() => selectTab("code")} className={tabClass(tab === "code")}>{bt("입장코드", "Code")}</button>
        <button type="button" role="tab" aria-selected={tab === "qr"} onClick={() => selectTab("qr")} className={tabClass(tab === "qr")}>{bt("QR", "QR")}</button>
      </div>

      {tab === "link" ? (
        <div role="tabpanel" className="space-y-2.5">
          <p className="leading-relaxed text-fg-2"><small>{bt("링크를 공유하면 게스트가 바로 입장해요.", "Share the link and guests can join right away.")}</small></p>
          <code className="block break-all rounded-lg border border-line bg-card px-3 py-2.5 font-mono text-xs text-fg select-all">{inviteLink}</code>
          <button type="button" onClick={() => void handleCopy(inviteLink)} className={primaryBtnClass}>
            {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            <span>{bt("링크 복사", "Copy link")}</span>
          </button>
          {copied ? <p role="status" className="text-xs font-medium text-accent">{bt("복사됐어요.", "Copied.")}</p> : null}
        </div>
      ) : null}

      {tab === "code" ? (
        <div role="tabpanel" className="space-y-2.5">
          <p className="leading-relaxed text-fg-2"><small>{bt(`"${codeRecord.spaceName}" 입장코드예요. 게스트는 코드 입력만으로 입장해요.`, `Entry code for "${codeRecord.spaceName}". Guests just type the code to join.`)}</small></p>
          <strong aria-label={bt("입장코드", "Entry code")} className="block rounded-lg border border-line bg-card px-3 py-3 text-center font-mono text-lg font-bold tracking-wider text-fg tabular-nums select-all">
            {codeRecord.code}
          </strong>
          <button type="button" onClick={() => void handleCopy(codeRecord.code)} className={primaryBtnClass}>
            {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            <span>{bt("코드 복사", "Copy code")}</span>
          </button>
          {copied ? <p role="status" className="text-xs font-medium text-accent">{bt("복사됐어요.", "Copied.")}</p> : null}
        </div>
      ) : null}

      {tab === "qr" ? (
        <div role="tabpanel" className="space-y-2.5">
          <p className="leading-relaxed text-fg-2"><small>{bt("QR을 스캔하면 입장코드가 담긴 링크로 열려요.", "Scan the QR to open the invite link with the code.")}</small></p>
          {qrUrl ? (
            <div className="flex justify-center">
              <img
                src={qrUrl}
                alt={bt("입장 QR 코드", "Entry QR code")}
                width={200}
                height={200}
                className="rounded-xl bg-white p-2 outline-1 -outline-offset-1 outline-black/10"
              />
            </div>
          ) : null}
          {!qrUrl && !qrError ? <p role="status" className="text-fg-2">{bt("QR을 만들고 있어요.", "Rendering the QR code.")}</p> : null}
          {qrError ? <p role="alert" className="text-warn">{bt("QR을 만들지 못했어요. 링크나 코드를 공유해 주세요.", "Couldn't render the QR. Please share the link or code.")}</p> : null}
        </div>
      ) : null}

      {onReissue && inviteStatus !== "local-fallback" ? (
        <button
          type="button"
          data-testid="space-invite-reissue-btn"
          disabled={inviteStatus === "issuing"}
          onClick={onReissue}
          className={secondaryBtnClass}
        >
          <RefreshCw size={14} aria-hidden />
          <span>{inviteStatus === "issuing" ? bt("새 코드 발급 중…", "Issuing new code…") : bt("새 초대 코드 발급", "Issue new invite code")}</span>
        </button>
      ) : null}
    </section>
  );
}
