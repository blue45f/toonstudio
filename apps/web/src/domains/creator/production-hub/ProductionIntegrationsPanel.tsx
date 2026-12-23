import "./production-hub-i18n";
import { Bell, CalendarClock, CreditCard, FileSignature, HardDrive, Mail, ShieldCheck, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PriorityLaneStripSvg } from "./ProductionVisualCharts";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import {
  confirmProductionTossPayment,
  createProductionDocumensoEnvelope,
  createProductionGmailDraft,
  createProductionMailtoDraft,
  disconnectGoogleProduction,
  getGoogleProductionConnectUrl,
  getProductionCalendarEvents,
  getProductionIntegrationCapabilities,
  getProductionProjectBackup,
  getProductionProvenance,
  getProductionSigningPackage,
  productionCalendarIcsUrl,
  productionTaxInvoiceCsvUrl,
  sendProductionIntegrationNotification,
  syncProductionGoogleCalendar,
  uploadProductionGoogleDriveArtifact,
  type ProductionCalendarIntegrationEvent,
  type ProductionGoogleDriveArtifact,
  type ProductionIntegrationCapabilities,
} from "./production-api";
import {
  productionPushSupported,
  subscribeProductionPush,
  unsubscribeProductionPush,
} from "./production-push-client";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { getApiErrorMessage } from "@/platform/api";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, getCurrentUiLocale } from "@/shared/lib/i18n-bilingual-copy";
import { hubText } from "./production-hub-text";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const FIELD_CLASS =
  "min-h-10 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";

