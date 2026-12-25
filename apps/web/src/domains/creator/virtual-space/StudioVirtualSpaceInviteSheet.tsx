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
  /** A-1 게스트 초대 링크 (예: https://…/vspace#invite=<토큰>). */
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

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  if (inviteUnavailable) {
    const ctaClass = "inline-flex min-h-11 items-center justify-center rounded-xl border border-accent bg-accent-soft px-4 text-xs font-semibold text-accent [word-break:keep-all]";
    const ctaLabel = bt("팀 프로젝트 만들기", "Create a team project");
    return (
      <section data-testid="space-invite-sheet" aria-label={bt("스페이스 초대", "Invite to space")} className="space-y-3 rounded-xl border border-line bg-panel p-4 text-xs text-fg [word-break:keep-all]">
        <h2>{bt("스페이스 초대", "Invite to space")}</h2>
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
    <section data-testid="space-invite-sheet" aria-label={bt("스페이스 초대", "Invite to space")} className="space-y-3 rounded-xl border border-line bg-panel p-4 text-xs text-fg">
      <h2>{bt("스페이스 초대", "Invite to space")}</h2>
      {inviteStatus === "local-fallback" ? (
        <p role="alert" className="rounded-lg border border-line-strong bg-raised px-3 py-2 text-xs text-fg [word-break:keep-all]">
          {bt(
            "지금은 오프라인 또는 서버 미연결 상태라 임시 코드만 보여 드려요. 온라인에서 다시 발급해야 게스트가 입장할 수 있어요.",
            "Offline or server unavailable — showing a temporary local code only. Reissue once online so guests can join.",
          )}
        </p>
      ) : null}
      <div role="tablist" aria-label={bt("초대 방식", "Invite method")}>
        <button type="button" role="tab" aria-selected={tab === "link"} onClick={() => setTab("link")}>{bt("링크", "Link")}</button>
        <button type="button" role="tab" aria-selected={tab === "code"} onClick={() => setTab("code")}>{bt("입장코드", "Code")}</button>
        <button type="button" role="tab" aria-selected={tab === "qr"} onClick={() => setTab("qr")}>{bt("QR", "QR")}</button>
      </div>

      {tab === "link" ? (
        <div role="tabpanel">
          <p><small>{bt("링크를 공유하면 게스트가 바로 입장해요.", "Share the link and guests can join right away.")}</small></p>
          <code>{inviteLink}</code>
          <button type="button" onClick={() => void handleCopy(inviteLink)}>{bt("링크 복사", "Copy link")}</button>
          {copied ? <p role="status">{bt("복사됐어요.", "Copied.")}</p> : null}
        </div>
      ) : null}

      {tab === "code" ? (
        <div role="tabpanel">
          <p><small>{bt(`"${codeRecord.spaceName}" 입장코드예요. 게스트는 코드 입력만으로 입장해요.`, `Entry code for "${codeRecord.spaceName}". Guests just type the code to join.`)}</small></p>
          <strong aria-label={bt("입장코드", "Entry code")}>{codeRecord.code}</strong>
          <button type="button" onClick={() => void handleCopy(codeRecord.code)}>{bt("코드 복사", "Copy code")}</button>
        </div>
      ) : null}

      {tab === "qr" ? (
        <div role="tabpanel">
          <p><small>{bt("QR을 스캔하면 입장코드가 담긴 링크로 열려요.", "Scan the QR to open the invite link with the code.")}</small></p>
          {qrUrl ? <img src={qrUrl} alt={bt("입장 QR 코드", "Entry QR code")} width={200} height={200} /> : null}
          {!qrUrl && !qrError ? <p role="status">{bt("QR을 만들고 있어요.", "Rendering the QR code.")}</p> : null}
          {qrError ? <p role="alert">{bt("QR을 만들지 못했어요. 링크나 코드를 공유해 주세요.", "Couldn't render the QR. Please share the link or code.")}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
