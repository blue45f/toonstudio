export interface DiagramProps {
  readonly locale: "ko" | "en";
  readonly arrowMarkerUrl: string;
}

const t = (locale: "ko" | "en", ko: string, en: string): string => (locale === "en" ? en : ko);

const INK = "var(--ppt-ink)";
const INK2 = "var(--ppt-ink-2)";
const INK3 = "var(--ppt-ink-3)";
const PAPER = "var(--ppt-paper)";
const PAPER_MUTED = "var(--ppt-paper-muted)";
const CARD = "var(--ppt-card)";
const LINEN = "var(--ppt-linen)";
const FOREST = "var(--ppt-forest)";
const FOREST_SOFT = "var(--ppt-forest-soft)";
const SAGE = "var(--ppt-sage)";
const SAGE_SOFT = "var(--ppt-sage-soft)";
const OCHRE = "var(--ppt-ochre)";
const OCHRE_SOFT = "var(--ppt-ochre-soft)";
const SLATE = "var(--ppt-slate)";
const SLATE_SOFT = "var(--ppt-slate-soft)";
const BORDER = "var(--ppt-border)";

export function ArchitectureLayersDiagram({ locale, arrowMarkerUrl }: DiagramProps) {
  const layers = [
    {
      x: 28,
      title: t(locale, "1. 로컬 엔진", "1. Local Engine"),
      badge: "OPFS · SQLite",
      accent: FOREST,
      soft: FOREST_SOFT,
      lines: [
        t(locale, "원고 1차 원본 정본", "Primary manuscript truth"),
        t(locale, "2D 브러시 · 타일 캐시", "2D brush & tile cache"),
        t(locale, "오프라인 즉시 실행", "Zero-network execution"),
      ],
    },
    {
      x: 228,
      title: t(locale, "2. 3D · AI 브리지", "2. 3D & AI Bridge"),
      badge: "WebGPU · Ollama",
      accent: SAGE,
      soft: SAGE_SOFT,
      lines: [
        t(locale, "5패스 NPR · VRM 포저", "5-pass NPR & VRM poser"),
        t(locale, "집 PC 유휴 GPU 연동", "Home PC idle GPU link"),
        t(locale, "STDIO MCP · 로컬 CLI", "STDIO MCP & local CLI"),
      ],
    },
    {
      x: 428,
      title: t(locale, "3. 실시간 협업", "3. Edge Realtime"),
      badge: "Cloudflare Edge",
      accent: SLATE,
      soft: SLATE_SOFT,
      lines: [
        t(locale, "CRDT 커서 · 고정 검수", "CRDT cursors & pins"),
        t(locale, "가상 스튜디오 광장", "Spatial studio plaza"),
        t(locale, "전역 정적 캐시 · R2", "Global edge & R2 CDN"),
      ],
    },
    {
      x: 628,
      title: t(locale, "4. 원장 · API", "4. Core Ledger API"),
      badge: "Seoul onpod",
      accent: OCHRE,
      soft: OCHRE_SOFT,
      lines: [
        t(locale, "권한 · 크레딧 원장", "Auth & credit ledger"),
        t(locale, "1인 5% GPU 독점 가드", "5% GPU monopoly guard"),
        t(locale, "Rights BOM · 정산 기록", "Rights BOM & audit log"),
      ],
    },
  ];

  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "4계층 단일 권위 아키텍처 맵", "FOUR-LAYER SINGLE-AUTHORITY ARCHITECTURE")}
      </text>
      <text x={808} y={36} textAnchor="end" fontSize={11.5} fontWeight={700} fill={INK3}>
        {t(locale, "장애 격리 · 캔버스 뷰포트 ≥ 82%", "Fault Isolation · Viewport ≥ 82%")}
      </text>

      {layers.map((layer, index) => (
        <g key={layer.badge}>
          <rect x={layer.x} y={64} width={182} height={248} rx={16} fill={CARD} stroke={BORDER} strokeWidth={1.5} />
          <rect x={layer.x} y={64} width={182} height={6} rx={3} fill={layer.accent} />
          <rect x={layer.x + 14} y={84} width={114} height={24} rx={12} fill={layer.soft} />
          <text x={layer.x + 24} y={100} fontSize={11} fontWeight={800} fill={layer.accent}>
            {layer.badge}
          </text>
          <text x={layer.x + 14} y={134} fontSize={16} fontWeight={800} fill={INK}>
            {layer.title}
          </text>
          <line x1={layer.x + 14} y1={148} x2={layer.x + 168} y2={148} stroke={BORDER} strokeWidth={1} />
          {layer.lines.map((line, lineIndex) => (
            <g key={line}>
              <circle cx={layer.x + 20} cy={176 + lineIndex * 38} r={3.5} fill={layer.accent} />
              <text x={layer.x + 32} y={180 + lineIndex * 38} fontSize={12} fontWeight={600} fill={INK2}>
                {line}
              </text>
            </g>
          ))}
          {index < layers.length - 1 ? (
            <g>
              <line
                x1={layer.x + 184}
                y1={188}
                x2={layer.x + 196}
                y2={188}
                stroke={FOREST}
                strokeWidth={2}
                markerEnd={arrowMarkerUrl}
              />
            </g>
          ) : null}
        </g>
      ))}

      <rect x={28} y={334} width={784} height={58} rx={14} fill={LINEN} stroke={BORDER} strokeWidth={1.2} />
      <text x={48} y={360} fontSize={12.5} fontWeight={800} fill={FOREST}>
        {t(locale, "단일 권위 불변식:", "Single-Authority Invariant:")}
      </text>
      <text x={48} y={379} fontSize={12} fontWeight={600} fill={INK2}>
        {t(
          locale,
          "API 휴면·실시간 재시작 시에도 로컬 OPFS 원본은 유실되지 않으며, 복귀 시 증분 스냅샷만 동기화합니다.",
          "Local OPFS manuscripts remain intact during API sleep or edge restarts and reconcile via incremental snapshots.",
        )}
      </text>
    </g>
  );
}

