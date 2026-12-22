// 사용 환경 안내 — 현재 브라우저 기능 진단(성장·IP 작업대와 같은 판정)과 앱 설치(PWA) 상태, 작업별 권장 환경.
import { Accessibility, AppWindow, BookOpen, Clapperboard, Download, ExternalLink, FileDown, Headphones, MonitorCheck, PenTool, ShieldCheck, Wrench } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { SharePageButton } from "@/shared/components/share-page-button";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { describeEnvironmentCapabilities, detectEnvironmentSupport } from "./environment-capabilities";
import {
  buildEnvironmentDiagnosticsCsv,
  downloadEnvironmentCsv,
  filterEnvironmentCapabilities,
  parseEnvironmentFilterParam,
  type EnvironmentFilter,
} from "./environment-guide-csv";
import { CapabilityBoard, StateDot } from "./EnvironmentCapabilityBoard";
import { CapabilityGrid, PwaStatusPanel } from "./EnvironmentStatus";
import { GrowthIpVisualHeroStrip } from "./GrowthIpVisualHeroStrip";
import { requestPwaInstallMessage, usePwaInstallSnapshot } from "./pwa-status";

const bi = <T,>(ko: T, en: T): T =>
  translateBilingualValueForActiveLocale("CreatorEnvironmentGuidePage", ko, en);
const BUTTON_BASE = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = `${BUTTON_BASE} border-line bg-card text-fg-2 hover:bg-raised hover:text-fg`;

/** 하는 일마다 권하는 환경. */
const RECOMMENDED = [
  { id: "draw", icon: PenTool, title: { ko: "드로잉·3D", en: "Drawing & 3D" }, items: { ko: ["최신 Safari/Chrome/Edge", "펜 입력은 Pointer Events 지원", "3D는 WebGL2 및 하드웨어 가속 권장", "긴 작업 전 로컬 저장공간 확인"], en: ["Current Safari/Chrome/Edge", "Pointer Events for pen input", "WebGL2 + hardware acceleration for 3D", "Check local storage before long sessions"] } },
  { id: "call", icon: Headphones, title: { ko: "음성·화상 협업", en: "Voice & video collaboration" }, items: { ko: ["HTTPS 환경", "카메라·마이크 권한은 필요한 순간에만 허용", "헤드셋 사용 시 에코 감소", "음성 대사 자동재생은 기본 꺼짐"], en: ["HTTPS context", "Grant camera/microphone only when needed", "Headsets reduce echo", "Voice-dialogue autoplay is off by default"] } },
  { id: "storage", icon: ShieldCheck, title: { ko: "저장·오프라인", en: "Storage & offline" }, items: { ko: ["IndexedDB/Service Worker 허용", "시크릿 모드는 장기 작업에 비권장", "업데이트 전 작업 저장", "중요 원본은 별도 백업 유지"], en: ["Allow IndexedDB/Service Worker", "Avoid private mode for long work", "Save before applying updates", "Keep independent backups of important originals"] } },
];

