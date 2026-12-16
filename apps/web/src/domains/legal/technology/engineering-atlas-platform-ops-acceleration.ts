import { sampleSource, t } from "./engineering-atlas-web-platform-helpers";

import type { EngineeringAtlasEntry } from "./engineering-atlas-types";

/**
 * 기술 도감 · platform-ops 카테고리 — R2 WASM CAS·CI/Docker/타입체크 가속·
 * Rust/PostgreSQL 직결 읽기·스튜디오 번들·WASM64·그래프 래칫 카드.
 * 사실은 2026-12-16 기준 저장소 코드·설정·테스트·워크플로를 대조해 적었다.
 */
export const PLATFORM_OPS_ACCELERATION_CARDS: readonly EngineeringAtlasEntry[] = [
  {
    id: "r2-wasm-cas-edge-brotli-tiering",
    category: "platform-ops",
    name: "R2 WASM CAS, Edge Brotli & Early Hints",
    title: t(
      "Git 태그 없는 R2 WASM CAS · 엣지 Brotli 사전압축 · Early Hints",
      "Tagless R2 WASM CAS, Edge Brotli Precompression & Early Hints",
    ),
    status: "live",
    tagline: t(
      "SHA-256 주소로 R2에서 WASM 11종을 바로 받고, 엣지 Brotli·요청 병합·Early Hints로 전송을 줄입니다.",
      "Fetches 11 WASM binaries from R2 by SHA-256 and trims delivery with edge Brotli, coalescing and Early Hints.",
    ),
    background: [
      t(
        "스튜디오가 쓰는 C++/Rust 기반 WASM 바이너리 11종(wasm64 8종·Vello 2종·Hokusai 1종)을 Git 저장소에 직접 넣으면 클론과 체크아웃이 무거워집니다. 이전에는 GitHub Release 태그에 의존할 여지가 있었으나, 현재는 Git 태그 0건·GitHub Release 0건 상태로 전환해 config/studio-wasm-artifacts.json(스키마 2)에 정본 SHA-256과 바이트 크기를 적고 Cloudflare R2의 /assets/studio/wasm-cas/<sha256>.wasm 경로로만 관리합니다.",
        "Storing 11 Studio WASM binaries (8 wasm64, 2 Vello, 1 Hokusai) directly in Git bloats clones and checkouts. Rather than relying on release tags, config/studio-wasm-artifacts.json (schema 2) pins each canonical SHA-256 and byte length with zero Git tags or GitHub Releases, serving them strictly from Cloudflare R2 at /assets/studio/wasm-cas/<sha256>.wasm.",
      ),
      t(
        "materialize-studio-wasm.mjs는 소스 루트 다이제스트를 대조한 뒤 R2에서 accept-encoding: identity로 바이너리를 받아 바이트 크기, SHA-256 해시, 8바이트 WASM 매직 헤더를 모두 검증합니다. 통과한 파일만 O_EXCL(flag: 'wx')과 하드링크로 원자 배치해 손상된 부분 파일이 남지 않습니다.",
        "materialize-studio-wasm.mjs checks source-root digests, fetches with accept-encoding: identity, verifies exact byte length, SHA-256 hash and the 8-byte WASM magic header, and atomically places verified binaries with O_EXCL and hard links so partial files never survive.",
      ),
      t(
        "전송 계층에서는 정적 Worker가 R2 ${key}.br 사전압축 객체를 우선 읽고, encodeBody: 'manual'과 cloudflare-cdn-cache-control: no-store를 설정해 엣지 이중 Brotli 압축을 막습니다. 또한 edge-cache-coalescer.mjs의 Singleflight가 같은 공개 GET 미스를 원점 호출 1건으로 병합하고, 만료 후에는 SWR로 기존 캐시를 즉시 내려 주면서 ctx.waitUntil로 뒤에서 갱신합니다.",
        "On the delivery path, the static Worker reads precompressed R2 ${key}.br objects and sets encodeBody: 'manual' with cloudflare-cdn-cache-control: no-store to block double Brotli compression. Meanwhile edge-cache-coalescer.mjs coalesces concurrent GET misses into one origin fetch via Singleflight and serves stale responses via ctx.waitUntil SWR.",
      ),
      t(
        "운영 반영 구분: SHA-256 매니페스트 기반 R2 CAS 서빙 11종과 엣지 Worker 사전압축·요청 병합·Early Hints 헤더(Link 폰트 preload 및 Speculation-Rules)는 이미 라이브 커밋(57565f5d3a)으로 가동 중입니다. 다만 실제 브라우저가 103 Early Hints를 먼저 받는 여부는 Cloudflare 엣지 정책 설정에 따라 달라집니다.",
        "Live status nuance: serving all 11 WASM binaries from tagless R2 CAS alongside Worker precompressed Brotli, Singleflight/SWR coalescing and root Link preload plus Speculation-Rules headers is live since commit 57565f5d3a, while client 103 Early Hints dispatch depends on Cloudflare edge behavior.",
      ),
    ],
    keyPoints: [
      t("11개 WASM을 SHA-256 R2 CAS로 서빙(Git 태그 0건)", "11 WASM files served via SHA-256 R2 CAS with zero Git tags"),
      t("사전압축 .br · encodeBody: manual로 이중 압축 차단", "Precompressed .br + encodeBody: manual avoids double compression"),
      t("Singleflight 병합과 엣지 SWR로 동시 미스 1회만 원점 호출", "Singleflight & SWR coalesce concurrent misses into 1 origin fetch"),
      t("HTML 응답에 폰트 Link preload와 103 Early Hints 적용", "HTML responses emit font Link preload and 103 Early Hints"),
    ],
    diagram: {
      id: "r2-wasm-cas-edge-brotli-tiering-diagram",
      kind: "sequence",
      title: t("R2 WASM CAS 사전압축 · 요청 병합 · Early Hints 흐름", "R2 WASM CAS precompression, coalescing and Early Hints flow"),
      caption: t(
        "정적 HTML은 폰트 preload 힌트를 먼저 보내고, 동시 GET 미스는 Singleflight 1건으로 묶여 .br 객체를 전달합니다.",
        "HTML responses emit font preload hints while concurrent misses coalesce once before reading R2 .br objects.",
      ),
      alt: t(
        "브라우저가 HTML과 WASM을 요청하면 정적 Worker가 Link preload 힌트를 내려 보내고 엣지 캐시 Singleflight가 동시 미스를 1건으로 묶어 R2 CAS에서 사전압축된 .br 객체를 읽은 뒤 encodeBody manual로 반환합니다.",
        "When browsers request HTML and WASM, the static Worker emits Link preload hints, coalesces misses through edge cache Singleflight into one R2 CAS .br read, and responds with encodeBody manual.",
      ),
      actors: [
        { id: "browser", label: t("브라우저", "Browser"), sub: t("HTML · WASM 요청", "HTML & WASM client"), tone: "local" },
        { id: "worker", label: t("정적 Worker", "Static Worker"), sub: t("preload · .br · SWR", "preload, .br & SWR"), tone: "edge" },
        { id: "cache", label: t("엣지 캐시", "Edge Cache"), sub: t("Singleflight 병합", "Singleflight lock"), tone: "edge" },
        { id: "r2", label: t("R2 CAS", "R2 CAS"), sub: t("<sha256>.wasm(.br)", "<sha256>.wasm(.br)"), tone: "server" },
      ],
      messages: [
        { from: "browser", to: "worker", label: t("GET / · Link preload 요청", "GET / & Link preload"), note: t("HTML 진입 및 폰트 힌트", "HTML entry & font hint") },
        { from: "worker", to: "browser", label: t("Link 폰트 preload · Speculation", "Font preload & Speculation"), style: "dashed", note: t("103 Early Hints 헤더 기준", "Feeds 103 Early Hints") },
        { from: "browser", to: "worker", label: t("GET WASM CAS (<sha>)", "GET WASM CAS (<sha>)"), note: t("/assets/studio/wasm-cas · br", "/assets/studio/wasm-cas · br") },
        { from: "worker", to: "cache", label: t("caches.default 조회 (.manual-br)", "Lookup caches.default (.manual-br)") },
        { from: "cache", to: "r2", label: t("Singleflight 1건만 R2 .br 읽기", "Singleflight 1 R2 .br fetch"), note: t("N건 동시 미스 → 원점 1회", "N concurrent misses -> 1 read") },
        { from: "r2", to: "cache", label: t("Brotli 사전압축 바이트 스트림", "Precompressed Brotli stream"), style: "dashed" },
        { from: "cache", to: "worker", label: t("immutable + no-store 캐시 저장", "Store immutable .manual-br"), style: "dashed", note: t("SWR 만료 뒤 비동기 갱신", "WaitUntil SWR revalidation") },
        { from: "worker", to: "browser", label: t("encodeBody: manual 그대로 전달", "Pass encodeBody: manual"), style: "dashed", note: t("이중 Brotli 압축 차단", "Blocks double compression") },
      ],
    },
    usage: [
      {
        feature: t("빌드·로컬 WASM 11종 R2 CAS 동기화", "Sync 11 WASM binaries from R2 CAS"),
        role: t(
          "스키마 2 매니페스트의 SHA-256과 바이트 길이, WASM 매직 헤더를 대조해 Git 태그 없이 내려받습니다.",
          "Fetches 11 artifacts without Git tags, verifying SHA-256, byte length and WASM magic bytes.",
        ),
        paths: ["config/studio-wasm-artifacts.json", "scripts/materialize-studio-wasm.mjs"],
      },
      {
        feature: t("정적 Worker 사전압축 Brotli · 요청 병합 · Early Hints", "Static Worker precompressed Brotli, coalescing & Early Hints"),
        role: t(
          "R2 .br 객체를 encodeBody: manual로 전달하고, Singleflight/SWR과 폰트 Link preload 헤더를 적용합니다.",
          "Streams R2 .br objects via encodeBody: manual alongside Singleflight/SWR and root Link preload headers.",
        ),
        paths: [
          "deploy/cloudflare-static/src/index.ts",
          "deploy/cloudflare-static/src/r2-edge-cache.ts",
          "deploy/cloudflare-static/edge-cache-coalescer.mjs",
          "deploy/cloudflare-static/src/static-navigation.ts",
        ],
        route: "/studio",
      },
    ],
    samples: [
      {
        kind: "simplified",
        title: t("WASM CAS SHA-256 주소 결합 · .br 수동 인코딩 캐시 키 결정", "WASM CAS path resolution and manual .br cache key"),
        language: "ts",
        ...sampleSource([
          ["export interface WasmCasEntry {"],
          ["  readonly sha256: string;"],
          ["  readonly byteLength: number;"],
          ["}"],
          ["export function buildWasmCasObjectKey(entry: WasmCasEntry, acceptEncoding: string): { key: string; manualBr: boolean } {"],
          ["  const baseKey = `assets/studio/wasm-cas/${entry.sha256}.wasm`;", "Git 태그 대신 SHA-256 내용 주소 사용", "Content-addressed by SHA-256 without Git tags"],
          ["  const acceptsBr = acceptEncoding.toLowerCase().includes('br');"],
          ["  return acceptsBr ? { key: `${baseKey}.br`, manualBr: true } : { key: baseKey, manualBr: false };", "사전압축 객체 선택 시 이중 압축 방지 플래그 활성", "Selects .br object and flags manual encoding"],
          ["}"],
        ]),
        explain: t(
          "해시 고정 R2 키를 만들고 클라이언트가 Brotli를 지원하면 .br 객체와 manual 인코딩 경로를 선택합니다.",
          "Builds content-addressed R2 keys and chooses the .br object plus manual encoding path when Brotli is accepted.",
        ),
        source: "deploy/cloudflare-static/src/r2-edge-cache.ts",
        verify: "types",
      },
    ],    links: [
      {
        title: "Cloudflare Workers · Cache API & encodeBody manual",
        url: "https://developers.cloudflare.com/workers/runtime-apis/cache/",
        kind: "docs",
        note: t("Worker 엣지 캐시 키(.manual-br)와 사전압축 응답 전달 근거", "Worker Cache API and precompressed response handling"),
      },
      {
        title: "Cloudflare Cache · Early Hints (103 Link Preload)",
        url: "https://developers.cloudflare.com/cache/advanced-configuration/early-hints/",
        kind: "docs",
        note: t("정적 HTML Link preload 헤더 기반 103 Early Hints 동작 문서", "Cloudflare 103 Early Hints fed by HTML Link preload headers"),
      },
    ],
    chapterIds: ["storage", "delivery", "content-addressing"],
    talk: {
      pitch: t(
        "스튜디오 WASM 11종을 Git 태그와 Release 0건인 R2 SHA-256 주소로 옮기고, 엣지에서 .br 사전압축·Singleflight 요청 병합·폰트 Early Hints를 묶어 전송 지연을 낮췄습니다.",
        "Moves all 11 Studio WASM files to tagless SHA-256 R2 paths and trims transfer latency via precompressed .br reads, Singleflight coalescing and Early Hints.",
      ),
      questions: [
        {
          question: t("왜 .br 객체를 전달할 때 encodeBody: manual이 필요합니까?", "Why does serving a .br object require encodeBody: manual?"),
          answer: t(
            "R2에 이미 Brotli로 압축된 바이트를 Worker가 일반 응답으로 넘기면 엣지가 한 번 더 압축해 파일이 깨질 수 있습니다. encodeBody: manual과 no-store 캐시 헤더로 원형 바이트 그대로 보냅니다.",
            "Returning precompressed R2 bytes as an auto-encoded body lets the edge re-compress them; encodeBody: manual and no-store preserve exact precompressed bytes.",
          ),
        },
        {
          question: t("Git 태그 없이도 구버전과 현버전 WASM이 섞이지 않습니까?", "How do old and new WASM versions stay isolated without Git tags?"),
          answer: t(
            "객체 경로가 /assets/studio/wasm-cas/<sha256>.wasm이라 바이트가 바뀌면 주소 자체가 달라지고, 매니페스트 검사가 바이트 길이·SHA-256·WASM 매직 헤더를 대조해 섞이지 않습니다.",
            "Paths contain the full SHA-256 digest, so every binary change produces a distinct immutable key verified against byte length, hash and WASM magic bytes.",
          ),
        },
      ],
    },
    technologies: ["Cloudflare R2", "Cloudflare Workers", "Brotli", "WASM"],
    facts: [
      { value: "11종 · 태그 0건", label: t("R2 CAS 등록 WASM 바이너리 수 및 Git 태그 수", "R2 CAS WASM binary count and Git tag count"), source: "config/studio-wasm-artifacts.json" },
      { value: "1년 immutable", label: t("WASM CAS 캐시 max-age=31536000 및 O_EXCL 배치", "WASM CAS cache max-age=31536000 and O_EXCL placement"), source: "scripts/materialize-studio-wasm.mjs" },
      { value: "N→1 병합 · .br", label: t("동시 GET 미스 Singleflight 병합 및 사전압축 전달", "Concurrent GET Singleflight coalescing and .br stream"), source: "deploy/cloudflare-static/edge-cache-coalescer.mjs" },
    ],
    reviewedAt: "2026-12-16",
  },  {
    id: "ci-sparse-cargo-docker-tsgo-acceleration",
    category: "platform-ops",
    name: "Sparse CI, Cargo Docker Cache, R2 24x & tsgo",
    title: t(
      "Sparse 체크아웃 · Cargo 레이어 캐시 · R2 동시성 24 · tsgo 옵트인",
      "Sparse CI Checkout, Cargo Layer Cache, 24x R2 Rollout & tsgo Opt-in",
    ),
    status: "configured",
    tagline: t(
      "Sparse 체크아웃·Cargo Docker 레이어 캐시·R2 동시성 24 전이·tsgo 옵트인으로 빌드와 배포를 단축합니다.",
      "Speeds CI and rollout via sparse checkouts, Cargo Docker caches, 24-way R2 staging and tsgo opt-in.",
    ),
    background: [
      t(
        "클라우드 배포 워크플로(cloud-production-deploy.yml)의 6개 잡은 actions/checkout에 filter: blob:none과 작업별 sparse-checkout을 적용해 필요한 경로만 받습니다. cloudflare-web 잡은 build-static-catalog.ts의 콘텐츠 해시 캐시 키(--print-cache-key)가 맞으면 정적 카탈로그 재생성을 건너뛰고, build:bundle로 이미 검증된 타입체크를 다시 돌리지 않고 Vite 번들만 빌드합니다.",
        "All six jobs in cloud-production-deploy.yml enable filter: blob:none and scoped sparse-checkout paths. The cloudflare-web job keys off build-static-catalog.ts --print-cache-key and runs build:bundle to execute Vite bundling without repeating already-run typechecks.",
      ),
      t(
        "Core API 이미지(deploy/core-api/Dockerfile)는 rust:1.97.0-bookworm 스테이지에서 워크스페이스 Cargo.toml 8종과 루트 Cargo.lock(crates/toonstudio-core-api/Cargo.lock)을 먼저 복사하고 스텁 소스로 의존 크레이트를 사전 컴파일합니다. 이후 toonstudio-*와 studio-* 지문만 지운 뒤 crates/를 복사하므로 앱 코드 수정 시 외부 크레이트 재컴파일을 피합니다.",
        "The Core API Dockerfile copies eight workspace Cargo.toml manifests and crates/toonstudio-core-api/Cargo.lock into rust:1.97.0-bookworm first and prebuilds external crates against stub entrypoints. Cleaning only internal toonstudio-*/studio-* fingerprints before copying crates/ skips rebuilding dependencies on app changes.",
      ),
      t(
        "구현과 배포 구분: R2 에셋 전이(web-release-transition.mjs)의 기본 동시성 24·O(1) Map 보존 필터·build-meta.json 전파 4회 재시도(2·2·3·4초)와 typecheck-shards.mjs --engine=tsgo 옵트인 경로는 통합 브랜치에 구성(configured)되어 있으며 기본 타입체크 엔진은 아직 tsc입니다. 실제 배포 시간 단축은 브랜치 푸시·수동 배포 실행 뒤 계측합니다.",
        "Configured scope: 24-way R2 asset transitions, O(1) Map retention lookup, four-step build-meta.json propagation retries (2s/2s/3s/4s) and opt-in --engine=tsgo sharding (defaulting to tsc) are integrated on branch; wall-clock cloud gains await push and manual deploy.",
      ),
    ],
    keyPoints: [
      t("배포 6개 잡 Sparse Checkout + build:bundle 중복 체크 제거", "6 deploy jobs use sparse-checkout + build:bundle skips duplicate tsc"),
      t("Dockerfile Cargo.toml 8종 + Cargo.lock 선빌드로 크레이트 캐시 재사용", "Dockerfile prebuilds 8 Cargo.toml manifests + Cargo.lock to cache external crates"),
      t("R2 전이 동시성 24 · Map O(1) · build-meta HIT 4회 확인", "24x R2 transition, O(1) Map filter and 4-step build-meta HIT retry"),
      t("tsgo 타입체커 옵트인(--engine=tsgo) 구성 · 기본값은 tsc 유지", "Opt-in --engine=tsgo typechecking alongside default tsc"),
    ],    diagram: {
      id: "ci-sparse-cargo-docker-tsgo-acceleration-diagram",
      kind: "layers",
      title: t("CI·컨테이너·R2 전이 파이프라인 가속 계층", "CI, container build and R2 rollout acceleration layers"),
      caption: t(
        "체크아웃 범위 축소, 정적 카탈로그 해시 캐시, Cargo 의존성 레이어, R2 동시성 24 전이가 각 병목을 줄입니다.",
        "Scoped checkouts, static-catalog content hashes, Cargo prebuild layers and 24-way R2 staging trim rollout stages.",
      ),
      alt: t(
        "1층은 6개 잡 Git Sparse Checkout, 2층은 정적 카탈로그 콘텐츠 해시 캐시와 build:bundle 단일 Vite 빌드 및 tsgo 옵트인, 3층은 Dockerfile Cargo.toml 8개 사전 빌드 레이어, 4층은 R2 동시성 24 업로드와 Map O(1) 필터 및 build-meta.json 4회 재시도입니다.",
        "Four acceleration layers: (1) six-job sparse checkout, (2) static-catalog content hash cache, build:bundle without duplicate tsc and tsgo opt-in, (3) eight-manifest Cargo Dockerfile prebuild, and (4) 24-way R2 staging with O(1) retention and 4-step build-meta retries.",
      ),
      layers: [
        {
          id: "sparse",
          label: t("1. 6개 잡 Git Sparse Checkout", "1. 6-job Git Sparse Checkout"),
          sub: t("actions/checkout blob:none + 잡별 필요 경로만 복원", "blob:none clone restoring job-scoped directories only"),
          tone: "edge",
          chips: ["blob:none", "6 Jobs", "GitHub Actions"],
        },
        {
          id: "bundle",
          label: t("2. 해시 캐시 · build:bundle · tsgo", "2. Hash cache, build:bundle & tsgo"),
          sub: t("정적 카탈로그 해시 키 · Vite 단독 빌드 · --engine=tsgo 옵트인", "Static catalog cache key, Vite-only bundle & --engine=tsgo opt-in"),
          tone: "local",
          chips: ["build-static-catalog", "build:bundle", "tsgo"],
        },
        {
          id: "cargo",
          label: t("3. Docker Cargo 의존성 사전 빌드", "3. Docker Cargo dep prebuild"),
          sub: t("Cargo.toml 8종 선빌드 + 내부 지문만 제거 뒤 crates 증분 빌드", "Prebuild 8 manifests then clean internal crate fingerprints"),
          tone: "server",
          chips: ["rust:1.97", "Cargo Cache", "Dockerfile"],
        },
        {
          id: "r2rollout",
          label: t("4. R2 동시성 24 · build-meta 재시도", "4. R2 24x staging & meta retries"),
          sub: t("Map O(1) 보존 필터 + 동시 업로드 + HIT 4회(2·2·3·4초) 확인", "O(1) Map lookup, 24x upload & 4 build-meta HIT checks"),
          tone: "good",
          chips: ["Concurrency 24", "O(1) Map", "HIT Retry"],
        },
      ],
      brackets: [
        { label: t("클라우드 배포 대기 가속 체인", "Integrated rollout pipeline"), layerIds: ["sparse", "bundle", "cargo", "r2rollout"] },
      ],
    },
    usage: [
      {
        feature: t("6개 배포 잡 Sparse 체크아웃 및 정적 카탈로그 캐시", "6-job sparse checkout & static catalog content cache"),
        role: t(
          "불필요한 바이너리·이력 다운로드를 빼고, build:bundle과 해시 캐시로 웹 번들 단계를 줄입니다.",
          "Skips unused paths and avoids duplicate typechecking via build:bundle plus hash-keyed catalog caching.",
        ),
        paths: [
          ".github/workflows/cloud-production-deploy.yml",
          "scripts/build-static-catalog.ts",
          "package.json",
        ],
      },
      {
        feature: t("Cargo Docker 레이어 캐시 · R2 동시성 24 전이 · tsgo 옵트인", "Cargo Docker cache, 24x R2 staging & tsgo opt-in"),
        role: t(
          "크레이트 사전 빌드로 Docker 재컴파일을 줄이고, 동시성 24 R2 전이와 tsgo 샤딩 옵션을 둡니다.",
          "Prebuilds Rust dependencies, uploads R2 assets at concurrency 24 and adds opt-in tsgo sharding.",
        ),
        paths: [
          "deploy/core-api/Dockerfile",
          "scripts/lib/web-release-transition.mjs",
          "scripts/typecheck-shards.mjs",
        ],
      },
    ],
    samples: [
      {
        kind: "simplified",
        title: t("tsgo 타입체크 엔진 옵트인과 R2 동시성 상한 정규화", "Opt-in tsgo engine flag and clamped R2 concurrency"),
        language: "ts",
        ...sampleSource([
          ["export type TypecheckEngine = 'tsc' | 'tsgo';"],
          ["export function resolveTypecheckEngine(flag: string | undefined): TypecheckEngine {"],
          ["  return flag === 'tsgo' ? 'tsgo' : 'tsc';", "명시적 --engine=tsgo 지정 시에만 실험 엔진 활성화", "Uses tsgo only when explicitly requested"],
          ["}"],
          ["export function clampReleaseConcurrency(requested = 24): number {"],
          ["  const n = Math.trunc(requested);"],
          ["  return Math.min(64, Math.max(1, Number.isFinite(n) ? n : 24));", "기본 동시성 24, 허용 상한 64로 클램프", "Defaults to 24 and clamps at 64"],
          ["}"],
        ]),
        explain: t(
          "기본 타입체크는 tsc를 유지하면서 --engine=tsgo 옵션을 받고, R2 릴리스 전이 동시성은 24(상한 64)로 고정합니다.",
          "Keeps tsc as default while accepting --engine=tsgo and clamping R2 release upload concurrency around 24 (max 64).",
        ),
        source: "scripts/typecheck-shards.mjs",
        verify: "types",
      },
    ],    links: [
      {
        title: "Git · git-sparse-checkout Documentation",
        url: "https://git-scm.com/docs/git-sparse-checkout",
        kind: "docs",
        note: t("부분 체크아웃(non-cone + blob:none) Git 공식 매뉴얼", "Official Git manual for sparse-checkout and partial clones"),
      },
      {
        title: "Docker Docs · Build Cache & Registry Mounts",
        url: "https://docs.docker.com/build/cache/",
        kind: "docs",
        note: t("Dockerfile 선빌드 레이어와 캐시 마운트(--mount=type=cache) 기준", "Docker layer caching and BuildKit cache mount guide"),
      },
    ],
    chapterIds: ["quality", "delivery", "infrastructure"],
    talk: {
      pitch: t(
        "6개 배포 잡 Sparse Checkout, 해시 키 정적 카탈로그, Docker Cargo 선빌드 레이어, R2 동시성 24 전이, tsgo 옵트인을 한 번에 묶어 빌드와 업로드 대기 시간을 줄였습니다.",
        "Combines 6-job sparse checkouts, content-hashed catalog cache, Cargo Docker prebuilds, 24x R2 staging and opt-in tsgo sharding.",
      ),
      questions: [
        {
          question: t("왜 tsgo를 곧바로 기본값으로 바꾸지 않고 옵트인으로 두었습니까?", "Why is tsgo opt-in rather than the immediate default?"),
          answer: t(
            "배포 워크플로와 로컬 회귀 게이트는 정본 tsc 진단과 일관성을 먼저 확인해야 하므로 --engine=tsgo 또는 환경변수로 먼저 검증한 뒤 전환하기 위함입니다.",
            "Release gates validate exact parity with canonical tsc diagnostics first, exposing tsgo via --engine=tsgo or env before switching the default.",
          ),
        },
        {
          question: t("Dockerfile에서 Cargo.toml 8개를 먼저 빌드한 뒤 왜 내부 지문을 지웁니까?", "Why clear internal crate fingerprints after Cargo dependency prebuild?"),
          answer: t(
            "외부 크레이트는 캐시에 남기면서 toonstudio-*·studio-* 더미 스텁 지문만 지워야 실제 crates/ 소스가 정상 재컴파일되기 때문입니다.",
            "Clearing only toonstudio-*/studio-* fingerprints keeps external crates cached while forcing Cargo to compile the real workspace crates.",
          ),
        },
      ],
    },
    technologies: ["GitHub Actions", "pnpm", "Vite", "TypeScript", "Docker", "Cargo"],
    facts: [
      { value: "6개 잡 Sparse", label: t("cloud-production-deploy.yml 부분 체크아웃 적용 잡 수", "Jobs in cloud-production-deploy.yml with sparse-checkout"), source: ".github/workflows/cloud-production-deploy.yml" },
      { value: "8개 Cargo.toml", label: t("Dockerfile 의존성 선빌드 레이어 매니페스트 수", "Workspace manifests prebuilt in Core API Dockerfile"), source: "deploy/core-api/Dockerfile" },
      { value: "동시성 24 · 4회", label: t("R2 에셋 전이 기본 동시성 및 build-meta 재시도 횟수", "Default R2 upload concurrency and build-meta retry count"), source: "scripts/lib/web-release-transition.mjs" },
    ],
    reviewedAt: "2026-12-16",
  },  {
    id: "rust-core-api-pg-readpool-cover-guard",
    category: "platform-ops",
    name: "Rust Core API PgReadPool & Cover Guard",
    title: t(
      "Rust Core API PostgreSQL 직결 읽기 · TLS 마스킹 · /api/cover 프록시",
      "Rust Core API PgReadPool, TLS Redaction & /api/cover SSRF Proxy",
    ),
    status: "configured",
    tagline: t(
      "Rust Core API가 PostgreSQL을 읽기 전용 풀(max 2)로 직결 조회하고, 공개 읽기·표지 프록시를 안전하게 처리합니다.",
      "Reads PostgreSQL directly in Rust via a read-only pool (max 2) with fail-closed auth and SSRF-safe cover proxy.",
    ),
    background: [
      t(
        "crates/toonstudio-core-api의 PgReadPool은 2-워커 Tokio 런타임과 deadpool_postgres(기본 max_size=2, 범위 1..=10)로 PostgreSQL을 직결 조회합니다. 연결 시 default_transaction_read_only=on과 8초 statement_timeout을 걸고, pg_tls.rs가 NODE_EXTRA_CA_CERTS·인증서 SHA-256 핀 검증과 연결 문자열 크리덴셜 마스킹(redact_pg_error_text)을 처리합니다.",
        "PgReadPool in toonstudio-core-api queries PostgreSQL directly using a 2-worker Tokio runtime and deadpool_postgres (max_size=2, range 1..=10), enforcing default_transaction_read_only=on, 8s statement_timeout, NODE_EXTRA_CA_CERTS/SHA-256 TLS verification and credential redaction.",
      ),
      t(
        "공개 읽기 Tier 1(/api/config, /api/home, /api/titles/:id)은 DB에서 실제 작품·리뷰 집계를 조회하고, /api/auth/session은 session_version 일치와 DB 오류 시 503 DATABASE_UNAVAILABLE로 fail-closed 응답합니다. 표지 프록시(routes/catalog_cover.rs)는 Chrome 131 UA 전송, Referer 제거, 허용 호스트 리다이렉트 4회 이하, 이미지 매직 바이트 및 10 MiB 상한을 검사합니다.",
        "Public Tier 1 routes (/api/config, /api/home, /api/titles/:id) aggregate live DB data while /api/auth/session fails closed with 503 DATABASE_UNAVAILABLE. catalog_cover.rs proxies /api/cover with Chrome 131 UA, Referer stripping, <=4 allowlisted redirects, image magic sniffing and a 10 MiB cap.",
      ),
      t(
        "배포 상태 구분: Rust Core API 직결 읽기 풀, 세션 검증, 표지 프록시 구현과 단위 테스트는 현재 브랜치에 구성(configured) 완료되었습니다. 서울 onpod 운영 컨테이너(toonstudio-api) 반영은 후속 api-only 컨테이너 배포 후 실제 트래픽으로 검증합니다.",
        "Rollout nuance: the Rust PostgreSQL read pool, fail-closed auth routes and cover proxy are configured and tested on branch, queued for Seoul onpod api-only container deployment.",
      ),
    ],
    keyPoints: [
      t("PgReadPool max 2 · default_transaction_read_only=on 직결 읽기", "PgReadPool max 2 with default_transaction_read_only=on"),
      t("NODE_EXTRA_CA_CERTS TLS 검증 및 연결 문자열 마스킹", "NODE_EXTRA_CA_CERTS TLS validation and error credential masking"),
      t("fail-closed 503 세션 검증과 공개 읽기 Tier 1 집계", "Fail-closed 503 auth sessions and live Tier 1 catalog queries"),
      t("/api/cover Chrome 131 UA · SSRF 허용목록 · 10 MiB 검사", "/api/cover proxy: Chrome 131 UA, origin allowlist & 10 MiB cap"),
    ],    diagram: {
      id: "rust-core-api-pg-readpool-cover-guard-diagram",
      kind: "graph",
      title: t("Rust Core API 직결 읽기 풀 · /api/cover 프록시 경로", "Rust Core API PostgreSQL read pool and /api/cover guard graph"),
      caption: t(
        "세션·카탈로그 API는 읽기 전용 PgReadPool과 TLS 마스킹을 거치고, /api/cover는 SSRF·매직 바이트 검사를 지납니다.",
        "Session and catalog routes query PostgreSQL via read-only PgReadPool while /api/cover passes SSRF and magic-byte guards.",
      ),
      alt: t(
        "윗줄에서 HTTP 요청은 fail-closed 세션 검증과 공개 읽기 Tier 1을 거쳐 max 2 읽기 전용 PgReadPool과 TLS 검증된 PostgreSQL로 이어집니다. 아랫줄의 /api/cover 요청은 Chrome 131 UA와 SSRF 허용목록, 10 MiB 매직 바이트 검사를 거쳐 허용된 이미지 호스트만 조회합니다.",
        "Top row routes HTTP requests through fail-closed session verification and Tier 1 public reads to read-only max-2 PgReadPool and TLS-checked PostgreSQL. Bottom row routes /api/cover through Chrome 131 UA, SSRF origin checks and 10 MiB magic-byte inspection to allowlisted hosts.",
      ),
      nodes: [
        { id: "req", label: t("HTTP 요청", "HTTP request"), tone: "neutral", shape: "pill", at: [0, 0] },
        { id: "auth", label: t("세션 검증", "Session auth"), sub: t("fail-closed 503", "fail-closed 503"), tone: "warn", at: [1, 0] },
        { id: "catalog", label: t("공개 읽기 Tier 1", "Public Tier 1"), sub: t("config · home · titles", "config, home, titles"), tone: "server", at: [2, 0] },
        { id: "pool", label: t("PgReadPool", "PgReadPool"), sub: t("max 2 · read_only", "max 2, read_only"), tone: "server", at: [3, 0] },
        { id: "pg", label: t("PostgreSQL", "PostgreSQL"), sub: t("TLS · 자격 마스킹", "TLS, redacted errors"), tone: "good", shape: "cylinder", at: [4, 0] },
        { id: "cover", label: t("/api/cover", "/api/cover"), sub: t("Chrome 131 UA", "Chrome 131 UA"), tone: "edge", at: [1, 1] },
        { id: "ssrf", label: t("SSRF · 매직 검사", "SSRF & magic"), sub: t("10 MiB · 리다이렉트≤4", "10 MiB, redirects≤4"), tone: "warn", at: [2, 1] },
        { id: "origin", label: t("허용 이미지 호스트", "Allowed image host"), sub: t("Referer 제거", "Referer stripped"), tone: "external", shape: "pill", at: [3, 1] },
      ],
      edges: [
        { from: "req", to: "auth" },
        { from: "auth", to: "catalog", label: t("통과", "pass") },
        { from: "catalog", to: "pool" },
        { from: "pool", to: "pg" },
        { from: "req", to: "cover", label: t("표지", "cover") },
        { from: "cover", to: "ssrf" },
        { from: "ssrf", to: "origin" },
      ],
    },    usage: [
      {
        feature: t("PostgreSQL 직결 읽기 풀 · TLS 검증 및 크리덴셜 마스킹", "PostgreSQL read pool, TLS verification & credential redaction"),
        role: t(
          "max_size 2 읽기 전용 풀과 타임아웃, NODE_EXTRA_CA_CERTS TLS 검증 및 오류 마스킹을 맡습니다.",
          "Enforces a max_size 2 read-only pool, timeouts, NODE_EXTRA_CA_CERTS TLS trust and redacted logs.",
        ),
        paths: [
          "crates/toonstudio-core-api/src/pg_read.rs",
          "crates/toonstudio-core-api/src/pg_tls.rs",
          "crates/toonstudio-core-api/src/pg_read_queries.rs",
        ],
      },
      {
        feature: t("공개 읽기 Tier 1 · fail-closed 세션 · /api/cover 프록시", "Tier 1 public reads, fail-closed auth & /api/cover proxy"),
        role: t(
          "/api/config·home·titles 조회, 세션 503 차단, Chrome 131 UA 표지 프록시(catalog_cover.rs)를 실행합니다.",
          "Serves /api/config, /api/home, /api/titles, fails closed on DB error and guards /api/cover in catalog_cover.rs.",
        ),
        paths: [
          "crates/toonstudio-core-api/src/routes/catalog.rs",
          "crates/toonstudio-core-api/src/routes/catalog_cover.rs",
          "crates/toonstudio-core-api/src/routes/auth.rs",
        ],
      },
    ],
    samples: [
      {
        kind: "simplified",
        title: t("읽기 풀 상한 클램프 및 표지 매직 바이트 시그니처 판별", "Clamping read-pool size and sniffing image magic headers"),
        language: "ts",
        ...sampleSource([
          ["export function clampReadPoolSize(raw?: number): number {"],
          ["  const size = raw === undefined ? 2 : Math.trunc(raw);"],
          ["  return Math.min(10, Math.max(1, Number.isFinite(size) ? size : 2));", "기본 풀 크기 2, 상한 10으로 제한", "Default size 2, clamped to 1..10"],
          ["}"],
          ["export function isAllowedCoverMagic(bytes: Uint8Array): boolean {"],
          ["  if (bytes.length < 4) return false;"],
          ["  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;"],
          ["  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;"],
          ["  return isPng || isJpeg; // WebP/GIF/AVIF 포함 헤더만 통과", "선언 MIME 대신 실제 이미지 바이트 검사", "Sniffs actual header bytes instead of trusting MIME"],
          ["}"],
        ]),
        explain: t(
          "읽기 전용 풀 크기를 1..10(기본 2)으로 제한하고, /api/cover 응답 바이트의 실제 이미지 헤더 시그니처만 통과시킵니다.",
          "Bounds the read-only pool to 1..10 (default 2) and accepts only payloads with verified image header bytes.",
        ),
        source: "crates/toonstudio-core-api/src/routes/catalog_cover.rs",
        verify: "types",
      },
    ],    links: [
      {
        title: "PostgreSQL Docs · Client Connection Defaults (default_transaction_read_only)",
        url: "https://www.postgresql.org/docs/current/runtime-config-client.html",
        kind: "docs",
        note: t("읽기 전용 세션과 statement_timeout 서버 파라미터 공식 문서", "PostgreSQL docs for read-only transactions and timeouts"),
      },
      {
        title: "docs.rs · rustls RootCertStore & Custom Verification",
        url: "https://docs.rs/rustls/latest/rustls/",
        kind: "docs",
        note: t("NODE_EXTRA_CA_CERTS 루트 인증서 적재와 SHA-256 핀 검증 기반", "rustls root store loading and pinned cert verification"),
      },
    ],
    chapterIds: ["architecture", "infrastructure", "performance"],
    talk: {
      pitch: t(
        "Rust Core API가 max_size 2 읽기 전용 PgReadPool과 TLS 마스킹으로 PostgreSQL을 직접 읽고, fail-closed 세션 검증과 SSRF 방지 /api/cover 프록시를 한 크레이트로 처리합니다.",
        "Rust Core API queries PostgreSQL directly through a max-2 read-only pool with redacted TLS logs, fail-closed auth and SSRF-checked cover proxying.",
      ),
      questions: [
        {
          question: t("왜 Rust 읽기 풀 기본 상한을 2로 작게 유지합니까?", "Why does the Rust read pool keep its default max_size at 2?"),
          answer: t(
            "서울 onpod 무료·경량 DB 연결 슬롯 한도 안에서 Nest 백엔드와 공존해야 하므로 풀 크기 2(상한 10)와 5초 연결 타임아웃으로 연결 고갈을 막습니다.",
            "Sharing bounded PostgreSQL connection slots with the Nest service requires small per-process pools (default 2, cap 10) plus a 5s connect timeout.",
          ),
        },
        {
          question: t("/api/cover에서 Chrome 131 UA를 보내고 Referer를 지우는 이유는 무엇입니까?", "Why send Chrome 131 UA and strip Referer on /api/cover?"),
          answer: t(
            "일부 원격 작품 표지 CDN이 빈 UA나 서드파티 Referer를 403으로 막기 때문이며, 허용 오리진·매직 바이트·10 MiB 검사로 SSRF 남용을 동시에 차단합니다.",
            "External cover CDNs reject blank UAs or foreign Referers; pairing Chrome 131 UA and Referer removal with origin allowlists and magic-byte checks keeps SSRF blocked.",
          ),
        },
      ],
    },
    technologies: ["PostgreSQL", "Rust / WASM", "rustls", "deadpool_postgres"],
    facts: [
      { value: "max 2 · 8초", label: t("PgReadPool 기본 크기 및 statement_timeout", "PgReadPool default max_size and statement_timeout"), source: "crates/toonstudio-core-api/src/pg_read.rs" },
      { value: "TLS 핀 · 마스킹", label: t("NODE_EXTRA_CA_CERTS 적재 및 DSN 크리덴셜 제거", "NODE_EXTRA_CA_CERTS trust store and redacted DSNs"), source: "crates/toonstudio-core-api/src/pg_tls.rs" },
      { value: "Chrome 131 · 10 MiB", label: t("/api/cover 허용 호스트·리다이렉트 ≤4·매직 바이트", "/api/cover origin allowlist, <=4 redirects & magic check"), source: "crates/toonstudio-core-api/src/routes/catalog_cover.rs" },
    ],
    reviewedAt: "2026-12-16",
  },  {
    id: "studio-bundle-wasm64-graph-ratchet",
    category: "platform-ops",
    name: "Studio Bundle, WASM64 SIMD & Graph Ratchet",
    title: t(
      "초기 아이콘 분리 · WASM64 SIMD 브리지 · 모놀리스 800L·AST 래칫",
      "Initial Icon Split, WASM64 SIMD Bridge & 800L/AST Ratchets",
    ),
    status: "configured",
    tagline: t(
      "초기 아이콘 청크 분리·게스트 협업 지연 로드·WASM64 SIMD 연결과 800줄/순환 참조 래칫을 구축했습니다.",
      "Splits initial shell icons, defers guest live collab, wires WASM64 SIMD pixels and enforces AST/800L ratchets.",
    ),
    background: [
      t(
        "apps/web/config/vite-initial-icons.ts가 신규 앱 셸·탐색용 Lucide 아이콘 15종을 포함한 총 80종을 lucide-initial-icons 청크로 분리해 공개 app entry 크기를 35.5 KiB(raw) · 11.6 KiB(gzip) 줄였습니다. 아울러 StudioLiveCollaborationProviderLazy.tsx의 shouldActivateStudioLiveRuntime은 단독 work-instant-* 게스트 탭이 초대 링크나 실시간 이벤트 없이 협업 청크를 당기지 않게 막습니다.",
        "apps/web/config/vite-initial-icons.ts isolates 80 shell Lucide icons (including 15 added app-shell/navigation icons) into lucide-initial-icons, trimming public app entry by 35.5 KiB raw (11.6 KiB gzip), while StudioLiveCollaborationProviderLazy keeps solo work-instant-* guests idle without loading live collab chunks.",
      ),
      t(
        "studio-wasm64-hotpath-accelerators.ts는 tryWasmCompositeRgbaFixedSimd(compositeRgbaFixedSimd)와 가우시안 블러·언샤프 마스크를 WASM64·fixed SIMD128 로더에 연결하며 로더 미준비 시 JS 경로로 안전하게 폴백합니다. 또한 StudioCuttoonEditorHost.tsx를 22,752줄에서 20,135줄로 1차 Strangler-Fig 분해하고 비호스트 3개 파일(793L·789L·332L)을 800줄 이하로 나눴습니다.",
        "studio-wasm64-hotpath-accelerators.ts connects compositeRgbaFixedSimd, Gaussian blur and unsharp mask hotpaths with safe JS fallbacks. Alongside it, StudioCuttoonEditorHost.tsx dropped from 22,752 to 20,135 lines and three non-host monoliths dropped under 800 lines (793L, 789L, 332L).",
      ),
      t(
        "운영 반영 구분: check-circular-and-barrels.mjs의 무의존 AST 순환 참조·export * 배럴 차단과 check-source-file-size.mjs의 Rust crates/**/*.rs 800줄 상한(기준선 20건 등록)은 통합 브랜치에 구성(configured)되어 로컬 회귀 게이트를 통과하며, 운영 반영은 후속 웹 배포 시 적용됩니다.",
        "Rollout nuance: the zero-dependency AST circular/barrel checker and Rust crates/**/*.rs 800-line ceiling (20 baseline entries) are active on this branch (configured) ahead of the next production web rollout.",
      ),
    ],
    keyPoints: [
      t("초기 아이콘 총 80종(신규 15종) 분리로 app entry -35.5 KiB (-11.6 KiB gzip)", "80-icon shell split (15 new) trims app entry by 35.5 KiB raw (11.6 KiB gzip)"),
      t("단독 게스트 협업 지연 로드 + WASM64 SIMD 합성·블러 브리지", "Deferred solo collab + WASM64 SIMD composite, blur and unsharp bridge"),
      t("비호스트 3대 모놀리스 <=800L 분해 · 호스트 20,135L 축소", "3 non-host monoliths split <=800L and editor host cut to 20,135L"),
      t("무의존 AST 순환 참조·export * 배럴 및 Rust 800L 래칫 적용", "Zero-dep AST circular/export * checks and Rust 800-line ratchet"),
    ],    diagram: {
      id: "studio-bundle-wasm64-graph-ratchet-diagram",
      kind: "layers",
      title: t("초기 번들 경량화 · WASM64 SIMD · 아키텍처 래칫 계층", "Bundle slimming, WASM64 SIMD and structural ratchet layers"),
      caption: t(
        "초기 진입 청크와 단독 게스트 협업을 가볍게 두고, 픽셀 가속과 AST·800줄 래칫을 함께 유지합니다.",
        "Keeps public initial entry and solo guests lean while routing pixel hotpaths to WASM64 SIMD under AST and 800L guards.",
      ),
      alt: t(
        "1층은 80개 초기 아이콘 분리(-35.5 KiB raw)와 단독 게스트 협업 지연 로드, 2층은 compositeRgbaFixedSimd 등 WASM64 SIMD 브리지, 3층은 호스트 20,135L 1차 분해 및 비호스트 3종 800L 이하 분리, 4층은 무의존 AST 순환 참조·export * 배럴 및 Rust 800L 래칫입니다.",
        "Four layers: (1) 80-icon initial chunk (-35.5 KiB) & lazy solo live collab, (2) WASM64 SIMD bridge for compositeRgbaFixedSimd/blur/unsharp, (3) 20,135L host cut + three <=800L monolith splits, and (4) zero-dep AST cycle/barrel checks + Rust 800L ratchet.",
      ),
      layers: [
        {
          id: "entry",
          label: t("1. 초기 아이콘 · 게스트 협업 지연", "1. Icon split & lazy guest collab"),
          sub: t("lucide-initial-icons 80종 분리(-35.5 KiB) · work-instant 유휴", "80-icon split (-35.5 KiB raw) & work-instant idle gate"),
          tone: "edge",
          chips: ["vite-initial-icons", "-35.5 KiB raw", "Lazy Live"],
        },
        {
          id: "simd",
          label: t("2. WASM64 SIMD 픽셀 가속", "2. WASM64 SIMD pixel bridge"),
          sub: t("compositeRgbaFixedSimd · 블러 · 언샤프 동기 브리지·폴백", "Sync bridge for composite, blur and unsharp with fallback"),
          tone: "local",
          chips: ["WASM64", "SIMD128", "JS Fallback"],
        },
        {
          id: "split",
          label: t("3. 모놀리스 Strangler-Fig 분해", "3. Monolith Strangler-Fig splits"),
          sub: t("에디터 호스트 22,752→20,135L · 비호스트 3종 ≤800L", "Host 22,752->20,135L and 3 non-host files <=800L"),
          tone: "server",
          chips: ["Host 20,135L", "Panel 793L", "Menu 789L"],
        },
        {
          id: "guard",
          label: t("4. AST 순환·배럴 · Rust 800L", "4. AST cycles/barrels & Rust 800L"),
          sub: t("순환 SCC·export * 차단 + crates/**/*.rs 800줄 상한", "Blocks cycle SCCs, export * barrels and >800L Rust files"),
          tone: "good",
          chips: ["AST SCC", "No export *", "Rust <=800L"],
        },
      ],
      brackets: [
        { label: t("스튜디오 런타임 · 구조 건강 래칫", "Runtime budget and structural ratchets"), layerIds: ["entry", "simd", "split", "guard"] },
      ],
    },    usage: [
      {
        feature: t("공개 진입 아이콘 청크 분리 및 단독 게스트 협업 지연 로드", "Initial shell icon split and solo guest live-collab deferral"),
        role: t(
          "초기 15개 아이콘만 별도 청크로 떼고, work-instant-* 단독 게스트가 실시간 협업 번들을 당기지 않게 합니다.",
          "Splits 15 initial icons into lucide-initial-icons and skips live-collab chunk loading for solo guests.",
        ),
        paths: [
          "apps/web/config/vite-initial-icons.ts",
          "apps/web/config/vite-manual-chunks.ts",
          "apps/web/src/domains/creator/live/StudioLiveCollaborationProviderLazy.tsx",
        ],
        route: "/studio",
      },
      {
        feature: t("WASM64 SIMD 핫패스 브리지 · AST 순환/배럴 · Rust 800줄 래칫", "WASM64 SIMD bridge, AST cycle/barrel guard & Rust 800L ratchet"),
        role: t(
          "합성·블러·언샤프 WASM64 SIMD 브리지를 연결하고, 순환 SCC·export * 및 파일 줄 상한을 검사합니다.",
          "Wires WASM64 SIMD compositing/blur/unsharp fallbacks and enforces cycle/barrel and 800L ceilings.",
        ),
        paths: [
          "apps/web/src/domains/creator/wasm64/runtime-bridge/studio-wasm64-hotpath-accelerators.ts",
          "apps/api/src/modules/production-collaboration/production-collaboration.service.ts",
          "scripts/check-circular-and-barrels.mjs",
          "scripts/check-source-file-size.mjs",
          "config/rust-source-file-size-baseline.json",
        ],
      },
    ],
    samples: [
      {
        kind: "simplified",
        title: t("단독 게스트 협업 활성화 가드 및 800줄 래칫 판정", "Solo guest collab gate and 800-line ceiling check"),
        language: "ts",
        ...sampleSource([
          ["export function shouldLoadCollabRuntime(documentId: string, hasInviteParam: boolean): boolean {"],
          ["  if (hasInviteParam) return true;"],
          ["  return !documentId.startsWith('work-instant-');", "단독 임시 작업 탭은 협업 번들을 로드하지 않음", "Skips loading live collab bundle for solo instant drafts"],
          ["}"],
          ["export function exceedsLineRatchet(lineCount: number, baselined: boolean, ceiling = 800): boolean {"],
          ["  return !baselined && lineCount > ceiling;", "신규 파일이나 미등록 파일이 800줄을 넘으면 실패", "Fails non-baselined files exceeding 800 lines"],
          ["}"],
        ]),
        explain: t(
          "초대 매개변수가 없는 work-instant-* 단독 세션은 협업 청크를 건너뛰고, 미등록 소스 파일은 800줄 상한으로 검사합니다.",
          "Skips collab runtime loads for uninvited work-instant-* guests and enforces an 800-line limit on non-baselined files.",
        ),
        source: "apps/web/src/domains/creator/live/StudioLiveCollaborationProviderLazy.tsx",
        verify: "types",
      },
    ],    links: [
      {
        title: "Vite Docs · Build Optimizations & Manual Chunks",
        url: "https://vite.dev/guide/build.html",
        kind: "docs",
        note: t("manualChunks 기반 초기 셸 아이콘 분리 기준 문서", "Vite manualChunks bundle splitting documentation"),
      },
      {
        title: "WebAssembly · Fixed-Width SIMD Proposal (128-bit)",
        url: "https://github.com/WebAssembly/simd",
        kind: "spec",
        note: t("WASM64 픽셀 합성·블러 핫패스에 적용한 fixed SIMD128 규격", "128-bit fixed SIMD specification behind WASM64 pixel kernels"),
      },
    ],
    chapterIds: ["performance", "brush-engine", "wasm-fixed-simd"],
    talk: {
      pitch: t(
        "초기 아이콘 15종 분리(-35.5 KiB)와 단독 게스트 협업 지연 로드로 진입 부하를 줄이고, WASM64 SIMD 브리지·모놀리스 800줄 분해·AST 순환 참조 래칫까지 통합했습니다.",
        "Trims entry bytes via 15 split icons (-35.5 KiB) and lazy guest collab while connecting WASM64 SIMD kernels, 800L monolith splits and AST cycle guards.",
      ),
      questions: [
        {
          question: t("StudioCuttoonEditorHost.tsx는 왜 한 번에 800줄 이하로 자르지 않았습니까?", "Why wasn't StudioCuttoonEditorHost.tsx cut below 800 lines in one pass?"),
          answer: t(
            "22,752줄 호스트를 한 번에 해체하면 상태 결합 회귀 위험이 커서 먼저 6개 헬퍼 모듈로 20,135줄까지 Strangler-Fig 분해하고 비호스트 3대 파일부터 800줄 이하를 완료했습니다.",
            "Splitting a 22,752-line host at once risks state regressions; Strangler-Fig extracted 6 helpers down to 20,135L first while reducing three non-host monoliths <=800L.",
          ),
        },
        {
          question: t("순환 참조 검사기에 외부 서드파티 AST 패키지를 쓰지 않은 이유는 무엇입니까?", "Why does the circular import checker avoid external AST dependencies?"),
          answer: t(
            "루트 하네스 게이트가 설치 오버헤드 없이 즉시 돌 수 있게 내장 스트리핑·스캐너로 SCC 순환 참조와 export * 배럴만 정확히 걸러 내기 위함입니다.",
            "Zero external runtime deps keep root harness checks fast while accurately finding strongly connected cycles and export * wildcard barrels.",
          ),
        },
      ],
    },    technologies: ["Vite", "TypeScript", "fixed SIMD128", "Memory64", "Rust / WASM"],
    facts: [
      { value: "-35.5 KiB raw", label: t("15개 초기 아이콘 분리 후 공개 app entry 감소(-11.6 KiB gzip)", "Public app entry reduction after splitting 15 initial icons (-11.6 KiB gzip)"), source: "apps/web/config/vite-initial-icons.ts" },
      { value: "20,135L · <=800L", label: t("호스트 1차 분해 및 비호스트 3대 모놀리스 800줄 이하 정리", "Host cut from 22,752L to 20,135L and 3 non-host splits <=800L"), source: "apps/api/src/modules/production-collaboration/production-collaboration.service.ts" },
      { value: "SCC · 800줄", label: t("무의존 AST 순환·배럴 차단 및 Rust 800줄 상한(20건 기준선)", "Zero-dep AST cycle/barrel checks and Rust 800L cap (20 baselines)"), source: "scripts/check-circular-and-barrels.mjs" },
    ],
    reviewedAt: "2026-12-16",
  },
];