export function WorkflowEightStageDiagram({ locale, arrowMarkerUrl }: DiagramProps) {
  const topRow = [
    { step: "01", label: t(locale, "기획", "Plan"), role: t(locale, "글·PD", "Writer/PD"), accent: FOREST },
    { step: "02", label: t(locale, "대본", "Script"), role: t(locale, "글·콘티", "Script"), accent: FOREST },
    { step: "03", label: t(locale, "콘티", "Board"), role: t(locale, "콘티", "Storyboard"), accent: SAGE },
    { step: "04", label: t(locale, "작화·3D", "Art & 3D"), role: t(locale, "선화·채색·3D", "Art/3D"), accent: SAGE },
  ];
  const bottomRow = [
    { step: "05", label: t(locale, "협업·소싱", "Collab"), role: t(locale, "팀·광장", "Team Plaza"), accent: SLATE },
    { step: "06", label: t(locale, "검수·BOM", "Rights BOM"), role: t(locale, "PD·권리", "PD/Rights"), accent: OCHRE },
    { step: "07", label: t(locale, "식자·현지화", "Lettering"), role: t(locale, "식자·번역", "Typeset"), accent: SLATE },
    { step: "08", label: t(locale, "납품·운영", "Delivery"), role: t(locale, "PD·발행", "Publish"), accent: FOREST },
  ];

  const renderNode = (
    item: { readonly step: string; readonly label: string; readonly role: string; readonly accent: string },
    x: number,
    y: number,
  ) => (
    <g key={item.step}>
      <rect x={x} y={y} width={174} height={112} rx={14} fill={CARD} stroke={BORDER} strokeWidth={1.5} />
      <rect x={x + 12} y={y + 12} width={36} height={22} rx={11} fill={item.accent} />
      <text x={x + 30} y={y + 27} textAnchor="middle" fontSize={11} fontWeight={800} fill={PAPER}>
        {item.step}
      </text>
      <text x={x + 14} y={y + 62} fontSize={16} fontWeight={800} fill={INK}>
        {item.label}
      </text>
      <text x={x + 14} y={y + 88} fontSize={11.5} fontWeight={600} fill={INK3}>
        {item.role}
      </text>
    </g>
  );

  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "직군별 세부 공정 8개 — 정본 5단계 안의 역할 흐름", "EIGHT SUB-STEPS INSIDE THE FIVE PRODUCTION STAGES")}
      </text>
      <text x={808} y={36} textAnchor="end" fontSize={11.5} fontWeight={700} fill={INK3}>
        {t(locale, "1인 작가 · 분업 팀 공용 단일 프로젝트", "Shared Project for Solo & Studio Teams")}
      </text>

      {topRow.map((item, idx) => {
        const x = 32 + idx * 198;
        return (
          <g key={item.step}>
            {renderNode(item, x, 64)}
            {idx < 3 ? (
              <line x1={x + 176} y1={120} x2={x + 194} y2={120} stroke={FOREST} strokeWidth={2} markerEnd={arrowMarkerUrl} />
            ) : null}
          </g>
        );
      })}

      {/* 04 → 05 연결선 */}
      <path
        d="M 713 176 L 713 200 L 119 200 L 119 218"
        fill="none"
        stroke={SAGE}
        strokeWidth={2}
        strokeDasharray="6 4"
        markerEnd={arrowMarkerUrl}
      />

      {bottomRow.map((item, idx) => {
        const x = 32 + idx * 198;
        return (
          <g key={item.step}>
            {renderNode(item, x, 224)}
            {idx < 3 ? (
              <line x1={x + 176} y1={280} x2={x + 194} y2={280} stroke={FOREST} strokeWidth={2} markerEnd={arrowMarkerUrl} />
            ) : null}
          </g>
        );
      })}

      <rect x={32} y={356} width={776} height={42} rx={12} fill={LINEN} stroke={BORDER} strokeWidth={1.2} />
      <text x={50} y={381} fontSize={12} fontWeight={700} fill={INK2}>
        {t(
          locale,
          "단계마다 산출물(대본 · 컷 트리 · 선화/3D · 검수 핀 · Rights BOM · SHA-256 패키지)이 자동 인계됩니다.",
          "Every transition carries structured handoffs: script, cut tree, 2D/3D layers, review pins, Rights BOM, and SHA-256 package.",
        )}
      </text>
    </g>
  );
}

