import { AlertTriangle, Globe2, Layers, Search, Wrench } from "lucide-react";
import { useMemo, useState, type ReactElement } from "react";

import type { BenchmarkLocale } from "./benchmark-types";
import {
  COMPETITOR_GAP_INTERNALIZATION_ITEMS,
  COMPETITOR_SHARD_META,
  GLOBAL_COMPETITOR_LANDSCAPE,
  type CompetitorRegionId,
  type CompetitorShardId,
  type CompetitorStatusId,
} from "./global-competitor-landscape-data";

type LandscapeTabId = "directory" | "gaps";

const REGION_OPTIONS: readonly { readonly id: "all" | CompetitorRegionId; readonly labelKo: string; readonly labelEn: string }[] = [
  { id: "all", labelKo: "전체 지역", labelEn: "All regions" },
  { id: "kr", labelKo: "국내", labelEn: "Korea" },
  { id: "global", labelKo: "글로벌", labelEn: "Global" },
  { id: "oss", labelKo: "오픈소스·로컬", labelEn: "Open-source / Local" },
];

const STATUS_BADGE: Readonly<
  Record<CompetitorStatusId, { readonly ko: string; readonly en: string; readonly cls: string }>
> = {
  lead: { ko: "ToonStudio 우위", en: "ToonStudio Lead", cls: "border-good/40 bg-good/10 text-good" },
  parity: { ko: "대등", en: "Parity", cls: "border-accent/40 bg-accent-soft text-accent" },
  partial: { ko: "부분 대응", en: "Partial", cls: "border-line bg-panel text-fg-2" },
  gap: { ko: "경쟁사 우위(격차)", en: "Peer Advantage (Gap)", cls: "border-warn/50 bg-warn/10 text-warn" },
};

const GAP_STATE_LABEL = {
  missing: { ko: "현재 미구현", en: "Missing", cls: "border-warn/50 bg-warn/10 text-warn" },
  partial: { ko: "부분 지원", en: "Partial", cls: "border-line bg-panel text-fg-2" },
  "in-progress": { ko: "내재화 진행 중", en: "Internalizing", cls: "border-accent/40 bg-accent-soft text-accent" },
} as const;

const HANGUL_RE = /[\uAC00-\uD7A3\u3130-\u318F]/u;

const EN_NAME_OVERRIDES: Readonly<Record<string, string>> = {
  "산돌구름": "SandollCloud",
  "라우드소싱": "LoudSourcing",
  "위시켓": "Wishket",
  "숨고": "Soomgo",
  "네이버웹툰": "Naver Webtoon",
  "카카오페이지/카카오웹툰": "KakaoPage / Kakao Webtoon",
  "레진코믹스": "Lezhin Comics",
  "봄툰": "Bomtoon",
  "라인망가": "LINE Manga",
  "Pixiv 리퀘스트": "Pixiv Request",
  "Meta Llama(3.3/4 · Ollama)": "Meta Llama (3.3/4 · Ollama)",
  "Alibaba Qwen(2.5/3 로컬)": "Alibaba Qwen (2.5/3 Local)",
  "DeepSeek(V3/R1 로컬)": "DeepSeek (V3/R1 Local)",
  "WebLLM(브라우저 로컬)": "WebLLM (Browser Local)",
};

const EN_SHARD_SUMMARY: Readonly<
  Record<CompetitorShardId, { readonly category: string; readonly strength: string; readonly limit: string }>
> = {
  "webtoon-story-design": {
    category: "Story, Design & Templates",
    strength: "Specialized workflow depth in storytelling, moodboards, slides, or marketing layout ecosystems.",
    limit: "Not unified with vertical-scroll webtoon drawing, 3D camera blocking, dialogue CSV, and Rights BOM gates.",
  },
  "drawing-2d-3d-pose": {
    category: "2D Drawing, 3D Sets & Pose",
    strength: "Mature native pen latency, 3D asset catalogs, or dedicated rigging/mocap/sculpting specialization.",
    limit: "Requires juggling separate desktop apps without browser-first collaboration, CSV lettering, or OPFS durability.",
  },
  "gen-ai-3d-llm-local": {
    category: "Generative 3D, Media & LLM",
    strength: "Frontier model quality across 3D synthesis, image/video generation, audio, or local LLM inference.",
    limit: "Standalone model or generator without native multi-layer webtoon canvas editing, 3D framing, or Rights BOM checks.",
  },
  "lettering-collab-sourcing-platform": {
    category: "Lettering, Collab & Distribution",
    strength: "Established font licensing, TMS workflows, virtual offices, payment escrow, or large reader marketplaces.",
    limit: "Disconnected from in-canvas speech-balloon reflow, 3D-to-ink production handoff, and episode preflight.",
  },
};

