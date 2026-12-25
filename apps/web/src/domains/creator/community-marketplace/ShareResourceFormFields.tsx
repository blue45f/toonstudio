import { ExternalLink, LoaderCircle, LogIn, RefreshCw, Send, ShieldCheck } from "lucide-react";
import type { FormEvent } from "react";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { stageCreatorMarketplaceAuthoringHandoff } from "@/shared/lib/creator-marketplace-authoring-workshop";
import { createMarketplaceAuthoringDraftFromStudioCandidate } from "@/shared/lib/creator-marketplace-studio-draft-handoff";
import type {
  CreatorMarketplaceOwnedRelease,
  CreatorMarketplaceResourceLicense,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_RESOURCE_RELEASE_NOTES_MAX_CHARACTERS } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_SEMVER_MAX_CHARACTERS } from "@/shared/lib/creator-marketplace-semver";
import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_MARKETPLACE_REDISTRIBUTION_NOTICE } from "../assets/marketplace-packages";
import { StudioOwnedLifecycleBadge } from "../StudioCommunityMarketplaceLifecycle";
import type { StudioCommunityShareCandidate } from "../workspace/community-marketplace";
import {
  resampleCodecGrainPicture,
  resampleCodecTipPicture,
} from "../workspace/community-marketplace-publish-manifest";
import { sanitizeStudioReturnToPath } from "./paid-resource-gate";
import {
  CONTROL,
  FOCUS,
  LICENSE_OPTIONS,
  localizeText,
  PRIMARY,
  SHARE_KIND_LABEL,
  SHARE_KIND_LABEL_FALLBACK,
  type StudioCommunityT,
} from "./marketplace-constants";

export interface ShareResourceFormFieldsProps {
  readonly t: StudioCommunityT;
  readonly isAuthenticated: boolean;
  readonly releaseVersionInputId: string;
  readonly titleInputId?: string;
  readonly tagsInputId?: string;
  readonly refreshToken: number;
  readonly filterLoadError: string | null;
  readonly creativeLoadError: string | null;
  readonly candidates: readonly StudioCommunityShareCandidate[];
  readonly selectedCandidate: StudioCommunityShareCandidate | null;
  readonly candidateKey: (candidate: StudioCommunityShareCandidate) => string;
  readonly ownedHeadStatus: "idle" | "loading" | "ready" | "error" | "conflict";
  readonly ownedHeadError: string | null;
  readonly ownedHead: CreatorMarketplaceOwnedRelease | null;
  readonly publishTitle?: string;
  readonly titleValid?: boolean;
  readonly tagsInput?: string;
  readonly resourceVersion: string;
  readonly resourceVersionValid: boolean;
  readonly description: string;
  readonly releaseNotes: string;
  readonly license: CreatorMarketplaceResourceLicense;
  readonly containsAi: boolean;
  readonly attributionRequired: boolean;
  readonly attributionText: string;
  readonly ownsRights: boolean;
  readonly notMarketplaceDerivative: boolean;
  readonly ready: boolean;
  readonly publishing: boolean;
  readonly status: { readonly message: string; readonly error: boolean } | null;
  readonly aiIncludedLabel: string;
  readonly ownershipStatement: string;
  readonly derivativeStatement: string;
  readonly onSubmit: (event: FormEvent) => void;
  readonly onSelectCandidate: (candidateKeyValue: string) => void;
  readonly onRefreshCandidates: () => void;
  readonly onRetryOwnedHead: () => void;
  readonly onPublishTitleChange?: (value: string) => void;
  readonly onTagsInputChange?: (value: string) => void;
  readonly onResourceVersionChange: (value: string) => void;
  readonly onDescriptionChange: (value: string) => void;
  readonly onReleaseNotesChange: (value: string) => void;
  readonly onLicenseChange: (value: CreatorMarketplaceResourceLicense) => void;
  readonly onContainsAiChange: (checked: boolean) => void;
  readonly onAttributionTextChange: (value: string) => void;
  readonly onOwnsRightsChange: (checked: boolean) => void;
  readonly onNotDerivativeChange: (checked: boolean) => void;
}

