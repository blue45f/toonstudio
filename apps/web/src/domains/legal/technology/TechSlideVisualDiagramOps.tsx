import type { DiagramProps } from "./TechSlideVisualDiagramCore";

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

export function SpatialPlazaRingsDiagram({ locale }: DiagramProps) {
  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "글로벌 공간 소싱 광장 & 원격 어시스턴트 동심원 구조", "SPATIAL SOURCING PLAZA & GLOBAL ASSISTANT RINGS")}
      </text>

      {/* 동심원 3링 */}
      <circle cx={240} cy={222} r={164} fill={OCHRE_SOFT} stroke={OCHRE} strokeWidth={1.6} strokeDasharray="6 4" />
      <circle cx={240} cy={222} r={116} fill={SAGE_SOFT} stroke={SAGE} strokeWidth={1.6} />
      <circle cx={240} cy={222} r={68} fill={FOREST} />

      <text x={240} y={214} textAnchor="middle" fontSize={13} fontWeight={800} fill={PAPER}>
        {t(locale, "가상 스튜디오", "Virtual Studio")}
      </text>
      <text x={240} y={234} textAnchor="middle" fontSize={11} fontWeight={600} fill={PAPER_MUTED}>
        /studio/space
      </text>

      <text x={240} y={128} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={SAGE}>
        {t(locale, "구인·권한 분리 (/collaborate)", "Recruiting & Scoped Roles")}
      </text>
      <text x={240} y={76} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={OCHRE}>
        {t(locale, "향후 목표: 글로벌 원격 브리지", "Target: Global Remote Bridge")}
      </text>

      {/* 링 주변 노드 */}
      {[
        { cx: 108, cy: 170, label: t(locale, "선화", "Line") },
        { cx: 372, cy: 170, label: t(locale, "채색", "Color") },
        { cx: 120, cy: 294, label: t(locale, "3D 배경", "3D BG") },
        { cx: 360, cy: 294, label: t(locale, "식자", "Type") },
      ].map((node) => (
        <g key={node.label}>
          <circle cx={node.cx} cy={node.cy} r={24} fill={CARD} stroke={FOREST} strokeWidth={1.5} />
          <text x={node.cx} y={node.cy + 4} textAnchor="middle" fontSize={11} fontWeight={800} fill={INK}>
            {node.label}
          </text>
        </g>
      ))}

      {/* 우측 상세 설명 카드 3장 */}
      <rect x={442} y={72} width={366} height={92} rx={14} fill={CARD} stroke={BORDER} strokeWidth={1.4} />
      <rect x={456} y={86} width={72} height={22} rx={11} fill={FOREST_SOFT} />
      <text x={492} y={101} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={FOREST}>
        {t(locale, "현재 구현", "Live")}
      </text>
      <text x={540} y={102} fontSize={14} fontWeight={800} fill={INK}>
        {t(locale, "중심 링 · 공간 협업 광장", "Core · Live Spatial Plaza")}
      </text>
      <text x={458} y={134} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "아바타로 걷는 작업실 · 포트폴리오 탐색 · 실시간 핀 검수", "Avatar studio rooms, portfolio discovery & pinned reviews")}
      </text>

      <rect x={442} y={178} width={366} height={92} rx={14} fill={CARD} stroke={BORDER} strokeWidth={1.4} />
      <rect x={456} y={192} width={72} height={22} rx={11} fill={SAGE_SOFT} />
      <text x={492} y={207} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={SAGE}>
        {t(locale, "현재 구현", "Live")}
      </text>
      <text x={540} y={208} fontSize={14} fontWeight={800} fill={INK}>
        {t(locale, "중간 링 · 최소권한 팀 합류", "Mid · Least-Privilege Roles")}
      </text>
      <text x={458} y={240} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "담당 회차·레이어만 열어 원고 전체 유출 방지 (/team/recruiting)", "Episode/layer-scoped access prevents full-title leaks")}
      </text>

      <rect x={442} y={284} width={366} height={92} rx={14} fill={LINEN} stroke={OCHRE} strokeWidth={1.4} strokeDasharray="5 4" />
      <rect x={456} y={298} width={72} height={22} rx={11} fill={OCHRE_SOFT} />
      <text x={492} y={313} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={OCHRE}>
        {t(locale, "향후 목표", "Target")}
      </text>
      <text x={540} y={314} fontSize={14} fontWeight={800} fill={INK}>
        {t(locale, "외곽 링 · 동남아·글로벌 브리지", "Outer · SEA & Global Bridge")}
      </text>
      <text x={458} y={346} fontSize={12} fontWeight={600} fill={INK2}>
        {t(locale, "다국어 컷 검수 자동 번역 · 마일스톤 정산 에스크로 확장", "Multilingual cut-review bridge & milestone escrow rollout")}
      </text>
    </g>
  );
}