export function CreatorEnvironmentGuidePage() {
  useBilingualI18nRevision();
  useDocumentTitle(bi("사용 환경 안내", "Environment guide"));
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = parseEnvironmentFilterParam(searchParams.get("filter"));
  const support = useMemo(() => detectEnvironmentSupport(), []);
  const capabilities = describeEnvironmentCapabilities(support);
  const filteredCapabilities = useMemo(
    () => filterEnvironmentCapabilities(capabilities, statusFilter),
    [capabilities, statusFilter],
  );
  const pwa = usePwaInstallSnapshot();
  const [notice, setNotice] = useState<string | null>(null);
  // 걸러 보는 주소로 들어오면 자세한 목록부터 연다.
  const [detailOpen, setDetailOpen] = useState(statusFilter !== "all");
  const readyCount = capabilities.filter((item) => item.supported).length;
  const unsupportedCount = capabilities.length - readyCount;

  const selectFilter = (nextFilter: EnvironmentFilter) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextFilter === "all") next.delete("filter");
        else next.set("filter", nextFilter);
        return next;
      },
      { replace: true },
    );
  };

  const install = () => {
    void requestPwaInstallMessage().then(setNotice);
  };

  const exportDiagnosticsCsv = () => {
    const csv = buildEnvironmentDiagnosticsCsv(filteredCapabilities, pwa.status);
    downloadEnvironmentCsv("toonstudio-environment-diagnostics.csv", csv);
  };

  return (
    <Container size="wide" className="break-keep py-4 sm:py-8">
      <SceneHead
        scene="cablecar"
        size="strip"
        title={bi("내 기기 확인", "Check my device")}
        action={{
          label: pwa.status === "installed" ? bi("앱 설치됨", "App installed") : bi("앱 설치", "Install app"),
          icon: Download,
          disabled: pwa.status === "installed",
          onSelect: install,
        }}
        moreLabel={bi("더보기", "More")}
        more={[
          { label: bi("진단 리포트 CSV", "Export diagnostics CSV"), icon: FileDown, disabled: !filteredCapabilities.length, onSelect: exportDiagnosticsCsv },
          { label: bi("제품 영상 보기", "Watch product tour"), icon: Clapperboard, to: "/product-tour" },
          { label: bi("Studio 공식 가이드", "Studio guide"), icon: BookOpen, to: "/studio/manual" },
          { label: bi("접근성 안내", "Accessibility"), icon: Accessibility, to: "/accessibility" },
          { label: bi("PWA·기술 심화", "PWA & technical notes"), icon: Wrench, to: "/about/technology/field-notes" },
          { label: "MDN PWA", icon: ExternalLink, href: "https://developer.mozilla.org/docs/Web/Progressive_web_apps" },
        ]}
      />
      <PageExtra>
        <p className="m-0 text-sm leading-6 text-fg-2">{bi("정해진 권장 사양표 대신, 지금 쓰는 브라우저의 기능을 그 자리에서 확인해요. 권한은 요청하지 않아요.", "Instead of a fixed compatibility table, this checks the browser you are using right now. It does not ask for permissions.")}</p>
        <SharePageButton path="/studio/environment" text={bi("ToonStudio 사용 환경 안내", "ToonStudio environment guide")} description={bi("내 브라우저 기능과 PWA 설치 상태 점검", "Check browser capabilities and PWA install readiness")} label={bi("안내 공유", "Share guide")} className="min-h-11 rounded-xl" />
      </PageExtra>
      <GrowthIpVisualHeroStrip variant="environment" />

      <p role="status" className={notice ? "mt-4 rounded-xl border border-line bg-card px-4 py-3 text-sm leading-6 text-fg" : "sr-only"}>{notice ?? ""}</p>

      <section className="mt-6" aria-labelledby="environment-summary-title">
        <h2 id="environment-summary-title" className="sr-only">{bi("현재 환경 진단", "Current environment")}</h2>
        <CapabilityBoard capabilities={capabilities} open={detailOpen} onToggle={() => setDetailOpen((open) => !open)} controls="environment-details" />
        <div id="environment-details" hidden={!detailOpen}>
          <div role="group" aria-label={bi("진단 상태 필터", "Diagnostic status filter")} className="my-4 flex flex-wrap gap-2">
            {(
              [
                { id: "all", label: `${bi("전체", "All")} ${capabilities.length}` },
                { id: "ready", label: `${bi("사용 가능", "Ready")} ${readyCount}` },
                { id: "unsupported", label: `${bi("확인 필요", "Check")} ${unsupportedCount}` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={statusFilter === item.id}
                onClick={() => selectFilter(item.id)}
                className={statusFilter === item.id ? `${BUTTON} border-accent bg-accent-soft text-fg` : BUTTON}
              >
                {item.label}
              </button>
            ))}
          </div>
          {filteredCapabilities.length > 0 ? (
            <CapabilityGrid capabilities={filteredCapabilities} />
          ) : (
            <p className="m-0 text-sm text-fg-2">{bi("해당하는 항목이 없어요.", "Nothing matches.")}</p>
          )}
        </div>
      </section>

      <div className="mt-6 grid gap-3">
        <SiteDisclosure icon={AppWindow} title={bi("앱으로 쓰기", "Use as an app")} badge={<StateDot on={pwa.status === "installed"} />}>
          <PwaStatusPanel pwa={pwa} onInstall={install} />
        </SiteDisclosure>
        <SiteDisclosure icon={MonitorCheck} title={bi("추천 환경", "Recommended setup")} badge={<span className="text-sm font-semibold tabular-nums text-fg-2">{RECOMMENDED.length}</span>}>
          <div className="grid gap-5 lg:grid-cols-3">
            {RECOMMENDED.map(({ id, icon: Icon, title, items }) => (
              <section key={id}>
                <h3 className="m-0 flex items-center gap-2 font-bold text-fg"><Icon size={18} aria-hidden className="text-accent" />{bi(title.ko, title.en)}</h3>
                <ul className="mb-0 mt-2 grid list-disc gap-1.5 pl-5 text-sm leading-6 text-fg-2">{bi(items.ko, items.en).map((item) => <li key={item}>{item}</li>)}</ul>
              </section>
            ))}
          </div>
        </SiteDisclosure>
      </div>
    </Container>
  );
}
