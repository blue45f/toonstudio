import {
  Edit,
  LoaderCircle,
  PenTool,
  ShieldAlert,
  X,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useInRouterContext, useNavigate, type NavigateFunction } from "react-router-dom";

import { marketAuthorityErrorMessage } from "../models/market-authority";
import { updateCustomPublishedResource } from "../models/market-custom-registry";
import { MARKET_LICENSES } from "../models/market-kind";

import {
  stageCreatorMarketplaceAuthoringHandoff,
  type CreatorMarketplaceAuthoringDraft,
} from "@/shared/lib/creator-marketplace-authoring-workshop";
import {
  CREATOR_MARKETPLACE_RESOURCE_RELEASE_NOTES_MAX_CHARACTERS,
  type CreatorMarketplaceResourceLicense,
  type CreatorMarketplaceResourceManifest,
  type CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import {
  createMarketplaceAuthoringDraftFromPublishedRecord,
  nextPatchSemVer,
} from "@/shared/lib/creator-marketplace-studio-draft-handoff";

import { publishCreatorMarketplaceResource } from "@/platform/creator-marketplace-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useModalFocus } from "@/shared/lib/use-modal-focus";

interface MarketEditResourceModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly record: CreatorMarketplaceResourceRecord;
  readonly onSaved: (updated: CreatorMarketplaceResourceRecord) => void;
  readonly mode?: "local" | "server";
  readonly onOpenWorkshop?: (draft: CreatorMarketplaceAuthoringDraft) => void;
}

export function MarketEditResourceModal(props: MarketEditResourceModalProps) {
  const inRouter = useInRouterContext();
  if (!props.open) return null;
  const modalKey = `${props.record.id}:${props.record.resourceVersion}:${props.mode ?? "local"}`;
  return inRouter ? (
    <MarketEditResourceModalWithRouter key={modalKey} {...props} />
  ) : (
    <MarketEditResourceModalContent key={modalKey} {...props} navigate={null} />
  );
}

function MarketEditResourceModalWithRouter(props: MarketEditResourceModalProps) {
  const navigate = useNavigate();
  return <MarketEditResourceModalContent {...props} navigate={navigate} />;
}

