import "./production-hub-i18n";
import {
  BadgeCheck,
  Check,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileArchive,
  Link2,
  LoaderCircle,
  LockKeyhole,
  PackageCheck,
  RefreshCcw,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import {
  getAuthSessionRevision,
  getAuthUserId,
  listeners as sessionListeners,
  type Session,
} from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import { r5CreatorStatusText } from "../r5-cat1-status-i18n";

import { StudioExportPanel } from "../studio-shell/StudioExportPanel";
import { DeliveryReadinessVisualMeter } from "./DeliveryReadinessVisualMeter";
import {
  verifyStudioVirtualSpaceReviewSubject,
  type StudioVirtualSpaceReviewSubject,
  type StudioVirtualSpaceReviewVerification,
} from "../virtual-space/studio-virtual-space-review-invitation";
import type { ProductionManuscriptProcess } from "./production-manuscript-model";
import { useT } from "@/shared/lib/i18n";
import { hubText } from "./production-hub-text";

const StudioPinnedReviewShareManager = lazyRetry(
  async () => ({
    default: (await import("../review/share/StudioPinnedReviewShareManager")).StudioPinnedReviewShareManager,
  }),
  "ProductionDeliveryHubReviewShareManager",
);
const StudioReviewExport = lazyRetry(
  async () => ({
    default: (await import("../review/export/StudioReviewExport")).StudioReviewExport,
  }),
  "ProductionDeliveryHubReviewExport",
);

interface Props {
  readonly projectId: string;
  readonly subject: StudioVirtualSpaceReviewSubject | null;
  readonly process: ProductionManuscriptProcess | null;
  readonly onOpenFeedback: () => void;
}

type DeliveryGateReason = "offline" | "signed-out" | "expired" | null;

function browserOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

function documentVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState !== "hidden";
}

async function copyPlainText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // A selection fallback is useful in restricted desktop webviews.
  }
  if (typeof document === "undefined") return false;
  const field = document.createElement("textarea");
  field.value = value;
  field.readOnly = true;
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

function CheckRow({ ok, children }: { readonly ok: boolean; readonly children: string }) {
  return <li className="flex items-start gap-2 text-xs leading-5 text-fg-2">
    {ok
      ? <Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" />
      : <LockKeyhole className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />}
    <span>{children}</span>
  </li>;
}

function ToolCard({ icon: Icon, eyebrow, title, description, children }: {
  readonly icon: typeof Link2;
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
  readonly children: React.ReactNode;
}) {
  return <section className="rounded-2xl border border-line bg-card p-4">
    <div className="flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-raised text-accent">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-wide text-fg-3">{eyebrow}</p>
        <h3 className="mt-1 font-bold text-fg">{title}</h3>
        <p className="mt-1 text-xs leading-5 text-fg-2">{description}</p>
      </div>
    </div>
    <div className="mt-4">{children}</div>
  </section>;
}

/**
 * Actor identity is part of this private surface's React identity. An account
 * switch therefore removes verified review metadata and one-time share tools in
 * the same commit instead of waiting for an async permission read to finish.
 */
export function ProductionManuscriptDeliveryHub(props: Props) {
  const actorId = useAuthActorId();
  return <ProductionManuscriptDeliveryHubForActor
    key={JSON.stringify([actorId, props.subject])}
    actorId={actorId}
    {...props}
  />;
}

