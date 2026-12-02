import "./studio-shell/studio-visual-identity-v2.css";

import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Database,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useServiceCapabilityState } from "@/platform/service-capability-state";
import { useI18n } from "@/shared/lib/i18n";
import { useFirstRunNoticeHeight } from "@/shared/lib/overlay-clearance";

import {
  acknowledgeStudioBetaNotice,
  hasAcknowledgedStudioBetaNotice,
} from "./studio-beta-notice-storage";

interface StudioBetaNoticeGateProps {
  readonly pathname: string;
}

/**
 * Beta notice entry policy: show only on the key entry screens (home and the
 * Studio landing) and remember dismissal per notice revision in localStorage,
 * so the notice never becomes ambient visual noise on working screens.
 */
const BETA_NOTICE_ENTRY_PATHNAMES: ReadonlySet<string> = new Set([
  "/",
  "/studio",
]);

const COPY = {
  ko: {
    badge: "베타 안내",
    title: "툰스튜디오는 현재 베타 테스트 중이에요",
    intro:
      "저장 정책과 기능이 바뀔 수 있어요. 캔버스 작업은 계속할 수 있지만, 중요한 결과물은 따로 백업해 주세요.",
    dataTitle: "저장 데이터 초기화 가능",
    dataBody:
      "테스트나 장애 복구 중에 프로젝트, 설정 같은 데이터가 일부 또는 전부 초기화될 수 있어요.",
    policyTitle: "기능·정책 수시 변경",
    policyBody:
      "기능, 화면 구성, 이용 범위, 운영 정책은 테스트 결과에 따라 자주 바뀔 수 있어요.",
    backupTitle: "중요한 작업은 별도 백업",
    backupBody:
      "원본 파일과 중요한 결과물은 로컬 파일이나 별도 저장소에 반드시 백업해 주세요.",
    acknowledgement:
      "위 내용을 확인했고, 베타 테스트 환경이라는 점을 이해했어요.",
    action: "확인했어요",
    showDetails: "주의사항 자세히",
    hideDetails: "주의사항 접기",
    revision:
      "이 안내는 브라우저마다 한 번만 보여 드리고, 내용이 바뀌면 다시 알려 드려요.",
  },
  en: {
    badge: "BETA TEST",
    title: "ToonStudio is currently in beta testing",
    intro:
      "Storage policies and features may change. You can keep working on the canvas, but keep a separate backup of important results.",
    dataTitle: "Stored data may be reset",
    dataBody:
      "Some or all project and settings data may be reset during testing or incident recovery.",
    policyTitle: "Features and policies may change",
    policyBody:
      "Features, interface structure, availability, and operating policies may change frequently based on test results.",
    backupTitle: "Keep a separate backup",
    backupBody:
      "Back up original files and important results locally or in another storage location.",
    acknowledgement:
      "I understand that this is a beta test environment.",
    action: "I understand",
    showDetails: "Review beta risks",
    hideDetails: "Hide beta risks",
    revision:
      "This notice appears once per browser for the current revision and will appear again when the notice changes.",
  },
} as const;