const EN_GAP_COPY: Readonly<
  Record<string, { readonly title: string; readonly gap: string; readonly plan: string }>
> = {
  "gap-refboard-dam-always-on-top": {
    title: "Large Local Reference DAM & OS Always-on-Top Window",
    gap: "Reference boards currently cap at 32 items/32 KB and run inside browser popups rather than Eagle-scale local DAM indexing or PureRef OS always-on-top click-through.",
    plan: "Lift board limits via OPFS virtualized tiles + SQLite FTS5/OKLCH color search, and expose OS always-on-top IPC in desktop-sync.",
  },
  "gap-screenplay-roundtrip-multiplot": {
    title: "Standard Screenplay (.fdx/.fountain) Roundtrip & Multi-Plot Timeline",
    gap: "Lacks lossless Final Draft/Fountain roundtrip, Plottr-style multi-plot matrix timelines, and Scrivener EPUB/DOCX publishing compilers.",
    plan: "Add lossless .fdx/.fountain interchange, Yjs collaborative scene editing, and virtualized multi-plot matrix views.",
  },
  "gap-pptx-animatic-kr-templates": {
    title: "Editable .pptx/MP4 Animatic Export & Korean Template Ecosystem",
    gap: "Design workbench exports SVG/JSON rather than editable native .pptx binaries, guest client review links, or large Korean print-ready template catalogs.",
    plan: "Ship pure-TS OOXML .pptx & WebCodecs MP4 animatic export, token-scoped client review links, and 100+ Rights-BOM-cleared templates.",
  },
  "gap-layered-ai-consistency-infinite-board": {
    title: "Layer-Separated Character-Consistent AI Cuts & Persistent Infinite Board",
    gap: "Autopilot builds deterministic cut blueprints without layered character-consistent AI synthesis, and whiteboard remains 24h ephemeral.",
    plan: "Bind Storyworld sheets + VRM pose depth to BYOK/creator-inference layered cut drafts and upgrade whiteboard to persistent SQLite/Yjs.",
  },
  "2d-gpu-brush-latency-and-print-color-pipeline": {
    title: "Native 2D GPU Brush Commit, Ultra-Low Pen Latency & 16-bit/CMYK Print Color",
    gap: "Default raster brush commit still relies on Canvas2D, with browser pointer latency and no full 16-bit/CMYK ICC soft proofing or fluid impasto physics.",
    plan: "Promote WebGPU brush runtime as primary commit authority, bridge WinTab/PencilKit via ToonBridge, and integrate LittleCMS WASM CMYK.",
  },
  "commercial-webtoon-3d-bg-ecosystem-and-skp-fidelity": {
    title: "Large Commercial .skp Fidelity & Dedicated Webtoon 3D Asset Ecosystem",
    gap: "Browser OpenSKP parser enforces size/time guards on massive commercial .skp scenes and lacks ACON3D-scale catalog breadth.",
    plan: "Stream large .skp files through ToonBridge local sidecar into lossless GLB/USD, preserve scenes/tags, and expand Rights-BOM creator assets.",
  },
  "high-poly-sculpting-and-cloth-garment-simulation": {
    title: "High-Poly 3D Sculpting & Dynamic Cloth Wrinkle Simulation",
    gap: "3D character tuning relies on VRM sliders and spring-bone skirts without voxel/dynamic remesh sculpting or cloth pattern collision physics.",
    plan: "Embed WebGPU/WASM64 XPBD cloth collision solver and lightweight voxel sculpt brushes with automatic normal baking.",
  },
  "physics-auto-posing-and-markerless-mocap-accuracy": {
    title: "Physics Auto-Posing & Multi-Angle Markerless Mocap Accuracy",
    gap: "Single-camera upper-body webcam tracking lacks foot locking, occlusion recovery, and physics center-of-mass balance.",
    plan: "Add CoM/foot-lock IK constraints, multi-frame video mocap stabilization, and an expanded CC0 webtoon action pose library.",
  },
  "local-webllm-and-mlx-runtime": {
    title: "Zero-Install Browser WebLLM & Native Apple MLX Local Runtime",
    gap: "Local compute lane routing lacks live @mlc-ai/web-llm WebGPU weight caching and macOS Apple Silicon MLX backend support.",
    plan: "Ship @mlc-ai/web-llm WebGPU Worker with OPFS shard caching and add mlx-lm/mlx-vlm auto-detection to ToonBridge CLI.",
  },
  "masked-inpainting-and-consistent-2d-gen": {
    title: "Masked Partial Inpainting & Character-Consistent 2D Assist",
    gap: "Free image generation outputs single full frames without alpha-mask inpainting, non-destructive layer insertion, or sheet-locked consistency.",
    plan: "Serialize canvas selections as alpha masks for BYOK/ComfyUI inpainting into new layers, bound to character sheets and line edges.",
  },
  "creator-motion-render-and-keyframe-video": {
    title: "One-Click Creator Motion-Toon Render & Keyframe Video Interpolation",
    gap: "Remotion manifests are generated, but creators still lack one-click local MP4/WebM export and two-cut keyframe interpolation.",
    plan: "Connect WebCodecs + ToonBridge local rendering for zero-server-cost MP4 export and add start/end cut interpolation workflows.",
  },
  "self-hosted-oss-3d-and-dubbing-audio": {
    title: "Commercial-Safe OSS 3D (Trellis) & Multi-Speaker Dubbing/BGM Runtime",
    gap: "3D generation leans heavily on external paid credit APIs, and audio lacks CSV-driven multi-speaker dubbing and local loop BGM synthesis.",
    plan: "Register MIT Microsoft Trellis burst workers in studio-3d-smart-broker and connect ACE-Step + neural TTS to dialogue CSV.",
  },
  "gap-live-escrow-payout-and-fan-commerce": {
    title: "Live Payment Escrow Payouts & Creator/Asset Commerce Rails",
    gap: "Monetization tables and trial receipts exist, but live domestic PG escrow, cross-border payouts, and fan membership checkout are not connected.",
    plan: "Integrate domestic escrow PG and Stripe Connect/Wise into revenue_ledger with SHA-256 trial milestone release triggers.",
  },
  "gap-tms-xliff-and-translator-portal": {
    title: "Standard CAT/TMS (XLIFF/TMX) Exchange & External Translator Portal",
    gap: "Dialogue CSV/TM and MQM checks exist, but agency-standard XLIFF/TMX/TBX interchange and scoped external translator portals are missing.",
    plan: "Add bidirectional XLIFF/TMX/TBX serializers, scoped /localize/:shareToken review portals, and DeepL Pro/Papago BYOK providers.",
  },
  "gap-realtime-plaza-sync-review-and-studio-pm": {
    title: "Multi-User WebRTC Virtual Office, Live Draw-Over Review & Multi-Episode PM",
    gap: "Spatial plaza runs on local BroadcastChannel/SSE without multi-user WebRTC proximity voice, live draw-over review, or multi-episode Gantt boards.",
    plan: "Extend plaza with Yjs/WebSocket awareness + LiveKit WebRTC, add live grease-pencil draw-over pins, and upgrade buffer planner to multi-episode boards.",
  },
  "gap-korean-webfont-supply-and-offline-font-bundle": {
    title: "Commercial-Free Korean Webfont Supply & Self-Hosted Offline WOFF2 Bundles",
    gap: "Default fonts rely on 28 static Google Fonts and Chromium-only local font queries without self-hosted WOFF2 subsets or commercial font bridges.",
    plan: "Curate 150+ commercially cleared Korean fonts with OPFS/CDN WOFF2 subsets and add commercial font subscription license verification.",
  },
};