function ProductionManuscriptDeliveryHubForActor({
  actorId,
  projectId,
  subject,
  process,
  onOpenFeedback,
}: Props & { readonly actorId: string | null }) {
  const t = useT();
  const [verification, setVerification] = useState<StudioVirtualSpaceReviewVerification | null>(null);
  const [checking, setChecking] = useState(false);
  const [online, setOnline] = useState(browserOnline);
  const [gateReason, setGateReason] = useState<DeliveryGateReason>(() => actorId ? null : "signed-out");
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  const generation = useRef(0);

  const invalidateAuthority = useCallback((reason: DeliveryGateReason = null) => {
    generation.current += 1;
    setVerification(null);
    setChecking(false);
    setGateReason(reason);
  }, []);

  const verify = useCallback(async (retainCurrent = false) => {
    const own = ++generation.current;
    const sessionRevision = getAuthSessionRevision();
    if (!subject) {
      setVerification(null);
      setChecking(false);
      setGateReason(null);
      return;
    }
    if (!actorId) {
      setVerification(null);
      setChecking(false);
      setGateReason("signed-out");
      return;
    }
    if (!documentVisible()) {
      setVerification(null);
      setChecking(false);
      setGateReason(null);
      return;
    }
    if (!browserOnline()) {
      setOnline(false);
      setVerification(null);
      setChecking(false);
      setGateReason("offline");
      return;
    }
    setOnline(true);
    setGateReason(null);
    if (!retainCurrent) setVerification(null);
    setChecking(true);
    try {
      const result = await verifyStudioVirtualSpaceReviewSubject(subject, "view");
      if (own !== generation.current || sessionRevision !== getAuthSessionRevision()
        || !documentVisible() || !browserOnline()) return;
      if (getAuthUserId() !== actorId) return;
      if (result.ok && result.expiresAt <= Date.now()) {
        setVerification(null);
        setGateReason("expired");
      } else {
        setVerification(result);
      }
    } catch {
      if (own === generation.current && sessionRevision === getAuthSessionRevision()
        && documentVisible() && browserOnline()) {
        setVerification({ ok: false, reason: "unavailable" });
      }
    } finally {
      if (own === generation.current) setChecking(false);
    }
  }, [actorId, subject]);

  useEffect(() => {
    void verify();
    const focus = () => {
      invalidateAuthority();
      void verify();
    };
    const visibility = () => {
      if (!documentVisible()) invalidateAuthority();
      else void verify();
    };
    const offline = () => {
      setOnline(false);
      invalidateAuthority("offline");
    };
    const backOnline = () => {
      setOnline(true);
      invalidateAuthority();
      void verify();
    };
    const sessionPublished = (next: Session) => {
      const nextActor = next?.user.id ?? null;
      if (nextActor !== actorId) {
        invalidateAuthority(nextActor ? null : "signed-out");
        return;
      }
      invalidateAuthority();
      void verify();
    };
    sessionListeners.add(sessionPublished);
    globalThis.addEventListener("focus", focus);
    globalThis.addEventListener("online", backOnline);
    globalThis.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      generation.current += 1;
      sessionListeners.delete(sessionPublished);
      globalThis.removeEventListener("focus", focus);
      globalThis.removeEventListener("online", backOnline);
      globalThis.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [actorId, invalidateAuthority, verify]);

  useEffect(() => {
    if (!verification?.ok) return undefined;
    const ttl = verification.expiresAt - Date.now();
    if (ttl <= 0) {
      invalidateAuthority("expired");
      return undefined;
    }
    const renew = globalThis.setTimeout(() => { void verify(true); }, Math.max(0, ttl - 5_000));
    const expiry = globalThis.setTimeout(() => invalidateAuthority("expired"), ttl);
    return () => {
      globalThis.clearTimeout(renew);
      globalThis.clearTimeout(expiry);
    };
  }, [invalidateAuthority, verification, verify]);

  useEffect(() => {
    if (copyStatus === "idle") return undefined;
    const timeout = window.setTimeout(() => setCopyStatus("idle"), 2_400);
    return () => window.clearTimeout(timeout);
  }, [copyStatus]);

  const copyCurrentWorkspace = async () => {
    if (typeof window === "undefined") return;
    setCopyStatus(await copyPlainText(window.location.href) ? "copied" : "error");
  };

  const reviewApproved = verification?.ok === true && verification.review.status === "approved";
  const canCreateShare = verification?.ok === true && verification.project.access.edit;
  const finalReady = Boolean(process?.approvedRevision);
  const requiredClear = (process?.openRequiredFeedbackCount ?? 0) === 0;
  const headMatchesFinal = Boolean(process?.approvedRevision && !process.hasUnapprovedChanges);

  return <div className="space-y-4" data-production-delivery-hub="">
    <section className="rounded-3xl border border-line bg-card p-4 sm:p-6" aria-labelledby="delivery-hub-title">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-accent">SHARE · DELIVERY · EXPORT</p>
          <h2 id="delivery-hub-title" className="mt-2 text-xl font-bold text-fg">{hubText("링크 공유, 외부 검토, 공식 전달을 구분해요")}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-fg-2">
            {hubText("내부 탐색 URL · 고정 검수 snapshot · 승인 manifest 전달 · 변환 내보내기 4경로를 분리해요.")}
          </p>
        </div>
        <button type="button" onClick={() => void verify()} disabled={checking || !subject || !actorId || !online} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
          <RefreshCcw className={cn("size-4", checking && "animate-spin")} aria-hidden="true" />{" "}{hubText("권한 다시 확인")}
        </button>
      </div>

      <div className="mt-5 grid gap-3 xl:grid-cols-4">
        <ToolCard
          icon={ClipboardCopy}
          eyebrow="INTERNAL URL"
          title={hubText("현재 업무 화면")}
          description={hubText("회차·공정·필터 위치만 복원하며 외부 공유 권한은 부여하지 않아요.")}
        >
          <button type="button" onClick={() => void copyCurrentWorkspace()} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
            {copyStatus === "copied" ? <Check className="size-4 text-good" aria-hidden="true" /> : <Link2 className="size-4" aria-hidden="true" />}
            {copyStatus === "copied" ? hubText("복사됨") : copyStatus === "error" ? t("productionHub.common.copyFailed", "복사하지 못했어요. 직접 복사해 주세요.") : hubText("화면 링크 복사")}
          </button>
        </ToolCard>
        <ToolCard
          icon={ExternalLink}
          eyebrow="IMMUTABLE SHARE"
          title={hubText("외부 검토 링크")}
          description={hubText("현재 HEAD가 아니라 선택한 검수 snapshot의 페이지, 해시, 만료, 워터마크를 고정해요.")}
        >
          <span className={cn(
            "inline-flex min-h-8 items-center rounded-full border px-2.5 text-xs font-bold",
            canCreateShare ? "border-good/35 bg-good/10 text-good" : "border-line bg-raised text-fg-3",
          )}>
            {canCreateShare ? hubText("공유 가능") : hubText("검수본·편집 권한 필요")}
          </span>
        </ToolCard>
        <ToolCard
          icon={Users}
          eyebrow="OFFICIAL DELIVERY"
          title={hubText("공식 전달·수신 확인")}
          description={hubText("승인 원본, 페이지 checksum, 수신자 binding을 manifest로 고정하고 발행, 다운로드, 수신 완료를 따로 기록해요.")}
        >
          <span className={cn(
            "inline-flex min-h-8 items-center rounded-full border px-2.5 text-xs font-bold",
            reviewApproved ? "border-good/35 bg-good/10 text-good" : "border-warn/35 bg-warn/10 text-warn",
          )}>
            {reviewApproved ? hubText("승인본 전달 가능") : hubText("검수 승인 필요")}
          </span>
        </ToolCard>
        <ToolCard
          icon={Download}
          eyebrow="TRANSFORMED EXPORT"
          title={hubText("목적별 내보내기")}
          description={hubText("플랫폼, SNS, 인쇄, PDF, 보관 규격을 사전 검사한 뒤 별도의 변환 작업으로 생성해요.")}
        >
          <span className="inline-flex min-h-8 items-center rounded-full border border-accent/35 bg-accent-soft px-2.5 text-xs font-bold text-accent">{hubText("프로젝트 출력 도구")}</span>
        </ToolCard>
      </div>

      <div className="mt-4 grid gap-4 rounded-2xl border border-line bg-panel p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-accent" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg">{hubText("전달 준비 점검")}</h3>
          </div>
          <DeliveryReadinessVisualMeter
            reviewApproved={reviewApproved}
            steps={[
              { id: "snapshot", shortKo: "스냅샷", shortEn: "Snapshot", ok: Boolean(subject) },
              { id: "feedback", shortKo: "필수수정0", shortEn: "0 Blocker", ok: requiredClear },
              { id: "final", shortKo: "FINAL", shortEn: "FINAL", ok: finalReady },
              { id: "clean-head", shortKo: "변경없음", shortEn: "Clean HEAD", ok: headMatchesFinal },
              { id: "approved", shortKo: "검수승인", shortEn: "Approved", ok: reviewApproved },
              { id: "release", shortKo: "전달기록", shortEn: "Release", ok: Boolean(process?.releaseRevision) },
            ]}
          />
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            <CheckRow ok={Boolean(subject)}>{hubText("고정 검수 snapshot 선택")}</CheckRow>
            <CheckRow ok={requiredClear}>{hubText("열린 필수 수정 0개")}</CheckRow>
            <CheckRow ok={finalReady}>{hubText("승인 FINAL 지정")}</CheckRow>
            <CheckRow ok={headMatchesFinal}>{hubText("FINAL 이후 미승인 변경 없음")}</CheckRow>
            <CheckRow ok={reviewApproved}>{hubText("선택 검수본 승인")}</CheckRow>
            <CheckRow ok={Boolean(process?.releaseRevision)}>{hubText("RELEASE/전달 기록")}</CheckRow>
          </ul>
        </div>
        {!reviewApproved ? <button type="button" onClick={onOpenFeedback} className={buttonClass({ size: "sm", className: "min-h-11" })}>
          {hubText("검수로 이동")}{" "}<PackageCheck className="size-4" aria-hidden="true" />
        </button> : <span className="inline-flex min-h-10 items-center rounded-xl border border-good/35 bg-good/10 px-3 text-sm font-bold text-good">
          <BadgeCheck className="mr-2 size-4" aria-hidden="true" />{" "}{hubText("승인 검수본 준비됨")}
        </span>}
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {copyStatus === "copied" ? hubText("현재 업무 화면 링크를 복사했어요.") : copyStatus === "error" ? t("productionHub.status.workScreenLinkCopyFailed", "현재 업무 화면 링크를 복사하지 못했어요. 주소창의 주소를 직접 복사해 주세요.") : ""}
      </span>
    </section>

    {checking ? <section className="rounded-2xl border border-line bg-card p-5" role="status">
      <LoaderCircle className="mr-2 inline size-4 animate-spin" aria-hidden="true" />{" "}{hubText("고정 검수본과 현재 권한을 확인하고 있어요.")}
    </section> : null}

    {!checking && !subject ? <section className="rounded-2xl border border-dashed border-line bg-card p-8 text-center">
      <FileArchive className="mx-auto size-8 text-fg-3" aria-hidden="true" />
      <h3 className="mt-3 font-bold text-fg">{hubText("공유할 고정 검수본을 먼저 선택하세요")}</h3>
      <p className="mt-1 text-sm text-fg-2">{hubText("편집 중인 HEAD를 바로 외부에 노출하지 않아요. 검수 snapshot을 만든 뒤 피드백 탭에서 선택하세요.")}</p>
      <button type="button" onClick={onOpenFeedback} className={buttonClass({ variant: "outline", size: "sm", className: "mt-4" })}>{hubText("검수본 선택")}</button>
    </section> : null}

    {!checking && subject && gateReason ? <section className="rounded-2xl border border-warn/35 bg-warn/10 p-5" role="alert">
      <h3 className="font-bold text-fg">{gateReason === "offline"
        ? hubText("연결이 끊겨 공유·전달 권한을 숨겼어요")
        : gateReason === "signed-out"
          ? hubText("로그인한 계정으로 다시 확인해야 해요")
          : hubText("권한 확인 시간이 지나 공유·전달 도구를 닫았어요")}</h3>
      <p className="mt-1 text-sm text-fg-2">{gateReason === "offline"
        ? r5CreatorStatusText("r5cat1.creator.deliveryHub.offlineGate", "현재 화면 링크는 복사할 수 있지만, 연결이 복구되어 서버 권한을 다시 읽기 전에는 외부 공유와 공식 전달을 실행하지 않아요.")
        : gateReason === "signed-out"
          ? hubText("고정 검수본의 페이지, 공유 목록과 전달 기록은 로그인 후 서버에서 다시 확인해요.")
          : hubText("고정 revision과 현재 계정 권한을 다시 확인하면 안전하게 이어서 작업할 수 있어요.")}</p>
    </section> : null}

    {!checking && subject && !gateReason && verification && !verification.ok ? <section className="rounded-2xl border border-warn/35 bg-warn/10 p-5" role="alert">
      <h3 className="font-bold text-fg">{hubText("선택한 검수본을 다시 확인해야 해요")}</h3>
      <p className="mt-1 text-sm text-fg-2">{hubText("현재 권한, 고정 revision 또는 원고 해시가 달라 다른 버전으로 자동 대체하지 않았어요.")}</p>
    </section> : null}

    {verification?.ok && canCreateShare ? <Suspense fallback={<p role="status" className="rounded-2xl border border-line bg-card p-4 text-sm">{t("productionHub.delivery.loadingShareTools", "외부 공유 도구를 불러오는 중…")}</p>}>
      <StudioPinnedReviewShareManager verified={verification} />
    </Suspense> : null}

    {verification?.ok && verification.review.status === "approved" ? <Suspense fallback={<p role="status" className="rounded-2xl border border-line bg-card p-4 text-sm">{t("productionHub.delivery.loadingDeliveryTools", "승인본 전달 도구를 불러오는 중…")}</p>}>
      <StudioReviewExport verified={verification} />
    </Suspense> : null}

    <section className="rounded-3xl border border-line bg-card p-4 sm:p-6" aria-labelledby="project-export-title">
      <div className="flex items-center gap-2">
        <FileArchive className="size-5 text-accent" aria-hidden="true" />
        <div>
          <h2 id="project-export-title" className="font-bold text-fg">{hubText("프로젝트 내보내기")}</h2>
          <p className="mt-1 text-xs leading-5 text-fg-2">{hubText("승인 검수본의 원본 ZIP·공식 전달과 별개로, 목적별 변환 프로필을 사용해요.")}</p>
        </div>
      </div>
      <div className="mt-4"><StudioExportPanel projectId={projectId} locale="ko" /></div>
    </section>
  </div>;
}
