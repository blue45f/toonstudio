import { ChevronDown, ChevronRight, FileSpreadsheet, Music2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { FLOW_CLARITY_BGM_7, resolveAtelierClarityHeroLocale } from "@/shared/audio/atelier-clarity-media-packs";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { buttonClass } from "@/shared/components/ui/button-utils";
import {
  creatorRoleDefinition,
  creatorText,
  type CreatorRoleProfile,
} from "@/shared/lib/creator-role-contract";
import {
  getActiveI18nLocale,
  translateBilingualValueForActiveLocale,
} from "@/shared/lib/i18n-bilingual-copy";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import Link from "@/shared/navigation/router-link";

const INSET_MEDIA_OUTLINE =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AccountPage", ko, en);

const ACCOUNT_MORNING_BGM = FLOW_CLARITY_BGM_7[0];
const ACCOUNT_BGM_CAPTIONS = "data:text/vtt;charset=utf-8,WEBVTT%0A%0A00:00.000%20-->%2001:30.000%0AMorning%20Atelier%20Desk%20BGM";

const CARD_FINISHES = [
  { id: "draw" as const, ko: "버밀리온", en: "Vermilion" },
  { id: "3d" as const, ko: "세룰리온", en: "Cerulean" },
  { id: "character" as const, ko: "마리골드", en: "Marigold" },
] as const;

/**
 * `/me` 상단의 소개·BGM·계정 설정 보조 영역을 단일 깊이 닫힌 `<details>`로 접어
 * 첫 화면은 공개 프로필 주 행동과 3개 탭에 집중한다.
 */
export function AccountIntroDisclosure({
  lang,
  subtitle,
  photoDesc,
}: {
  readonly lang: "ko" | "en";
  readonly subtitle: string;
  readonly photoDesc: string;
}) {
  const { isExpert } = useStudioUiExperienceLevel();
  const [open, setOpen] = useState(isExpert);
  const [showBgm, setShowBgm] = useState(false);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const hero = resolveAtelierClarityHeroLocale("account-profile-atelier", lang);

  useEffect(() => {
    setOpen(isExpert);
    if (!isExpert && detailsRef.current) {
      for (const media of detailsRef.current.querySelectorAll("audio, video")) {
        if (media instanceof HTMLMediaElement) media.pause();
      }
    }
  }, [isExpert]);

  return (
    <details
      ref={detailsRef}
      className="group/account-intro mb-5 border-y border-line bg-transparent"
      data-account-intro-disclosure="true"
      open={open}
      onToggle={(event) => {
        const nextOpen = event.currentTarget.open;
        setOpen(nextOpen);
        if (nextOpen) return;
        for (const media of event.currentTarget.querySelectorAll("audio, video")) {
          if (media instanceof HTMLMediaElement) media.pause();
        }
      }}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2.5 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
        <span className="inline-flex min-w-0 items-center gap-2">
          <span>{bi("프로필 안내 · 계정 설정 · BGM", "Profile guide, account settings & BGM")}</span>
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open/account-intro:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div
        data-testid="account-visual-hero"
        className="grid gap-3 border-t border-line/60 py-4 text-sm text-fg-2 [word-break:keep-all]"
      >
        <div className="flex flex-wrap items-start gap-3">
          <img
            src={hero.imageSrc}
            alt={hero.imageAlt}
            width={160}
            height={90}
            loading="lazy"
            decoding="async"
            className={`h-20 w-36 shrink-0 rounded-lg object-cover ${INSET_MEDIA_OUTLINE}`}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="m-0 font-semibold text-fg">{hero.title}</p>
            <p className="m-0 line-clamp-2 text-xs leading-relaxed text-fg-2">{subtitle}</p>
            <p className="m-0 line-clamp-2 text-xs leading-relaxed text-fg-3">{photoDesc}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/settings?view=account#account-security"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
          >
            {bi("계정 설정", "Account settings")}
            <ChevronRight size={14} aria-hidden />
          </Link>
          <button
            type="button"
            data-testid="account-bgm-toggle"
            aria-pressed={showBgm}
            onClick={() => setShowBgm((current) => !current)}
            className={`inline-flex min-h-11 w-fit items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
              showBgm
                ? "border-accent/60 bg-accent-soft text-accent"
                : "border-line bg-panel text-fg hover:border-accent hover:text-accent"
            }`}
          >
            {showBgm ? <X size={14} aria-hidden /> : <Music2 size={14} aria-hidden />}
            {showBgm
              ? bi("작업실 BGM 닫기", "Close atelier BGM")
              : bi(`${ACCOUNT_MORNING_BGM.titleKo} (${ACCOUNT_MORNING_BGM.durationLabel})`, `${ACCOUNT_MORNING_BGM.titleEn} (${ACCOUNT_MORNING_BGM.durationLabel})`)}
          </button>
        </div>
        {showBgm ? (
          <audio controls preload="none" src={ACCOUNT_MORNING_BGM.src} aria-label={bi(ACCOUNT_MORNING_BGM.titleKo, ACCOUNT_MORNING_BGM.titleEn)} className="w-full">
            <track kind="captions" src={ACCOUNT_BGM_CAPTIONS} srcLang={lang} label={bi("연주곡 자막", "Music captions")} />
          </audio>
        ) : null}
      </div>
    </details>
  );
}

/**
 * 프로필 편집의 완성도 지표·빠른 이동·CSV 백업·계정 보안 링크를 단일 깊이 닫힌 `<details>`에 모은다.
 */
export function AccountProfileToolsDisclosure({
  name,
  bio,
  image,
  creatorRoleProfile,
  dirty,
  editingDisabled,
  profileUnavailable,
  onJump,
  onExportCsv,
}: {
  readonly name: string;
  readonly bio: string;
  readonly image: string | null;
  readonly creatorRoleProfile: CreatorRoleProfile;
  readonly dirty: boolean;
  readonly editingDisabled: boolean;
  readonly profileUnavailable: boolean;
  readonly onJump: (id: string) => void;
  readonly onExportCsv: () => void;
}) {
  const { isExpert } = useStudioUiExperienceLevel();
  const [open, setOpen] = useState(isExpert);
  const coreFilled = [name.trim(), bio.trim(), image].filter(Boolean).length;
  const roleFilled = (creatorRoleProfile.primaryRole ? 1 : 0)
    + (creatorRoleProfile.secondaryRoles?.length ?? 0)
    + (creatorRoleProfile.specialties?.length ?? 0);

  useEffect(() => {
    setOpen(isExpert);
  }, [isExpert]);

  return (
    <div className="space-y-4">
      <SurfaceTelemetryAudioHud
        testId="account-profile-telemetry-hud"
        audioButtonTestId="account-profile-telemetry-audio-btn"
        locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
        title={bi("공개 프로필 구성 완성도", "Public profile completeness")}
        summaryBadge={dirty ? bi("변경 사항 있음", "Modified") : bi("저장 완료 상태", "Synced")}
        segments={[
          { id: "core", label: bi("기본 항목", "Core fields"), value: coreFilled, tone: "good" },
          { id: "roles", label: bi("직무·전문", "Roles & specialties"), value: roleFilled, tone: "accent" },
          { id: "pending", label: bi("미저장 변경", "Pending edits"), value: dirty ? 1 : 0, tone: dirty ? "warn" : "cool" },
        ]}
      />
      <details
        className="group/account-profile-tools border-y border-line bg-transparent"
        data-account-profile-tools="true"
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
          <span className="inline-flex min-w-0 items-center gap-2">
            <span>{bi("빠른 이동 · 백업 · 보안", "Quick jumps, backup & security")}</span>
            <span className="text-xs font-normal tabular-nums text-fg-2">
              {bi(`기본 ${coreFilled}/3`, `Core ${coreFilled}/3`)}
            </span>
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open/account-profile-tools:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="space-y-4 border-t border-line/60 py-4">
          <div className="account-profile-jumps" role="group" aria-label={bi("프로필 편집 이동", "Jump to profile section")}>
            <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => onJump("profile-photo-title")} aria-controls="profile-photo-title">{bi("사진", "Photo")}</button>
            <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => onJump("profile-name")} aria-controls="profile-name" disabled={editingDisabled}>{bi("이름·소개", "Name and bio")}</button>
            <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => onJump("profile-role")} aria-controls="profile-role">{bi("직무·협업", "Roles")}</button>
            <button type="button" className="min-h-11 [word-break:keep-all]" onClick={() => onJump("profile-preview-title")} aria-controls="profile-preview-title">{bi("미리보기", "Preview")}<ChevronRight size={15} aria-hidden /></button>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button
              type="button"
              data-testid="account-export-profile-csv"
              disabled={profileUnavailable}
              onClick={onExportCsv}
              className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5 text-xs [word-break:keep-all]" })}
            >
              <FileSpreadsheet size={14} aria-hidden />
              {bi("프로필 백업 CSV", "Export profile CSV")}
            </button>
            <Link
              href="/settings?view=account#account-security"
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 text-xs [word-break:keep-all]" })}
            >
              {bi("설정 계정 탭 열기", "Open account settings")}
              <ChevronRight size={14} aria-hidden />
            </Link>
          </div>
        </div>
      </details>
    </div>
  );
}