function Card({
  title,
  description,
  icon: Icon,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly icon: LucideIcon;
  readonly children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      <h3 className="inline-flex items-center gap-1.5 font-bold text-fg"><Icon className="size-4 text-accent" aria-hidden="true" />{title}</h3>
      <p className="mt-1 text-xs leading-5 text-fg-2">{description}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

type NotificationChannel = "web-push" | "generic-webhook" | "discord" | "ntfy";

const DRIVE_ARTIFACT_LABELS: Readonly<Record<ProductionGoogleDriveArtifact, string>> = {
  "project-backup": "프로젝트 전체 백업 JSON",
  "calendar-ics": "제작 일정 ICS",
  "provenance-json": "출처 증명 JSON",
  "tax-invoice-csv": "청구 준비 CSV",
  "tax-invoice-sheet": "청구 준비 Google Sheet",
};

export function ProductionIntegrationsPanel({
  aggregate,
}: {
  readonly aggregate: ProductionProjectAggregate;
}) {
  const t = useT();
  const [capabilities, setCapabilities] = useState<ProductionIntegrationCapabilities | null>(null);
  const [events, setEvents] = useState<readonly ProductionCalendarIntegrationEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [messageBody, setMessageBody] = useState(`${aggregate.title} 제작 프로젝트의 최신 일정과 검토 항목을 확인해 주세요.`);
  const [notificationChannel, setNotificationChannel] = useState<NotificationChannel>("web-push");
  const [driveArtifact, setDriveArtifact] = useState<ProductionGoogleDriveArtifact>("project-backup");
  const [driveFolderId, setDriveFolderId] = useState("");
  const [driveFileLink, setDriveFileLink] = useState<string | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [signerName, setSignerName] = useState("");
  const [signerEmail, setSignerEmail] = useState("");
  const [signerEmailTouched, setSignerEmailTouched] = useState(false);
  const [distribute, setDistribute] = useState(false);
  const firstInvoice = aggregate.invoices[0] ?? null;
  const [invoiceId, setInvoiceId] = useState(firstInvoice?.id ?? "");
  const [paymentKey, setPaymentKey] = useState("");
  const [orderId, setOrderId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState(String(firstInvoice?.amountMinor ?? ""));
  const availableNotificationChannels = useMemo(() => {
    if (!capabilities) return [] as NotificationChannel[];
    return ([
      ["web-push", capabilities.notifications.webPush],
      ["generic-webhook", capabilities.notifications.genericWebhook],
      ["discord", capabilities.notifications.discord],
      ["ntfy", capabilities.notifications.ntfy],
    ] as const)
      .filter(([, available]) => available)
      .map(([channel]) => channel);
  }, [capabilities]);

  const refresh = async () => {
    const [nextCapabilities, calendar] = await Promise.all([
      getProductionIntegrationCapabilities(aggregate.projectId),
      getProductionCalendarEvents(aggregate.projectId),
    ]);
    setCapabilities(nextCapabilities);
    setEvents(calendar.events);
    if (!availableNotificationChannels.includes(notificationChannel)) {
      const first = ([
        ["web-push", nextCapabilities.notifications.webPush],
        ["generic-webhook", nextCapabilities.notifications.genericWebhook],
        ["discord", nextCapabilities.notifications.discord],
        ["ntfy", nextCapabilities.notifications.ntfy],
      ] as const).find(([, enabled]) => enabled)?.[0];
      if (first) setNotificationChannel(first);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      getProductionIntegrationCapabilities(aggregate.projectId),
      getProductionCalendarEvents(aggregate.projectId),
    ]).then(([nextCapabilities, calendar]) => {
      if (cancelled) return;
      setCapabilities(nextCapabilities);
      setEvents(calendar.events);
    }).catch(async (cause) => {
      if (!cancelled) {
        setError(await getApiErrorMessage(cause, t("productionHub.integrations.loadFailed", "외부 연동 상태를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.")));
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [aggregate.projectId, t]);

  const run = async (key: string, success: string, action: () => Promise<void>) => {
    setBusy(key);
    setNotice(null);
    setError(null);
    try {
      await action();
      setNotice(success);
    } catch (cause) {
      setError(await getApiErrorMessage(cause, t("productionHub.status.integrationActionFailed", "외부 연동 작업을 완료하지 못했어요. 연동 상태를 확인해 주세요.")));
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return <div className="rounded-2xl border border-line bg-card p-5 text-sm text-fg-2">{hubText("무료 외부 연동 상태를 확인하는 중…")}</div>;
  }

  const projectPath = `/production/projects/${encodeURIComponent(aggregate.projectId)}/settings`;
  const emailInput = {
    to: [email.trim()],
    subject: `[${aggregate.title}] 제작 프로젝트 확인 요청`,
    body: messageBody,
  };
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-accent/25 bg-accent-soft/10 p-4">
        <p className="text-sm font-bold text-fg">{hubText("비용 없는 경로를 기본값으로 사용해요.")}</p>
        <p className="mt-1 text-xs leading-5 text-fg-2">
          {hubText("ICS, mailto, Web Push, 직접 웹훅, 해시 증명은 별도 사용료가 없어요. 전자서명은 자체 호스팅을 우선하고, 결제는 테스트 키만 기본 허용해요.")}
        </p>
        {capabilities ? (
          <div className="mt-2 space-y-2">
            <p className="text-xs leading-5 text-fg-3">
              {formatI18nTemplate(hubText("정책 {v0} · 오늘 남은 횟수: Calendar {v1}, Gmail {v2}, Drive {v3}, 알림 {v4}"), { v0: capabilities.costPolicy, v1: capabilities.budget.remaining.googleCalendarSyncs ?? 0, v2: capabilities.budget.remaining.gmailDrafts ?? 0, v3: capabilities.budget.remaining.googleDriveUploads ?? 0, v4: capabilities.budget.remaining.notifications ?? 0 })}
            </p>
            <PriorityLaneStripSvg
              lanes={[
                { label: "Calendar", count: capabilities.budget.remaining.googleCalendarSyncs ?? 0, tone: "cool" },
                { label: "Gmail", count: capabilities.budget.remaining.gmailDrafts ?? 0, tone: "good" },
                { label: "Drive", count: capabilities.budget.remaining.googleDriveUploads ?? 0, tone: "warn" },
                { label: "알림", count: capabilities.budget.remaining.notifications ?? 0, tone: "bad" },
              ]}
            />
          </div>
        ) : null}
      </div>
      {notice ? <p role="status" className="rounded-xl border border-good/30 bg-good/10 px-3 py-2 text-xs text-fg">{notice}</p> : null}
      {error ? <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 px-3 py-2 text-xs text-fg">{error}</p> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={hubText("일정 · Google Calendar")} icon={CalendarClock} description={hubText("모든 마감은 ICS로 즉시 내보내고, 선택적으로 사용자의 Google Calendar에 동기화해요.")}>
          <div className="flex flex-wrap gap-2">
            <a href={productionCalendarIcsUrl(aggregate.projectId)} className={buttonClass({ variant: "outline", size: "sm" })}>
              {hubText("ICS 내려받기")}
            </a>
            {capabilities?.calendar.googleConnected ? (
              <>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => run("calendar-sync", "Google Calendar에 일정을 동기화했어요.", async () => {
                    const result = await syncProductionGoogleCalendar(aggregate.projectId);
                    setNotice(formatI18nTemplate(hubText("{v0}개 일정을 Google Calendar에 동기화했어요."), { v0: String(result.synced) }));
                  })}
                  className={buttonClass({ size: "sm" })}
                >
                  {busy === "calendar-sync" ? hubText("동기화 중…") : hubText("Google 일정 동기화")}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => run("google-disconnect", "Google 연결을 해제했어요.", async () => {
                    await disconnectGoogleProduction(aggregate.projectId);
                    await refresh();
                  })}
                  className={buttonClass({ variant: "quiet", size: "sm" })}
                >
                  {hubText("연결 해제")}
                </button>
              </>
            ) : capabilities?.calendar.googleApiConfigured ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => run("google-connect", "Google 승인 화면으로 이동해요.", async () => {
                  const result = await getGoogleProductionConnectUrl(aggregate.projectId, projectPath);
                  globalThis.location.assign(result.authorizationUrl);
                })}
                className={buttonClass({ size: "sm" })}
              >
                {hubText("Google 연결")}
              </button>
            ) : null}
          </div>
          <div className="mt-3 space-y-2">
            {events.slice(0, 5).map((event) => (
              <div key={event.key} className="flex items-center gap-3 rounded-xl border border-line bg-panel p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-fg">{event.title}</p>
                  <p className="mt-1 text-xs text-fg-3">{new Date(event.startsAt).toLocaleString(getCurrentUiLocale())}</p>
                </div>
                <a href={event.googleCalendarUrl} target="_blank" rel="noreferrer" className={buttonClass({ variant: "quiet", size: "sm" })}>{hubText("추가")}</a>
              </div>
            ))}
            {events.length === 0 ? <p className="text-xs text-fg-3">{t("productionHub.integrations.emptyDeadlines", "등록할 마감 일정이 없어요.")}</p> : null}
          </div>
        </Card>
        <Card title={hubText("이메일 초안")} icon={Mail} description={hubText("메일을 자동 발송하지 않고, mailto 또는 사용자가 연결한 Gmail의 초안으로만 만들어요.")}>
          <label className="text-xs font-bold text-fg-2">
            {hubText("받는 사람")}
            <input
              type="email"
              required
              autoComplete="off"
              aria-invalid={emailTouched && !EMAIL_RE.test(email.trim())}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              onBlur={() => setEmailTouched(true)}
              placeholder="collaborator@example.com"
              className={`${FIELD_CLASS} mt-1`}
            />
          </label>
          <label className="mt-3 block text-xs font-bold text-fg-2">
            {hubText("메시지")}
            <textarea
              value={messageBody}
              onChange={(event) => setMessageBody(event.target.value)}
              rows={5}
              className={`${FIELD_CLASS} mt-1 py-2`}
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!EMAIL_RE.test(email.trim()) || busy !== null}
              onClick={() => run("mailto", "로컬 메일 앱에서 초안을 열었어요.", async () => {
                const result = await createProductionMailtoDraft(aggregate.projectId, emailInput);
                globalThis.location.href = result.url;
              })}
              className={buttonClass({ variant: "outline", size: "sm" })}
            >
              {hubText("mailto 초안")}
            </button>
            <button
              type="button"
              disabled={!EMAIL_RE.test(email.trim()) || !capabilities?.email.googleConnected || busy !== null}
              onClick={() => run("gmail", "Gmail 초안을 만들었어요.", async () => {
                await createProductionGmailDraft(aggregate.projectId, emailInput);
              })}
              className={buttonClass({ size: "sm" })}
            >
              {busy === "gmail" ? t("productionHub.status.creatingDraft", "초안 생성 중…") : hubText("Gmail 초안 만들기")}
            </button>
          </div>
        </Card>

        <Card title={hubText("Google Drive 백업")} icon={HardDrive} description={hubText("앱이 만든 파일만 볼 수 있는 drive.file 최소 권한으로 프로젝트 자료를 보관해요.")}>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr]">
            <label className="text-xs font-bold text-fg-2">
              {hubText("백업 종류")}
              <select
                value={driveArtifact}
                onChange={(event) => setDriveArtifact(event.target.value as ProductionGoogleDriveArtifact)}
                className={`${FIELD_CLASS} mt-1`}
                aria-label={hubText("Google Drive 백업 종류")}
              >
                {Object.entries(DRIVE_ARTIFACT_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-bold text-fg-2">
              {hubText("선택 폴더 ID · 선택 사항")}
              <input
                autoComplete="off" autoCapitalize="none" spellCheck={false}
                value={driveFolderId}
                onChange={(event) => setDriveFolderId(event.target.value)}
                placeholder={hubText("비우면 내 드라이브 최상위")}
                className={`${FIELD_CLASS} mt-1`}
              />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!capabilities?.drive.googleConnected || busy !== null}
              onClick={() => run("drive-upload", "Google Drive에 제작 자료를 보관했어요.", async () => {
                const result = await uploadProductionGoogleDriveArtifact(aggregate.projectId, {
                  artifact: driveArtifact,
                  ...(driveFolderId.trim() ? { folderId: driveFolderId.trim() } : {}),
                });
                setDriveFileLink(result.webViewLink);
                setNotice(formatI18nTemplate(hubText("{v0} 파일을 {v1}했어요."), { v0: result.name, v1: result.created ? "생성" : "갱신" }));
              })}
              className={buttonClass({ size: "sm" })}
            >
              {busy === "drive-upload" ? t("productionHub.status.savingToDrive", "Drive에 저장 중…") : hubText("Google Drive에 저장")}
            </button>
            {!capabilities?.drive.googleConnected && capabilities?.drive.googleApiConfigured ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => run("google-connect-drive", "Google 승인 화면으로 이동해요.", async () => {
                  const result = await getGoogleProductionConnectUrl(aggregate.projectId, projectPath);
                  globalThis.location.assign(result.authorizationUrl);
                })}
                className={buttonClass({ variant: "outline", size: "sm" })}
              >
                {hubText("Google 연결")}
              </button>
            ) : null}
            {driveFileLink ? (
              <a
                href={driveFileLink}
                target="_blank"
                rel="noreferrer"
                className={buttonClass({ variant: "quiet", size: "sm" })}
              >
                {hubText("저장된 파일 열기")}
              </a>
            ) : null}
          </div>
          <p className="mt-3 text-xs leading-5 text-fg-3">
            {hubText("일반 JSON, ICS, CSV는 같은 앱 생성 파일을 갱신해요. Google Sheet 변환은 원본 보존을 위해 새 문서로 만들어요.")}
          </p>
        </Card>

        <Card title={hubText("알림")} icon={Bell} description={hubText("브라우저 알림은 별도 유료 중계 없이 바로 동작하며, Discord·외부 웹훅 연동도 선택할 수 있어요.")}>
          <details className="mb-3 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-3">
            <summary className="min-h-11 content-center cursor-pointer select-none font-semibold text-fg-2 hover:underline">{hubText("알림 연동 방식 상세")}</summary>
            <p className="mt-1 leading-relaxed">{hubText("Web Push(VAPID) 표준과 Discord, ntfy, 서명 검증(HMAC) 웹훅을 지원해요.")}</p>
          </details>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!capabilities?.notifications.webPush || !productionPushSupported() || busy !== null}
              onClick={() => run("push-subscribe", "이 브라우저의 제작 알림을 켰어요.", async () => {
                const publicKey = capabilities?.notifications.vapidPublicKey;
                if (!publicKey) throw new Error(t("productionHub.integrations.noWebPushKey", "Web Push 공개 키가 없어요."));
                await subscribeProductionPush(aggregate.projectId, publicKey);
              })}
              className={buttonClass({ variant: "outline", size: "sm" })}
            >
              {hubText("이 브라우저 알림 켜기")}
            </button>
            <button
              type="button"
              disabled={!productionPushSupported() || busy !== null}
              onClick={() => run("push-unsubscribe", "이 브라우저의 제작 알림을 껐어요.", async () => {
                await unsubscribeProductionPush(aggregate.projectId);
              })}
              className={buttonClass({ variant: "quiet", size: "sm" })}
            >
              {hubText("이 프로젝트 알림 끄기")}
            </button>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[12rem_1fr]">
            <select
              value={notificationChannel}
              onChange={(event) => setNotificationChannel(event.target.value as NotificationChannel)}
              className={FIELD_CLASS}
              aria-label={hubText("알림 채널")}
            >
              {availableNotificationChannels.map((channel) => <option key={channel} value={channel}>{channel}</option>)}
            </select>
            <button
              type="button"
              disabled={availableNotificationChannels.length === 0 || busy !== null}
              onClick={() => run("notification", "테스트 알림을 보냈어요.", async () => {
                await sendProductionIntegrationNotification(aggregate.projectId, {
                  channel: notificationChannel,
                  title: `${aggregate.title} 제작 알림`,
                  body: "외부 연동 테스트 알림이에요.",
                  url: projectPath,
                });
              })}
              className={buttonClass({ size: "sm" })}
            >
              {busy === "notification" ? hubText("전송 중…") : hubText("테스트 알림 보내기")}
            </button>
          </div>
        </Card>
        <Card title={hubText("전자서명 · Documenso")} icon={FileSignature} description={hubText("오픈소스 Documenso 인스턴스 또는 API를 사용해요. 연결되지 않은 경우 PDF를 내려받아 수동 서명하는 흐름을 유지해요.")}>
          <label className="block text-xs font-bold text-fg-2">
            {hubText("계약 PDF")}
            <input
              type="file"
              accept="application/pdf"
              onChange={(event) => setPdfFile(event.target.files?.[0] ?? null)}
              className={`${FIELD_CLASS} mt-1 py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-raised file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-fg`}
            />
          </label>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-bold text-fg-2">
              {hubText("서명자 이름")}
              <input required autoComplete="off" value={signerName} onChange={(event) => setSignerName(event.target.value)} className={`${FIELD_CLASS} mt-1`} />
            </label>
            <label className="text-xs font-bold text-fg-2">
              {hubText("서명자 이메일")}
              <input type="email" required autoComplete="off" aria-invalid={signerEmailTouched && !EMAIL_RE.test(signerEmail.trim())} value={signerEmail} onChange={(event) => setSignerEmail(event.target.value)} onBlur={() => setSignerEmailTouched(true)} className={`${FIELD_CLASS} mt-1`} />
            </label>
          </div>
          <label className="min-h-11 mt-3 flex items-center gap-2 text-xs font-semibold text-fg-2">
            <input type="checkbox" checked={distribute} onChange={(event) => setDistribute(event.target.checked)} />
            {hubText("생성 직후 서명 요청 배포")}
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!capabilities?.signatures.documensoConfigured || !pdfFile || !signerName.trim() || !EMAIL_RE.test(signerEmail.trim()) || busy !== null}
              onClick={() => run("documenso", distribute ? "서명 요청을 만들고 배포했어요." : "서명 문서 초안을 만들었어요.", async () => {
                if (!pdfFile) return;
                await createProductionDocumensoEnvelope(aggregate.projectId, {
                  file: pdfFile,
                  title: `${aggregate.title} 제작 계약`,
                  distribute,
                  recipients: [{ email: signerEmail.trim(), name: signerName.trim(), role: "SIGNER" }],
                });
              })}
              className={buttonClass({ size: "sm" })}
            >
              {busy === "documenso" ? t("productionHub.status.creatingSignatureDocument", "서명 문서 생성 중…") : distribute ? hubText("생성 후 배포") : hubText("서명 초안 만들기")}
            </button>
            <button
              type="button"
              disabled={!capabilities?.signatures.manualSigningPackage || busy !== null}
              onClick={() => run("signing-package", "수동 서명 패키지를 내려받았어요.", async () => {
                const signingPackage = await getProductionSigningPackage(aggregate.projectId);
                downloadJson(`production-${aggregate.projectId}-signing-package.json`, signingPackage);
              })}
              className={buttonClass({ variant: "outline", size: "sm" })}
            >
              {hubText("수동 서명 패키지")}
            </button>
            <span className="text-xs text-fg-3">
              {capabilities?.signatures.documensoConfigured
                ? capabilities.signatures.selfHosted ? hubText("자체 호스팅 연결됨") : hubText("Documenso API 연결됨")
                : hubText("미연결 · 수동 서명 사용")}
            </span>
          </div>
        </Card>

        <Card title={hubText("출처 증명 · 세금계산서 준비")} icon={ShieldCheck} description={hubText("작품 원본 기록, 기여 내역, 권리 정보를 한 번에 파일로 내보내요. 세금계산서 CSV는 발행 완료가 아니라 수동 신고·연동 준비 자료예요.")}>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => run("project-backup", "프로젝트 전체 백업을 내려받았어요.", async () => {
                const backup = await getProductionProjectBackup(aggregate.projectId);
                downloadJson(`production-${aggregate.projectId}-backup.json`, backup);
              })}
              className={buttonClass({ variant: "outline", size: "sm" })}
            >
              {hubText("프로젝트 전체 백업")}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => run("provenance", "출처 증명 내역을 내려받았어요.", async () => {
                const manifest = await getProductionProvenance(aggregate.projectId);
                downloadJson(`production-${aggregate.projectId}-provenance.json`, manifest);
              })}
              className={buttonClass({ variant: "outline", size: "sm" })}
            >
              {hubText("작품 출처 증명 파일 내려받기")}
            </button>
            <a href={productionTaxInvoiceCsvUrl(aggregate.projectId)} className={buttonClass({ variant: "outline", size: "sm" })}>
              {hubText("청구 CSV 내려받기")}
            </a>
          </div>
          <ul className="mt-3 space-y-2 text-xs leading-5 text-fg-2">
            <li className="rounded-xl border border-line bg-panel px-3 py-2">{hubText("• 이 증명 파일은 작업 이력 위변조 여부를 확인하는 용도이며, 공인 인증기관의 전자서명은 아니에요.")}</li>
            <li className="rounded-xl border border-line bg-panel px-3 py-2">{hubText("• CSV 생성만으로 국세청 전자세금계산서가 발행되거나 전송되지 않아요.")}</li>
          </ul>
          <details className="mt-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-3">
            <summary className="min-h-11 content-center cursor-pointer select-none font-semibold text-fg-2 hover:underline">{hubText("증명 기술 방식 상세")}</summary>
            <p className="mt-1 leading-relaxed">{hubText("SHA-256 해시 기반 manifest 포맷으로 내보내며, 외부 신뢰 인증서가 붙은 공개 C2PA 서명과는 구분돼요.")}</p>
          </details>
        </Card>

        <Card title={hubText("결제 검증 · Toss Payments")} icon={CreditCard} description={hubText("기본은 테스트 키만 허용해요. 운영 실결제는 서버에서 별도 명시 승인한 경우에만 열려요.")}>
          {aggregate.invoices.length > 0 ? (
            <div className="space-y-3">
              <label className="block text-xs font-bold text-fg-2">
                {hubText("청구서")}
                <select
                  value={invoiceId}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setInvoiceId(nextId);
                    const invoice = aggregate.invoices.find((entry) => entry.id === nextId);
                    if (invoice) setPaymentAmount(String(invoice.amountMinor));
                  }}
                  className={`${FIELD_CLASS} mt-1`}
                >
                  {aggregate.invoices.map((invoice) => (
                    <option key={invoice.id} value={invoice.id}>{invoice.id} · {invoice.amountMinor.toLocaleString(getCurrentUiLocale())} {invoice.currency}</option>
                  ))}
                </select>
              </label>
              <div className="grid gap-2 sm:grid-cols-3">
                <input autoComplete="off" autoCapitalize="none" spellCheck={false} value={paymentKey} onChange={(event) => setPaymentKey(event.target.value)} placeholder="paymentKey" className={FIELD_CLASS} aria-label="Toss paymentKey" />
                <input autoComplete="off" autoCapitalize="none" spellCheck={false} value={orderId} onChange={(event) => setOrderId(event.target.value)} placeholder="orderId" className={FIELD_CLASS} aria-label="Toss orderId" />
                <input type="number" min={1} step={1} inputMode="numeric" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} placeholder="amount" className={FIELD_CLASS} aria-label="Toss amount" />
              </div>
              <button
                type="button"
                disabled={!paymentKey.trim() || !orderId.trim() || !Number.isSafeInteger(Number(paymentAmount)) || Number(paymentAmount) <= 0 || !["test", "live-explicitly-enabled"].includes(capabilities?.payments.mode ?? "disabled") || busy !== null}
                onClick={() => run("toss", capabilities?.payments.mode === "test" ? "테스트 결제를 검증하고 지급 기록에 반영했어요." : "결제를 검증하고 지급 기록에 반영했어요.", async () => {
                  await confirmProductionTossPayment(aggregate.projectId, {
                    paymentKey: paymentKey.trim(),
                    orderId: orderId.trim(),
                    amount: Number(paymentAmount),
                    invoiceId,
                  });
                })}
                className={buttonClass({ size: "sm" })}
              >
                {busy === "toss" ? hubText("결제 검증 중…") : capabilities?.payments.mode === "test" ? hubText("테스트 결제 검증") : hubText("결제 검증")}
              </button>
              <p className="text-xs text-fg-3">{formatI18nTemplate(hubText("현재 모드: {v0}"), { v0: capabilities?.payments.mode ?? "disabled" })}</p>
              {capabilities?.payments.disabledReason === "production_native_toss_unavailable" ? (
                <p role="status" className="text-xs leading-relaxed text-fg-2">{t("productionHub.integrations.nativeTossUnavailable", "안전한 제작 결제 정산 전환을 준비 중이에요. 기존 지급 기록은 확인할 수 있어요.")}</p>
              ) : null}
            </div>
          ) : <p className="text-xs text-fg-3">{t("productionHub.integrations.emptyInvoices", "검증할 청구서가 없어요.")}</p>}
        </Card>
      </div>
    </div>
  );
}
