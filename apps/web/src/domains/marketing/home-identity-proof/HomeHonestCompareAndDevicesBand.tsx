import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Footprints,
  Gamepad2,
  HardDrive,
  Monitor,
  Network,
  Scale,
  ShieldCheck,
  Smartphone,
  Terminal,
} from "lucide-react";

import { useTactileRipple } from "@/shared/hooks/use-tactile-ripple";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  COMPANION_DEVICES_ROUTE,
  COMPANION_HARDWARE_ITEMS,
  CREATOR_ENGINE_BENEFIT_CARDS,
  CREATOR_ENGINE_QUICK_LINKS,
  HOME_GPU_OLLAMA_SPOTLIGHT,
  HONEST_COMPARE_ROUTE,
  HONEST_CONTRAST_ROWS,
  TRY_STUDIO_ROUTE,
  type CompanionHardwareItem,
  type CreatorEngineBenefitCard,
  type CreatorEngineQuickLink,
} from "./home-identity-proof-data";
import "./home-identity-proof.css";

function renderDeviceIcon(id: CompanionHardwareItem["id"]) {
  switch (id) {
    case "phone-qr":
      return <Smartphone size={15} aria-hidden="true" />;
    case "foot-pedal":
      return <Footprints size={15} aria-hidden="true" />;
    case "gamepad-midi":
      return <Gamepad2 size={15} aria-hidden="true" />;
    case "eink-board":
      return <BookOpen size={15} aria-hidden="true" />;
  }
}

function renderEngineBenefitIcon(id: CreatorEngineBenefitCard["id"]) {
  switch (id) {
    case "home-gpu-farm":
      return <Cpu size={16} aria-hidden="true" />;
    case "offline-instant-save":
      return <HardDrive size={16} aria-hidden="true" />;
    case "manuscript-sovereignty":
      return <ShieldCheck size={16} aria-hidden="true" />;
  }
}

function resolveEngineBenefitDomain(id: CreatorEngineBenefitCard["id"]): "3d" | "market" | "character" {
  switch (id) {
    case "home-gpu-farm":
      return "3d";
    case "offline-instant-save":
      return "market";
    case "manuscript-sovereignty":
      return "character";
  }
}

function resolveDeviceDomain(id: CompanionHardwareItem["id"]): "collab" | "draw" | "3d" | "market" {
  switch (id) {
    case "phone-qr":
      return "collab";
    case "foot-pedal":
      return "draw";
    case "gamepad-midi":
      return "3d";
    case "eink-board":
      return "market";
  }
}

function renderQuickLinkIcon(id: CreatorEngineQuickLink["id"]) {
  switch (id) {
    case "infrastructure":
      return <Network size={15} aria-hidden="true" />;
    case "devices":
      return <Smartphone size={15} aria-hidden="true" />;
    case "guides":
      return <BookOpen size={15} aria-hidden="true" />;
  }
}

/**
 * 공개 홈(/) 정직한 3행 "왕복 제거" 비교표 + 창작 엔진 3대 혜택 카드 + 보조 하드웨어 연결 스트립.
 * 전용 앱이 앞서는 지점을 먼저 밝혀 신뢰를 세운 뒤, 여러 앱 왕복 제거와 기기 우선 저장의 실질 이점을 제시한다.
 */