/**
 * 3D 크리에이터 명함 프리뷰는 단일 깊이 닫힌 `<details>`에 접어 둔다.
 */
export function AccountCreatorCardDisclosure({
  name,
  bio,
  image,
  fallbackInitial,
  creatorRoleProfile,
  userId,
}: {
  readonly name: string;
  readonly bio: string;
  readonly image: string | null;
  readonly fallbackInitial: string;
  readonly creatorRoleProfile: CreatorRoleProfile;
  readonly userId: string;
}) {
  const { isExpert } = useStudioUiExperienceLevel();
  const [open, setOpen] = useState(isExpert);
  const [finish, setFinish] = useState<"draw" | "3d" | "character">("draw");
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, sx: 30, sy: 24 });
  const locale = getActiveI18nLocale().startsWith("ko") ? "ko" : "en";
  const primaryRole = creatorRoleDefinition(creatorRoleProfile.primaryRole);
  const displayName = name.trim() || bi("크리에이터 이름", "Creator Name");
  const displayBio = bio.trim() || bi("작품 세계와 한 줄 소개가 이 명함에 표시돼요.", "Your one-line bio appears on this public card.");

  useEffect(() => {
    setOpen(isExpert);
  }, [isExpert]);

  return (
    <details
      className="group/account-3d-card border-y border-line bg-transparent"
      data-account-3d-card-disclosure="true"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
        <span>{bi("3D 크리에이터 명함", "3D creator card")}</span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-2 transition-transform duration-150 group-open/account-3d-card:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <section
        aria-label={bi("공개 크리에이터 3D 명함 프리뷰", "Public creator 3D business card preview")}
        data-testid="account-creator-3d-card"
        data-spectrum-domain={finish}
        className="space-y-2.5 pt-2 pb-4"
      >
        <div
          className="atelier-emblem-stage block w-full p-4 text-left"
          style={{ ["--tilt-x" as string]: `${tilt.rx}deg`, ["--tilt-y" as string]: `${tilt.ry}deg`, ["--sheen-x" as string]: `${tilt.sx}%`, ["--sheen-y" as string]: `${tilt.sy}%` }}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const px = (event.clientX - rect.left) / rect.width;
            const py = (event.clientY - rect.top) / rect.height;
            setTilt({ rx: (0.5 - py) * 9, ry: (px - 0.5) * 11, sx: Math.round(px * 100), sy: Math.round(py * 100) });
          }}
          onPointerLeave={() => setTilt({ rx: 0, ry: 0, sx: 30, sy: 24 })}
        >
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-bold uppercase tracking-wide" style={{ color: "var(--spectrum-domain-pigment)" }}>TOONSTUDIO · CREATOR PASS</span>
            <img src="/brand/toonstudio-premium-icons/character.webp" alt="" aria-hidden="true" width={28} height={28} loading="lazy" decoding="async" className="size-7 shrink-0 object-contain" />
          </div>
          <div className="relative z-10 mt-3 flex items-center gap-3">
            {image ? (
              <img src={image} alt="" width={48} height={48} className={`size-12 shrink-0 rounded-full object-cover ${INSET_MEDIA_OUTLINE}`} />
            ) : (
              <span aria-hidden="true" className={`grid size-12 shrink-0 place-items-center rounded-full font-display text-base font-bold ${INSET_MEDIA_OUTLINE}`} style={{ backgroundColor: "var(--spectrum-domain-pigment-soft)", color: "var(--spectrum-domain-pigment)" }}>
                {fallbackInitial}
              </span>
            )}
            <div className="min-w-0 flex-1 [word-break:keep-all]">
              <p className="truncate text-sm font-bold text-fg">{displayName}</p>
              <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-fg-2">{displayBio}</p>
            </div>
          </div>
          <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
            <span className="truncate font-mono text-xs text-fg-3">/u/{userId}</span>
            {creatorRoleProfile.roleVisibility && primaryRole ? (
              <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ backgroundColor: "var(--spectrum-domain-pigment-soft)", color: "var(--spectrum-domain-pigment)" }}>
                {creatorText(primaryRole.label, locale)}
              </span>
            ) : null}
          </div>
        </div>
        <div role="group" aria-label={bi("명함 컬러 안료 선택", "Select card pigment")} className="flex flex-wrap gap-1.5">
          {CARD_FINISHES.map((option) => (
            <button key={option.id} type="button" data-spectrum-domain={option.id} aria-pressed={finish === option.id} onClick={() => setFinish(option.id)} className="atelier-kinetic-pill min-h-11 flex-1 px-2.5 py-2 text-xs [word-break:keep-all]">
              {locale === "ko" ? option.ko : option.en}
            </button>
          ))}
        </div>
      </section>
    </details>
  );
}
