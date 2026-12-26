import {
  AudioLines,
  BookOpenCheck,
  Box,
  Braces,
  CheckCircle2,
  CloudSun,
  Film,
  ImageIcon,
  Languages,
  Loader2,
  ScanSearch,
  Search,
  ShieldCheck,
  Layers,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { studioProjectSectionHref } from "../studio-project-views";
import {
  CreatorIntelligenceFooterCard,
  CreatorIntelligenceHeroCard,
  CreatorIntelligenceProviderStatusCard,
  ProviderBadge,
  ToolHeader,
} from "./CreatorIntelligenceMetricSections";
import {
  BUTTON,
  CARD,
  EMPTY_SOUND_CAPTIONS,
  INPUT,
  PRIMARY,
  REFERENCE_PROVIDER_META,
  REFERENCE_STARTERS,
  capabilityLinks,
  stateLabel,
} from "./creator-intelligence-panel-constants";
import {
  creatorIntelligenceClient,
  type AniListReference,
  type CreatorIntelligenceReference,
  type CreatorIntelligenceReferenceMediaType,
  type CreatorIntelligenceReferenceProvider,
  type CreatorIntelligenceStatus,
  type CreatorIntelligenceTranslationProvider,
  type MeshyJobResponse,
  type SafeSearchResponse,
  type SceneReferenceResponse,
  type SoundEffectReference,
} from "./studio-creator-intelligence-client";
import {
  createSavedSceneReference,
  loadStudioCreatorIntelligenceStore,
  patchStudioCreatorIntelligenceStore,
  saveStudioCreatorIntelligenceStore,
  type StudioCreatorIntelligenceStore,
  type StudioProjectReference,
} from "./studio-creator-intelligence-store";

interface Props {
  readonly projectId: string;
  readonly locale: "ko" | "en";
}

function message(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "요청을 처리하지 못했어요.";
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function StudioCreatorIntelligencePanel({ projectId, locale }: Props) {
  const [providerStatus, setProviderStatus] = useState<CreatorIntelligenceStatus | null>(null);
  const [projectStore, setProjectStore] = useState<StudioCreatorIntelligenceStore>(() =>
    loadStudioCreatorIntelligenceStore(storage(), projectId));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const [referenceProvider, setReferenceProvider] = useState<CreatorIntelligenceReferenceProvider>("openverse");
  const [referenceMediaType, setReferenceMediaType] = useState<CreatorIntelligenceReferenceMediaType>("image");
  const [referenceScope, setReferenceScope] = useState<"project" | "episode" | "scene">("project");
  const [referenceScopeId, setReferenceScopeId] = useState("");
  const [referenceQuery, setReferenceQuery] = useState("");
  const [referenceResults, setReferenceResults] = useState<readonly CreatorIntelligenceReference[]>([]);
  const [referenceFeedback, setReferenceFeedback] = useState<{
    readonly notice: string;
    readonly cacheHit: boolean;
    readonly ttlSeconds: number;
  } | null>(null);

  const [scenePlace, setScenePlace] = useState("");
  const [sceneDate, setSceneDate] = useState(new Date().toISOString().slice(0, 10));
  const [sceneResult, setSceneResult] = useState<SceneReferenceResponse | null>(null);

  const [aniQuery, setAniQuery] = useState("");
  const [aniType, setAniType] = useState<"MANGA" | "ANIME">("MANGA");
  const [aniResults, setAniResults] = useState<readonly AniListReference[]>([]);

  const [soundQuery, setSoundQuery] = useState("");
  const [soundResults, setSoundResults] = useState<readonly SoundEffectReference[]>([]);
  const [soundPrompt, setSoundPrompt] = useState("");
  const [soundDuration, setSoundDuration] = useState(4);
  const [generatedAudio, setGeneratedAudio] = useState("");

  const [translationProvider, setTranslationProvider] = useState<CreatorIntelligenceTranslationProvider>("deepl");
  const [translationText, setTranslationText] = useState("");
  const [translationTarget, setTranslationTarget] = useState("EN");
  const [translatedText, setTranslatedText] = useState("");
  const [meshImageUrl, setMeshImageUrl] = useState("");
  const [meshJob, setMeshJob] = useState<MeshyJobResponse | null>(null);
  const [safeSearchResult, setSafeSearchResult] = useState<SafeSearchResponse | null>(null);

  useEffect(() => {
    setProjectStore(loadStudioCreatorIntelligenceStore(storage(), projectId));
  }, [projectId]);

  useEffect(() => {
    let disposed = false;
    void creatorIntelligenceClient.status()
      .then((next) => { if (!disposed) setProviderStatus(next); })
      .catch((cause: unknown) => { if (!disposed) setError(message(cause)); });
    return () => { disposed = true; };
  }, []);

  const capabilities = useMemo(() => capabilityLinks(projectId), [projectId]);
  const paidExecutionReady = providerStatus?.paidExecution?.enabled === true;
  const paidExecutionChecking = providerStatus === null;
  const meshArtifactStorageReady = providerStatus?.meshArtifacts?.configured === true;
  const requirePaidExecution = (): boolean => {
    if (paidExecutionReady) return true;
    setError(locale === "ko"
      ? "유료 AI 실행이 비용 보호 정책으로 비활성화되어 있어요. 운영자가 분산 한도와 예산을 활성화해야 해요."
      : "Paid AI execution is disabled by cost protection. The operator must enable distributed limits and budgets.");
    return false;
  };

  const persist = (
    patch: Partial<Pick<StudioCreatorIntelligenceStore, "references" | "scenes" | "catalog" | "sounds" | "meshJobs">>,
  ) => {
    setProjectStore((current) => {
      const next = patchStudioCreatorIntelligenceStore(current, patch);
      if (!saveStudioCreatorIntelligenceStore(storage(), next)) {
        setError(locale === "ko" ? "이 브라우저의 프로젝트 저장소에 기록하지 못했어요. 저장 공간을 확인하고 다시 시도해 주세요." : "Could not save to project browser storage.");
      }
      return next;
    });
  };

  const run = async <T,>(name: string, operation: () => Promise<T>, success: (value: T) => void) => {
    setBusy(name);
    setError("");
    try {
      success(await operation());
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy("");
    }
  };

  const saveReference = (item: CreatorIntelligenceReference) => {
    const targetId = referenceScope === "project" ? projectId : referenceScopeId.trim();
    if (!targetId) {
      setError(locale === "ko" ? "에피소드/장면 ID를 입력하세요." : "Enter an episode/scene id.");
      return;
    }
    const saved: StudioProjectReference = {
      ...item,
      target: { kind: referenceScope, id: targetId },
      savedAt: new Date().toISOString(),
    };
    persist({ references: [saved, ...projectStore.references] });
  };

  const searchReferences = (queryOverride?: string) => {
    const query = (queryOverride ?? referenceQuery).trim();
    if (queryOverride) setReferenceQuery(queryOverride);
    void run(
      "references",
      () => creatorIntelligenceClient.references(referenceProvider, query, 1, referenceMediaType),
      (value) => {
        setReferenceResults(value.items);
        setReferenceFeedback({
          notice: value.notice ?? "",
          cacheHit: value.cache?.hit ?? false,
          ttlSeconds: value.cache?.ttlSeconds ?? 0,
        });
        if (value.status !== "ready") setError(stateLabel(value.status, locale));
      },
    );
  };

  const searchScene = () => run(
    "scene",
    () => creatorIntelligenceClient.scene(scenePlace, sceneDate),
    (value) => {
      setSceneResult(value);
      if (value.status !== "ready") setError(stateLabel(value.status, locale));
    },
  );

  const searchAniList = () => run(
    "anilist",
    () => creatorIntelligenceClient.anilist(aniQuery, aniType),
    (value) => {
      setAniResults(value.items);
      if (value.status !== "ready") setError(stateLabel(value.status, locale));
    },
  );

  const searchSounds = () => run(
    "sound-search",
    () => creatorIntelligenceClient.soundSearch(soundQuery),
    (value) => {
      setSoundResults(value.items);
      if (value.status !== "ready") setError(stateLabel(value.status, locale));
    },
  );

  const generateSound = () => {
    if (!requirePaidExecution()) return;
    void run(
      "sound-generate",
      () => creatorIntelligenceClient.soundGenerate(soundPrompt, soundDuration, false),
      (value) => {
        if (value.status !== "ready" || !value.audioBase64 || !value.mimeType) {
          setGeneratedAudio("");
          setError(stateLabel(value.status, locale));
          return;
        }
        setGeneratedAudio(`data:${value.mimeType};base64,${value.audioBase64}`);
      },
    );
  };

  const translate = () => {
    if (!requirePaidExecution()) return;
    void run(
      "translation",
      () => creatorIntelligenceClient.translate({
        provider: translationProvider,
        text: translationText,
        targetLanguage: translationTarget,
      }),
      (value) => {
        setTranslatedText(value.text ?? "");
        if (value.status !== "ready") setError(stateLabel(value.status, locale));
      },
    );
  };

  const createMesh = () => {
    if (!requirePaidExecution()) return;
    void run(
      "mesh-create",
      () => creatorIntelligenceClient.meshCreate(meshImageUrl),
      (value) => {
        setMeshJob(value);
        if (value.status !== "ready") setError(stateLabel(value.status, locale));
      },
    );
  };

  const refreshMesh = () => {
    if (!meshJob?.jobId) return;
    void run(
      "mesh-status",
      () => creatorIntelligenceClient.meshStatus(meshJob.jobId ?? ""),
      (value) => {
        setMeshJob(value);
        if (value.status !== "ready") setError(stateLabel(value.status, locale));
      },
    );
  };

  const runSafeSearch = (file: File | null) => {
    if (!file || !requirePaidExecution()) return;
    if (!/^image\/(?:png|jpeg|webp)$/u.test(file.type) || file.size > 2 * 1024 * 1024) {
      setError(locale === "ko" ? "PNG/JPEG/WebP 2MB 이하 파일을 선택하세요." : "Choose a PNG/JPEG/WebP file up to 2MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError(locale === "ko" ? "이미지를 읽지 못했어요. 다른 이미지 파일을 선택해 주세요." : "Could not read the image.");
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      void run(
        "safe-search",
        () => creatorIntelligenceClient.safeSearch(dataUrl),
        (value) => {
          setSafeSearchResult(value);
          if (value.status !== "ready") setError(stateLabel(value.status, locale));
        },
      );
    };
    reader.readAsDataURL(file);
  };

  const savedCounts = [
    [locale === "ko" ? "레퍼런스" : "References", projectStore.references.length],
    [locale === "ko" ? "장면 카드" : "Scene cards", projectStore.scenes.length],
    ["AniList", projectStore.catalog.length],
    [locale === "ko" ? "효과음" : "SFX", projectStore.sounds.length],
    ["3D jobs", projectStore.meshJobs.length],
  ] as const;

  return (
    <section className="space-y-5" aria-label="Creator Intelligence">
      <CreatorIntelligenceHeroCard locale={locale} savedCounts={savedCounts} />

      {error ? <div role="alert" className="rounded-2xl border border-warn/30 bg-warn/10 p-3 text-sm text-fg">{error}</div> : null}
      {providerStatus && !paidExecutionReady ? (
        <div
          data-creator-paid-ai-disabled="true"
          className="rounded-2xl border border-warn/35 bg-warn/10 p-4 text-sm leading-6 text-fg-2"
          role="status"
        >
          <strong className="block text-fg">
            {locale === "ko" ? "유료 AI 실행은 현재 비활성이에요." : "Paid AI execution is currently disabled."}
          </strong>
          {locale === "ko"
            ? "무료 레퍼런스 검색은 계속 쓸 수 있어요. 번역, 효과음 생성, Meshy, 외부 SafeSearch는 분산 한도와 하루 비용 예산을 켠 뒤에만 열려요."
            : "Free reference search remains available. Translation, sound generation, Meshy, and external SafeSearch unlock only after distributed limits and daily cost budgets are enabled."}
        </div>
      ) : null}
      {providerStatus && paidExecutionReady && !meshArtifactStorageReady ? (
        <div
          data-creator-mesh-storage-disabled="true"
          className="rounded-2xl border border-warn/35 bg-warn/10 p-4 text-sm leading-6 text-fg-2"
          role="status"
        >
          <strong className="block text-fg">
            {locale === "ko" ? "Meshy 결과 저장소 연결이 필요해요." : "Meshy result storage is required."}
          </strong>
          {locale === "ko"
            ? "공급자 임시 URL이 만료되어 작품이 깨지는 것을 막기 위해 내부 비공개 객체 저장소가 준비될 때까지 새 Meshy 작업을 차단해요."
            : "New Meshy jobs remain blocked until private object storage is ready, preventing provider URLs from expiring inside projects."}
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {capabilities.map(([id, title, href, detail]) => {
          const content = <><p className="font-bold text-fg">{title}</p><p className="mt-1 text-xs leading-5 text-fg-2">{detail}</p></>;
          const className = "rounded-2xl border border-line bg-card p-4 transition hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-sm";
          return href.startsWith("#")
            ? <a key={id} className={className} href={href}>{content}</a>
            : <Link key={id} className={className} to={href}>{content}</Link>;
        })}
      </div>

      <CreatorIntelligenceProviderStatusCard
        providerStatus={providerStatus}
        paidExecutionReady={paidExecutionReady}
        locale={locale}
      />

      <div className="grid gap-5 xl:grid-cols-2">
        <section id="reference-vault" className={CARD}>
          <ToolHeader
            icon={Search}
            title="Reference Vault"
            detail={locale === "ko"
              ? "무료 Openverse/Pexels/Pixabay 이미지와 Pexels/Pixabay 영상 레퍼런스를 한 보드에서 탐색하고, 출처·작가·라이선스를 프로젝트와 함께 보존해요. 외부 원본은 자동 반입하지 않아요."
              : "Explore free Openverse, Pexels, and Pixabay images plus Pexels and Pixabay motion references while preserving source, creator, and license metadata. Originals are never auto-imported."}
          />
          <div
            className="mt-4 inline-flex rounded-xl border border-line bg-canvas p-1"
            role="group"
            aria-label={locale === "ko" ? "레퍼런스 미디어 유형" : "Reference media type"}
          >
            {([
              ["image", ImageIcon, locale === "ko" ? "이미지" : "Images"],
              ["video", Film, locale === "ko" ? "영상" : "Motion"],
            ] as const).map(([mediaType, Icon, label]) => (
              <button
                key={mediaType}
                type="button"
                aria-pressed={referenceMediaType === mediaType}
                className={`inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-bold transition ${
                  referenceMediaType === mediaType
                    ? "bg-accent text-on-accent shadow-sm"
                    : "text-fg-2 hover:bg-raised hover:text-fg"
                }`}
                onClick={() => {
                  setReferenceMediaType(mediaType);
                  if (mediaType === "video" && referenceProvider === "openverse") {
                    setReferenceProvider("pexels");
                  }
                  setReferenceResults([]);
                  setReferenceFeedback(null);
                }}
              >
                <Icon size={14} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[9rem_1fr_auto]">
            <select
              className={INPUT}
              value={referenceProvider}
              onChange={(event) => {
                setReferenceProvider(event.target.value as CreatorIntelligenceReferenceProvider);
                setReferenceResults([]);
                setReferenceFeedback(null);
              }}
              aria-label="reference provider"
            >
              <option value="openverse" disabled={referenceMediaType === "video"}>Openverse</option>
              <option value="pexels">Pexels</option>
              <option value="pixabay">Pixabay</option>
            </select>
            <input
              className={INPUT}
              value={referenceQuery}
              onChange={(event) => setReferenceQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && referenceQuery.trim().length >= 2) searchReferences();
              }}
              placeholder={referenceMediaType === "video"
                ? (locale === "ko" ? "카메라 이동, 걷기, 비, 연기…" : "Camera move, walking, rain, smoke…")
                : (locale === "ko" ? "복식, 배경, 소품…" : "Costume, background, prop…")}
              aria-label={locale === "ko" ? "레퍼런스 검색어" : "Reference search query"}
            />
            <button
              type="button"
              className={PRIMARY}
              disabled={busy === "references" || referenceQuery.trim().length < 2}
              onClick={() => searchReferences()}
            >
              {busy === "references" ? <Loader2 className="size-4 animate-spin" /> : <Search size={15} />}
              {locale === "ko" ? "검색" : "Search"}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2" aria-label={locale === "ko" ? "추천 레퍼런스 검색" : "Suggested reference searches"}>
            {REFERENCE_STARTERS[referenceMediaType][locale].map(([label, query]) => (
              <button
                key={query}
                type="button"
                className="inline-flex min-h-9 items-center rounded-full border border-line bg-canvas px-3 text-xs font-semibold text-fg-2 transition hover:border-accent/50 hover:text-accent disabled:opacity-50"
                disabled={busy === "references"}
                onClick={() => searchReferences(query)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-3 rounded-2xl border border-good/20 bg-good/5 p-3 text-xs leading-5 text-fg-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-fg">{REFERENCE_PROVIDER_META[referenceProvider].label}</span>
              <span className="rounded-full border border-good/30 bg-good/10 px-2 py-0.5 font-semibold text-good">
                {locale === "ko" ? "무료 API" : "Free API"}
              </span>
              <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-semibold text-fg-3">
                {REFERENCE_PROVIDER_META[referenceProvider].cacheLabel}
              </span>
              <span className="rounded-full border border-line bg-panel px-2 py-0.5 font-semibold text-fg-3">
                {referenceMediaType === "video"
                  ? (locale === "ko" ? "영상 동작 참고" : "Motion reference")
                  : (locale === "ko" ? "이미지 참고" : "Image reference")}
              </span>
              {providerStatus?.references[referenceProvider] ? (
                <ProviderBadge state={providerStatus.references[referenceProvider].status} locale={locale} />
              ) : null}
            </div>
            <p className="mt-2">
              {locale === "ko"
                ? REFERENCE_PROVIDER_META[referenceProvider].policyKo
                : REFERENCE_PROVIDER_META[referenceProvider].policyEn}
            </p>
            {providerStatus?.references[referenceProvider]?.reason ? (
              <p className="mt-1 text-fg-3">{providerStatus.references[referenceProvider].reason}</p>
            ) : null}
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[9rem_1fr]">
            <select
              className={INPUT}
              value={referenceScope}
              onChange={(event) => setReferenceScope(event.target.value as "project" | "episode" | "scene")}
              aria-label="reference scope"
            >
              <option value="project">Project</option>
              <option value="episode">Episode</option>
              <option value="scene">Scene</option>
            </select>
            {referenceScope === "project" ? (
              <div className="flex min-h-10 items-center rounded-xl border border-line bg-canvas px-3 text-xs text-fg-3">{projectId}</div>
            ) : (
              <input
                className={INPUT}
                value={referenceScopeId}
                onChange={(event) => setReferenceScopeId(event.target.value)}
                placeholder={referenceScope === "episode" ? "episode-id" : "scene-id"}
                aria-label="reference scope id"
              />
            )}
          </div>
          {referenceFeedback ? (
            <div className="mt-3 rounded-xl border border-line bg-canvas px-3 py-2 text-xs leading-5 text-fg-3" role="status">
              {referenceFeedback.ttlSeconds > 0 ? (
                <span className="mr-2 font-semibold text-fg-2">
                  {referenceFeedback.cacheHit
                    ? (locale === "ko" ? "캐시 응답" : "Cached response")
                    : (locale === "ko" ? "새 API 응답" : "Fresh API response")}
                  {` · ${Math.round(referenceFeedback.ttlSeconds / 3_600)}h`}
                </span>
              ) : null}
              {referenceFeedback.notice}
            </div>
          ) : null}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {referenceResults.slice(0, 8).map((item) => {
              const targetId = referenceScope === "project" ? projectId : referenceScopeId.trim();
              const saved = projectStore.references.some((candidate) =>
                candidate.id === item.id
                && candidate.target.kind === referenceScope
                && candidate.target.id === targetId);
              return (
                <article key={item.id} className="overflow-hidden rounded-2xl border border-line bg-canvas">
                  <a
                    className="relative block aspect-[4/3] overflow-hidden border-b border-line bg-raised"
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${item.title} source`}
                  >
                    {item.previewUrl ? (
                      <img
                        className="size-full object-cover transition duration-300 hover:scale-[1.02]"
                        src={item.previewUrl}
                        alt={item.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span className="grid size-full place-items-center text-xs font-semibold text-fg-3">
                        {locale === "ko" ? "미리보기 없음" : "No preview"}
                      </span>
                    )}
                    {item.mediaType === "video" ? (
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-scrim/70 px-2.5 py-1 text-xs font-bold text-on-scrim">
                        <Film size={12} aria-hidden="true" />
                        {locale === "ko" ? "영상 레퍼런스" : "Motion reference"}
                        {item.durationSeconds !== null && item.durationSeconds !== undefined
                          ? ` · ${Math.round(item.durationSeconds)}s`
                          : ""}
                      </span>
                    ) : null}
                  </a>
                  <div className="p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="line-clamp-2 text-sm font-bold text-fg">{item.title}</p>
                        <p className="mt-1 truncate text-xs text-fg-3">
                          {item.creatorUrl && item.creator ? (
                            <a className="text-accent underline" href={item.creatorUrl} target="_blank" rel="noreferrer">{item.creator}</a>
                          ) : (item.creator || item.provider)}
                          {item.width && item.height ? ` · ${item.width}×${item.height}` : ""}
                          {item.mediaType === "video" && item.durationSeconds !== null && item.durationSeconds !== undefined
                            ? ` · ${Math.round(item.durationSeconds)}s`
                            : ""}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full border border-line bg-panel px-2 py-1 text-xs font-bold uppercase text-fg-3">
                        {item.provider} · {item.mediaType === "video" ? "video" : "image"}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-fg-2">{item.license || "license verify"}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                      <a className="text-accent underline" href={item.sourceUrl} target="_blank" rel="noreferrer">
                        {locale === "ko" ? "원본 출처" : "Source"}
                      </a>
                      {item.licenseUrl ? (
                        <a className="text-accent underline" href={item.licenseUrl} target="_blank" rel="noreferrer">
                          {locale === "ko" ? "라이선스" : "License"}
                        </a>
                      ) : null}
                      <span className="text-fg-3">{item.rightsStatus}</span>
                    </div>
                    <button
                      type="button"
                      className={`${BUTTON} mt-3 w-full`}
                      disabled={saved}
                      onClick={() => saveReference(item)}
                    >
                      {saved ? <CheckCircle2 size={15} /> : <BookOpenCheck size={15} />}
                      {saved
                        ? (locale === "ko" ? "출처와 함께 저장됨" : "Saved with provenance")
                        : (locale === "ko" ? "프로젝트에 보관" : "Save to project")}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section id="scene-reference" className={CARD}>
          <ToolHeader icon={CloudSun} title="Scene Reference" detail={locale === "ko" ? "운영자가 계약한 지오코딩/기상 엔드포인트가 있을 때만 장소와 과거 날씨를 장면 카드로 만들어요." : "Build scene cards from geocoding and historical weather only when contracted endpoints are configured."} />
          <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
            <input className={INPUT} value={scenePlace} onChange={(event) => setScenePlace(event.target.value)} placeholder={locale === "ko" ? "예: 서울 종로" : "e.g. Jongno, Seoul"} />
            <input className={INPUT} type="date" value={sceneDate} onChange={(event) => setSceneDate(event.target.value)} />
            <button type="button" className={PRIMARY} disabled={busy === "scene" || scenePlace.trim().length < 2} onClick={searchScene}>{busy === "scene" ? <Loader2 className="size-4 animate-spin" /> : <CloudSun size={15} />} {locale === "ko" ? "장면 카드" : "Build"}</button>
          </div>
          {sceneResult?.status === "ready" && sceneResult.location && sceneResult.weather ? (
            <div className="mt-4 rounded-2xl border border-line bg-canvas p-4 text-sm text-fg-2">
              <p className="font-bold text-fg">{sceneResult.location.label}</p>
              <p className="mt-2">{sceneResult.date} · {sceneResult.weather.temperatureMinC ?? "?"}–{sceneResult.weather.temperatureMaxC ?? "?"}℃ · {locale === "ko" ? "강수" : "precip"} {sceneResult.weather.precipitationMm ?? "?"}mm</p>
              <p className="mt-1">{locale === "ko" ? "일출" : "sunrise"} {sceneResult.weather.sunrise || "?"} · {locale === "ko" ? "일몰" : "sunset"} {sceneResult.weather.sunset || "?"}</p>
              <button type="button" className={`${BUTTON} mt-3`} onClick={() => { const saved = createSavedSceneReference(sceneResult); if (saved) persist({ scenes: [saved, ...projectStore.scenes] }); }}><BookOpenCheck size={15} /> {locale === "ko" ? "프로젝트에 저장" : "Save to project"}</button>
            </div>
          ) : null}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className={CARD}>
          <ToolHeader icon={Languages} title="Localization Provider Bridge" detail={locale === "ko" ? "기존 번역 메모리·용어집·말풍선 fitting 위에 DeepL 또는 자체 LibreTranslate 엔드포인트를 선택적으로 연결해요." : "Optionally bridge DeepL or a self-hosted LibreTranslate endpoint into the existing translation-memory and balloon-fit workflow."} />
          <div className="mt-4 grid gap-2 sm:grid-cols-[10rem_7rem_1fr]">
            <select className={INPUT} value={translationProvider} onChange={(event) => setTranslationProvider(event.target.value as CreatorIntelligenceTranslationProvider)}><option value="deepl">DeepL</option><option value="libretranslate">LibreTranslate</option></select>
            <input className={INPUT} value={translationTarget} onChange={(event) => setTranslationTarget(event.target.value.toUpperCase())} placeholder="EN" aria-label="target language" />
            <button type="button" className={PRIMARY} disabled={paidExecutionChecking || !paidExecutionReady || busy === "translation" || translationText.trim().length < 2} onClick={translate}>{busy === "translation" ? <Loader2 className="size-4 animate-spin" /> : <Languages size={15} />} {locale === "ko" ? "번역" : "Translate"}</button>
          </div>
          <textarea className={`${INPUT} mt-2 min-h-28 resize-y`} value={translationText} onChange={(event) => setTranslationText(event.target.value)} placeholder={locale === "ko" ? "번역할 대사를 입력하세요." : "Enter dialogue to translate."} />
          {translatedText ? <div className="mt-3 whitespace-pre-wrap rounded-2xl border border-line bg-canvas p-4 text-sm leading-6 text-fg">{translatedText}</div> : null}
          <Link className={`${BUTTON} mt-3`} to={studioProjectSectionHref(projectId, "story", "localization")}><Braces size={15} /> {locale === "ko" ? "현지화 스튜디오에서 다듬기" : "Refine in Localization Studio"}</Link>
        </section>

        <section id="anilist-reference" className={CARD}>
          <ToolHeader icon={BookOpenCheck} title="AniList Metadata Explorer" detail={locale === "ko" ? "운영자가 상업/API 조건을 확인해 활성화한 경우에만 작품 메타데이터를 레퍼런스로 탐색해요. 이미지 재사용 권한으로 간주하지 않아요." : "Explore work metadata only after the operator confirms API/commercial terms. Results never imply artwork reuse permission."} />
          <div className="mt-4 grid gap-2 sm:grid-cols-[8rem_1fr_auto]">
            <select className={INPUT} value={aniType} onChange={(event) => setAniType(event.target.value as "MANGA" | "ANIME")}><option value="MANGA">Manga</option><option value="ANIME">Anime</option></select>
            <input className={INPUT} value={aniQuery} onChange={(event) => setAniQuery(event.target.value)} placeholder={locale === "ko" ? "작품명 탐색" : "Search title"} />
            <button type="button" className={PRIMARY} disabled={busy === "anilist" || aniQuery.trim().length < 2} onClick={searchAniList}>{busy === "anilist" ? <Loader2 className="size-4 animate-spin" /> : <ScanSearch size={15} />} {locale === "ko" ? "탐색" : "Explore"}</button>
          </div>
          <div className="mt-4 space-y-2">            {aniResults.slice(0, 8).map((item) => {
              const saved = projectStore.catalog.some((candidate) => candidate.id === item.id);
              return (
                <article key={item.id} className="rounded-2xl border border-line bg-canvas p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><p className="truncate text-sm font-bold text-fg">{item.title}</p><p className="mt-1 text-xs text-fg-3">{item.format || item.type} · {item.year ?? "?"} · {item.genres.slice(0, 3).join(" / ")}</p></div>
                    <button type="button" className={BUTTON} disabled={saved} onClick={() => persist({ catalog: [item, ...projectStore.catalog] })}>{saved ? <CheckCircle2 size={15} /> : <BookOpenCheck size={15} />} {saved ? (locale === "ko" ? "저장됨" : "Saved") : (locale === "ko" ? "메타데이터 저장" : "Save metadata")}</button>
                  </div>
                  <a className="mt-2 inline-block text-xs text-accent underline" href={item.sourceUrl} target="_blank" rel="noreferrer">AniList source</a>
                </article>
              );
            })}
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section id="sound-fx" className={CARD}>
          <ToolHeader icon={AudioLines} title="Sound FX Lab" detail={locale === "ko" ? "Freesound는 항목별 라이선스를 보존해 검색하고, ElevenLabs는 운영자가 유료 생성을 명시 활성화한 경우에만 효과음을 만들어요." : "Freesound keeps per-item license metadata; ElevenLabs generation only runs after explicit paid-provider enablement."} />
          <div className="mt-4 flex gap-2"><input className={INPUT} value={soundQuery} onChange={(event) => setSoundQuery(event.target.value)} placeholder={locale === "ko" ? "예: metal door slam" : "e.g. metal door slam"} /><button type="button" className={PRIMARY} disabled={busy === "sound-search" || soundQuery.trim().length < 2} onClick={searchSounds}>{busy === "sound-search" ? <Loader2 className="size-4 animate-spin" /> : <Search size={15} />} {locale === "ko" ? "검색" : "Search"}</button></div>
          <div className="mt-3 space-y-2">            {soundResults.slice(0, 6).map((item) => {
              const saved = projectStore.sounds.some((candidate) => candidate.id === item.id);
              return (
                <article key={item.id} className="rounded-2xl border border-line bg-canvas p-3">
                  <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold text-fg">{item.title}</p><p className="mt-1 text-xs text-fg-3">{item.creator} · {item.durationSeconds?.toFixed(1) ?? "?"}s</p></div><button type="button" className={BUTTON} disabled={saved} onClick={() => persist({ sounds: [item, ...projectStore.sounds] })}>{saved ? <CheckCircle2 size={15} /> : <BookOpenCheck size={15} />} {saved ? (locale === "ko" ? "저장됨" : "Saved") : (locale === "ko" ? "보관" : "Save")}</button></div>
                  <div className="mt-2 flex items-center gap-3">{item.previewUrl ? <audio controls preload="none" className="h-8 max-w-full" src={item.previewUrl}><track kind="captions" src={EMPTY_SOUND_CAPTIONS} srcLang="zxx" label="No speech" /></audio> : null}<a className="text-xs text-accent underline" href={item.sourceUrl} target="_blank" rel="noreferrer">source/license</a></div>
                </article>
              );
            })}
          </div>
          <div className="mt-5 border-t border-line pt-4">
            <p className="text-xs font-bold uppercase tracking-wide text-fg-3">Generate · paid provider</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_6rem_auto]"><input className={INPUT} value={soundPrompt} onChange={(event) => setSoundPrompt(event.target.value)} placeholder={locale === "ko" ? "철문이 창고에서 세게 닫히는 소리" : "Heavy metal warehouse door slam"} /><input className={INPUT} type="number" min={0.5} max={15} step={0.5} value={soundDuration} onChange={(event) => setSoundDuration(Number(event.target.value))} /><button type="button" className={PRIMARY} disabled={paidExecutionChecking || !paidExecutionReady || busy === "sound-generate" || soundPrompt.trim().length < 2} onClick={generateSound}>{busy === "sound-generate" ? <Loader2 className="size-4 animate-spin" /> : <Layers size={15} />} {locale === "ko" ? "생성" : "Generate"}</button></div>
            {generatedAudio ? <div className="mt-3 flex flex-wrap items-center gap-3"><audio controls src={generatedAudio}><track kind="captions" src={EMPTY_SOUND_CAPTIONS} srcLang="zxx" label="No speech" /></audio><a className={BUTTON} download="toonstudio-sfx.mp3" href={generatedAudio}>{locale === "ko" ? "음원 저장" : "Download"}</a></div> : null}
          </div>
        </section>        <section className={`${CARD} space-y-5`}>
          <div>
            <ToolHeader icon={Box} title="2D → 3D Provider Bridge" detail={locale === "ko" ? "로컬 이미지는 기존 기기 내 Lift3D가 기본이에요. 공개 HTTPS 레퍼런스만 명시적으로 Meshy 작업으로 보낼 수 있어요." : "Local images default to on-device Lift3D. Only an explicit public HTTPS reference can be sent to Meshy."} />
            <div className="mt-4 flex gap-2"><input className={INPUT} value={meshImageUrl} onChange={(event) => setMeshImageUrl(event.target.value)} placeholder="https://…" /><button type="button" className={PRIMARY} disabled={paidExecutionChecking || !paidExecutionReady || !meshArtifactStorageReady || busy === "mesh-create" || !meshImageUrl.startsWith("https://")} onClick={createMesh}>{busy === "mesh-create" ? <Loader2 className="size-4 animate-spin" /> : <Box size={15} />} Meshy</button></div>
            <Link className={`${BUTTON} mt-2`} to="/studio/lift3d">{locale === "ko" ? "기기 내 Lift3D 열기" : "Open on-device Lift3D"}</Link>
            {meshJob?.jobId ? (
              <div className="mt-3 rounded-2xl border border-line bg-canvas p-3 text-sm text-fg-2">
                <p className="font-bold text-fg">Job {meshJob.jobId}</p><p className="mt-1">{meshJob.jobStatus || "created"} · {meshJob.progress ?? 0}%</p>
                <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={busy === "mesh-status"} onClick={refreshMesh}>{locale === "ko" ? "상태 새로고침" : "Refresh"}</button><button type="button" className={BUTTON} onClick={() => persist({ meshJobs: [{ jobId: meshJob.jobId ?? "", imageUrl: meshImageUrl, jobStatus: meshJob.jobStatus ?? "created", progress: meshJob.progress ?? null, glbUrl: meshJob.glbUrl ?? "", thumbnailUrl: meshJob.thumbnailUrl ?? "", savedAt: new Date().toISOString() }, ...projectStore.meshJobs] })}>{locale === "ko" ? "작업 기록 저장" : "Save job record"}</button>{meshJob.glbUrl ? <a className={BUTTON} href={meshJob.glbUrl} target="_blank" rel="noreferrer">GLB</a> : null}</div>
              </div>
            ) : null}
          </div>

          <div className="border-t border-line pt-5">
            <ToolHeader icon={ShieldCheck} title="Optional SafeSearch" detail={locale === "ko" ? "기본 Publish Preflight는 로컬 검사예요. 사용자가 파일을 선택한 경우에만 2MB 이하 이미지를 외부 SafeSearch로 보내며 결과는 차단이 아니라 사람 검토 플래그예요." : "Publish Preflight stays local by default. Only a user-selected image up to 2MB is sent to optional SafeSearch, and results are human-review flags rather than automatic blocks."} />
            <input className={`${INPUT} mt-4`} type="file" accept="image/png,image/jpeg,image/webp" disabled={paidExecutionChecking || !paidExecutionReady || busy === "safe-search"} onChange={(event) => runSafeSearch(event.target.files?.[0] ?? null)} />
            {busy === "safe-search" ? <p className="mt-2 inline-flex items-center gap-2 text-sm text-fg-3"><Loader2 className="size-4 animate-spin" /> checking…</p> : null}
            {safeSearchResult?.status === "ready" && safeSearchResult.values ? <div className="mt-3 rounded-2xl border border-line bg-canvas p-3 text-sm"><p className="font-bold text-fg">{safeSearchResult.reviewRequired ? (locale === "ko" ? "사람 검토 권장" : "Human review recommended") : (locale === "ko" ? "외부 플래그 없음" : "No external review flag")}</p><p className="mt-1 text-fg-3">adult {safeSearchResult.values.adult} · violence {safeSearchResult.values.violence} · racy {safeSearchResult.values.racy}</p></div> : null}
          </div>
        </section>
      </div>

      <CreatorIntelligenceFooterCard projectId={projectId} locale={locale} />
    </section>
  );
}
