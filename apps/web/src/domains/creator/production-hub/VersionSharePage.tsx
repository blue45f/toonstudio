import { AlertTriangle, Eye, FileText, KeyRound, LoaderCircle, Lock, MessageSquareText, Mic, PencilLine, Table2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { productionManuscriptRevisionLabel } from "./production-manuscript-model";
import { toProductionRevisionKind } from "./production-manuscript-version-share-sync";
import {
  resolveVersionShare,
  type ResolvedVersionShare,
  type VersionShareResolution,
} from "./production-manuscript-version-share-api";
import {
  buildVersionShareMetadataCsv,
  downloadVersionShareCsv,
  parseVersionSharePanelParam,
  type VersionSharePanelFilter,
} from "./version-share-csv";
import { DESK_ART } from "./production-desk-art";
import { ProductionGuestSheet } from "./ProductionGuestSheet";
import { VersionShareBriefVoiceCard } from "./VersionShareBriefVoiceCard";

import "./guest-page.css";

/**
 * CT-1: `/share/version/:token` 공유 링크 열람 페이지.
 *
 * 링크의 자격·만료·회수·비밀번호 판정은 전부 서버가 한다. 이 페이지는
 * 해석 결과를 상태별로 보여주고, 실제 원고 작업은 스튜디오로 이어 준다.
 */

type PasswordNotice =
  | { readonly kind: "none" }
  | { readonly kind: "invalid" }
  | { readonly kind: "locked"; readonly seconds: number | null }
  | { readonly kind: "busy" };

type PageState =
  | { readonly kind: "loading" }
  | { readonly kind: "ok"; readonly share: ResolvedVersionShare }
  | { readonly kind: "password"; readonly notice: PasswordNotice }
  | { readonly kind: "blocked"; readonly status: "not_found" | "revoked" | "expired" | "login_required" }
  | { readonly kind: "error" };

function formatDateTime(value: string, locale: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function shortHash(hash: string): string {
  return hash.length > 12 ? `${hash.slice(0, 8)}…${hash.slice(-4)}` : hash;
}

function ShareStateShell({ children }: { readonly children: ReactNode }) {
  const bt = useBilingual("VersionSharePage");
  return <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas p-6 text-fg">
    <p className="mb-4 text-sm font-semibold text-fg-2">
      {bt("ToonStudio 버전 공유", "ToonStudio version share")}
    </p>
    {children}
  </div>;
}

export function VersionSharePage() {
  const bt = useBilingual("VersionSharePage");
  const { token } = useParams<{ token: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const panelFilter = parseVersionSharePanelParam(searchParams.get("panel"));
  const [state, setState] = useState<PageState>({ kind: "loading" });
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectPanelFilter = (nextPanel: VersionSharePanelFilter) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextPanel === "all") next.delete("panel");
        else next.set("panel", nextPanel);
        return next;
      },
      { replace: true },
    );
  };

  const applyResolution = useCallback((resolution: VersionShareResolution) => {
    switch (resolution.status) {
      case "ok":
        setState({ kind: "ok", share: resolution.share });
        break;
      case "password_required":
        setState({ kind: "password", notice: { kind: "none" } });
        break;
      case "password_invalid":
        setState({ kind: "password", notice: { kind: "invalid" } });
        break;
      case "password_locked":
        setState({ kind: "password", notice: { kind: "locked", seconds: resolution.retryAfterSeconds } });
        break;
      case "password_busy":
        setState({ kind: "password", notice: { kind: "busy" } });
        break;
      default:
        setState({ kind: "blocked", status: resolution.status });
    }
  }, []);

  // 토큰이 바뀌거나 새 확인이 시작되면 이전 요청의 늦은 응답이 최신 화면을
  // 덮지 않게 세대 토큰으로 가린다. submitting 해제도 최신 요청만 한다.
  const loadGeneration = useRef(0);
  const load = useCallback((withPassword?: string) => {
    const generation = ++loadGeneration.current;
    if (!token) {
      setState({ kind: "blocked", status: "not_found" });
      return;
    }
    setSubmitting(true);
    resolveVersionShare(token, withPassword)
      .then((resolution) => {
        if (loadGeneration.current === generation) applyResolution(resolution);
      })
      .catch(() => {
        if (loadGeneration.current === generation) setState({ kind: "error" });
      })
      .finally(() => {
        if (loadGeneration.current === generation) setSubmitting(false);
      });
  }, [applyResolution, token]);

  useEffect(() => {
    setState({ kind: "loading" });
    load();
  }, [load]);

  const passwordNoticeText = (notice: Exclude<PasswordNotice, { readonly kind: "none" }>): string => {
    switch (notice.kind) {
      case "invalid":
        return bt("비밀번호가 맞지 않아요. 다시 확인해 주세요.", "That password doesn't match. Please try again.");
      case "busy":
        return bt(
          "같은 링크로 다른 비밀번호 확인이 진행 중이에요. 잠시 뒤에 다시 시도해 주세요.",
          "Another password check on this link is in progress. Please try again in a moment.",
        );
      case "locked":
        return notice.seconds !== null && notice.seconds > 0
          ? formatI18nTemplate(
            bt(
              "비밀번호를 여러 번 틀려 잠시 잠겼어요. 약 {minutes}분 뒤에 다시 시도해 주세요.",
              "Too many wrong passwords, so this link is locked for a while. Try again in about {minutes} min.",
            ),
            { minutes: Math.ceil(notice.seconds / 60) },
          )
          : bt(
            "비밀번호를 여러 번 틀려 잠시 잠겼어요. 잠시 뒤에 다시 시도해 주세요.",
            "Too many wrong passwords, so this link is locked for a while. Please try again later.",
          );
    }
  };

  const handlePasswordSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!password || submitting) return;
    load(password);
  };

  if (state.kind === "loading") {
    return <ShareStateShell>
      <div className="flex items-center gap-3 text-sm font-semibold">
        <LoaderCircle className="size-5 animate-spin text-accent" aria-hidden="true" />
        {bt("공유 버전을 확인하는 중…", "Checking the shared version…")}
      </div>
    </ShareStateShell>;
  }

  if (state.kind === "password") {
    return <ShareStateShell>
      <form
        onSubmit={handlePasswordSubmit}
        className="w-full max-w-md"
      >
        <KeyRound className="mx-auto size-16 text-accent" strokeWidth={1.25} aria-hidden="true" />
        <h1 className="mt-4 text-center text-xl font-bold">
          {bt("비밀번호가 필요한 링크예요", "This link needs a password")}
        </h1>
        <label className="mt-5 block text-xs font-bold text-fg-2" htmlFor="version-share-password">
          {bt("비밀번호", "Password")}
        </label>
        <input
          id="version-share-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-panel px-3.5 py-2.5 text-sm font-semibold text-fg outline-none focus:border-accent"
        />
        {state.notice.kind !== "none" ? <p role="alert" className="mt-2.5 text-sm font-semibold text-bad">
          {passwordNoticeText(state.notice)}
        </p> : null}
        <button
          type="submit"
          disabled={!password || submitting}
          className={cn(buttonClass({ variant: "solid", className: "min-h-11" }), "mt-5 w-full")}
        >
          {submitting
            ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            : <Lock className="size-4" aria-hidden="true" />}
          {bt("버전 열기", "Open version")}
        </button>
      </form>
    </ShareStateShell>;
  }

  if (state.kind === "blocked" || state.kind === "error") {
    const blocked = state.kind === "blocked" ? state.status : null;
    const title = state.kind === "error"
      ? bt("버전을 불러오지 못했어요", "Couldn't load the version")
      : blocked === "login_required"
        ? bt("로그인이 필요해요", "Sign-in required")
        : blocked === "revoked"
          ? bt("회수된 공유 링크예요", "This link was revoked")
          : blocked === "expired"
            ? bt("만료된 공유 링크예요", "This link has expired")
            : bt("공유 링크를 찾을 수 없어요", "Share link not found");
    const description = state.kind === "error"
      ? bt("연결에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.", "Something went wrong. Please try again in a moment.")
      : blocked === "login_required"
        ? bt("공유받은 버전을 보려면 먼저 로그인해 주세요. 로그인한 뒤 이 링크를 다시 열면 돼요.", "Sign in first to view the shared version. After signing in, open this link again.")
        : blocked === "revoked" || blocked === "expired"
          ? bt("공유한 사람에게 새 링크를 요청해 주세요.", "Ask the person who shared it for a new link.")
          : bt("링크가 잘못됐거나 삭제됐을 수 있어요. 공유한 사람에게 확인해 주세요.", "The link may be wrong or deleted. Please check with the person who shared it.");
    return <ShareStateShell>
      <div role="alert" className="w-full max-w-lg text-center">
        <AlertTriangle className="mx-auto size-10 text-warn" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-bold">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-fg-2">{description}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {blocked === "login_required" ? <Link to="/auth/login" className={buttonClass({ variant: "solid", className: "min-h-11" })}>
            {bt("로그인하기", "Sign in")}
          </Link> : null}
          {state.kind === "error" ? <button
            type="button"
            onClick={() => load()}
            className={buttonClass({ variant: "solid", className: "min-h-11" })}
          >
            {bt("다시 시도", "Try again")}
          </button> : null}
          <Link to="/production" className={buttonClass({ variant: "outline", className: "min-h-11" })}>
            {bt("연재 관리로 가기", "Go to production")}
          </Link>
        </div>
      </div>
    </ShareStateShell>;
  }

  const { share } = state;
  const PermissionIcon = share.permission === "edit"
    ? PencilLine
    : share.permission === "comment"
      ? MessageSquareText
      : Eye;
  const permissionLabel = share.permission === "edit"
    ? bt("보기, 댓글, 편집", "View · Comment · Edit")
    : share.permission === "comment"
      ? bt("보기·댓글", "View · Comment")
      : bt("보기 전용", "View only");
  const revisionKind = toProductionRevisionKind(share.revision.kind);
  const rows: ReadonlyArray<readonly [string, string]> = [
    [bt("버전", "Version"), share.snapshot.name],
    [bt("메모", "Memo"), share.snapshot.memo || "—"],
    [bt("버전 만든 시각", "Version created"), formatDateTime(share.snapshot.createdAt, "ko-KR")],
    [bt("원본 종류", "Source kind"), revisionKind
      ? productionManuscriptRevisionLabel(revisionKind)
      : share.revision.kind],
    [bt("원본 메시지", "Source message"), share.revision.message || "—"],
    [bt("원본 번호", "Revision ID"), share.revision.id],
    [bt("원본 해시", "Source hash"), shortHash(share.revision.rootGraphHash)],
  ];

  const handleExportManifestCsv = () => {
    const csv = buildVersionShareMetadataCsv(share);
    downloadVersionShareCsv("toonstudio-version-share-manifest.csv", csv);
  };

  const closePanel = () => selectPanelFilter("all");

  return <div data-creator-workflow="version-share" className="guest-page">
    <header className="guest-page__head">
      <div className="min-w-0">
        <h1 className="truncate text-xl font-bold">{share.workTitle}</h1>
        <p className="truncate text-sm text-fg-2">{share.artifactTitle}</p>
      </div>
      <MoreMenu
        label={bt("더보기", "More")}
        items={[
          { id: "details", label: bt("버전 명세", "Version details"), icon: FileText, opensPanel: true, onSelect: () => selectPanelFilter("details") },
          { id: "voice", label: bt("음성 브리핑", "Voice brief"), icon: Mic, opensPanel: true, onSelect: () => selectPanelFilter("voice") },
          { id: "csv", label: bt("버전 명세 CSV", "Export manifest CSV"), icon: Table2, onSelect: handleExportManifestCsv },
          { id: "production", label: bt("연재 관리로 가기", "Go to production"), icon: PencilLine, to: "/production" },
        ]}
      />
    </header>
    <div className="guest-page__main">
      {/* 서버가 원고 그림을 주지 않아 정해 둔 그림을 쓴다. 원고로 보이지 않게 이름 없는 장식으로 둔다. */}
      <figure className="guest-cover">
        <img src={DESK_ART.send} alt="" width={560} height={560} />
        <figcaption>
          <h2 className="truncate text-2xl font-bold">{share.snapshot.name}</h2>
          <p className="flex items-center justify-center gap-1.5 text-sm text-fg-2">
            <PermissionIcon className="size-4 shrink-0" aria-hidden="true" />{permissionLabel}
          </p>
        </figcaption>
      </figure>
    </div>
    <div className="guest-page__bar">
      <Link to={`/studio/p/${share.workId}`} className={buttonClass({ variant: "solid", className: "guest-page__main-action" })}>
        {bt("스튜디오에서 이 작품 열기", "Open this work in the studio")}
      </Link>
    </div>
    {panelFilter === "details" ? (
      <ProductionGuestSheet title={bt("버전 명세", "Version details")} onClose={closePanel}>
        <section aria-label={bt("공유된 버전 정보", "Shared version details")} className="text-sm">
          <dl className="divide-y divide-line">
            {rows.map(([term, value]) => <div key={term} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 py-2">
              <dt className="text-fg-2">{term}</dt>
              <dd className="break-all font-semibold text-fg">{value}</dd>
            </div>)}
          </dl>
          {share.watermark ? <p className="mt-3 font-semibold">{bt("워터마크 보호", "Watermark on")}</p> : null}
          <p className="mt-3 text-fg-2">
            {bt(
              "이 페이지는 공유한 시점의 버전 정보를 보여 줘요. 원고 본문과 댓글, 편집은 권한이 있으면 스튜디오에서 이어서 볼 수 있어요.",
              "This page shows the version as shared. Open the studio to read the manuscript and continue with comments or edits within your permission.",
            )}
          </p>
          <button type="button" onClick={handleExportManifestCsv} className={buttonClass({ variant: "outline", className: "mt-4 min-h-11 gap-1.5" })}>
            <Table2 className="size-4" aria-hidden="true" />{bt("버전 명세 CSV", "Export manifest CSV")}
          </button>
        </section>
      </ProductionGuestSheet>
    ) : null}
    {panelFilter === "voice" ? (
      <ProductionGuestSheet title={bt("음성 브리핑", "Voice brief")} onClose={closePanel}>
        <VersionShareBriefVoiceCard share={share} />
      </ProductionGuestSheet>
    ) : null}
  </div>;
}