export function BufferCurve14dDiagram({ locale }: DiagramProps) {
  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "14일 마감 버퍼 병목 곡선 & SHA-256 납품 검증", "14-DAY BUFFER RADAR & SHA-256 DELIVERY GATE")}
      </text>

      {/* 그래프 프레임 */}
      <rect x={32} y={58} width={520} height={328} rx={16} fill={CARD} stroke={BORDER} strokeWidth={1.5} />

      {/* 14일 버퍼 경보 영역 */}
      <rect x={236} y={84} width={152} height={238} fill={OCHRE_SOFT} />
      <line x1={236} y1={84} x2={236} y2={322} stroke={OCHRE} strokeWidth={2} strokeDasharray="5 4" />
      <text x={312} y={104} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={OCHRE}>
        {t(locale, "D-14 병목 조기 경보 구간", "D-14 Early Warning Window")}
      </text>

      {/* 축 */}
      <line x1={72} y1={322} x2={524} y2={322} stroke={INK3} strokeWidth={1.5} />
      <line x1={72} y1={88} x2={72} y2={322} stroke={INK3} strokeWidth={1.5} />

      {/* 정상 진행 곡선 */}
      <path d="M 72 318 C 170 286, 250 218, 380 144 C 440 112, 488 100, 518 96" fill="none" stroke={FOREST} strokeWidth={3.2} />
      {/* 지체 병목 곡선 */}
      <path d="M 72 318 C 168 302, 240 278, 316 254 C 378 238, 434 224, 518 198" fill="none" stroke={OCHRE} strokeWidth={2.8} strokeDasharray="7 4" />

      {/* 교차/경보 포인트 */}
      <circle cx={236} cy={276} r={6} fill={OCHRE} stroke={CARD} strokeWidth={2} />
      <circle cx={518} cy={96} r={6} fill={FOREST} stroke={CARD} strokeWidth={2} />

      {/* X축 라벨 */}
      {[
        { x: 76, label: "D-21" },
        { x: 236, label: "D-14" },
        { x: 388, label: "D-7" },
        { x: 512, label: "D-0" },
      ].map((tick) => (
        <text key={tick.label} x={tick.x} y={346} textAnchor="middle" fontSize={11.5} fontWeight={700} fill={INK2}>
          {tick.label}
        </text>
      ))}

      {/* 범례 */}
      <line x1={84} y1={368} x2={112} y2={368} stroke={FOREST} strokeWidth={3} />
      <text x={120} y={372} fontSize={11.5} fontWeight={700} fill={INK}>
        {t(locale, "목표 마일스톤 궤적", "Planned milestone track")}
      </text>
      <line x1={284} y1={368} x2={312} y2={368} stroke={OCHRE} strokeWidth={2.5} strokeDasharray="6 3" />
      <text x={320} y={372} fontSize={11.5} fontWeight={700} fill={OCHRE}>
        {t(locale, "지체 감지 시 인력 재배치", "Stall detected → rebalance")}
      </text>

      {/* 우측 SHA-256 납품 봉인 카드 */}
      <rect x={574} y={58} width={236} height={328} rx={16} fill={LINEN} stroke={FOREST} strokeWidth={1.8} />
      <rect x={592} y={78} width={116} height={24} rx={12} fill={FOREST} />
      <text x={650} y={94} textAnchor="middle" fontSize={11} fontWeight={800} fill={PAPER}>
        SHA-256 SEAL
      </text>
      <text x={592} y={134} fontSize={15} fontWeight={800} fill={INK}>
        {t(locale, "최종 납품 무결성 검증", "Final Delivery Integrity")}
      </text>
      {[
        t(locale, "1. 8단계 마일스톤 100%", "1. All 8 milestones passed"),
        t(locale, "2. 고정 검수 핀 0건 미해결", "2. Zero open review pins"),
        t(locale, "3. Rights BOM 권리 통과", "3. Rights BOM cleared"),
        t(locale, "4. SHA-256 해시 서명 기록", "4. SHA-256 digest sealed"),
      ].map((step, idx) => (
        <g key={step}>
          <rect x={592} y={154 + idx * 42} width={200} height={32} rx={10} fill={CARD} stroke={BORDER} strokeWidth={1} />
          <text x={604} y={174 + idx * 42} fontSize={11.5} fontWeight={700} fill={INK2}>
            {step}
          </text>
        </g>
      ))}
      <rect x={592} y={326} width={200} height={42} rx={10} fill={FOREST_SOFT} />
      <text x={692} y={345} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={FOREST}>
        sha256:8f4e...c91b
      </text>
      <text x={692} y={361} textAnchor="middle" fontSize={10} fontWeight={600} fill={INK3}>
        {t(locale, "납품 후 파일 변조·누락 객관 검증", "Verifiable post-delivery audit")}
      </text>
    </g>
  );
}