export function CanvasXrayStackDiagram({ locale, arrowMarkerUrl }: DiagramProps) {
  const tiers = [
    {
      y: 62,
      num: "L1",
      title: t(locale, "포인터 입력 · 스트로크 예측 계층", "Pointer Input & Stroke Prediction"),
      detail: t(locale, "필압 · 기울기 · 속도 샘플링 & 손떨림 보정 버퍼", "Pressure, tilt, velocity sampling & stabilizer buffer"),
      tag: t(locale, "현재 구현", "Live"),
      accent: FOREST,
      soft: FOREST_SOFT,
    },
    {
      y: 142,
      num: "L2",
      title: t(locale, "Rust / WASM64 SIMD 브러시 · 안료 커널", "Rust / WASM64 SIMD Brush & Pigment Kernel"),
      detail: t(locale, "브러시 스탬프 · 혼색 커널 (WASM64 SIMD 대용량 가속 확장 중)", "Stamp & pigment kernels (WASM64 SIMD scaling in progress)"),
      tag: t(locale, "구현 + 확장", "Live + Target"),
      accent: OCHRE,
      soft: OCHRE_SOFT,
    },
    {
      y: 222,
      num: "L3",
      title: t(locale, "Dirty-Tile 캐시 · 멀티레이어 합성 트리", "Dirty-Tile Cache & Layer Compositor"),
      detail: t(locale, "변경 타일만 부분 재합성 · OPFS 비동기 스냅샷 연결", "Partial dirty-tile recomposition linked to OPFS snapshots"),
      tag: t(locale, "현재 구현", "Live"),
      accent: SAGE,
      soft: SAGE_SOFT,
    },
    {
      y: 302,
      num: "L4",
      title: t(locale, "WebGPU / Skia-WASM · Canvas2D 자동 폴백 출력", "WebGPU / Skia-WASM with Canvas2D Fallback"),
      detail: t(locale, "하드웨어 GPU 우선 가속 · 저사양 태블릿 Canvas2D 무중단 전환", "GPU-first path with seamless Canvas2D fallback on older devices"),
      tag: t(locale, "현재 구현", "Live"),
      accent: SLATE,
      soft: SLATE_SOFT,
    },
  ];

  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "2D 고속 캔버스 X-RAY 4단 스택", "2D HIGH-SPEED CANVAS X-RAY STACK")}
      </text>
      <text x={808} y={36} textAnchor="end" fontSize={11.5} fontWeight={700} fill={INK3}>
        {t(locale, "입력 지연 최소화 · 저사양 폴백 내장", "Low-Latency Pipeline · Graceful Fallback")}
      </text>

      {tiers.map((tier, index) => (
        <g key={tier.num}>
          <rect x={44} y={tier.y} width={612} height={64} rx={14} fill={CARD} stroke={BORDER} strokeWidth={1.5} />
          <rect x={44} y={tier.y} width={54} height={64} rx={14} fill={tier.accent} />
          <text x={71} y={tier.y + 38} textAnchor="middle" fontSize={15} fontWeight={900} fill={PAPER}>
            {tier.num}
          </text>
          <text x={114} y={tier.y + 27} fontSize={14.5} fontWeight={800} fill={INK}>
            {tier.title}
          </text>
          <text x={114} y={tier.y + 49} fontSize={11.5} fontWeight={600} fill={INK2}>
            {tier.detail}
          </text>

          <rect x={672} y={tier.y + 14} width={132} height={36} rx={18} fill={tier.soft} stroke={tier.accent} strokeWidth={1} />
          <text x={738} y={tier.y + 36} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={tier.accent}>
            {tier.tag}
          </text>

          {index < tiers.length - 1 ? (
            <line x1={71} y1={tier.y + 65} x2={71} y2={tier.y + 77} stroke={FOREST} strokeWidth={2} markerEnd={arrowMarkerUrl} />
          ) : null}
        </g>
      ))}
    </g>
  );
}

