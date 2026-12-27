import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileJson,
  LoaderCircle,
  LogIn,
  Palette,
  PenTool,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { MarketMultiKindManifestBuilder } from "../components/MarketMultiKindManifestBuilder";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { marketSellerMoreItems } from "../components/market-seller-more";
import { MarketSellerCenterTabs } from "../components/MarketSellerCenterTabs";
import { MarketplaceAuthoringWorkshop } from "../components/MarketplaceAuthoringWorkshop";
import {
  marketAuthorityErrorMessage,
  authoringUpdateResourceId,
  parseAuthoritativeMarketManifest,
} from "../models/market-authority";
import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";
import { marketKindMeta, marketLicenseMeta } from "../models/market-kind";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type {
  CreatorMarketplaceResourceIdentity,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { VisualStepGuide } from "@/shared/components/VisualStepGuide";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { normalizeLocaleCode, useI18n, useT } from "@/shared/lib/i18n";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import {
  getCreatorMarketplaceResourceIdentity,
  publishCreatorMarketplaceResource,
} from "@/platform/creator-marketplace-client";
import {
  type MarketPublishLicenseTierId,
  type MarketPublishValidatorTrackId,
  buildPublishPreflightCsv,
} from "./market-publish-preflight-csv";
import {
  getLicenseTierOptions,
  getValidatorTrackOptions,
  parseLicenseTier,
  parseValidatorTrack,
} from "./market-publish-authority-options";
import {
  MarketPublishPreflightBar,
  MetaRow,
  PublishAuthorityCriteriaAside,
  PublishStepArt,
} from "./MarketPublishAuthoritySupport";

const MAX_SOURCE_FILE_BYTES = 512 * 1024;

interface MarketSourceRequest {
  generation: number;
  controller: AbortController | null;
}

function invalidateMarketSourceRequest(request: MarketSourceRequest): number {
  request.generation += 1;
  request.controller?.abort();
  request.controller = null;
  return request.generation;
}

function PublishedStudioVerifyLink({
  record,
  label,
}: {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly label: string;
}) {
  const handoff = useMarketStudioHandoff(record);
  return (
    <Link href={handoff.href} className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
      <Palette className="size-4" aria-hidden="true" />
      {label}
    </Link>
  );
}

export function MarketPublishAuthorityPage() {
  const t = useBilingual("MarketPublishAuthorityPage");
  const isKo = normalizeLocaleCode(useI18n((state) => state.lang)) === "ko";
  const i18nT = useT();
  const authorityTranslate = useMemo(
    () => (key: string, fallback: string, values?: Readonly<Record<string, string | number>>) =>
      values ? i18nT(key, values, fallback) : i18nT(key, fallback),
    [i18nT],
  );
  useDocumentTitle(t("소재 등록 · 툰스튜디오 마켓", "Register asset · ToonStudio Assets"));
  useMetaDescription(
    t(
      "Studio 저작 초안을 이어서 편집하고, 검증 가능한 manifest만 서버 공개 릴리스로 게시하세요.",
      "Continue editing Studio authoring drafts and publish only verifiable manifests as server public releases.",
    ),
  );

  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const requestedSection = searchParams.get("section");
  const section = requestedSection === "workshop" || requestedSection === "publish" ? requestedSection
    : !requestedSection && (searchParams.get("source") === "brush-studio" || searchParams.get("source") === "studio" || searchParams.get("source") === "owned-release" || searchParams.has("resume")) ? "workshop"
      : !requestedSection && (location.hash === "#market-server-publish" || location.hash === "#market-publish-preparation") ? "publish" : "choose";
  const selectSection = (next: "choose" | "workshop" | "publish") => {
    const params = new URLSearchParams(searchParams);
    params.set("section", next);
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { state: location.state, preventScrollReset: true });
  };

  const { data: session, ready, status } = useSession();
  const authenticated = ready && status === "authenticated";
  const userId = authenticated ? session.user.id : null;
  const fileButtonRef = useRef<HTMLButtonElement>(null);
  const [manifestText, setManifestText] = useState("");
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishedRecord, setPublishedRecord] = useState<CreatorMarketplaceResourceRecord | null>(null);
  const [updateParent, setUpdateParent] = useState<CreatorMarketplaceResourceIdentity | null>(null);
  const [parentError, setParentError] = useState<string | null>(null);
  const [parentLookupAttempt, setParentLookupAttempt] = useState(0);
  const [validatorTrack, setValidatorTrack] = useState<MarketPublishValidatorTrackId>(() => parseValidatorTrack(searchParams.get("track")));
  const [licenseTier, setLicenseTier] = useState<MarketPublishLicenseTierId>(() => parseLicenseTier(searchParams.get("tier")));
  const requestRef = useRef<MarketSourceRequest>({ generation: 0, controller: null });
  const updateTarget = authoringUpdateResourceId(manifestText);

  const syncPreflightParams = (nextTrack: MarketPublishValidatorTrackId, nextTier: MarketPublishLicenseTierId) => {
    const params = new URLSearchParams(searchParams);
    if (nextTrack === "csp-layer-lt-compat") params.delete("track");
    else params.set("track", nextTrack);
    if (nextTier === "indie-single") params.delete("tier");
    else params.set("tier", nextTier);
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, { replace: true, state: location.state, preventScrollReset: true });
  };

  const validatorTrackOptions = getValidatorTrackOptions(t);
  const licenseTierOptions = getLicenseTierOptions(t);

  const activeValidatorTrack = validatorTrackOptions.find((item) => item.id === validatorTrack) ?? validatorTrackOptions[0]!;
  const activeLicenseTier = licenseTierOptions.find((item) => item.id === licenseTier) ?? licenseTierOptions[0]!;

  useLayoutEffect(() => {
    const request = requestRef.current;
    invalidateMarketSourceRequest(request);
    setSubmitting(false);
    setPublishedRecord(null);
    setError(null);
    return () => { invalidateMarketSourceRequest(request); };
  }, [userId]);

  useEffect(() => {
    setUpdateParent(null);
    setParentError(null);
    if (!userId || !updateTarget) return;
    let current = true;
    const controller = new AbortController();
    void getCreatorMarketplaceResourceIdentity(updateTarget, controller.signal).then((parent) => {
      if (parent.publisherId !== userId) throw new Error(t("본인이 게시한 소재만 업데이트할 수 있어요.", "You can only update assets you published."));
      if (current) setUpdateParent(parent);
    }).catch((caught: unknown) => {
      if (current) setParentError(marketAuthorityErrorMessage(caught, t("업데이트할 기존 소재를 확인하지 못했어요.", "Could not verify the existing asset to update.")));
    });
    return () => { current = false; controller.abort(); };
  }, [userId, updateTarget, parentLookupAttempt, t]);

  const parsed = useMemo(
    () => parseAuthoritativeMarketManifest(manifestText,
      updateParent?.id === updateTarget && updateParent?.publisherId === userId ? updateParent : null, authorityTranslate),
    [manifestText, updateParent, updateTarget, userId, authorityTranslate],
  );

  function exportPreflightCsv(): void {
    const nowIso = new Date().toISOString();
    const csv = buildPublishPreflightCsv({
      exportedAt: nowIso,
      validatorTrackId: validatorTrack,
      validatorTrackLabel: activeValidatorTrack.label,
      licenseTierId: licenseTier,
      licenseTierLabel: activeLicenseTier.label,
      manifestState: parsed.state,
      manifestMessage: parsed.message,
      sourceFileName: sourceName ?? "",
      updateTargetId: updateTarget ?? "",
      publishedReleaseId: publishedRecord?.id ?? "",
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-publish-preflight-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function beginSourceRequest(): number {
    setSubmitting(false);
    return invalidateMarketSourceRequest(requestRef.current);
  }

  async function loadManifestFile(file: File): Promise<void> {
    const generation = beginSourceRequest();
    setError(null);
    setPublishedRecord(null);
    setManifestText("");
    setSourceName(null);
    if (file.size > MAX_SOURCE_FILE_BYTES) {
      setError(t("공개 manifest JSON은 512KB 이하여야 해요.", "The public manifest JSON must be 512KB or smaller."));
      return;
    }
    if (!/json|toonmarket/iu.test(`${file.type} ${file.name}`)) {
      setError(t("서버 게시 단계에는 JSON manifest 파일을 선택해 주세요.", "Please select a JSON manifest file for the server publish step."));
      return;
    }
    try {
      const source = await file.text();
      if (requestRef.current.generation !== generation) return;
      setManifestText(source);
      setSourceName(file.name);
    } catch (caught) {
      if (requestRef.current.generation !== generation) return;
      setManifestText("");
      setSourceName(null);
      setError(marketAuthorityErrorMessage(caught, t("manifest 파일을 읽지 못했어요.", "Could not read the manifest file.")));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!authenticated || submitting || parsed.state !== "valid") return;

    const generation = beginSourceRequest();
    const controller = new AbortController();
    requestRef.current.controller = controller;
    setSubmitting(true);
    setError(null);
    setPublishedRecord(null);
    try {
      const record = await publishCreatorMarketplaceResource(parsed.manifest, controller.signal);
      if (requestRef.current.generation !== generation) return;
      setPublishedRecord(record);
    } catch (caught) {
      if (requestRef.current.generation !== generation) return;
      setError(marketAuthorityErrorMessage(
        caught,
        t("서버 게시에 실패했어요. 소재는 공개되지 않았어요.", "Server publishing failed. The asset was not made public."),
      ));
    } finally {
      if (requestRef.current.generation === generation) {
        requestRef.current.controller = null;
        setSubmitting(false);
      }
    }
  }

  function startAnotherRelease(): void {
    beginSourceRequest();
    setPublishedRecord(null);
    setManifestText("");
    setSourceName(null);
    setError(null);
    fileButtonRef.current?.focus();
  }

  return (
    <Container size="wide" className="min-w-0 py-4 sm:py-6 [word-break:keep-all]">
      <SceneHead
        scene="stamp"
        size="strip"
        title={t("소재 등록", "Register an asset")}
        corner={<MarketNavHeader className="mb-0" />}
        moreLabel={t("더보기", "More")}
        more={[
          ...(section === "choose" ? [] : [
            { id: "workshop", label: t("초안 만들기", "Make a draft"), icon: PenTool, active: section === "workshop", onSelect: () => selectSection("workshop") },
            { id: "publish", label: t("파일 게시", "Publish a file"), icon: Upload, active: section === "publish", onSelect: () => selectSection("publish") },
            { id: "choose", label: t("처음으로", "Start over"), icon: ArrowLeft, onSelect: () => selectSection("choose") },
          ]),
          ...marketSellerMoreItems(t, "register"),
        ]}
      />
      <MarketSellerCenterTabs activeTab="register" userId={userId} />
      <div className="mb-5">
        <AtelierPageVisualHero
          imageSrc="/brand/atelier-page-heroes/hero-market-authority.webp"
          imageAlt={t(
            "소재 패키지와 명세서 검증 체크리스트가 놓인 마켓 등록 작업대 일러스트",
            "Illustration of an asset registration desk with packages and a verification checklist",
          )}
          eyebrow={t("마켓 등록 · 서버 검증", "Asset publish · server verified")}
          title={t("초안 편집부터 서버 공개까지", "From draft editing to public release")}
          subtitle={t("작업을 선택해 초안을 다듬거나 검증된 명세서 JSON을 게시해요.", "Pick a task to edit a draft or publish a verified manifest JSON.")}
          chips={[
            { label: t("용량 한도", "Size limit"), value: "512KB" },
            {
              label: t("명세서", "Manifest"),
              value: parsed.state === "valid"
                ? t("검증 통과", "Valid")
                : parsed.state === "invalid"
                  ? t("수정 필요", "Invalid")
                  : t("대기", "Pending"),
            },
            {
              label: t("계정", "Account"),
              value: authenticated ? t("로그인됨", "Signed in") : t("로그인 필요", "Sign in"),
            },
          ]}
          disclosureLabel={t("등록·게시 안내 보기", "Registration guide")}
          disclosureCount={2}
        >
          <p>{t("초안을 만들거나, 준비한 파일을 서버에 게시하세요.", "Create a draft or publish a prepared file to the server.")}</p>
          <p>{t("워크숍 초안과 소스 패키지는 공개 릴리스가 아니며, 서버 검증을 통과한 명세서만 공개돼요.", "Workshop drafts and source packages are not public releases — only server-verified manifests go public.")}</p>
        </AtelierPageVisualHero>
      </div>
      <SurfaceTelemetryAudioHud
        testId="market-publish-telemetry-hud"
        locale={isKo ? "ko" : "en"}
        title={t("소재 등록·검증 준비 현황", "Asset registration & verification readiness")}
        summaryBadge={activeValidatorTrack.label}
        className="mb-4"
        segments={[
          { id: "auth", label: t("계정 인증", "Account"), value: authenticated ? 1 : 0, tone: "good" },
          { id: "manifest", label: t("명세서 검증", "Manifest valid"), value: parsed.state === "valid" ? 1 : 0, tone: parsed.state === "invalid" ? "warn" : "accent" },
          { id: "published", label: t("서버 확정", "Published"), value: publishedRecord ? 1 : 0, tone: "cool" },
        ]}
      />
      {section === "choose" ? (
        <PictureGrid label={t("등록 작업 선택", "Choose a registration task")} min="min(22rem, 42%)" className="mt-6">
          <PictureTile scene="desk" ratio="wide" label={t("초안 만들기", "Make a draft")} onSelect={() => selectSection("workshop")} />
          <PictureTile scene="share" ratio="wide" label={t("파일 게시", "Publish a file")} onSelect={() => selectSection("publish")} />
        </PictureGrid>
      ) : null}
      <div id="market-workshop-task" hidden={section !== "workshop"}>
      <section aria-labelledby="market-authoring-workshop-heading" className="mt-5">
        <div className="mb-3 rounded-xl border border-line bg-panel px-4 py-3">
          <h2 id="market-authoring-workshop-heading" className="text-base font-bold text-fg">
            {t("제작 워크숍", "Authoring workshop")}
          </h2>
          <details className="mt-2 rounded-xl border border-line bg-card px-4 py-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center py-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
              {t("워크숍 안내 · 핵심 용어 3개 보기", "Workshop guide & 3 key terms")}
            </summary>
            <p className="pb-3 text-xs leading-relaxed text-fg-2">
              {t("Brush Studio와 Studio에서 전달한 저작 초안을 여기서 이어서 편집해요. 워크숍 초안과 소스 패키지는 공개 릴리스가 아니며, 아래 서버 게시 검증을 통과해야 공개돼요.", "Continue editing the authoring draft delivered from Brush Studio and Studio here. Workshop drafts and source packages are not public releases — they must pass the server publish verification below to go public.")}
            </p>
            <dl className="space-y-2.5 border-t border-line/70 pb-3 pt-2.5 text-xs leading-relaxed">
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold text-fg">{t("초안 전달", "draft transfer")}</dt>
                <dd className="text-fg-2">{t("Brush Studio·Studio에서 만든 초안을 이 워크숍으로 넘겨 이어서 편집하는 것", "Passing a draft made in Brush Studio or Studio to this workshop to continue editing")}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold text-fg">{t("manifest · 공개 명세서", "manifest · public spec")}</dt>
                <dd className="text-fg-2">{t("소재의 이름·종류·사용권·파일 구성을 적은 JSON 문서. 서버가 이 명세서를 검증한 것만 공개해요", "A JSON document describing the asset's name, kind, license, and file contents. Only specs verified by the server are published")}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold text-fg">{t("수정 불가 확정판", "locked final version")}</dt>
                <dd className="text-fg-2">{t("한 번 공개되면 내용을 바꿀 수 없는 확정 버전. 수정은 새 버전으로만 가능해요", "A finalized version that cannot be changed once published. Changes require a new version")}</dd>
              </div>
            </dl>
          </details>
        </div>
        <MarketplaceAuthoringWorkshop
          onApplyToServerPublish={(manifestJson, fileName) => {
            beginSourceRequest();
            setManifestText(manifestJson);
            setSourceName(fileName);
            setPublishedRecord(null);
            setError(null);
            selectSection("publish");
            requestAnimationFrame(() => {
              const target = document.getElementById("market-server-publish");
              if (typeof target?.scrollIntoView === "function") {
                target.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              }
            });
          }}
        />
      </section>

      </div>
      <div id="market-publish-task" hidden={section !== "publish"}>
      <section id="market-server-publish" aria-labelledby="market-server-publish-heading" className="mt-4">
        {publishedRecord ? (
          <div className="mx-auto max-w-2xl rounded-2xl border border-good/40 bg-card p-6 text-center shadow-xl sm:p-8">
            <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-good/15 text-good">
              <CheckCircle2 size={36} aria-hidden="true" />
            </div>
            <h2 id="market-server-publish-heading" className="mt-4 text-xl font-bold text-fg">
              {t("서버 게시가 완료되었어요", "Published to the server")}
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-fg-2">
              {t("서버가 반환한 수정 불가 확정판 ID로 공개 성공을 확정했어요. 브라우저 초안과 패키지 생성 성공만으로는 공개 상태를 만들지 않아요.", "Publication is confirmed by the immutable release ID returned by the server. Browser drafts and package creation alone do not make an asset public.")}
            </p>

            <dl className="mt-5 divide-y divide-line rounded-xl border border-line bg-panel px-4 text-left text-xs">
              <MetaRow label={t("소재", "Asset")} value={publishedRecord.name} />
              <MetaRow label={t("릴리스", "Release")} value={`v${publishedRecord.resourceVersion} · ${publishedRecord.id}`} numeric />
              <MetaRow
                label={t("종류·사용권", "Kind · License")}
                value={`${marketKindMeta(publishedRecord.kind).label} · ${marketLicenseMeta(publishedRecord.license).label}`}
              />
            </dl>

            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <Link href={`/market/resource/${encodeURIComponent(publishedRecord.id)}`} className={buttonClass({ variant: "solid", size: "md", className: "min-h-11" })}>
                {t("공개 상세 보기", "View public details")}
              </Link>
              <PublishedStudioVerifyLink record={publishedRecord} label={t("Studio에서 검증", "Verify in Studio")} />
            </div>
            <button type="button" onClick={startAnotherRelease} className={buttonClass({ variant: "ghost", size: "sm", className: "mt-3 min-h-11" })}>
              {t("다른 릴리스 게시", "Publish another release")}
            </button>
          </div>
        ) : (
          <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <form onSubmit={(event) => void handleSubmit(event)} className="min-w-0 rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 id="market-server-publish-heading" className="text-2xl font-bold text-fg">
                    {t("검증된 공개 명세서 게시", "Publish a verified manifest")}
                  </h2>
                  <details className="mt-2 rounded-xl border border-line bg-panel px-3">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
                      {t("서버 게시 기준 안내", "Server publish criteria")}
                    </summary>
                    <p className="max-w-2xl pb-3 text-sm leading-relaxed text-fg-2">
                      {t("Studio 런타임 계약에 맞는 공개 manifest JSON을 불러와요. 계약 검증과 서버 게시가 모두 성공한 경우에만 공개 완료로 표시돼요.", "Load a public manifest JSON that matches the Studio runtime contract. It is marked as published only when both contract verification and server publishing succeed.")}
                    </p>
                  </details>
                </div>
                <Link href="/studio?assetMarket=community&communityView=share" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
                  {t("Studio에서 패키지 만들기", "Build a package in Studio")}
                </Link>
              </div>

              <div className="mt-6 rounded-xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <FileJson className="size-5 text-accent" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-fg">{sourceName ?? t("공개 명세서(.toonmarket.json) 파일", "Public manifest (.toonmarket.json) file")}</p>
                      <p className="text-xs text-fg-3">{t("권장 확장자: .toonmarket.json · 최대 512KB", "Recommended extension: .toonmarket.json · max 512KB")}</p>
                    </div>
                  </div>
                  <button
                    ref={fileButtonRef}
                    type="button"
                    onClick={() => document.getElementById("market-authority-manifest-file")?.click()}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                  >
                    <Upload className="size-4" aria-hidden="true" />
                    {t("파일 선택", "Choose file")}
                  </button>
                </div>
                <input
                  id="market-authority-manifest-file"
                  type="file"
                  accept=".json,.toonmarket,application/json"
                  aria-label={t("공개 명세서(.toonmarket.json) 파일 선택", "Choose public manifest (.toonmarket.json) file")}
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (file) { selectSection("publish"); void loadManifestFile(file); }
                    event.currentTarget.value = "";
                  }}
                />
              </div>

              <details className="mt-5 rounded-xl border border-line bg-panel px-4 py-1">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden">
                  <span>{t("고급: 원본 JSON 직접 편집", "Advanced: Edit raw JSON directly")}</span>
                  <span className="text-xs font-medium text-fg-3">{manifestText ? t("입력됨", "Filled") : t("선택", "Optional")}</span>
                </summary>
                <div className="pb-4 pt-2">
                  <label htmlFor="market-authority-manifest" className="block text-sm font-semibold text-fg">
                    {t("공개 Manifest JSON", "Public manifest JSON")}
                  </label>
                  <textarea
                    id="market-authority-manifest"
                    rows={12}
                    value={manifestText}
                    spellCheck={false}
                    onChange={(event) => {
                      beginSourceRequest();
                      setManifestText(event.target.value);
                      setSourceName(null);
                      setPublishedRecord(null);
                      setError(null);
                    }}
                    placeholder={t("아래 게시 준비 도구에서 만들거나 Studio에서 내보낸 공개 명세서 JSON을 붙여넣으세요.", "Generate in the preparation builder below or paste the public spec JSON exported from Studio.")}
                    className="mt-2 min-h-[16rem] w-full resize-y rounded-xl border border-line bg-canvas p-4 font-mono text-base leading-relaxed text-fg outline-none transition-colors focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 sm:text-xs"
                    aria-describedby="market-authority-validation"
                  />
                </div>
              </details>

              <div
                id="market-authority-validation"
                role="status"
                className={cn(
                  "mt-3 rounded-lg border px-3 py-2.5 text-xs leading-relaxed",
                  parsed.state === "valid"
                    ? "border-good/40 bg-good/10 text-good"
                    : parsed.state === "invalid"
                      ? "border-warn/40 bg-warn/10 text-fg-2"
                      : "border-line bg-panel text-fg-3",
                )}
              >
                {parsed.message}
              </div>

              {parentError && updateTarget ? (
                <div role="alert" className="mt-3 rounded-lg border border-warn/40 p-3 text-xs text-fg-2">
                  <p>{parentError}</p>
                  <button type="button" className={buttonClass({ variant: "ghost", size: "sm", className: "mt-2 min-h-11" })}
                    onClick={() => setParentLookupAttempt((attempt) => attempt + 1)}>
                    {t("업데이트 대상 다시 확인", "Re-check update target")}
                  </button>
                </div>
              ) : null}

              {error ? (
                <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm text-fg">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">{t("게시되지 않았어요", "Not published")}</p>
                    <p className="mt-1 text-xs leading-relaxed text-fg-2">{error}</p>
                  </div>
                </div>
              ) : null}

              {!ready ? (
                <p role="status" className="mt-4 text-xs text-fg-3">{t("로그인 세션을 확인하고 있어요.", "Checking your login session.")}</p>
              ) : !authenticated ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm text-fg">
                  <div>
                    <p className="font-semibold">{t("로그인이 필요해요", "Login required")}</p>
                    <p className="mt-1 text-xs leading-relaxed text-fg-2">
                      {t("입력한 JSON은 화면에 유지되지만 로그인 전에는 서버 공개 게시를 실행하지 않아요.", "The JSON you entered stays on screen, but server publishing will not run until you log in.")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      requestAuthModalOpen({
                        reason: "protected-action",
                        source: "market-publish",
                        mode: "login",
                      })
                    }
                    className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 shrink-0 gap-1.5" })}
                  >
                    <LogIn className="size-4" aria-hidden="true" />
                    {t("로그인하기", "Sign in")}
                  </button>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={!authenticated || submitting || parsed.state !== "valid"}
                className={buttonClass({ variant: "solid", size: "md", className: "mt-5 min-h-11 w-full disabled:cursor-not-allowed disabled:opacity-45" })}
              >
                {submitting ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ShieldCheck className="size-4" aria-hidden="true" />}
                {submitting ? t("서버에서 검증·게시 중", "Verifying & publishing on server") : t("서버에 검수·게시", "Review & publish to server")}
              </button>
            </form>

            <PublishAuthorityCriteriaAside t={t} />
          </div>
        )}
      </section>
      <SiteDisclosure id="market-publish-preparation" defaultOpen={location.hash === "#market-publish-preparation"} title={t("게시 준비 도구 · 명세서 만들기", "Publish preparation and manifest builder")} className="mt-5">
      {!publishedRecord ? (
        <MarketMultiKindManifestBuilder
          publisherId={userId ?? undefined}
          publisherName={authenticated && session.user.name ? session.user.name : t("내 크리에이터 스튜디오", "My Creator Studio")}
          onApplyManifest={(manifestJson, fileLabel) => {
            beginSourceRequest();
            setManifestText(manifestJson);
            setSourceName(fileLabel);
            setPublishedRecord(null);
            setError(null);
            requestAnimationFrame(() => {
              const target = document.getElementById("market-server-publish");
              if (typeof target?.scrollIntoView === "function") {
                target.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              }
            });
          }}
        />
      ) : null}
      <MarketPublishPreflightBar
        t={t}
        validatorTrack={validatorTrack}
        licenseTier={licenseTier}
        validatorTrackOptions={validatorTrackOptions}
        licenseTierOptions={licenseTierOptions}
        activeValidatorTrack={activeValidatorTrack}
        activeLicenseTier={activeLicenseTier}
        manifestState={parsed.state}
        onSelectTrack={(id) => {
          setValidatorTrack(id);
          syncPreflightParams(id, licenseTier);
        }}
        onSelectTier={(id) => {
          setLicenseTier(id);
          syncPreflightParams(validatorTrack, id);
        }}
        onExportCsv={exportPreflightCsv}
      />

      <details className="mt-6 rounded-xl border border-line bg-panel px-4 py-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
          {t("게시 5단계 흐름 보기", "View 5-step publish pipeline")}
        </summary>
        <div className="pb-4 pt-2">
          <VisualStepGuide
            eyebrow={t("게시 흐름", "PUBLISH PIPELINE")}
            heading={t("게시는 5단계로 진행돼요", "Publishing takes 5 steps")}
            steps={[
              { illustration: <PublishStepArt><PenTool size={32} aria-hidden="true" /></PublishStepArt>, title: t("작성", "Draft"), body: t("제작 워크숍에서 소재 초안을 만들고 다듬어요.", "Create and refine your asset draft in the authoring workshop.") },
              { illustration: <PublishStepArt><ShieldCheck size={32} aria-hidden="true" /></PublishStepArt>, title: t("계약 검증", "Contract check"), body: t("Studio 런타임 계약에 맞는지 자동으로 검사해요.", "Automatically checked against the Studio runtime contract.") },
              { illustration: <PublishStepArt><FileJson size={32} aria-hidden="true" /></PublishStepArt>, title: t("명세서 생성", "Manifest"), body: t("공개 명세서(manifest) JSON 파일을 만들어요.", "Generate the public manifest JSON file.") },
              { illustration: <PublishStepArt><CheckCircle2 size={32} aria-hidden="true" /></PublishStepArt>, title: t("확정", "Lock in"), body: t("서버에 게시하면 수정 불가 확정판이 돼요.", "Publishing to the server locks in an immutable release.") },
              { illustration: <PublishStepArt><Palette size={32} aria-hidden="true" /></PublishStepArt>, title: t("Studio 검증", "Verify in Studio"), body: t("내 Studio에서 바로 불러와 결과를 확인해요.", "Load it in your Studio and check the result right away.") },
            ]}
          />
        </div>
      </details>

      </SiteDisclosure>
      </div>
      <PageExtra>
        <p className="m-0 text-sm leading-relaxed text-fg-2">
          {t("제작 워크숍에서 초안을 다듬고 작성 → 계약 검증 → 명세서 생성 → 확정 → Studio 검증을 거쳐 공개해요.", "Refine your draft in the authoring workshop, then publish: draft, contract check, manifest, lock in, verify in Studio.")}
        </p>
      </PageExtra>
    </Container>
  );
}