export function StudioBetaNoticeGate({ pathname }: StudioBetaNoticeGateProps) {
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  const copy = korean ? COPY.ko : COPY.en;
  const eligible = BETA_NOTICE_ENTRY_PATHNAMES.has(pathname);
  // 첫 실행 안내들은 겹쳐 쌓이지 않고 순서대로 보인다: 서비스 연결 준비(웜업) 칩이 떠 있는 동안에는
  // 베타 안내를 열지 않고, 웜업이 끝난 뒤에 연다. 웜업은 길어야 수십 초인 일시 상태라
  // 안내가 사라지는 것이 아니라 늦춰질 뿐이며, 이때가 첫 화면 CTA와 안내가 겹치는 유일한 구간이다.
  const serviceState = useServiceCapabilityState();
  const serviceWarmingUp = serviceState.status === "degraded" && serviceState.warmingUp === true;
  const titleId = useId();
  const detailsId = useId();
  const [open, setOpen] = useState(
    () => eligible && !hasAcknowledgedStudioBetaNotice(),
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const noticeRef = useRef<HTMLElement>(null);
  // 같은 알림 열에 쌓이는 앱 설치 안내가 이 안내 위로 올라가도록 높이를 게시한다(pwa-install-nudge.css).
  useFirstRunNoticeHeight(noticeRef, eligible && open && !serviceWarmingUp);

  useEffect(() => {
    if (!eligible) {
      setOpen(false);
      setDetailsOpen(false);
      return;
    }
    setOpen(!hasAcknowledgedStudioBetaNotice());
  }, [eligible]);

  const acknowledge = () => {
    acknowledgeStudioBetaNotice();
    setOpen(false);
    setDetailsOpen(false);
  };

  if (!eligible || !open || serviceWarmingUp) return null;

  const notices = [
    {
      icon: Database,
      title: copy.dataTitle,
      body: copy.dataBody,
      tone: "border-bad/30 bg-bad/10 text-bad",
    },
    {
      icon: RefreshCw,
      title: copy.policyTitle,
      body: copy.policyBody,
      tone: "border-warning/35 bg-warning-soft text-warning",
    },
    {
      icon: ShieldCheck,
      title: copy.backupTitle,
      body: copy.backupBody,
      tone: "border-accent/30 bg-accent/10 text-accent",
    },
  ] as const;

  const isHomeRoute = pathname === "/";

  return (
    <div
      data-studio-beta-notice-host="true"
      data-studio-beta-notice-surface={isHomeRoute ? "home" : "studio"}
      className="pointer-events-none fixed right-3 bottom-[max(calc(5.75rem+env(safe-area-inset-bottom)),var(--service-status-overlay-clearance,0px))] z-[90] flex justify-end data-[studio-beta-notice-surface=home]:left-3 data-[studio-beta-notice-surface=home]:right-auto data-[studio-beta-notice-surface=home]:justify-start data-[studio-beta-notice-surface=home]:bottom-[max(0.75rem+env(safe-area-inset-bottom),var(--service-status-overlay-clearance,0px))] sm:right-4 sm:data-[studio-beta-notice-surface=home]:left-auto sm:data-[studio-beta-notice-surface=home]:right-4 sm:data-[studio-beta-notice-surface=home]:justify-end md:bottom-[max(1rem,var(--service-status-overlay-clearance,0px))] md:data-[studio-beta-notice-surface=home]:bottom-[max(1rem,var(--service-status-overlay-clearance,0px))]"
    >
      <aside
        ref={noticeRef}
        role="region"
        aria-labelledby={titleId}
        aria-live="polite"
        data-studio-beta-notice="true"
        data-stable-contrast="true"
        data-studio-beta-notice-mode="compact"
        data-studio-beta-notice-expanded={detailsOpen ? "true" : "false"}
        className={
          isHomeRoute && !detailsOpen
            ? "pointer-events-auto flex w-fit max-w-[calc(100vw-5.5rem)] flex-col overflow-hidden rounded-full border border-warning/45 bg-panel/95 text-fg shadow-[0_12px_36px_oklch(0.05_0.02_235/0.42)] backdrop-blur-xl sm:w-[min(24rem,calc(100vw-2rem))] sm:max-w-none sm:rounded-2xl"
            : "pointer-events-auto flex w-[min(22rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-warning/45 bg-panel/95 text-fg shadow-[0_12px_36px_oklch(0.05_0.02_235/0.42)] backdrop-blur-xl sm:w-[min(24rem,calc(100vw-2rem))]"
        }
      >
        <div
          data-studio-beta-notice-bar="true"
          className={
            isHomeRoute && !detailsOpen
              ? "flex min-w-0 items-center justify-between gap-1.5 px-2 py-1 sm:gap-2.5 sm:px-3 sm:py-1.5"
              : "flex min-w-0 items-center justify-between gap-2 px-2.5 py-1.5 sm:gap-2.5 sm:px-3 sm:py-1.5"
          }
        >
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
            <span className="inline-flex w-fit items-center gap-1 rounded-full border border-warning/40 bg-warning-soft px-2 py-0.5 text-[0.68rem] font-black leading-none tracking-[0.04em] text-warning sm:px-1.5 sm:text-[0.62rem]">
              <AlertTriangle size={12} aria-hidden />
              <span className="whitespace-nowrap">{copy.badge}</span>
            </span>
            <h2 id={titleId} className="sr-only">{copy.title}</h2>
            <p
              aria-hidden="true"
              className={
                isHomeRoute
                  ? "hidden truncate text-[0.7rem] font-bold leading-4 text-fg sm:block sm:text-xs [word-break:keep-all]"
                  : "truncate text-[0.7rem] font-bold leading-4 text-fg sm:text-xs [word-break:keep-all]"
              }
            >
              {korean
                ? "데이터 초기화 가능 · 백업 권장"
                : "Beta data may reset · Back up work"}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              aria-expanded={detailsOpen}
              aria-controls={detailsId}
              onClick={() => setDetailsOpen((current) => !current)}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-line bg-card px-0 text-xs font-bold text-fg-2 transition hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-2.5"
            >
              {detailsOpen ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
              <span className="sr-only sm:not-sr-only">{detailsOpen ? copy.hideDetails : copy.showDetails}</span>
            </button>
            <button
              type="button"
              aria-label={copy.action}
              data-studio-beta-notice-acknowledge="true"
              onClick={acknowledge}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-xl bg-accent px-2.5 text-xs font-black text-on-accent shadow-sm transition hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-3"
            >
              <span className="sm:hidden">{korean ? "확인" : "OK"}</span>
              <span className="hidden sm:inline">{copy.action}</span>
            </button>
          </div>
        </div>

        {detailsOpen ? (
          <div id={detailsId} className="grid max-h-[55dvh] gap-2 overflow-y-auto border-t border-line/70 px-3.5 py-3 sm:px-4">
            <p className="text-[0.72rem] leading-5 text-fg-2 [word-break:keep-all]">{copy.intro}</p>
            {notices.map(({ icon: Icon, title, body, tone }) => (
              <section key={title} className="flex gap-2.5 rounded-xl border border-line bg-card/75 p-3">
                <span aria-hidden className={`grid size-8 shrink-0 place-items-center rounded-lg border ${tone}`}>
                  <Icon size={15} />
                </span>
                <div>
                  <h3 className="text-xs font-black text-fg">{title}</h3>
                  <p className="mt-0.5 text-[0.7rem] leading-5 text-fg-2">{body}</p>
                </div>
              </section>
            ))}
            <p className="rounded-xl bg-raised/70 px-3 py-2 text-[0.7rem] font-bold leading-5 text-fg">
              {copy.acknowledgement}
            </p>
            <p className="text-center text-[0.68rem] leading-4 text-fg-2">{copy.revision}</p>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

export default StudioBetaNoticeGate;