export function ShareResourceFormFields({
  t,
  isAuthenticated,
  releaseVersionInputId,
  titleInputId,
  tagsInputId,
  refreshToken,
  filterLoadError,
  creativeLoadError,
  candidates,
  selectedCandidate,
  candidateKey,
  ownedHeadStatus,
  ownedHeadError,
  ownedHead,
  publishTitle,
  titleValid = true,
  tagsInput,
  resourceVersion,
  resourceVersionValid,
  description,
  releaseNotes,
  license,
  containsAi,
  attributionRequired,
  attributionText,
  ownsRights,
  notMarketplaceDerivative,
  ready,
  publishing,
  status,
  aiIncludedLabel,
  ownershipStatement,
  derivativeStatement,
  onSubmit,
  onSelectCandidate,
  onRefreshCandidates,
  onRetryOwnedHead,
  onPublishTitleChange,
  onTagsInputChange,
  onResourceVersionChange,
  onDescriptionChange,
  onReleaseNotesChange,
  onLicenseChange,
  onContainsAiChange,
  onAttributionTextChange,
  onOwnsRightsChange,
  onNotDerivativeChange,
}: ShareResourceFormFieldsProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-2">
      {!isAuthenticated ? (
        <div className="space-y-2 rounded-lg border border-accent/25 bg-accent-soft/60 p-2.5">
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            로그인하면 내가 만든 브러시·팔레트·필터를 커뮤니티 마켓에 바로 게시하고 버전을 관리할 수 있어요.
          </p>
          <button
            type="button"
            onClick={() => requestAuthModalOpen({
              reason: "protected-action",
              source: "studio-community-publish",
              mode: "login",
            })}
            className={cx("inline-flex w-full items-center justify-center gap-1.5", PRIMARY)}
          >
            <LogIn size={14} aria-hidden />
            로그인하고 게시하기
          </button>
        </div>
      ) : null}
      <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn/10 p-2.5">
        <ShieldCheck size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden />
        <p className="text-xs leading-relaxed text-fg-2">
          {STUDIO_MARKETPLACE_REDISTRIBUTION_NOTICE}
        </p>
      </div>
      {filterLoadError ? (
        <p role="alert" className="rounded-lg border border-bad/25 bg-bad/10 px-2.5 py-2 text-xs text-bad">
          {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "필터 카탈로그 SQL을 읽지 못했어요: ")}{filterLoadError}
        </p>
      ) : null}
      {creativeLoadError ? (
        <p role="alert" className="rounded-lg border border-bad/25 bg-bad/10 px-2.5 py-2 text-xs text-bad">
          {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "브러시·팔레트 SQLite를 읽지 못했어요: ")}{creativeLoadError}
        </p>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
        <select
          value={selectedCandidate ? candidateKey(selectedCandidate) : ""}
          onChange={(event) => onSelectCandidate(event.target.value)}
          aria-label={t("studio.community.share.selectCandidateAria")}
          className={CONTROL}
          disabled={!selectedCandidate}
        >
          {candidates.length === 0
            ? <option value="">{t("studio.community.share.noCandidate")}</option>
            : null}
          {candidates.map((item) => (
            <option key={candidateKey(item)} value={candidateKey(item)}>
              [{localizeText(t, SHARE_KIND_LABEL_FALLBACK[item.kind], SHARE_KIND_LABEL[item.kind])}] {item.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onRefreshCandidates}
          aria-label={t("studio.community.share.refreshCandidatesAria")}
          className={CONTROL}
          data-studio-share-refresh={refreshToken}
        >
          <RefreshCw size={14} aria-hidden />
        </button>
      </div>
      {ownedHeadStatus === "loading" ? (
        <p role="status" className="rounded-lg border border-line bg-card px-2.5 py-2 text-xs text-fg-2">
          {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "이 후보의 현재 릴리스를 확인하는 중…")}
        </p>
      ) : null}
      {ownedHeadStatus === "error" ? (
        <div role="alert" className="rounded-lg border border-bad/25 bg-bad/10 px-2.5 py-2 text-xs text-bad">
          <p>{ownedHeadError}</p>
          <button type="button" onClick={onRetryOwnedHead} className={cx("mt-2", CONTROL)}>
            {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "현재 릴리스 다시 확인")}
          </button>
        </div>
      ) : null}
      {ownedHeadStatus === "conflict" ? (
        <p role="alert" className="rounded-lg border border-bad/25 bg-bad/10 px-2.5 py-2 text-xs leading-relaxed text-bad">
          {ownedHeadError}
        </p>
      ) : null}
      {ownedHeadStatus === "ready" ? (
        <div className="rounded-lg border border-line bg-card px-2.5 py-2 text-xs leading-relaxed text-fg-2">
          {ownedHead ? (
            <>
              <p className="flex flex-wrap items-center gap-1.5">
                <strong className="text-fg">
                  {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "현재 헤드 v")}{ownedHead.resource.resourceVersion}
                </strong>
                <StudioOwnedLifecycleBadge release={ownedHead} />
                <span className="text-fg-3">
                  {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "릴리스 #")}{ownedHead.releaseOrdinal}
                </span>
              </p>
              <p className="mt-1">
                {ownedHead.hidden
                  ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "관리자 검수로 숨겨진 패키지는 숨김이 풀리기 전까지 다시 공개하거나 새 릴리스를 게시할 수 없어요.")
                  : ownedHead.delistedAt
                    ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "목록에서 내린 현재 헤드여도 더 높은 새 버전을 게시하면 이 패키지의 다음 헤드가 돼요.")
                    : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "더 높은 새 버전을 게시하면 이 패키지의 다음 헤드가 돼요.")}
              </p>
            </>
          ) : (
            <p>{translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "이 후보와 정확히 일치하는 기존 packageId가 없어서 v1.0.0을 첫 릴리스로 제안해요.")}</p>
          )}
        </div>
      ) : null}
      {onPublishTitleChange ? (
        <div className="space-y-1">
          <label htmlFor={titleInputId} className="block text-xs font-semibold text-fg-2 [word-break:keep-all]">
            게시 제목
          </label>
          <input
            id={titleInputId}
            value={publishTitle ?? selectedCandidate?.name ?? ""}
            onChange={(event) => onPublishTitleChange(event.target.value)}
            required
            aria-invalid={!titleValid}
            placeholder="마켓에 표시할 리소스 이름"
            className={cx("w-full", CONTROL)}
          />
          {!titleValid ? (
            <p className="text-xs text-bad [word-break:keep-all]">게시할 리소스 제목을 입력해 주세요.</p>
          ) : null}
        </div>
      ) : null}
      {onTagsInputChange ? (
        <div className="space-y-1">
          <label htmlFor={tagsInputId} className="block text-xs font-semibold text-fg-2 [word-break:keep-all]">
            태그 (쉼표·공백 구분, 최대 8개)
          </label>
          <input
            id={tagsInputId}
            value={tagsInput ?? ""}
            onChange={(event) => onTagsInputChange(event.target.value)}
            placeholder="예: 선화, 펜촉, 웹툰"
            className={cx("w-full", CONTROL)}
          />
        </div>
      ) : null}
      <div className="space-y-1">
        <label htmlFor={releaseVersionInputId} className="block text-xs font-semibold text-fg-2">
          {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "릴리스 버전 (SemVer)")}
        </label>
        <input
          id={releaseVersionInputId}
          value={resourceVersion}
          onChange={(event) => onResourceVersionChange(event.target.value)}
          maxLength={CREATOR_MARKETPLACE_SEMVER_MAX_CHARACTERS}
          required
          spellCheck={false}
          autoComplete="off"
          aria-invalid={!resourceVersionValid}
          aria-describedby={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "{v0}-help"), { v0: String(releaseVersionInputId) })}
          placeholder="1.0.1"
          className={cx("w-full font-mono", CONTROL)}
        />
        <p
          id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "{v0}-help"), { v0: String(releaseVersionInputId) })}
          className={cx("text-xs leading-relaxed", resourceVersionValid ? "text-fg-3" : "text-bad")}
        >
          {resourceVersionValid
            ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "기존 패키지의 새 릴리스는 현재 버전보다 높은 SemVer를 입력하세요.")
            : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "1.2.3 또는 1.2.3-rc.1+build.7 형식으로 입력하세요.")}
        </p>
      </div>
      <textarea
        value={description}
        onChange={(event) => onDescriptionChange(Array.from(event.target.value).slice(0, 1_000).join(""))}
        placeholder={t("studio.community.share.descriptionPlaceholder")}
        aria-label={t("studio.community.share.descriptionAria")}
        rows={3}
        className={cx("w-full resize-y rounded-lg border border-line bg-card px-2.5 py-2 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent", FOCUS)}
      />
      <textarea
        value={releaseNotes}
        onChange={(event) => onReleaseNotesChange(Array.from(event.target.value).slice(0, CREATOR_MARKETPLACE_RESOURCE_RELEASE_NOTES_MAX_CHARACTERS).join(""))}
        maxLength={CREATOR_MARKETPLACE_RESOURCE_RELEASE_NOTES_MAX_CHARACTERS}
        placeholder={translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "이번 버전에서 달라진 점 (선택)")}
        aria-label={translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "릴리스 노트 (선택)")}
        rows={3}
        className={cx("w-full resize-y rounded-lg border border-line bg-card px-2.5 py-2 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent", FOCUS)}
      />
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        <select
          value={license}
          onChange={(event) => onLicenseChange(event.target.value as CreatorMarketplaceResourceLicense)}
          aria-label={t("studio.community.share.licenseAria")}
          className={CONTROL}
        >
          {LICENSE_OPTIONS.map((licenseOption) => (
            <option key={licenseOption.value} value={licenseOption.value}>
              {localizeText(t, licenseOption.labelFallback, licenseOption.labelKey)}
            </option>
          ))}
        </select>
        <label className={cx(CONTROL, "flex cursor-pointer items-center justify-between gap-2")}>
          <span>{aiIncludedLabel}</span>
          <input type="checkbox" checked={containsAi} onChange={(event) => onContainsAiChange(event.target.checked)} className="size-4 accent-accent" />
        </label>
      </div>
      {attributionRequired ? (
        <input
          value={attributionText}
          onChange={(event) => onAttributionTextChange(event.target.value.slice(0, 240))}
          placeholder={t("studio.community.share.attributionPlaceholder")}
          aria-label={t("studio.community.share.attributionAria")}
          className={cx("w-full", CONTROL)}
        />
      ) : null}
      <label className={cx(CONTROL, "flex cursor-pointer items-start gap-2 py-2 leading-relaxed")}>
        <input type="checkbox" checked={ownsRights} onChange={(event) => onOwnsRightsChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent" />
        <span>{ownershipStatement}</span>
      </label>
      <label className={cx(CONTROL, "flex cursor-pointer items-start gap-2 py-2 leading-relaxed")}>
        <input type="checkbox" checked={notMarketplaceDerivative} onChange={(event) => onNotDerivativeChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent" />
        <span>{derivativeStatement}</span>
      </label>
      <button type="submit" disabled={!ready} className={cx("w-full", PRIMARY)}>
        {publishing ? <LoaderCircle size={14} className="mr-1 inline animate-spin" aria-hidden /> : <Send size={14} className="mr-1 inline" aria-hidden />}
        {t("studio.community.share.submit")}
      </button>
      {selectedCandidate ? (
        <button
          type="button"
          onClick={() => {
            const draft = createMarketplaceAuthoringDraftFromStudioCandidate(selectedCandidate, {
              resamplePicture: resampleCodecGrainPicture,
              resampleTipPicture: resampleCodecTipPicture,
            });
            stageCreatorMarketplaceAuthoringHandoff(draft);
            if (typeof window !== "undefined") {
              const returnTo = sanitizeStudioReturnToPath(`${window.location.pathname}${window.location.search}`);
              const targetUrl = returnTo
                ? `/market/publish?source=studio&returnTo=${encodeURIComponent(returnTo)}`
                : "/market/publish?source=studio";
              window.location.assign(targetUrl);
            }
          }}
          className={cx("inline-flex w-full items-center justify-center gap-1.5", CONTROL)}
        >
          <ExternalLink size={14} aria-hidden />
          마켓 워크숍에서 상세 편집
        </button>
      ) : null}
      {status ? (
        <p role={status.error ? "alert" : "status"} className={cx("rounded-lg border px-2.5 py-2 text-xs leading-relaxed", status.error ? "border-bad/25 bg-bad/10 text-bad" : "border-good/25 bg-good/10 text-good")}>
          {status.message}
        </p>
      ) : null}
    </form>
  );
}