export function HybridAiRoutingDiagram({ locale, arrowMarkerUrl }: DiagramProps) {
  const lanes = [
    {
      y: 66,
      rank: "TIER 1",
      title: t(locale, "브라우저 WebGPU 온디바이스", "Browser WebGPU On-Device"),
      cost: "₩0",
      egress: t(locale, "외부 전송 0B", "0B egress"),
      accent: FOREST,
      soft: FOREST_SOFT,
    },
    {
      y: 146,
      rank: "TIER 2",
      title: t(locale, "집 PC 유휴 GPU · 로컬 Ollama(LLaMA)", "Home PC Idle GPU · Local Ollama"),
      cost: "₩0",
      egress: t(locale, "로컬 데몬 · 0B", "Local daemon · 0B"),
      accent: SAGE,
      soft: SAGE_SOFT,
    },
    {
      y: 226,
      rank: "TIER 3",
      title: t(locale, "사용자 키(BYOK) · 무료 티어 브리지", "User Key (BYOK) & Free Tier"),
      cost: t(locale, "사용자 선택", "Opt-in"),
      egress: t(locale, "명시적 동의 시", "Explicit consent"),
      accent: SLATE,
      soft: SLATE_SOFT,
    },
    {
      y: 306,
      rank: "TIER 4",
      title: t(locale, "공용 서버 크레딧 원장 · 1인 5% 가드", "Cloud Credit Ledger · 5% GPU Cap"),
      cost: t(locale, "월 기본 크레딧", "Monthly credits"),
      egress: t(locale, "독점 방지 상한", "Anti-monopoly cap"),
      accent: OCHRE,
      soft: OCHRE_SOFT,
    },
  ];

  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "4-레인 하이브리드 AI 라우팅 트리 (로컬 0원 우선)", "4-LANE HYBRID AI ROUTING TREE (LOCAL ZERO-COST FIRST)")}
      </text>

      {/* 좌측 요청 루트 */}
      <rect x={28} y={156} width={166} height={112} rx={16} fill={FOREST} />
      <text x={111} y={196} textAnchor="middle" fontSize={14} fontWeight={800} fill={PAPER}>
        {t(locale, "창작 보조 요청", "Creator Assist Task")}
      </text>
      <text x={111} y={219} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={PAPER_MUTED}>
        {t(locale, "대사 · 배경 · 톤 보조", "Script · BG · Tone")}
      </text>
      <text x={111} y={244} textAnchor="middle" fontSize={11} fontWeight={700} fill={LINEN}>
        {t(locale, "사람 최종 선택 필수", "Human approval always")}
      </text>

      {/* 분기 곡선 + 4개 레인 */}
      {lanes.map((lane) => {
        const midY = lane.y + 32;
        return (
          <g key={lane.rank}>
            <path
              d={`M 194 212 C 232 212, 234 ${midY}, 270 ${midY}`}
              fill="none"
              stroke={lane.accent}
              strokeWidth={2}
              markerEnd={arrowMarkerUrl}
            />
            <rect x={276} y={lane.y} width={532} height={64} rx={14} fill={CARD} stroke={BORDER} strokeWidth={1.4} />
            <rect x={290} y={lane.y + 18} width={66} height={28} rx={14} fill={lane.soft} />
            <text x={323} y={lane.y + 36} textAnchor="middle" fontSize={11} fontWeight={800} fill={lane.accent}>
              {lane.rank}
            </text>
            <text x={370} y={lane.y + 37} fontSize={14} fontWeight={800} fill={INK}>
              {lane.title}
            </text>
            <rect x={638} y={lane.y + 16} width={72} height={32} rx={10} fill={lane.soft} />
            <text x={674} y={lane.y + 36} textAnchor="middle" fontSize={11.5} fontWeight={800} fill={lane.accent}>
              {lane.cost}
            </text>
            <text x={722} y={lane.y + 36} fontSize={11} fontWeight={700} fill={INK3}>
              {lane.egress}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export function ComplianceShieldMatrixDiagram({ locale }: DiagramProps) {
  const pillars = [
    {
      x: 32,
      title: t(locale, "폰트 · 소재 BOM", "Font & Asset BOM"),
      status: t(locale, "출하 전 차단", "Pre-export gate"),
      items: [
        t(locale, "상업 폰트 라이선스 대조", "Commercial font check"),
        t(locale, "3D·텍스처 출처 자동 수집", "3D/texture provenance"),
      ],
      accent: FOREST,
      soft: FOREST_SOFT,
    },
    {
      x: 230,
      title: t(locale, "PIPA 개인정보 보호", "PIPA Data Privacy"),
      status: t(locale, "최소 수집", "Minimized"),
      items: [
        t(locale, "원고 로컬 OPFS 기본 보관", "Local OPFS by default"),
        t(locale, "초대·검수 토큰 경로 격리", "Isolated review tokens"),
      ],
      accent: SAGE,
      soft: SAGE_SOFT,
    },
    {
      x: 428,
      title: t(locale, "AI 기본법 투명성", "AI Act Transparency"),
      status: t(locale, "이력 분리", "Logged split"),
      items: [
        t(locale, "AI 보조 vs 직접 작화 구분", "AI vs manual layer log"),
        t(locale, "발행 전 사람 최종 승인", "Mandatory human sign-off"),
      ],
      accent: SLATE,
      soft: SLATE_SOFT,
    },
    {
      x: 626,
      title: t(locale, "출판 · 플랫폼 증적", "Publisher Evidence"),
      status: t(locale, "감사 가능", "Auditable"),
      items: [
        t(locale, "Rights BOM 명세 내보내기", "Exportable Rights BOM"),
        t(locale, "SHA-256 납품 파일 대조", "SHA-256 bundle match"),
      ],
      accent: OCHRE,
      soft: OCHRE_SOFT,
    },
  ];

  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "RIGHTS BOM · PIPA · AI 기본법 4중 안전망 매트릭스", "RIGHTS BOM · PIPA · AI ACT 4-PILLAR SAFETY MATRIX")}
      </text>

      {/* 상단 통합 게이트 배너 */}
      <rect x={32} y={58} width={776} height={68} rx={16} fill={FOREST} />
      <text x={62} y={89} fontSize={16} fontWeight={800} fill={PAPER}>
        {t(locale, "출하·내보내기 직전 자동 게이트 (Pre-Export Rights BOM Gate)", "Pre-Export Rights BOM Gate")}
      </text>
      <text x={62} y={111} fontSize={12} fontWeight={600} fill={PAPER_MUTED}>
        {t(locale, "권리 미확인 소재나 누락된 라이선스를 마감 전 화면에서 즉시 알려 법적 리스크를 줄입니다.", "Flags unverified assets or missing commercial licenses before release to prevent disputes.")}
      </text>

      {pillars.map((pillar) => (
        <g key={pillar.title}>
          <line x1={pillar.x + 92} y1={126} x2={pillar.x + 92} y2={156} stroke={pillar.accent} strokeWidth={2} />
          <rect x={pillar.x} y={158} width={184} height={224} rx={15} fill={CARD} stroke={BORDER} strokeWidth={1.5} />
          <rect x={pillar.x + 14} y={174} width={96} height={24} rx={12} fill={pillar.soft} />
          <text x={pillar.x + 62} y={190} textAnchor="middle" fontSize={11} fontWeight={800} fill={pillar.accent}>
            {pillar.status}
          </text>
          <text x={pillar.x + 14} y={226} fontSize={14.5} fontWeight={800} fill={INK}>
            {pillar.title}
          </text>
          <line x1={pillar.x + 14} y1={240} x2={pillar.x + 170} y2={240} stroke={BORDER} strokeWidth={1} />
          {pillar.items.map((item, idx) => (
            <g key={item}>
              <circle cx={pillar.x + 20} cy={272 + idx * 48} r={4} fill={pillar.accent} />
              <text x={pillar.x + 32} y={276 + idx * 48} fontSize={11.5} fontWeight={600} fill={INK2}>
                {item}
              </text>
            </g>
          ))}
        </g>
      ))}
    </g>
  );
}

export function FiveDeviceEcosystemDiagram({ locale }: DiagramProps) {
  const devices = [
    { x: 30, name: t(locale, "데스크톱", "Desktop"), role: t(locale, "3D · 선화 · 편집", "3D · Ink · Master"), status: t(locale, "구현", "Live"), accent: FOREST },
    { x: 188, name: t(locale, "태블릿", "Tablet"), role: t(locale, "펜 필압 · 채색", "Stylus · Color"), status: t(locale, "구현", "Live"), accent: FOREST },
    { x: 346, name: t(locale, "스마트폰", "Phone"), role: t(locale, "이동 중 검수·알림", "Review · Alerts"), status: t(locale, "구현", "Live"), accent: SAGE },
    { x: 504, name: t(locale, "스마트워치", "Watch"), role: t(locale, "단축 리모컨 · 타이머", "Shortcuts · Timer"), status: t(locale, "구현", "Live"), accent: SLATE },
    { x: 662, name: t(locale, "E-Ink 리더", "E-Ink Reader"), role: t(locale, "대본 · 콘티 집중 검토", "Script & Board"), status: t(locale, "목표", "Target"), accent: OCHRE },
  ];

  const openBus = [
    { x: 46, label: "STDIO MCP", detail: t(locale, "Claude · Cursor · Antigravity", "Claude · Cursor · Antigravity") },
    { x: 238, label: "ToonStudio CLI", detail: t(locale, "로컬 자동화 · Ollama 브리지", "Local CLI & Ollama bridge") },
    { x: 430, label: "Agent Skill", detail: "toonstudio-creator" },
    { x: 622, label: t(locale, "표준 파일 왕복", "Open Formats"), detail: "PSD · CLIP · GLB · VRM" },
  ];

  return (
    <g>
      <text x={32} y={36} fontSize={13} fontWeight={800} fill={FOREST} letterSpacing="0.06em">
        {t(locale, "5-디바이스 연속성 스펙트럼 & 개방형 생태계 버스", "FIVE-DEVICE CONTINUITY & OPEN ECOSYSTEM BUS")}
      </text>

      {devices.map((device, idx) => (
        <g key={device.name}>
          <rect x={device.x} y={64} width={144} height={148} rx={15} fill={CARD} stroke={BORDER} strokeWidth={1.5} />
          <rect x={device.x} y={64} width={144} height={6} rx={3} fill={device.accent} />
          <rect x={device.x + 14} y={82} width={48} height={22} rx={11} fill={LINEN} stroke={device.accent} strokeWidth={1} />
          <text x={device.x + 38} y={97} textAnchor="middle" fontSize={10.5} fontWeight={800} fill={device.accent}>
            {device.status}
          </text>
          <text x={device.x + 14} y={136} fontSize={15} fontWeight={800} fill={INK}>
            {device.name}
          </text>
          <text x={device.x + 14} y={164} fontSize={11.5} fontWeight={600} fill={INK2}>
            {device.role}
          </text>
          <line x1={device.x + 72} y1={212} x2={device.x + 72} y2={244} stroke={device.accent} strokeWidth={1.8} strokeDasharray="4 3" />
          {idx < devices.length - 1 ? (
            <line x1={device.x + 146} y1={138} x2={device.x + 156} y2={138} stroke={FOREST} strokeWidth={1.8} />
          ) : null}
        </g>
      ))}

      {/* 하단 개방형 생태계 버스 */}
      <rect x={30} y={248} width={776} height={140} rx={18} fill={LINEN} stroke={FOREST} strokeWidth={1.8} />
      <text x={50} y={278} fontSize={12.5} fontWeight={800} fill={FOREST} letterSpacing="0.04em">
        {t(locale, "개방형 생태계 연동 버스 (/devices · /watch · /integrations)", "OPEN ECOSYSTEM BUS (/devices · /watch · /integrations)")}
      </text>

      {openBus.map((item) => (
        <g key={item.label}>
          <rect x={item.x} y={296} width={174} height={74} rx={12} fill={CARD} stroke={BORDER} strokeWidth={1.2} />
          <text x={item.x + 14} y={324} fontSize={13.5} fontWeight={800} fill={INK}>
            {item.label}
          </text>
          <text x={item.x + 14} y={350} fontSize={11} fontWeight={600} fill={INK2}>
            {item.detail}
          </text>
        </g>
      ))}
    </g>
  );
}