function formatPeerNameEn(name: string): string {
  if (EN_NAME_OVERRIDES[name]) return EN_NAME_OVERRIDES[name];
  if (!HANGUL_RE.test(name)) return name;
  const parenMatch = /\(([^)]+)\)/u.exec(name);
  if (parenMatch && !HANGUL_RE.test(parenMatch[1])) {
    return parenMatch[1].trim();
  }
  const stripped = name
    .replace(/\([^)]*[\uAC00-\uD7A3][^)]*\)/gu, "")
    .replace(/[\uAC00-\uD7A3\u3130-\u318F]+/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return stripped || name;
}

function formatPeerListEn(peers: string): string {
  return peers
    .split(",")
    .map((entry) => formatPeerNameEn(entry.trim()))
    .join(", ");
}

export interface GlobalCompetitorLandscapeSectionProps {
  readonly locale: BenchmarkLocale;
  readonly className?: string;
}

/**
 * 국내외 159개 경쟁 제품·사이트·AI 모델 전수 탐색기 및 ToonStudio 부재·열세 16대 기능 내재화 로드맵.
 * 과장 없이 경쟁사가 앞서는 영역을 정직하게 공개한다.
 */
export function GlobalCompetitorLandscapeSection({
  locale,
  className = "",
}: GlobalCompetitorLandscapeSectionProps): ReactElement {
  const isEn = locale === "en";
  const [tab, setTab] = useState<LandscapeTabId>("directory");
  const [shardFilter, setShardFilter] = useState<"all" | CompetitorShardId>("all");
  const [regionFilter, setRegionFilter] = useState<"all" | CompetitorRegionId>("all");
  const [query, setQuery] = useState("");
  const [showAllRows, setShowAllRows] = useState(false);

  const filteredCompetitors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GLOBAL_COMPETITOR_LANDSCAPE.filter((item) => {
      if (shardFilter !== "all" && item.shardId !== shardFilter) return false;
      if (regionFilter !== "all" && item.region !== regionFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.coreStrengthKo.toLowerCase().includes(q) ||
        item.webtoonLimitKo.toLowerCase().includes(q)
      );
    });
  }, [shardFilter, regionFilter, query]);

  const filteredGaps = useMemo(() => {
    if (shardFilter === "all") return COMPETITOR_GAP_INTERNALIZATION_ITEMS;
    return COMPETITOR_GAP_INTERNALIZATION_ITEMS.filter((item) => item.shardId === shardFilter);
  }, [shardFilter]);

  const visibleRows = showAllRows ? filteredCompetitors : filteredCompetitors.slice(0, 24);
  const krCount = GLOBAL_COMPETITOR_LANDSCAPE.filter((c) => c.region === "kr").length;
  const globalCount = GLOBAL_COMPETITOR_LANDSCAPE.filter((c) => c.region === "global").length;
  const ossCount = GLOBAL_COMPETITOR_LANDSCAPE.filter((c) => c.region === "oss").length;

  return (
    <section
      data-testid="global-competitor-landscape-section"
      aria-labelledby="global-competitor-landscape-title"
      className={`rounded-[2rem] border border-line/75 bg-panel/80 p-5 text-fg shadow-sm [word-break:keep-all] sm:p-7 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.12em] text-accent uppercase">
            <Globe2 className="size-4 shrink-0" aria-hidden="true" />
            {isEn
              ? `GLOBAL & KOREAN LANDSCAPE · ${GLOBAL_COMPETITOR_LANDSCAPE.length} PEERS & MODELS`
              : `국내외 ${GLOBAL_COMPETITOR_LANDSCAPE.length}개 경쟁 제품·사이트·AI 모델 전수 비교`}
          </p>
          <h2
            id="global-competitor-landscape-title"
            className="mt-2 font-display text-2xl font-black tracking-tight text-fg [text-wrap:balance] sm:text-3xl"
          >
            {isEn
              ? "Compare 159 domestic/global tools & AI models — plus our 16 honest gaps"
              : "미리캔버스·Canva·원툰·투닝·CSP·AI 모델 159종 전수 비교 및 부재·열세 기능 공개"}
          </h2>
          <p className="mt-2 text-sm leading-7 text-fg-2">
            {isEn
              ? `Covers ${krCount} Korean, ${globalCount} global, and ${ossCount} open-source/local tools & models across 4 production domains, alongside ${COMPETITOR_GAP_INTERNALIZATION_ITEMS.length} candidly audited missing or weaker areas and our internalization roadmap.`
              : `국내 ${krCount}종·글로벌 ${globalCount}종·오픈소스/로컬 ${ossCount}종을 규모에 관계없이 전수 대조했습니다. 경쟁사가 확실히 앞서는 ${COMPETITOR_GAP_INTERNALIZATION_ITEMS.length}대 부재·열세 기능과 내재화 설계안까지 숨김없이 공개합니다.`}
          </p>
        </div>

        <div role="tablist" aria-label={isEn ? "Landscape view" : "전수 비교 보기 전환"} className="flex flex-wrap gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "directory"}
            data-testid="landscape-tab-directory"
            onClick={() => setTab("directory")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-bold transition-colors ${
              tab === "directory"
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg"
            }`}
          >
            <Layers className="size-4 shrink-0" aria-hidden="true" />
            <span>
              {isEn
                ? `All ${GLOBAL_COMPETITOR_LANDSCAPE.length} Tools & Models`
                : `159종 경쟁 제품·모델 디렉터리`}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "gaps"}
            data-testid="landscape-tab-gaps"
            onClick={() => setTab("gaps")}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-bold transition-colors ${
              tab === "gaps"
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg"
            }`}
          >
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>
              {isEn
                ? `16 Honest Gaps & Roadmap`
                : `부재·열세 ${COMPETITOR_GAP_INTERNALIZATION_ITEMS.length}대 기능 & 내재화`}
            </span>
          </button>
        </div>
      </div>

      {/* Domain shard filters */}
      <div className="mt-5 flex flex-wrap gap-1.5" role="group" aria-label={isEn ? "Filter by domain" : "분야별 필터"}>
        <button
          type="button"
          aria-pressed={shardFilter === "all"}
          onClick={() => setShardFilter("all")}
          className={`min-h-11 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            shardFilter === "all"
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-card text-fg-2 hover:text-fg"
          }`}
        >
          {isEn ? `All domains (${GLOBAL_COMPETITOR_LANDSCAPE.length})` : `전체 분야 (${GLOBAL_COMPETITOR_LANDSCAPE.length})`}
        </button>
        {COMPETITOR_SHARD_META.map((shard) => {
          const count = GLOBAL_COMPETITOR_LANDSCAPE.filter((c) => c.shardId === shard.id).length;
          return (
            <button
              key={shard.id}
              type="button"
              aria-pressed={shardFilter === shard.id}
              onClick={() => setShardFilter(shard.id)}
              className={`min-h-11 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                shardFilter === shard.id
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {isEn ? `${shard.labelEn} (${count})` : `${shard.labelKo} (${count})`}
            </button>
          );
        })}
      </div>

      {tab === "directory" ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="relative flex min-w-[240px] flex-1 items-center">
              <Search className="pointer-events-none absolute left-3.5 size-4 text-fg-3" aria-hidden="true" />
              <input
                type="search"
                value={query}
                data-testid="landscape-search-input"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setShowAllRows(false);
                }}
                placeholder={
                  isEn
                    ? "Search Canva, MiriCanvas, Onetoon, Plottr, CSP, Tripo, Claude…"
                    : "미리캔버스, Canva, 원툰, 투닝, Plottr, CSP, ACON3D, Tripo, Claude 등 검색…"
                }
                aria-label={isEn ? "Search competitors and models" : "경쟁 제품 및 AI 모델 검색"}
                className="min-h-11 w-full rounded-xl border border-line bg-card py-2 pr-3 pl-10 text-xs text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              />
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={isEn ? "Filter by region" : "지역·유형 필터"}>
              {REGION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={regionFilter === opt.id}
                  onClick={() => setRegionFilter(opt.id)}
                  className={`min-h-11 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    regionFilter === opt.id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:text-fg"
                  }`}
                >
                  {isEn ? opt.labelEn : opt.labelKo}
                </button>
              ))}
            </div>
          </div>

          <p className="text-xs font-semibold tabular-nums text-fg-3">
            {isEn
              ? `Showing ${visibleRows.length} of ${filteredCompetitors.length} matched tools & models`
              : `검색 결과 ${filteredCompetitors.length}종 중 ${visibleRows.length}종 표시`}
          </p>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visibleRows.map((item) => {
              const badge = STATUS_BADGE[item.toonstudioStatus];
              const enShard = EN_SHARD_SUMMARY[item.shardId];
              const displayName = isEn ? formatPeerNameEn(item.name) : item.name;
              const displayCategory = isEn ? enShard.category : item.category;
              const displayStrength = isEn ? enShard.strength : item.coreStrengthKo;
              const displayLimit = isEn ? enShard.limit : item.webtoonLimitKo;
              const regionLabel =
                item.region === "kr"
                  ? isEn ? "KR" : "국내"
                  : item.region === "oss"
                    ? isEn ? "OSS" : "오픈소스"
                    : isEn ? "Global" : "글로벌";
              return (
                <article
                  key={`${item.shardId}-${item.name}`}
                  className="flex flex-col justify-between gap-2.5 rounded-2xl border border-line/75 bg-card p-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <h3 className="text-sm font-bold text-fg">{displayName}</h3>
                      <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                        {isEn ? badge.en : badge.ko}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-fg-3">
                      <span className="rounded bg-panel px-1.5 py-0.5 font-semibold text-fg-2">{regionLabel}</span>
                      <span>{displayCategory}</span>
                      {!isEn ? (
                        <>
                          <span>·</span>
                          <span>{item.pricingModel}</span>
                        </>
                      ) : null}
                    </div>
                    <p className="text-xs leading-5 text-fg-2">
                      <strong className="font-semibold text-fg">{isEn ? "Strength: " : "강점: "}</strong>
                      {displayStrength}
                    </p>
                    <p className="text-xs leading-5 text-fg-3">
                      <strong className="font-semibold text-fg-2">{isEn ? "Webtoon limit: " : "웹툰 한계: "}</strong>
                      {displayLimit}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>

          {filteredCompetitors.length > 24 ? (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                data-testid="landscape-toggle-all-btn"
                onClick={() => setShowAllRows((prev) => !prev)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-5 py-2.5 text-xs font-bold text-fg hover:border-accent"
              >
                {showAllRows
                  ? isEn ? "Show compact top 24" : "상위 24종만 접어 보기"
                  : isEn
                    ? `Show all ${filteredCompetitors.length} tools & models`
                    : `전체 ${filteredCompetitors.length}종 모두 펼쳐 보기`}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-5 grid gap-3 md:grid-cols-2" data-testid="landscape-gaps-grid">
          {filteredGaps.map((gap) => {
            const state = GAP_STATE_LABEL[gap.currentStatus];
            const enGap = EN_GAP_COPY[gap.id];
            const gapTitle = isEn && enGap ? enGap.title : gap.titleKo;
            const gapPeers = isEn ? formatPeerListEn(gap.benchmarkPeers) : gap.benchmarkPeers;
            const gapBody = isEn && enGap ? enGap.gap : gap.honestGapKo;
            const gapPlan = isEn && enGap ? enGap.plan : gap.internalizationPlanKo;
            return (
              <article
                key={gap.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-line/75 bg-card p-4"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-black text-accent">
                      {gap.severity}
                    </span>
                    <span className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${state.cls}`}>
                      {isEn ? state.en : state.ko}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-fg">{gapTitle}</h3>
                  <p className="text-[11px] font-semibold text-fg-3">
                    {isEn ? "Reference leaders: " : "주요 비교 대상: "}
                    {gapPeers}
                  </p>
                  <p className="text-xs leading-6 text-fg-2">
                    <strong className="font-semibold text-fg">{isEn ? "Honest gap: " : "현재 격차: "}</strong>
                    {gapBody}
                  </p>
                </div>
                <div className="rounded-xl border border-accent/25 bg-accent-soft/45 p-3 text-xs leading-5 text-fg">
                  <span className="inline-flex items-center gap-1 font-bold text-accent">
                    <Wrench className="size-3.5 shrink-0" aria-hidden="true" />
                    {isEn ? "Internalization plan" : "내재화 기술 해법"}
                  </span>
                  <p className="mt-1 text-fg-2">{gapPlan}</p>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
