import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Footprints,
  Gamepad2,
  Scale,
  Smartphone,
  Sparkles,
} from "lucide-react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  COMPANION_DEVICES_ROUTE,
  COMPANION_HARDWARE_ITEMS,
  HONEST_COMPARE_ROUTE,
  HONEST_CONTRAST_ROWS,
  TRY_STUDIO_ROUTE,
  type CompanionHardwareItem,
} from "./home-identity-proof-data";
import "./home-identity-proof.css";

function renderDeviceIcon(id: CompanionHardwareItem["id"]) {
  switch (id) {
    case "phone-qr":
      return <Smartphone size={15} aria-hidden="true" />;
    case "foot-pedal":
      return <Footprints size={15} aria-hidden="true" />;
    case "joycon-midi":
      return <Gamepad2 size={15} aria-hidden="true" />;
    case "eink-board":
      return <BookOpen size={15} aria-hidden="true" />;
  }
}

/**
 * 공개 홈(/) 정직한 3행 "왕복 제거" 비교표 + 보조 하드웨어 연결 스트립.
 * 타사가 앞서는 지점을 먼저 밝혀 신뢰를 세운 뒤, 5개 앱 왕복 제거와 기기 우선 저장의 실질 이점을 제시한다.
 */
export function HomeHonestCompareAndDevicesBand() {
  const bi = useBilingualLocalizer("domains.marketing.HomeHonestCompareAndDevicesBand");

  return (
    <section
      className="hip-band"
      data-home-identity-band="honest-compare"
      aria-labelledby="home-honest-compare-title"
    >
      <div className="hip-header">
        <span className="hip-kicker">
          <Scale size={14} aria-hidden="true" />
          {bi("솔직한 3행 비교", "Honest 3-row contrast")}
        </span>
        <h2 id="home-honest-compare-title">
          {bi(
            "타사가 앞서는 점부터 밝히고, 줄어드는 왕복을 보여 드립니다",
            "Clear about where others lead — and where app-hopping disappears",
          )}
        </h2>
        <p>
          {bi(
            "기존 드로잉 도구를 억지로 버릴 필요는 없습니다. ToonStudio는 다섯 개 앱을 오가며 잃어버리던 흐름을 탭 하나로 모읍니다.",
            "You never have to abandon tools you love. ToonStudio consolidates the five-app handoff loop into one browser tab.",
          )}
        </p>
      </div>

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

      <div className="hip-compare-actions">
        <Link href={TRY_STUDIO_ROUTE} className="hip-btn-primary min-h-11">
          {bi("가입 없이 바로 그려보기", "Start drawing without sign-up")}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
        <Link href={HONEST_COMPARE_ROUTE} className="hip-btn-secondary min-h-11">
          <Scale size={15} aria-hidden="true" />
          {bi("경쟁 도구 7종 정직 비교표 보기", "See the honest 7-tool comparison")}
        </Link>
      </div>

      <section className="hip-devices" aria-labelledby="home-companion-devices-title">
        <div className="hip-devices-head">
          <h3 id="home-companion-devices-title">
            {bi("가지고 있는 기기도 보조 작업 도구로 연결됩니다", "Use devices you already own as studio companions")}
          </h3>
          <Link href={COMPANION_DEVICES_ROUTE} className="hip-btn-secondary min-h-11">
            <Sparkles size={14} aria-hidden="true" />
            {bi("내 기기·환경 호환성 확인", "Check device & browser compatibility")}
          </Link>
        </div>
        <ul className="hip-devices-grid">
          {COMPANION_HARDWARE_ITEMS.map((item) => (
            <li key={item.id} className="hip-device-item" data-companion-device={item.id}>
              <strong>
                {renderDeviceIcon(item.id)}
                {bi(item.title.ko, item.title.en)}
              </strong>
              <small>{bi(item.detail.ko, item.detail.en)}</small>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