export function HomeHonestCompareAndDevicesBand() {
  const bi = useBilingualLocalizer("domains.marketing.HomeHonestCompareAndDevicesBand");
  const { triggerRipple } = useTactileRipple();

  return (
    <section
      className="hip-band"
      data-home-identity-band="honest-compare"
      aria-labelledby="home-honest-compare-title"
    >
      <div className="hip-header">
        <span className="hip-kicker">
          <CheckCircle2 size={14} aria-hidden="true" />
          {bi("작가가 바로 느끼는 세 가지 변화", "Three shifts creators feel right away")}
        </span>
        <h2 id="home-honest-compare-title">
          {bi(
            "첫 획의 설렘부터 마감까지, 한 작업대에서 끝내는 이유",
            "From the spark of your first line to final delivery — all on one desk",
          )}
        </h2>
        <p>
          {bi(
            "익숙한 작업 방식은 그대로 두고, 3D 구도·작화·식자·팀 피드백을 한 흐름으로 모았습니다.",
            "Keep the tools you love while bringing 3D framing, drawing, lettering, and team feedback into one calm desk.",
          )}
        </p>
      </div>

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 좁은 화면에서 가로 스크롤 비교 목록을 키보드로 탐색할 수 있어야 한다(WCAG 2.1.1). */}
      <div className="hip-scroll-rail" role="region" tabIndex={0} aria-label={bi("정직한 3행 비교 항목", "Honest three-row comparison items")}>
        <ol className="hip-compare-list" aria-label={bi("정직한 3행 비교 항목", "Honest three-row comparison items")}>
          {HONEST_CONTRAST_ROWS.map((row) => (
            <li key={row.id} className="hip-compare-row" data-contrast-kind={row.kind} data-contrast-id={row.id}>
              <div>
                <span className="hip-compare-badge">
                  {row.kind === "competitor-lead"
                    ? <Scale size={13} aria-hidden="true" />
                    : <CheckCircle2 size={13} aria-hidden="true" />}
                  {bi(row.badge.ko, row.badge.en)}
                </span>
              </div>
              <div className="hip-compare-copy">
                <h3>{bi(row.title.ko, row.title.en)}</h3>
                <p>{bi(row.detail.ko, row.detail.en)}</p>
                <p className="hip-compare-note">{bi(row.note.ko, row.note.en)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="hip-compare-actions">
        <Link
          href={TRY_STUDIO_ROUTE}
          className="hip-btn-primary fx-press fx-sheen fx-ripple ink-arrow min-h-11"
          onPointerDown={triggerRipple}
        >
          {bi("가입 없이 바로 그려보기", "Start drawing without sign-up")}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
        <Link
          href={HONEST_COMPARE_ROUTE}
          className="hip-btn-secondary fx-press fx-ripple min-h-11"
          onPointerDown={triggerRipple}
        >
          <Scale size={15} aria-hidden="true" />
          {bi("경쟁 도구 7종 정직 비교표 보기", "See the honest 7-tool comparison")}
        </Link>
      </div>

      <details className="hip-tech-disclosure" data-home-infra-disclosure="true">
        <summary className="hip-tech-disclosure-summary min-h-11">
          <span className="hip-tech-disclosure-copy">
            <strong>{bi("로컬 GPU · 분산 연산 · 보조 기기 자세히 보기", "Explore local GPU, compute & companion devices")}</strong>
            <small>{bi("집 PC GPU 연결, 원고 로컬 보관, 보조 기기 호환성을 필요할 때 확인하세요", "Check home PC GPU offload, local storage, and companion device support when needed")}</small>
          </span>
          <ChevronDown size={16} aria-hidden="true" className="hip-tech-disclosure-chevron" />
        </summary>
        <div className="hip-tech-disclosure-body">
          <section
            className="hip-engine-showcase"
            data-engine-value-showcase=""
            aria-labelledby="home-engine-benefits-title"
          >
        <div className="hip-engine-head">
          <span className="hip-engine-kicker">
            <ShieldCheck size={14} aria-hidden="true" />
            {bi("작업실에서 체감하는 3대 창작 엔진 혜택", "Three studio-ready engine benefits")}
          </span>
          <h3 id="home-engine-benefits-title">
            {bi(
              "내 장비의 성능과 원고 주권을 그대로 지키는 창작 구조",
              "Built around your own hardware performance and manuscript ownership",
            )}
          </h3>
        </div>

        <div className="hip-engine-frame">
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 좁은 화면에서 가로 스크롤 혜택 목록을 키보드로 탐색할 수 있어야 한다(WCAG 2.1.1). */}
          <div className="hip-scroll-rail" role="region" tabIndex={0} aria-label={bi("창작 엔진 3대 핵심 혜택 목록", "Three core studio engine benefits")}>
            <ul
              className="hip-engine-grid"
              aria-label={bi("창작 엔진 3대 핵심 혜택 목록", "Three core studio engine benefits")}
            >
              {CREATOR_ENGINE_BENEFIT_CARDS.map((card, index) => (
                <li
                  key={card.id}
                  className="hip-engine-card fx-lift"
                  data-engine-benefit-card={card.id}
                  data-spectrum-domain={resolveEngineBenefitDomain(card.id)}
                >
                  <div className="hip-engine-card-top">
                    <span className="hip-engine-badge">
                      {renderEngineBenefitIcon(card.id)}
                      <span>{bi(card.badge.ko, card.badge.en)}</span>
                    </span>
                    <span className="hip-engine-index hip-tabular" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  </div>
                  <h4 className="hip-tabular">{bi(card.title.ko, card.title.en)}</h4>
                  <p className="hip-engine-detail">{bi(card.detail.ko, card.detail.en)}</p>
                  <p className="hip-engine-highlight">{bi(card.highlight.ko, card.highlight.en)}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <nav
          className="hip-engine-links"
          aria-label={bi("아키텍처 · 기기 · 기술 매뉴얼 바로가기", "Architecture, devices & technical manual links")}
        >
          {CREATOR_ENGINE_QUICK_LINKS.map((link) => (
            <Link
              key={link.id}
              href={link.href}
              data-engine-quick-link={link.id}
              onPointerDown={triggerRipple}
              className={
                link.primary
                  ? "hip-engine-link hip-engine-link--primary fx-press fx-sheen fx-ripple ink-arrow min-h-11"
                  : "hip-engine-link fx-press fx-ripple ink-arrow min-h-11"
              }
            >
              {renderQuickLinkIcon(link.id)}
              <span>{bi(link.label.ko, link.label.en)}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ))}
        </nav>
      </section>

      <section className="hip-devices" aria-labelledby="home-companion-devices-title">
        <div className="hip-devices-head">
          <h3 id="home-companion-devices-title">
            {bi("가지고 있는 기기도 보조 작업 도구로 연결됩니다", "Use devices you already own as studio companions")}
          </h3>
          <Link href={COMPANION_DEVICES_ROUTE} className="hip-btn-secondary min-h-11">
            <Monitor size={14} aria-hidden="true" />
            {bi("내 기기·환경 호환성 확인", "Check device & browser compatibility")}
          </Link>
        </div>

        <article
          className="hip-gpu-spotlight fx-lift"
          data-home-gpu-spotlight="true"
          data-spectrum-domain="3d"
        >
          <div className="hip-gpu-spotlight-body">
            <span className="hip-engine-badge hip-tabular">
              <Cpu size={15} aria-hidden="true" />
              <span>{bi(HOME_GPU_OLLAMA_SPOTLIGHT.badge.ko, HOME_GPU_OLLAMA_SPOTLIGHT.badge.en)}</span>
            </span>
            <h4 className="hip-tabular">
              {bi(HOME_GPU_OLLAMA_SPOTLIGHT.title.ko, HOME_GPU_OLLAMA_SPOTLIGHT.title.en)}
            </h4>
            <p className="hip-gpu-spotlight-detail">
              {bi(HOME_GPU_OLLAMA_SPOTLIGHT.detail.ko, HOME_GPU_OLLAMA_SPOTLIGHT.detail.en)}
            </p>
            <ul
              className="hip-gpu-spotlight-chips"
              aria-label={bi("집 PC GPU 및 로컬 Ollama 핵심 혜택", "Home PC GPU & local Ollama highlights")}
            >
              {HOME_GPU_OLLAMA_SPOTLIGHT.highlights.map((item) => (
                <li key={item.en} className="hip-gpu-spotlight-chip hip-tabular">
                  {bi(item.ko, item.en)}
                </li>
              ))}
            </ul>
          </div>
          <div className="hip-gpu-spotlight-actions">
            <Link
              href={HOME_GPU_OLLAMA_SPOTLIGHT.primaryCta.href}
              data-home-gpu-spotlight-devices-link="true"
              onPointerDown={triggerRipple}
              className="hip-btn-primary fx-press fx-sheen fx-ripple ink-arrow min-h-11"
            >
              <span>{bi(HOME_GPU_OLLAMA_SPOTLIGHT.primaryCta.label.ko, HOME_GPU_OLLAMA_SPOTLIGHT.primaryCta.label.en)}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link
              href={HOME_GPU_OLLAMA_SPOTLIGHT.secondaryCta.href}
              data-home-gpu-spotlight-integrations-link="true"
              onPointerDown={triggerRipple}
              className="hip-btn-secondary fx-press fx-ripple min-h-11"
            >
              <Terminal size={14} aria-hidden="true" />
              <span>{bi(HOME_GPU_OLLAMA_SPOTLIGHT.secondaryCta.label.ko, HOME_GPU_OLLAMA_SPOTLIGHT.secondaryCta.label.en)}</span>
            </Link>
          </div>
        </article>

        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 좁은 화면에서 가로 스크롤 보조 기기 목록을 키보드로 탐색할 수 있어야 한다(WCAG 2.1.1). */}
        <div className="hip-scroll-rail" role="region" tabIndex={0} aria-label={bi("연결 가능한 보조 기기 목록", "Compatible companion devices")}>
          <ul className="hip-devices-grid">
            {COMPANION_HARDWARE_ITEMS.map((item) => (
              <li
                key={item.id}
                className="hip-device-item"
                data-companion-device={item.id}
                data-spectrum-domain={resolveDeviceDomain(item.id)}
              >
                <strong>
                  {renderDeviceIcon(item.id)}
                  {bi(item.title.ko, item.title.en)}
                </strong>
                <small>{bi(item.detail.ko, item.detail.en)}</small>
              </li>
            ))}
          </ul>
        </div>
      </section>
        </div>
      </details>
    </section>
  );
}
