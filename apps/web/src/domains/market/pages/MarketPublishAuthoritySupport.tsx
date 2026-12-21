import { FileSpreadsheet, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import type {
  MarketPublishLicenseTierId,
  MarketPublishValidatorTrackId,
} from "./market-publish-preflight-csv";
import type {
  LicenseTierOption,
  MarketPublishTranslate,
  ValidatorTrackOption,
} from "./market-publish-authority-options";

export function PublishStepArt({ children }: { readonly children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-20 items-center justify-center rounded-3xl border border-accent/25 bg-accent/10 text-accent sm:size-24"
    >
      {children}
    </span>
  );
}

export function MetaRow({ label, value, numeric = false }: { label: string; value: string; numeric?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <dt className="text-fg-3">{label}</dt>
      <dd className={cn("text-right font-semibold text-fg", numeric && "tabular-nums")}>{value}</dd>
    </div>
  );
}

export function PublishAuthorityCriteriaAside({ t }: { readonly t: MarketPublishTranslate }) {
  return (
    <aside className="space-y-3 lg:sticky lg:top-24 lg:self-start">
      <details className="rounded-xl border border-line bg-card px-4 py-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
          <ShieldCheck className="size-4 text-good" aria-hidden="true" />
          {t("공개 성공 기준", "What counts as published")}
        </summary>
        <ol className="space-y-2 pb-3 pt-1 text-xs leading-relaxed text-fg-2">
          <li>{t("1. 공개 manifest 계약 검증 통과", "1. Public manifest contract verification passes")}</li>
          <li>{t("2. entry·manifest 무결성 검증 통과", "2. Entry and manifest integrity verification passes")}</li>
          <li>{t("3. 로그인 제작자 권한 확인", "3. Logged-in creator permission confirmed")}</li>
          <li>{t("4. 서버가 immutable 릴리스 ID 반환", "4. Server returns an immutable release ID")}</li>
        </ol>
      </details>
      <details className="rounded-xl border border-line bg-panel px-4 py-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
          {t("초안과 공개 상태 분리", "Drafts are separate from published state")}
        </summary>
        <p className="pb-3 pt-1 text-xs leading-relaxed text-fg-2">
          {t(
            "워크숍 자동 저장, 소스 패키지 생성, 네트워크 실패는 공개 성공이 아니에요. 실패한 요청은 성공 화면이나 공개 상세 링크를 만들지 않아요.",
            "Workshop auto-save, source package creation, and network failures are not publication successes. Failed requests produce no success screen or public detail link.",
          )}
        </p>
      </details>
    </aside>
  );
}

export function MarketPublishPreflightBar({
  t,
  validatorTrack,
  licenseTier,
  validatorTrackOptions,
  licenseTierOptions,
  activeValidatorTrack,
  activeLicenseTier,
  manifestState,
  onSelectTrack,
  onSelectTier,
  onExportCsv,
}: {
  readonly t: MarketPublishTranslate;
  readonly validatorTrack: MarketPublishValidatorTrackId;
  readonly licenseTier: MarketPublishLicenseTierId;
  readonly validatorTrackOptions: readonly ValidatorTrackOption[];
  readonly licenseTierOptions: readonly LicenseTierOption[];
  readonly activeValidatorTrack: ValidatorTrackOption;
  readonly activeLicenseTier: LicenseTierOption;
  readonly manifestState: "empty" | "valid" | "invalid";
  readonly onSelectTrack: (id: MarketPublishValidatorTrackId) => void;
  readonly onSelectTier: (id: MarketPublishLicenseTierId) => void;
  readonly onExportCsv: () => void;
}) {
  return (
    <section
      data-testid="market-publish-rea-preflight-bar"
      aria-label={t(
        "사전 게시 소재 무결성 및 라이선스 점검 체크리스트",
        "Pre-Publish Asset Integrity & License Checklist",
      )}
      className="mt-6 rounded-2xl border border-line bg-panel p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold tracking-wider text-accent uppercase">
            {t(
              "게시 전 점검 · 소재 무결성·사용권 확인",
              "PRE-PUBLISH CHECKLIST · ASSET INTEGRITY & LICENSE",
            )}
          </p>
          <h2 className="mt-1 text-sm font-bold text-fg sm:text-base">
            {t(
              "사전 무결성 점검 항목 & 상업 사용권 범위 안내",
              "Pre-Publish Integrity Checklist & Commercial Seat Scope",
            )}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="market-publish-live-manifest-badge"
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-semibold",
              manifestState === "valid"
                ? "border-good/40 bg-good/10 text-good"
                : manifestState === "invalid"
                  ? "border-warn/40 bg-warn/10 text-warn"
                  : "border-line bg-card text-fg-2",
            )}
          >
            {manifestState === "valid"
              ? t("명세서 검증 통과 · 서버 게시 가능", "Manifest verified · ready to publish")
              : manifestState === "invalid"
                ? t("명세서 오류 수정 필요", "Manifest needs fixes")
                : t("명세서 미입력 · 검수 대기", "No manifest yet · pending review")}
          </span>
          <button
            type="button"
            data-testid="market-publish-export-preflight-csv"
            onClick={onExportCsv}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 text-xs" })}
          >
            <FileSpreadsheet className="size-3.5" aria-hidden="true" />
            {t("사전 검수 CSV", "Export preflight CSV")}
          </button>
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div>
          <p className="mb-1.5 text-xs font-semibold text-fg-2">
            {t("무결성 점검 항목", "Integrity Checklist Item")}
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("무결성 점검 항목", "Integrity Checklist Item")}>
            {validatorTrackOptions.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`market-publish-rea-track-${item.id}`}
                aria-pressed={validatorTrack === item.id}
                onClick={() => onSelectTrack(item.id)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full border px-3 text-xs font-semibold transition-colors",
                  validatorTrack === item.id
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold text-fg-2">
            {t("상업 사용권 라이선스 티어", "Commercial Seat License Tier")}
          </p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("상업 사용권 라이선스 티어", "Commercial Seat License Tier")}>
            {licenseTierOptions.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`market-publish-rea-tier-${item.id}`}
                aria-pressed={licenseTier === item.id}
                onClick={() => onSelectTier(item.id)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full border px-3 text-xs font-semibold transition-colors",
                  licenseTier === item.id
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        data-testid="market-publish-rea-preflight-status"
        className="mt-3 rounded-xl border border-line bg-card px-3.5 py-2.5 text-xs leading-relaxed text-fg-2"
      >
        <span className="font-bold text-fg">{activeValidatorTrack.label}</span>
        {" · "}
        <span>{activeValidatorTrack.checklist}</span>
        {" | "}
        <span className="font-semibold text-accent">{activeLicenseTier.label}</span>
        {" — "}
        <span>{activeLicenseTier.scope}</span>
        {" · "}
        <span className="font-semibold text-fg">
          {manifestState === "valid"
            ? t("현재 명세서 상태: 계약 검증 통과", "Manifest status: contract passed")
            : manifestState === "invalid"
              ? t("현재 명세서 상태: 검증 실패(게시 불가)", "Manifest status: invalid (cannot publish)")
              : t("현재 명세서 상태: 미검증(명세서 입력 필요)", "Manifest status: unverified (manifest required)")}
        </span>
      </div>
    </section>
  );
}
