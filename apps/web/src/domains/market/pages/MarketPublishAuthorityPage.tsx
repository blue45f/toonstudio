import { AlertTriangle, ArrowLeft, CheckCircle2, FileJson, FileSpreadsheet, LoaderCircle, Palette, PenTool, ShieldCheck, Upload } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { MarketMultiKindManifestBuilder } from "../components/MarketMultiKindManifestBuilder";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketSellerCenterTabs } from "../components/MarketSellerCenterTabs";
import { MarketplaceAuthoringWorkshop } from "../components/MarketplaceAuthoringWorkshop";
import {
  marketAuthorityErrorMessage,
  authoringUpdateResourceId,
  parseAuthoritativeMarketManifest,
} from "../models/market-authority";
import { marketKindMeta, marketLicenseMeta } from "../models/market-kind";
import { marketStudioResourceHref } from "../models/market-studio-handoff";

import type { CreatorMarketplaceResourceIdentity, CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { VisualStepGuide } from "@/shared/components/VisualStepGuide";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";
import { getCreatorMarketplaceResourceIdentity, publishCreatorMarketplaceResource } from "@/platform/creator-marketplace-client";

const MAX_SOURCE_FILE_BYTES = 512 * 1024;

export type MarketPublishValidatorTrackId =
  | "csp-layer-lt-compat"
  | "unity-fab-package-hash"
  | "booth-vrm-springbone"
  | "c2pa-no-ai-royalty";

export type MarketPublishLicenseTierId =
  | "indie-single"
  | "studio-team-5seat"
  | "enterprise-ip-unlimited";

export interface PublishPreflightCsvInput {
  exportedAt: string;
  validatorTrackId: MarketPublishValidatorTrackId;
  validatorTrackLabel: string;
  licenseTierId: MarketPublishLicenseTierId;
  licenseTierLabel: string;
  manifestState: string;
  manifestMessage: string;
  sourceFileName: string;
  updateTargetId: string;
  publishedReleaseId: string;
}

export function escapePublishPreflightCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildPublishPreflightCsv(input: PublishPreflightCsvInput): string {
  const rows: string[][] = [
    ["field", "value"],
    ["exportedAt", input.exportedAt],
    ["validatorTrackId", input.validatorTrackId],
    ["validatorTrackLabel", input.validatorTrackLabel],
    ["licenseTierId", input.licenseTierId],
    ["licenseTierLabel", input.licenseTierLabel],
    ["manifestState", input.manifestState],
    ["manifestMessage", input.manifestMessage],
    ["sourceFileName", input.sourceFileName],
    ["updateTargetId", input.updateTargetId],
    ["publishedReleaseId", input.publishedReleaseId],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapePublishPreflightCsvCell).join(",")).join("\r\n")}`;
}

function parseValidatorTrack(raw: string | null): MarketPublishValidatorTrackId {
  return raw === "unity-fab-package-hash" || raw === "booth-vrm-springbone" || raw === "c2pa-no-ai-royalty"
    ? raw
    : "csp-layer-lt-compat";
}

function parseLicenseTier(raw: string | null): MarketPublishLicenseTierId {
  return raw === "studio-team-5seat" || raw === "enterprise-ip-unlimited"
    ? raw
    : "indie-single";
}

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

function PublishStepArt({ children }: { readonly children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-20 items-center justify-center rounded-3xl border border-accent/25 bg-accent/10 text-accent sm:size-24"
    >
      {children}
    </span>
  );
}

export function MarketPublishAuthorityPage() {
  const t = useBilingual("MarketPublishAuthorityPage");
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
    : !requestedSection && (searchParams.get("source") === "brush-studio" || searchParams.get("source") === "studio" || searchParams.has("resume")) ? "workshop"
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

  const validatorTrackOptions: readonly { id: MarketPublishValidatorTrackId; label: string; receipt: string }[] = [
    {
      id: "csp-layer-lt-compat",
      label: t("CSP LT 선화·레이어 호환성", "CSP LT Line-Art & Layer Compatibility"),
      receipt: t(
        "CLIP STUDIO ASSETS 브러시 농도·벡터 레이어·3D LT 외곽선 추출 무결성 통과",
        "CLIP STUDIO ASSETS brush density, vector layer & 3D LT outline extraction integrity passed",
      ),
    },
    {
      id: "unity-fab-package-hash",
      label: t("Unity·Fab 패키지 SHA-256 검증", "Unity & Fab Package SHA-256 Check"),
      receipt: t(
        "Unity Publisher Validator·Fab 텍스처 압축 규격 및 manifest 해시 트리 일치",
        "Unity Publisher Validator & Fab texture compression spec and manifest hash tree verified",
      ),
    },
    {
      id: "booth-vrm-springbone",
      label: t("BOOTH VRM·포즈 본 리깅 검증", "BOOTH VRM & Pose Bone Rigging Check"),
      receipt: t(
        "BOOTH 3D 캐릭터 SpringBone 관절 한계각·휴머노이드 본 매핑 검증 완료",
        "BOOTH 3D character SpringBone joint limit & humanoid bone mapping verification complete",
      ),
    },
    {
      id: "c2pa-no-ai-royalty",
      label: t("C2PA 순수 창작·로열티 프리 증명", "C2PA Human-Authored & Royalty-Free Proof"),
      receipt: t(
        "C2PA 원본 작업 서명·No-AI 학습 배제 서약 및 상업 연재 면책 메타데이터 서명됨",
        "C2PA provenance signature, No-AI training exclusion & commercial serialization indemnity signed",
      ),
    },
  ];

  const licenseTierOptions: readonly { id: MarketPublishLicenseTierId; label: string; scope: string }[] = [
    {
      id: "indie-single",
      label: t("개인·인디 작가 1인권", "Indie Single-Creator Seat"),
      scope: t("1인 작가 상업 웹툰·단행본 무제한 연재 허용", "Unlimited commercial webtoon & print serialization for 1 creator"),
    },
    {
      id: "studio-team-5seat",
      label: t("스튜디오·어시 협업 5인권", "Studio Team 5-Seat License"),
      scope: t("메인 작가 + 선화·채색·배경 어시스턴트 5인 공동 프로젝트 공유 허용", "Shared across main artist + up to 5 line/color/background assistants on joint projects"),
    },
    {
      id: "enterprise-ip-unlimited",
      label: t("엔터프라이즈·제작사 무제한", "Enterprise Studio Unlimited IP"),
      scope: t("제작사 전 작품·외주 파이프라인·2차 영상화 파생 소재 무제한 사용권", "Unlimited studio-wide titles, outsource pipeline & secondary media adaptation rights"),
    },
  ];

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
    <Container size="wide" className="min-w-0 py-7 sm:py-10">
      <header className="mb-4">
        <h1 className="text-2xl font-bold tracking-tight text-fg">{t("소재 등록", "Register an asset")}</h1>
        <p className="mt-1 text-sm text-fg-2">{t("초안을 만들거나, 준비한 파일을 서버에 게시하세요.", "Create a draft or publish a prepared file to the server.")}</p>
      </header>
      <div role="group" aria-label={t("등록 작업 선택", "Choose a registration task")} className={section === "choose" ? "mb-4 grid gap-3 sm:grid-cols-2" : "mb-4 flex flex-wrap gap-2"}>
        {([ ["workshop", t("초안 만들기 · 이어서 편집", "Create or continue a draft")], ["publish", t("준비한 manifest 게시", "Publish a prepared manifest")] ] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={section === id} aria-controls={id === "workshop" ? "market-workshop-task" : "market-publish-task"} onClick={() => selectSection(id)} className={buttonClass({ variant: section === id ? "solid" : "outline", className: section === "choose" ? "min-h-20 justify-start whitespace-normal p-4 text-start" : "min-h-11 whitespace-normal" })}>{label}</button>
        ))}
        {section !== "choose" ? <button type="button" onClick={() => selectSection("choose")} className={buttonClass({ variant: "ghost", className: "min-h-11" })}>{t("목적 다시 선택", "Choose another task")}</button> : null}
      </div>
      <div id="market-workshop-task" hidden={section !== "workshop"}>
      <section aria-labelledby="market-authoring-workshop-heading" className="mt-5">
        <div className="mb-3 rounded-xl border border-line bg-panel px-4 py-3">
          <h2 id="market-authoring-workshop-heading" className="text-base font-bold text-fg">
            {t("제작 워크숍", "Authoring workshop")}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-fg-2">
            {t("Brush Studio와 Studio에서 전달한 저작 handoff를 여기서 이어서 편집해요. 워크숍 초안과 소스 패키지는 공개 릴리스가 아니며, 아래 서버 게시 검증을 통과해야 공개돼요.", "Continue editing the authoring handoff delivered from Brush Studio and Studio here. Workshop drafts and source packages are not public releases — they must pass the server publish verification below to go public.")}
          </p>
          <details className="mt-3 rounded-xl border border-line bg-card px-4 py-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center py-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
              {t("어려운 용어가 있나요? 핵심 3개만 알아두세요", "Confusing terms? Just remember these three")}
            </summary>
            <dl className="space-y-2.5 pb-3 text-xs leading-relaxed">
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold text-fg">handoff</dt>
                <dd className="text-fg-2">{t("Brush Studio·Studio에서 만든 초안을 이 워크숍으로 넘겨 이어서 편집하는 것", "Passing a draft made in Brush Studio or Studio to this workshop to continue editing")}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold text-fg">{t("manifest · 공개 명세서", "manifest · public spec")}</dt>
                <dd className="text-fg-2">{t("소재의 이름·종류·사용권·파일 구성을 적은 JSON 문서. 서버가 이 명세서를 검증한 것만 공개해요", "A JSON document describing the asset's name, kind, license, and file contents. Only specs verified by the server are published")}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="shrink-0 font-bold text-fg">{t("immutable 릴리스 · 수정 불가 확정판", "immutable release · locked final version")}</dt>
                <dd className="text-fg-2">{t("한 번 공개되면 내용을 바꿀 수 없는 확정 버전. 수정은 새 버전으로만 가능해요", "A finalized version that cannot be changed once published. Changes require a new version")}</dd>
              </div>
            </dl>
          </details>
        </div>
        <MarketplaceAuthoringWorkshop />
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
              {t("서버가 반환한 immutable 릴리스 ID로 공개 성공을 확정했어요. 브라우저 초안과 패키지 생성 성공만으로는 공개 상태를 만들지 않아요.", "Publication is confirmed by the immutable release ID returned by the server. Browser drafts and package creation alone do not make an asset public.")}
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
              <Link href={`/market/resource/${publishedRecord.id}`} className={buttonClass({ variant: "solid", size: "md", className: "min-h-11" })}>
                {t("공개 상세 보기", "View public details")}
              </Link>
              <Link href={marketStudioResourceHref(publishedRecord.id)} className={buttonClass({ variant: "outline", size: "md", className: "min-h-11" })}>
                <Palette className="size-4" aria-hidden="true" />
                {t("Studio에서 검증", "Verify in Studio")}
              </Link>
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
                  <p className="eyebrow text-accent">Server-authoritative publish</p>
                  <h2 id="market-server-publish-heading" className="mt-1 text-2xl font-bold text-fg">
                    {t("검증된 manifest 게시", "Publish a verified manifest")}
                  </h2>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fg-2">
                    {t("Studio 런타임 계약에 맞는 공개 manifest JSON을 불러와요. 계약 검증과 서버 게시가 모두 성공한 경우에만 공개 완료로 표시돼요.", "Load a public manifest JSON that matches the Studio runtime contract. It is marked as published only when both contract verification and server publishing succeed.")}
                  </p>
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
                      <p className="text-sm font-semibold text-fg">{sourceName ?? t("공개 manifest JSON 파일", "Public manifest JSON file")}</p>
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
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (file) { selectSection("publish"); void loadManifestFile(file); }
                    event.currentTarget.value = "";
                  }}
                />
              </div>

              <label htmlFor="market-authority-manifest" className="mt-5 block text-sm font-semibold text-fg">
                {t("공개 Manifest JSON", "Public manifest JSON")}
              </label>
              <textarea
                id="market-authority-manifest"
                rows={20}
                value={manifestText}
                spellCheck={false}
                onChange={(event) => {
                  beginSourceRequest();
                  setManifestText(event.target.value);
                  setSourceName(null);
                  setPublishedRecord(null);
                  setError(null);
                }}
                placeholder={t("Studio에서 내보낸 공개 manifest JSON을 붙여넣으세요.", "Paste the public manifest JSON exported from Studio.")}
                className="mt-2 min-h-[28rem] w-full resize-y rounded-xl border border-line bg-canvas p-4 font-mono text-xs leading-relaxed text-fg outline-none transition-colors focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30"
                aria-describedby="market-authority-validation"
              />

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
                <div className="mt-4 rounded-xl border border-warn/40 bg-warn/10 p-3 text-sm text-fg">
                  <p className="font-semibold">{t("로그인이 필요해요", "Login required")}</p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-2">
                    {t("입력한 JSON은 화면에 유지되지만 로그인 전에는 서버 공개 게시를 실행하지 않아요.", "The JSON you entered stays on screen, but server publishing will not run until you log in.")}
                  </p>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={!authenticated || submitting || parsed.state !== "valid"}
                className={buttonClass({ variant: "solid", size: "md", className: "mt-5 min-h-11 w-full disabled:cursor-not-allowed disabled:opacity-45" })}
              >
                {submitting ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <ShieldCheck className="size-4" aria-hidden="true" />}
                {submitting ? t("서버에서 검증·게시 중", "Verifying & publishing on server") : t("서버에 검수·게시", "Review & publish to server")}
              </button>
            </form>

            <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
              <section className="rounded-xl border border-line bg-card p-4">
                <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
                  <ShieldCheck className="size-4 text-good" aria-hidden="true" />
                  {t("공개 성공 기준", "What counts as published")}
                </h3>
                <ol className="mt-3 space-y-2 text-xs leading-relaxed text-fg-2">
                  <li>{t("1. 공개 manifest 계약 검증 통과", "1. Public manifest contract verification passes")}</li>
                  <li>{t("2. entry·manifest 무결성 검증 통과", "2. Entry and manifest integrity verification passes")}</li>
                  <li>{t("3. 로그인 제작자 권한 확인", "3. Logged-in creator permission confirmed")}</li>
                  <li>{t("4. 서버가 immutable 릴리스 ID 반환", "4. Server returns an immutable release ID")}</li>
                </ol>
              </section>
              <section className="rounded-xl border border-line bg-panel p-4">
                <h3 className="text-sm font-bold text-fg">{t("초안과 공개 상태 분리", "Drafts are separate from published state")}</h3>
                <p className="mt-2 text-xs leading-relaxed text-fg-2">
                  {t("워크숍 자동 저장, 소스 패키지 생성, 네트워크 실패는 공개 성공이 아니에요. 실패한 요청은 성공 화면이나 공개 상세 링크를 만들지 않아요.", "Workshop auto-save, source package creation, and network failures are not publication successes. Failed requests produce no success screen or public detail link.")}
                </p>
              </section>
            </aside>
          </div>
        )}
      </section>
      <SiteDisclosure id="market-publish-preparation" defaultOpen={location.hash === "#market-publish-preparation"} title={t("게시 준비 도구 · 명세서 만들기", "Publish preparation and manifest builder")} className="mt-5">
      <section
        data-testid="market-publish-rea-preflight-bar"
        aria-label={t(
          "사전 게시 소재 무결성 및 라이선스 프리플라이트 시뮬레이터",
          "Pre-Publish Asset Integrity & License Preflight Simulator",
        )}
        className="mt-6 rounded-2xl border border-line bg-panel p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-wider text-accent uppercase">
              {t(
                "REA PRE-PUBLISH PREFLIGHT · 소재 무결성·라이선스 사전 검수",
                "REA PRE-PUBLISH PREFLIGHT · ASSET INTEGRITY & LICENSE VALIDATOR",
              )}
            </p>
            <h2 className="mt-1 text-sm font-bold text-fg sm:text-base">
              {t(
                "사전 무결성 검증 트랙 & 상업 라이선스 티어 시뮬레이터",
                "Pre-Publish Integrity Track & Commercial License Tier Simulator",
              )}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-line bg-card px-3 py-1 text-[11px] font-semibold text-fg-2">
              CLIP STUDIO ASSETS · Unity Publisher Validator · Fab · BOOTH · C2PA
            </span>
            <button
              type="button"
              data-testid="market-publish-export-preflight-csv"
              onClick={exportPreflightCsv}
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
              {t("무결성 검증 트랙", "Integrity Validation Track")}
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("무결성 검증 트랙", "Integrity Validation Track")}>
              {validatorTrackOptions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`market-publish-rea-track-${item.id}`}
                  aria-pressed={validatorTrack === item.id}
                  onClick={() => {
                    setValidatorTrack(item.id);
                    syncPreflightParams(item.id, licenseTier);
                  }}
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
                  onClick={() => {
                    setLicenseTier(item.id);
                    syncPreflightParams(validatorTrack, item.id);
                  }}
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
          <span>{activeValidatorTrack.receipt}</span>
          {" | "}
          <span className="font-semibold text-accent">{activeLicenseTier.label}</span>
          {" — "}
          <span>{activeLicenseTier.scope}</span>
          {" ("}
          <span>
            {t(
              "검증 기준: CLIP STUDIO ASSETS, Unity Publisher Validator, Fab, BOOTH, C2PA",
              "Validation standard: CLIP STUDIO ASSETS, Unity Publisher Validator, Fab, BOOTH, C2PA",
            )}
          </span>
          {")"}
        </div>
      </section>

      <VisualStepGuide
        className="mt-8"
        eyebrow="PUBLISH PIPELINE"
        heading={t("게시는 5단계로 진행돼요", "Publishing takes 5 steps")}
        steps={[
          { illustration: <PublishStepArt><PenTool size={32} aria-hidden="true" /></PublishStepArt>, title: t("작성", "Draft"), body: t("제작 워크숍에서 소재 초안을 만들고 다듬어요.", "Create and refine your asset draft in the authoring workshop.") },
          { illustration: <PublishStepArt><ShieldCheck size={32} aria-hidden="true" /></PublishStepArt>, title: t("계약 검증", "Contract check"), body: t("Studio 런타임 계약에 맞는지 자동으로 검사해요.", "Automatically checked against the Studio runtime contract.") },
          { illustration: <PublishStepArt><FileJson size={32} aria-hidden="true" /></PublishStepArt>, title: t("명세서 생성", "Manifest"), body: t("공개 명세서(manifest) JSON 파일을 만들어요.", "Generate the public manifest JSON file.") },
          { illustration: <PublishStepArt><CheckCircle2 size={32} aria-hidden="true" /></PublishStepArt>, title: t("확정", "Lock in"), body: t("서버에 게시하면 수정 불가 확정판이 돼요.", "Publishing to the server locks in an immutable release.") },
          { illustration: <PublishStepArt><Palette size={32} aria-hidden="true" /></PublishStepArt>, title: t("Studio 검증", "Verify in Studio"), body: t("내 Studio에서 바로 불러와 결과를 확인해요.", "Load it in your Studio and check the result right away.") },
        ]}
      />

      <MarketMultiKindManifestBuilder
        publisherId={userId ?? undefined}
        publisherName={authenticated && session.user.name ? session.user.name : t("내 크리에이터 스튜디오", "My Creator Studio")}
        onApplyManifest={(manifestJson, fileLabel) => {
          beginSourceRequest();
          setManifestText(manifestJson);
          setSourceName(fileLabel);
          setPublishedRecord(null);
          setError(null);
        }}
      />

      </SiteDisclosure>
      </div>
      <SiteDisclosure title={t("판매자 안내 · 다른 마켓 작업", "Seller guide and other market tasks")} className="mt-5">
      <MarketNavHeader />

      <Link href="/market/seller" className="inline-flex min-h-11 items-center gap-1.5 text-xs text-fg-2 hover:text-fg">
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {t("판매자 센터로 돌아가기", "Back to seller center")}
      </Link>

      <MarketSellerCenterTabs active="register" />
      <p className="mt-3 text-xs leading-relaxed text-fg-3">
        {t("이 페이지는 판매자 센터의 등록 탭이에요. 제작 워크숍에서 초안을 다듬고, 아래 게시 단계(작성 → 계약 검증 → 명세서 생성 → 확정 → Studio 검증)를 거쳐 공개해요.", "This page is the seller center's register tab. Refine your draft in the authoring workshop, then publish through the steps below (draft, contract check, manifest, lock in, verify in Studio).")}
      </p>

      </SiteDisclosure>
    </Container>
  );
}

function MetaRow({ label, value, numeric = false }: { label: string; value: string; numeric?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <dt className="text-fg-3">{label}</dt>
      <dd className={cn("text-right font-semibold text-fg", numeric && "numeral tnum")}>{value}</dd>
    </div>
  );
}