function MarketEditResourceModalContent({
  open,
  onClose,
  record,
  onSaved,
  mode = "local",
  onOpenWorkshop,
  navigate,
}: MarketEditResourceModalProps & { readonly navigate: NavigateFunction | null }) {
  const t = useBilingual("MarketEditResourceModal");
  const isServerRelease = mode === "server";
  const [name, setName] = useState(record.name);
  const [description, setDescription] = useState(record.description ?? "");
  const [tagInput, setTagInput] = useState(record.tags.join(", "));
  const [license, setLicense] = useState<CreatorMarketplaceResourceLicense>(() =>
    record.license === "toonspectrum-standard" ? "toonstudio-standard" : record.license,
  );
  const [attributionText, setAttributionText] = useState(
    () => record.attributionText || record.publisher.name,
  );
  const [bumpVersion, setBumpVersion] = useState(isServerRelease);
  const [newVersion, setNewVersion] = useState(() => nextPatchSemVer(record.resourceVersion));
  const [releaseNotes, setReleaseNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, open, { onEscape: onClose });

  const requiresAttribution = license === "cc-by-4.0" || license === "cc-by-nc-4.0";
  const licenseOptions = MARKET_LICENSES.filter((lic) => {
    if (lic.license === "toonspectrum-standard") return false;
    if (record.provenance.origin === "permissive" && lic.license === "toonstudio-standard") {
      return false;
    }
    return true;
  });

  const handleOpenWorkshop = () => {
    const targetVersion = newVersion.trim() || nextPatchSemVer(record.resourceVersion);
    const draft = createMarketplaceAuthoringDraftFromPublishedRecord(record, targetVersion);
    stageCreatorMarketplaceAuthoringHandoff(draft);
    onClose();
    if (onOpenWorkshop) {
      onOpenWorkshop(draft);
      return;
    }
    navigate?.("/market/publish?source=owned-release");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setErrorMessage(null);

    const parsedTags = tagInput
      .split(",")
      .map((tag) => tag.trim().replace(/^#/u, ""))
      .filter((tag) => tag.length > 0)
      .slice(0, 8);

    const targetVersion = newVersion.trim();
    if ((isServerRelease || bumpVersion) && !/^\d+\.\d+\.\d+$/u.test(targetVersion)) {
      setErrorMessage(
        t(
          "버전 번호는 1.0.1 같은 3자리 숫자 형식이어야 해요.",
          "Version must be a 3-part version string such as 1.0.1.",
        ),
      );
      return;
    }

    if (requiresAttribution && !attributionText.trim()) {
      setErrorMessage(
        t(
          "CC BY 계열 라이선스에는 출처 표시 문구를 입력해야 해요.",
          "Attribution text is required for CC BY licenses.",
        ),
      );
      return;
    }

    setSubmitting(true);
    try {
      const trimmedDescription = description.trim();
      const trimmedReleaseNotes = releaseNotes
        .trim()
        .slice(0, CREATOR_MARKETPLACE_RESOURCE_RELEASE_NOTES_MAX_CHARACTERS);

      if (isServerRelease) {
        const manifest: CreatorMarketplaceResourceManifest = {
          schemaVersion: 1,
          packageId: record.packageId,
          name: name.trim(),
          description: trimmedDescription,
          ...(trimmedReleaseNotes ? { releaseNotes: trimmedReleaseNotes } : {}),
          kind: record.kind,
          resourceVersion: targetVersion,
          minimumStudioVersion: record.minimumStudioVersion,
          tags: parsedTags,
          license,
          attributionText: requiresAttribution
            ? attributionText.trim()
            : record.attributionText,
          containsAi: record.containsAi,
          rightsConfirmed: true,
          provenance: record.provenance,
          compatibility: record.compatibility,
          ...(record.previewRef ? { previewRef: record.previewRef } : {}),
          entries: record.entries,
        };
        const published = await publishCreatorMarketplaceResource(manifest);
        onSaved(published);
        onClose();
        return;
      }

      const mergedDescription = trimmedReleaseNotes
        ? `${trimmedDescription}\n\n[v${targetVersion} 변경사항] ${trimmedReleaseNotes}`.trim().slice(0, 1000)
        : trimmedDescription;

      const updates: Partial<CreatorMarketplaceResourceRecord> = {
        name: name.trim(),
        description: mergedDescription,
        ...(trimmedReleaseNotes ? { releaseNotes: trimmedReleaseNotes } : {}),
        tags: parsedTags,
        license,
        ...(requiresAttribution ? { attributionText: attributionText.trim() } : {}),
        ...(bumpVersion && targetVersion
          ? {
            resourceVersion: targetVersion,
          }
          : {}),
      };

      const updated = updateCustomPublishedResource(record.id, updates);
      if (updated) {
        onSaved(updated);
        onClose();
      } else {
        setErrorMessage(
          t(
            "브라우저 등록 항목을 찾지 못했어요. 서버 게시 패키지는 판매자 센터 관리 탭에서 새 버전으로 배포해 주세요.",
            "Could not find local draft entry. Use Seller Center Package Management to publish a new server release.",
          ),
        );
      }
    } catch (caught) {
      setErrorMessage(
        marketAuthorityErrorMessage(
          caught,
          t(
            "새 버전을 게시하지 못했어요. 버전 번호가 기존보다 높은지 확인해 주세요.",
            "Failed to publish the new release. Ensure the version is higher than previous releases.",
          ),
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="market-edit-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/65 p-4"
    >
      <div className="relative max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-line bg-card shadow-2xl animate-hud-in duration-200">
        <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 id="market-edit-title" className="flex items-center gap-2 text-base font-bold text-fg break-keep">
            <Edit className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <span>
              {isServerRelease
                ? t("새 버전 배포", "Publish new release")
                : t("소재 정보 수정 및 새 버전 배포", "Edit asset & publish new version")}
            </span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg"
          >
            <X className="size-4" aria-hidden="true" />
            <span className="sr-only">{t("닫기", "Close")}</span>
          </button>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="max-h-[80dvh] space-y-4 overflow-y-auto overscroll-contain p-5">
          {errorMessage ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-bad/40 bg-bad/10 px-3.5 py-2.5 text-xs text-fg break-keep"
            >
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          ) : null}

          <div>
            <label htmlFor="edit-asset-name" className="block text-xs font-semibold text-fg">
              {t("소재명", "Asset name")}
            </label>
            <input
              id="edit-asset-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              required
              className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-base text-fg focus:border-accent focus:outline-none sm:text-xs"
            />
          </div>

          <div>
            <label htmlFor="edit-asset-desc" className="block text-xs font-semibold text-fg">
              {t("상세 설명", "Description")}
            </label>
            <textarea
              id="edit-asset-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1000}
              className="mt-1 min-h-24 w-full rounded-xl border border-line bg-panel p-2.5 text-base leading-relaxed text-fg focus:border-accent focus:outline-none sm:text-xs"
            />
          </div>

          <div>
            <label htmlFor="edit-asset-tags" className="block text-xs font-semibold text-fg">
              {t("태그 (쉼표로 구분, 최대 8개)", "Tags (comma-separated, max 8)")}
            </label>
            <input
              id="edit-asset-tags"
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="선화, 펜터치, 3D, 웹툰, 로판"
              className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-base text-fg focus:border-accent focus:outline-none sm:text-xs"
            />
          </div>

          <div>
            <label htmlFor="edit-asset-license" className="block text-xs font-semibold text-fg">
              {t("사용권 라이선스", "Usage license")}
            </label>
            <select
              id="edit-asset-license"
              value={license}
              onChange={(e) => setLicense(e.target.value as CreatorMarketplaceResourceLicense)}
              disabled={record.provenance.origin === "permissive"}
              className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-base text-fg focus:border-accent focus:outline-none disabled:opacity-60 sm:text-xs"
            >
              {licenseOptions.map((lic) => (
                <option key={lic.license} value={lic.license}>
                  {lic.label} ({lic.summary})
                </option>
              ))}
            </select>
          </div>

          {requiresAttribution ? (
            <div>
              <label htmlFor="edit-asset-attribution" className="block text-xs font-semibold text-fg">
                {t("필수 출처 표기 문구", "Required attribution text")}
              </label>
              <input
                id="edit-asset-attribution"
                type="text"
                value={attributionText}
                onChange={(e) => setAttributionText(e.target.value)}
                maxLength={240}
                required
                className="mt-1 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-base text-fg focus:border-accent focus:outline-none sm:text-xs"
              />
            </div>
          ) : null}

          <div className="space-y-3 rounded-xl border border-accent/40 bg-accent/5 p-3.5">
            {isServerRelease ? (
              <p className="text-xs font-bold text-fg break-keep">
                {t(
                  "서버 패키지는 기존 버전을 덮어쓰지 않고 새 버전으로 게시돼요.",
                  "Server packages are immutable; publishing creates a new release version.",
                )}
              </p>
            ) : (
              <label className="flex min-h-11 cursor-pointer select-none items-center gap-2 text-xs font-bold text-fg">
                <input
                  type="checkbox"
                  checked={bumpVersion}
                  onChange={(e) => setBumpVersion(e.target.checked)}
                  className="size-4 shrink-0 rounded border-line accent-accent focus:ring-accent"
                />
                <span>{t("새 버전으로 판올림", "Bump version")}</span>
              </label>
            )}

            {isServerRelease || bumpVersion ? (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-fg-3 tabular-nums">
                    {t(`현재 v${record.resourceVersion} →`, `Current v${record.resourceVersion} →`)}
                  </span>
                  <input
                    type="text"
                    value={newVersion}
                    onChange={(e) => setNewVersion(e.target.value)}
                    placeholder="1.1.0"
                    aria-label={t("새 버전 번호", "New version number")}
                    className="min-h-11 w-32 rounded-lg border border-line bg-panel px-2.5 font-mono text-base font-bold text-accent tabular-nums focus:border-accent focus:outline-none sm:text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="edit-asset-release-notes" className="block text-xs font-semibold text-fg">
                    {t("변경 사항 (업데이트 메모)", "Release notes (changelog)")}
                  </label>
                  <textarea
                    id="edit-asset-release-notes"
                    rows={2}
                    value={releaseNotes}
                    onChange={(e) => setReleaseNotes(e.target.value)}
                    maxLength={CREATOR_MARKETPLACE_RESOURCE_RELEASE_NOTES_MAX_CHARACTERS}
                    placeholder={t(
                      "예: 필압 보정 곡선 최적화 및 3D 뷰포트 은선 렌더링 성능 향상",
                      "e.g. Optimized pressure curve and improved 3D hidden-line performance",
                    )}
                    className="mt-1 min-h-20 w-full rounded-lg border border-line bg-panel p-2.5 text-base text-fg focus:border-accent focus:outline-none sm:text-xs"
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={handleOpenWorkshop}
              disabled={submitting}
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "min-h-11 w-full justify-center gap-1.5 sm:w-auto",
              })}
            >
              <PenTool className="size-3.5 shrink-0" aria-hidden="true" />
              {t("워크숍에서 소재·버전 상세 편집", "Edit asset & version in Workshop")}
            </button>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
              >
                {t("취소", "Cancel")}
              </button>
              <button
                type="submit"
                disabled={submitting || !name.trim()}
                className={buttonClass({
                  variant: "solid",
                  size: "md",
                  className: "min-h-11 gap-1.5 disabled:opacity-40",
                })}
              >
                {submitting ? (
                  <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : null}
                {isServerRelease
                  ? t("새 버전 서버 게시", "Publish new release")
                  : t("수정 사항 저장", "Save changes")}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