export function FivePassNprDiagram({ locale, arrowMarkerUrl }: DiagramProps) {
  const passes = [
    { id: "P1", label: t(locale, "Base Albedo", "Base Albedo"), note: t(locale, "재질 원색", "Flat tone"), accent: FOREST },
    { id: "P2", label: t(locale, "Cel Shadow", "Cel Shadow"), note: t(locale, "2단 셀 음영", "Stepped shade"), accent: SAGE },
    { id: "P3", label: t(locale, "Rim Light", "Rim Light"), note: t(locale, "역광 테두리", "Backlight rim"), accent: SLATE },
    { id: "P4", label: t(locale, "Specular", "Specular"), note: t(locale, "광택 하이라이트", "Crisp highlight"), accent: OCHRE },
    { id: "P5", label: t(locale, "Contour Ink", "Contour Ink"), note: t(locale, "법선·깊이 선화", "Edge ink line"), accent: FOREST },
  ];

  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "수밀(MANIFOLD 0) 3D → 5패스 NPR 툰 셰이더 흐름", "MANIFOLD-0 3D TO 5-PASS NPR TOON PIPELINE")}
      </text>

      {/* 입력 소스 3개 */}
      <rect x={32} y={64} width={220} height={84} rx={14} fill={LINEN} stroke={BORDER} strokeWidth={1.5} />
      <text x={48} y={90} fontSize={13.5} fontWeight={800} fill={FOREST}>
        {t(locale, "수밀 3D 히어로 에셋 7종", "7 Watertight 3D Hero Sets")}
      </text>
      <text x={48} y={112} fontSize={11.5} fontWeight={600} fill={INK2}>
        {t(locale, "비다양체 0 · 바닥 Y=0 · glbforge 통과", "0 non-manifold · Y=0 · glbforge gated")}
      </text>
      <text x={48} y={132} fontSize={11} fontWeight={700} fill={OCHRE}>
        {t(locale, "외부 .skp 256 MiB 메모리 가드", "External .skp 256 MiB safety guard")}
      </text>

      <rect x={282} y={64} width={246} height={84} rx={14} fill={LINEN} stroke={BORDER} strokeWidth={1.5} />
      <text x={298} y={90} fontSize={13.5} fontWeight={800} fill={SAGE}>
        {t(locale, "VRM 아바타 포저 · 14 연출 카메라", "VRM Poser & 14 Camera Presets")}
      </text>
      <text x={298} y={112} fontSize={11.5} fontWeight={600} fill={INK2}>
        {t(locale, "인체 포즈·표정·로앵글/버드아이 컷 구도", "Pose, expression, low-angle & wide presets")}
      </text>
      <text x={298} y={132} fontSize={11} fontWeight={700} fill={SAGE}>
        {t(locale, "Blender 5.3 미터 단위 표준", "Blender 5.3 metric unit standard")}
      </text>

      <rect x={558} y={64} width={250} height={84} rx={14} fill={FOREST} />
      <text x={576} y={92} fontSize={13.5} fontWeight={800} fill={PAPER}>
        {t(locale, "2D 컷 레이어 즉시 전송", "Direct Export to 2D Panel")}
      </text>
      <text x={576} y={114} fontSize={11.5} fontWeight={600} fill={PAPER_MUTED}>
        {t(locale, "선화 · 음영 · 배경 분리 레이어 출력", "Separated ink, shade & background layers")}
      </text>
      <text x={576} y={134} fontSize={11} fontWeight={700} fill={LINEN}>
        {t(locale, "Rights BOM 소재 출처 자동 기록", "Auto-logged into Rights BOM")}
      </text>

      {/* 5패스 파이프라인 */}
      <rect x={32} y={178} width={776} height={206} rx={16} fill={CARD} stroke={BORDER} strokeWidth={1.5} />
      <text x={52} y={208} fontSize={12.5} fontWeight={800} fill={INK}>
        {t(locale, "5-PASS TOON SHADER STAGE (GLSL / WEBGPU)", "5-PASS TOON SHADER STAGE (GLSL / WEBGPU)")}
      </text>

      {passes.map((pass, idx) => {
        const x = 50 + idx * 150;
        return (
          <g key={pass.id}>
            <rect x={x} y={226} width={132} height={134} rx={12} fill={LINEN} stroke={BORDER} strokeWidth={1.3} />
            <rect x={x} y={226} width={132} height={30} rx={12} fill={pass.accent} />
            <text x={x + 66} y={246} textAnchor="middle" fontSize={12} fontWeight={800} fill={PAPER}>
              {pass.id}
            </text>
            <text x={x + 66} y={286} textAnchor="middle" fontSize={13} fontWeight={800} fill={INK}>
              {pass.label}
            </text>
            <text x={x + 66} y={316} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={INK2}>
              {pass.note}
            </text>
            {idx < passes.length - 1 ? (
              <line x1={x + 134} y1={293} x2={x + 146} y2={293} stroke={FOREST} strokeWidth={2} markerEnd={arrowMarkerUrl} />
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

export function LocalFirstStorageDiagram({ locale, arrowMarkerUrl }: DiagramProps) {
  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "로컬 우선 저장 토폴로지 (SQLite WASM + OPFS)", "LOCAL-FIRST STORAGE TOPOLOGY (SQLITE WASM + OPFS)")}
      </text>

      {/* 기기 경계 박스 */}
      <rect x={28} y={58} width={522} height={334} rx={18} fill={LINEN} stroke={FOREST} strokeWidth={2} />
      <rect x={46} y={74} width={224} height={26} rx={13} fill={FOREST} />
      <text x={158} y={91} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={PAPER}>
        {t(locale, "내 기기 브라우저 (1차 원본 권위)", "LOCAL DEVICE (PRIMARY AUTHORITY)")}
      </text>

      <rect x={46} y={118} width={232} height={116} rx={14} fill={CARD} stroke={BORDER} strokeWidth={1.4} />
      <text x={62} y={146} fontSize={14.5} fontWeight={800} fill={FOREST}>
        SQLite WASM
      </text>
      <text x={62} y={170} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "작품 · 회차 · 컷 메타데이터", "Work, episode & panel metadata")}
      </text>
      <text x={62} y={192} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "Rights BOM · 작업 이력 인덱스", "Rights BOM & edit index")}
      </text>
      <text x={62} y={214} fontSize={11} fontWeight={700} fill={SAGE}>
        {t(locale, "트랜잭션 원자 커밋", "Atomic local transactions")}
      </text>

      <rect x={298} y={118} width={234} height={116} rx={14} fill={CARD} stroke={BORDER} strokeWidth={1.4} />
      <text x={314} y={146} fontSize={14.5} fontWeight={800} fill={SAGE}>
        OPFS Binary Vault
      </text>
      <text x={314} y={170} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "고해상도 레이어 타일 원본", "High-res raster tile storage")}
      </text>
      <text x={314} y={192} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "자동 복구 스냅샷 · 휴지통", "Auto recovery snapshots & trash")}
      </text>
      <text x={314} y={214} fontSize={11} fontWeight={700} fill={FOREST}>
        {t(locale, "네트워크 단절 시 유실 0", "Zero loss when offline")}
      </text>

      <rect x={46} y={254} width={486} height={118} rx={14} fill={CARD} stroke={BORDER} strokeWidth={1.4} />
      <text x={64} y={282} fontSize={14.5} fontWeight={800} fill={INK}>
        {t(locale, "PWA 오프라인 캐시 · 1,065+ 창작·리서치 도구 카탈로그", "PWA Offline Cache & 1,065+ Studio/Resource Tools")}
      </text>
      <text x={64} y={306} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "브러시 프리셋 · 톤 · 3D 기본 에셋 · 레터링 · 내보내기 코덱 로컬 구동", "Brushes, halftones, 3D starter assets, lettering & export codecs run offline")}
      </text>
      <rect x={64} y={322} width={144} height={30} rx={15} fill={FOREST_SOFT} />
      <text x={136} y={341} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={FOREST}>
        {t(locale, "비행기 모드 작화 OK", "Flight-mode ready")}
      </text>
      <rect x={220} y={322} width={154} height={30} rx={15} fill={SAGE_SOFT} />
      <text x={297} y={341} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={SAGE}>
        {t(locale, "서버 휴면 중 무중단", "Survives API sleep")}
      </text>

      {/* 비동기 동기화 화살표 */}
      <line x1={554} y1={178} x2={598} y2={178} stroke={SLATE} strokeWidth={2.2} strokeDasharray="6 4" markerEnd={arrowMarkerUrl} />
      <text x={576} y={164} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={SLATE}>
        {t(locale, "선택 동기화", "Optional")}
      </text>

      {/* 클라우드 동기화 계층 */}
      <rect x={606} y={96} width={204} height={248} rx={16} fill={CARD} stroke={BORDER} strokeWidth={1.5} />
      <rect x={606} y={96} width={204} height={6} rx={3} fill={SLATE} />
      <text x={624} y={130} fontSize={14.5} fontWeight={800} fill={SLATE}>
        {t(locale, "클라우드 증분 동기화", "Incremental Cloud Sync")}
      </text>
      <text x={624} y={162} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "• 변경 청크만 암호화 업로드", "• Encrypted delta chunks")}
      </text>
      <text x={624} y={190} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "• 팀 공유 · 멀티디바이스 이어쓰기", "• Team & device handoff")}
      </text>
      <text x={624} y={218} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "• 기기 분실 시 스냅샷 복원", "• Snapshot recovery backup")}
      </text>
      <rect x={624} y={276} width={168} height={46} rx={12} fill={SLATE_SOFT} />
      <text x={708} y={297} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={SLATE}>
        {t(locale, "저장 먼저, 공유는 선택", "Save first, sync optional")}
      </text>
      <text x={708} y={313} textAnchor="middle" fontSize={10.5} fontWeight={600} fill={INK3}>
        R2 + Seoul API
      </text>
    </g>
  );
}
