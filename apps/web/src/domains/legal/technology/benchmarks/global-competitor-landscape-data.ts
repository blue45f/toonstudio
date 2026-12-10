import {
  GLOBAL_COMPETITOR_TUPLES_PART_A,
  type CompetitorLandscapeTuple,
} from "./global-competitor-landscape-part-a";
import { GLOBAL_COMPETITOR_TUPLES_PART_B } from "./global-competitor-landscape-part-b";

export type CompetitorShardId = CompetitorLandscapeTuple[0];
export type CompetitorRegionId = CompetitorLandscapeTuple[2];
export type CompetitorStatusId = CompetitorLandscapeTuple[7];

export interface GlobalCompetitorEntry {
  readonly shardId: CompetitorShardId;
  readonly name: string;
  readonly region: CompetitorRegionId;
  readonly category: string;
  readonly pricingModel: string;
  readonly coreStrengthKo: string;
  readonly webtoonLimitKo: string;
  readonly toonstudioStatus: CompetitorStatusId;
}

export interface CompetitorGapInternalizationItem {
  readonly id: string;
  readonly shardId: CompetitorShardId;
  readonly titleKo: string;
  readonly benchmarkPeers: string;
  readonly severity: "P0" | "P1" | "P2";
  readonly currentStatus: "missing" | "partial" | "in-progress";
  readonly honestGapKo: string;
  readonly internalizationPlanKo: string;
}

export const COMPETITOR_SHARD_META: readonly {
  readonly id: CompetitorShardId;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { id: "webtoon-story-design", labelKo: "웹툰·스토리·디자인·템플릿", labelEn: "Webtoon, Story & Design" },
  { id: "drawing-2d-3d-pose", labelKo: "2D 드로잉·3D 배경·포즈", labelEn: "2D Drawing, 3D Sets & Pose" },
  { id: "gen-ai-3d-llm-local", labelKo: "생성형 3D·이미지·영상·LLM", labelEn: "Gen 3D, Media & LLM Models" },
  { id: "lettering-collab-sourcing-platform", labelKo: "식자·협업·소싱·연재 플랫폼", labelEn: "Lettering, Collab & Platforms" },
];

function hydrateEntry(tuple: CompetitorLandscapeTuple): GlobalCompetitorEntry {
  return {
    shardId: tuple[0],
    name: tuple[1],
    region: tuple[2],
    category: tuple[3],
    pricingModel: tuple[4],
    coreStrengthKo: tuple[5],
    webtoonLimitKo: tuple[6],
    toonstudioStatus: tuple[7],
  };
}

export const GLOBAL_COMPETITOR_LANDSCAPE: readonly GlobalCompetitorEntry[] = [
  ...GLOBAL_COMPETITOR_TUPLES_PART_A,
  ...GLOBAL_COMPETITOR_TUPLES_PART_B,
].map(hydrateEntry);

export const COMPETITOR_GAP_INTERNALIZATION_ITEMS: readonly CompetitorGapInternalizationItem[] = [
  {
    id: "gap-refboard-dam-always-on-top",
    shardId: "webtoon-story-design",
    titleKo: "대용량 로컬 레퍼런스 DAM 및 OS 항상 위(Always-on-Top) 창 열세",
    benchmarkPeers: "PureRef, Eagle, Milanote",
    severity: "P0",
    currentStatus: "partial",
    honestGapKo: "ToonStudio의 레퍼런스 보드(`StudioReferencePanel`)는 보드당 32장(`STUDIO_REFERENCE_BOARD_MAX_ITEMS`) 및 32KB 직렬화 상한에 묶여 수천 장의 로컬 이미지·GIF·폰트·PSD를 색조·형태·포맷으로 고속 검색하는 Eagle급 DAM 역량에 크게 못 미친다. 컴패니언 창(`StudioCompanionReferenceDisplay`)도 브라우저 팝업 한계로 외부 앱(클립스튜디오·블렌더 등) 위에 뜨는 OS 레벨 항상 위(Always-on-Top)·클릭 스루를 못 쓰며, Milanote식 중첩 보드 계층과 웹 클리퍼도 없다.",
    internalizationPlanKo: "1) OPFS 바이너리 청크+가상 타일 뷰포트로 `StudioReferencePanel` 32장 제한을 해제하고, SQLite WASM FTS5/R-Tree에 OKLCH 주색상·포맷·중복 `sha256` 스마트 필터 인덱스를 구축한다. 2) `apps/desktop-sync` 경량 네이티브 셸에 OS Always-on-Top·투명도·클릭 스루 IPC를 추가해 외부 앱 위 오버레이를 구현한다. 3) `parentBoardId` 중첩 보드 스키마와 원클릭 브라우저 웹 클리퍼 확장을 연결한다.",
  },
  {
    id: "gap-screenplay-roundtrip-multiplot",
    shardId: "webtoon-story-design",
    titleKo: "표준 각본(.fdx/.fountain) 왕복·실시간 공동 집필 및 멀티플롯 타임라인 부재",
    benchmarkPeers: "Final Draft, Arc Studio, Scrivener, Plottr, NovelCrafter",
    severity: "P0",
    currentStatus: "partial",
    honestGapKo: "대사표 CSV 교환(`studio-dialogue-csv-exchange.ts`)과 스크리브닝/코덱스 엔진(`studio-scrivenings-snapshot-codex.ts`)은 갖췄으나, 영상·스튜디오 표준 각본 포맷(`.fdx`·`.fountain`) 양방향 무손실 왕복과 탭/엔터 자동 각본 서식이 없다. 또한 Plottr 같은 복수 플롯라인×회차 매트릭스 타임라인 UI, Arc Studio급 대본 실시간 공동 집필·리비전 비교, Scrivener식 EPUB/DOCX/PDF 출판 조판 컴파일러가 비어 있다.",
    internalizationPlanKo: "1) `packages/studio-script-interchange`에 `.fdx`(XML)·`.fountain` 무손실 파서와 직렬화기를 추가해 `StudioDialogueCsvExchangeCard` 및 `StudioStoryboardGridPanel`과 직접 왕복시킨다. 2) Writer Room 씬 카드에 Yjs CRDT 실시간 공동 집필·코멘트·리비전 컬러 diff를 붙인다. 3) `studio-story-corkboard.ts` 위에 플롯라인×회차 가상화 매트릭스 타임라인 뷰와 EPUB/DOCX 조판 컴파일 워커를 통합한다.",
  },
  {
    id: "gap-pptx-animatic-kr-templates",
    shardId: "webtoon-story-design",
    titleKo: "실제 .pptx/MP4 애니매틱 바이너리 출고 및 한국형 템플릿·클라이언트 리뷰 열세",
    benchmarkPeers: "Gamma, Pitch, Canva, 미리캔버스(MiriCanvas), 망고보드(Mangoboard), Boords",
    severity: "P1",
    currentStatus: "partial",
    honestGapKo: "`DesignEditorWorkbenchPanel`은 16종 템플릿과 SVG/JSON 내보내기(`design-artboard-export.ts`)만 지원하고 `slides-deck`도 워크스페이스 레이아웃 프리셋 수준이어서, Gamma·Pitch·Canva처럼 편집 가능한 실제 `.pptx` 바이너리나 공유 링크 열람 분석을 내보내지 못한다. Boords식 비로그인 클라이언트 승인 링크·숨김 내부 코멘트 분리·음성 포함 MP4 애니매틱 원클릭 출력과 미리캔버스·망고보드의 방대한 한글 상업 폰트·템플릿·인쇄 발주 생태계에서도 격차가 크다.",
    internalizationPlanKo: "1) 브라우저 내 순수 TS 기반 `.pptx` OOXML 패키저(마스터 슬라이드·도형·텍스트 매핑)와 WebCodecs 기반 MP4 애니매틱 출력 파이프라인을 `slides-deck`·10장 덱·스토리보드에 연결한다. 2) 외부 리뷰용 비로그인 토큰 링크와 내부 스튜디오 전용 코멘트 채널 분리를 구현한다. 3) Rights BOM 검증을 거친 오픈소스 한글 웹폰트 30종+ 및 웹툰 홍보·굿즈 칼선 템플릿 100종+를 확충한다.",
  },
  {
    id: "gap-layered-ai-consistency-infinite-board",
    shardId: "webtoon-story-design",
    titleKo: "레이어 분리형 캐릭터 일관성 AI 컷 합성 및 영속 무한 협업 보드 부재",
    benchmarkPeers: "Storytribe, 투닝(Tooning Plus), LlamaGen.ai, Miro, FigJam, Figma, Framer",
    severity: "P1",
    currentStatus: "partial",
    honestGapKo: "`studio-one-click-autopilot.ts`는 컷 구조·대사·3D 배경 블루프린트를 결정론적으로 짜주지만, Storytribe·투닝 플러스·LlamaGen처럼 캐릭터 시트 기반으로 인물·배경·소품 레이어가 분리되는 일관성 AI 컷 합성 기능은 내장돼 있지 않다. 아울러 `studio-whiteboard-ephemeral.ts`는 24시간 휘발성 경량 보드에 머물러 Miro·FigJam·Figma처럼 영속 무한 캔버스에서 스티커 클러스터링·외부 이슈 임베드·다인 커서를 돌리거나 Framer처럼 인터랙티브 웹으로 즉시 퍼블리싱할 수 없다.",
    internalizationPlanKo: "1) `Storyworld` 캐릭터 시트와 3D VRM 포저 카메라 샷을 Depth/Pose/IP-Adapter 페이로드로 묶어 사용자 BYOK 또는 `creator-inference`에서 배경·인물 레이어가 분리된 AI 콘티 컷 초안을 생성한다. 2) `studio-whiteboard-ephemeral.ts`를 SQLite/OPFS + Yjs 영속 무한 보드로 승격해 스티커/컷 카드 클러스터링, 다인 커서, 컷 딥링크 임베드를 지원한다.",
  },
  {
    id: "2d-gpu-brush-latency-and-print-color-pipeline",
    shardId: "drawing-2d-3d-pose",
    titleKo: "네이티브 2D 브러시 GPU 커밋·초저지연 펜 입력 및 16비트/CMYK 인쇄 색공간 격차",
    benchmarkPeers: "Clip Studio Paint(PRO/EX), Procreate, Adobe Photoshop, Rebelle 7",
    severity: "P0",
    currentStatus: "partial",
    honestGapKo: "ToonStudio의 래스터 브러시 종단 커밋은 아직 Konva 위 Canvas2D(canvas2d-draw-node)가 권위이며, WebGPU 브러시 런타임은 명시 선택 provider 단계입니다. 브라우저 포인터 이벤트 지연과 WinTab·Apple Pencil Hover/배럴 롤 하드웨어 폴링 제약으로 초저지연 필압·기울기 반응성이 네이티브 앱에 못 미치며, 16/32비트·CMYK ICC 인쇄 색관리, 실시간 유체 물감/임파스토 물리, CSP 고유 벡터 지우개·선폭 재편집 커널이 부족합니다.",
    internalizationPlanKo: "1) webgpu-brush-runtime을 primary raster-brush-commit 권위로 승격하고 Canvas2D는 폴백으로 격리 2) WASM64 SIMD + SharedArrayBuffer 기반 고주파 포인터 예측 보간·다중 스레드 타일 합성 파이프라인 구축 3) ToonBridge 로컬 컴패니언으로 WinTab/PencilKit 저지연 펜 스트림을 로컬 루프백 직결 4) LittleCMS WASM 기반 CMYK ICC 소프트 프루핑·16비트 색공간 및 벡터 선폭 재편집 커널을 studio-engine-skia에 통합.",
  },
  {
    id: "commercial-webtoon-3d-bg-ecosystem-and-skp-fidelity",
    shardId: "drawing-2d-3d-pose",
    titleKo: "상용 웹툰 3D 배경(.skp) 대용량 호환성 및 전용 툰 렌더·에셋 생태계 격차",
    benchmarkPeers: "ACON3D(에이콘3D), ABLER(에이블러), Snaptoon(스냅툰), SketchUp",
    severity: "P0",
    currentStatus: "partial",
    honestGapKo: "한국 상용 웹툰 배경의 사실상 표준인 SketchUp(.skp)을 OpenSKP 비공식 파서로 브라우저 변환하지만 데스크톱 128~256MiB(일반 32MiB), 모바일 16~32MiB, 90초 제한으로 초대형 상용 배경은 실패하거나 카메라 장면(Scene)·동적 컴포넌트·숨김 태그가 유실됩니다. 또한 ACON3D급 방대한 장르별 배경 카탈로그와 ABLER·Snaptoon의 원클릭 그림자·식생·물 표현 및 다층 레이어 추출 완성도에 못 미칩니다.",
    internalizationPlanKo: "1) OpenSKP 스트리밍 파싱 고도화 및 대용량 .skp는 ToonBridge 로컬 사이드카 브리지로 무손실 GLB/USD 변환 2) .skp Scene(카메라 프리셋)·태그 가시성·동적 컴포넌트를 .toon3d Shot Override로 자동 매핑 3) 웹툰 특화 외곽선·톤 섀도우·식생/수면 WebGPU 패스 강화 및 검증 상용 배경 크리에이터 입점·Rights BOM 원클릭 마켓 확대.",
  },
  {
    id: "high-poly-sculpting-and-cloth-garment-simulation",
    shardId: "drawing-2d-3d-pose",
    titleKo: "하이폴리 3D 스컬핑 및 다이나믹 의상(Cloth) 주름 물리 시뮬레이션 부재",
    benchmarkPeers: "ZBrush, Nomad Sculpt, Blender, Marvelous Designer",
    severity: "P1",
    currentStatus: "missing",
    honestGapKo: "ToonStudio 3D 캐릭터는 VRM 휴머노이드 슬라이더 기반 조형과 10갈래 스프링본 치마에 머물러 있어, 발차기·앉기 등 큰 동작에서 하의 메쉬 관통이 발생하고 갑옷·주름·크리처·소품을 자유롭게 깎는 다이나믹 테셀레이션/복셀 스컬핑이 불가능합니다. 로판 드레스 주름이나 액션 의상 펄럭임을 위한 패턴 재봉·천 물리 시뮬레이션 경로가 비어 있습니다.",
    internalizationPlanKo: "1) WebGPU Compute Shader 또는 Rust WASM64(XPBD 기반 천·충돌 솔버)를 3D 캐릭터 스테이지에 내장해 의상·망토·치마의 실시간 드레이핑 및 메쉬 관통 방지 구현 2) 웹툰용 경량 Voxel/Dynamic Remesh 스컬핑 브러시 모듈을 추가해 VRM 파츠·소품 즉석 조형 보정 지원 3) .zprj/.obj 드레이프 의상 및 하이폴리 노멀/디스플레이스먼트 베이킹 자동화.",
  },
  {
    id: "physics-auto-posing-and-markerless-mocap-accuracy",
    shardId: "drawing-2d-3d-pose",
    titleKo: "물리 기반 전신 포징·다각도 마커리스 모션캡처 및 리타게팅 라이브러리 격차",
    benchmarkPeers: "Cascadeur, Move.ai, DeepMotion, Mixamo, DesignDoll",
    severity: "P1",
    currentStatus: "partial",
    honestGapKo: "웹캠 모캡이 단일 카메라 MediaPipe Pose(상반신 중심) 기반이라 하반신·발 접지(Foot Locking), 가려진 관절(Occlusion), 격렬한 액션의 무게중심·각운동량을 계산하지 못해 수동 IK/FK 재보정 부담이 큽니다. Cascadeur의 물리 기반 균형 포징, Move.ai/DeepMotion의 전신 영상 모캡 정확도, Mixamo의 대량 리타게팅 모션 라이브러리, DesignDoll의 과장 원근 직관성 대비 실전 액션 컷 효율이 떨어집니다.",
    internalizationPlanKo: "1) VRM 포저 IK 솔버에 무게중심(CoM) 투영선·지면 접지(Foot-Lock) 제약 및 AI 보조 포즈 보간(AutoPosing) 도입 2) 동영상 업로드 기반 다중 프레임 시계열 안정화·가려짐 복원 전신 모캡 파이프라인(creator-inference GPU 또는 WebGPU ONNX) 구축 3) 웹툰 액션·일상·2인 상호작용 상업 무료(CC0) 포즈·모션 라이브러리 확충 및 카메라별 과장 원근 슬라이더 추가.",
  },
  {
    id: "local-webllm-and-mlx-runtime",
    shardId: "gen-ai-3d-llm-local",
    titleKo: "무설치 브라우저 WebLLM 및 Apple MLX 로컬 AI 런타임 부재",
    benchmarkPeers: "WebLLM(브라우저 로컬), Apple MLX, Microsoft Phi-4, Meta Llama(3.3/4 · Ollama)",
    severity: "P0",
    currentStatus: "missing",
    honestGapKo: "adaptive-compute-lane-router.ts에 로컬 기기 레인(lane_0_local_device_free)과 메모리 상한 설계는 있으나 실제 @mlc-ai/web-llm WebGPU 엔진과 OPFS 가중치 캐시가 전무하다. 로컬 실행기(gpu-bridge-server.mjs) 역시 Ollama 루프백 프록시만 지원해 Apple Silicon 통합 메모리를 활용하는 MLX 네이티브 백엔드가 없다.",
    internalizationPlanKo: "P0: apps/web에 @mlc-ai/web-llm 기반 WebGPU Worker 어댑터와 OPFS 모델 샤드 캐시 매니저를 구현해 Phi-4-mini·Gemma-3·Qwen3 경량 모델을 설치 없는 브라우저 로컬 추론 레인에 직결한다. P1: packages/toonstudio-cli에 mlx-lm·mlx-vlm 서버 탐지·프록시를 추가해 macOS 사용자에게 통합 메모리 기반 저지연 로컬 보조를 제공한다.",
  },
  {
    id: "masked-inpainting-and-consistent-2d-gen",
    shardId: "gen-ai-3d-llm-local",
    titleKo: "마스크 부분 인페인팅 및 캐릭터 일관성 2D 생성 파이프라인 부족",
    benchmarkPeers: "Adobe Firefly 3, Midjourney, NovelAI, ComfyUI / SD 3.5, Recraft",
    severity: "P0",
    currentStatus: "partial",
    honestGapKo: "무료 풀 이미지 생성은 flux-1-schnell 1024x1024 단일 JPEG 1장 생성에 그치고, BYOK 이미지 편집도 마스크·인페인팅·레이어 분리 없이 전체 래스터만 반환한다. 캐릭터 시트 고정 생성, 부분 영역 리페인팅, 벡터/타이포 생성에서 경쟁 생성 AI 대비 실무 편집력이 크게 뒤처진다.",
    internalizationPlanKo: "P0: 2D 캔버스 선택 영역을 알파 마스크 PNG로 직렬화해 BYOK images/edits 및 managed-cloud-comfyui 인페인팅 워크플로에 전달하고 결과를 비파괴 신규 레이어로 삽입한다. P1: 캐릭터 바이블의 기준 시트와 선화 엣지(ControlNet)를 고정 입력으로 묶어 화풍·캐릭터 일관성을 유지한 밑색·배경 보조 생성을 구현한다.",
  },
  {
    id: "creator-motion-render-and-keyframe-video",
    shardId: "gen-ai-3d-llm-local",
    titleKo: "크리에이터용 원클릭 모션툰 실렌더 및 키프레임 AI 영상 보간 미완결",
    benchmarkPeers: "Remotion, Kling AI, Runway Gen-4, Luma Dream Machine",
    severity: "P1",
    currentStatus: "partial",
    honestGapKo: "remotion-webtoon-motion-compiler.ts가 9:16 모션툰 매니페스트와 샤딩 스펙은 만들지만 창작자가 스튜디오 안에서 버튼 한 번으로 MP4/WebM을 실렌더링해 내려받는 경로가 닫혀 있다. 두 컷 사이를 연결하는 키프레임 AI 보간이나 립싱크 영상 합성도 단일 Wan 실험 경로 외에는 미구현 상태다.",
    internalizationPlanKo: "P1: packages/toonstudio-cli와 WebCodecs 기반 클라이언트 프레임 인코더를 연결해 Remotion 모션툰 컴포지션을 추가 서버 과금 없이 MP4/WebM으로 직접 렌더링·출고한다. P2: studio-media-inference-graph.ts에 시작/끝 컷 2장을 입력받는 키프레임 보간(FLF2V) 워크플로를 추가해 컷 전환 PV 제작을 지원한다.",
  },
  {
    id: "self-hosted-oss-3d-and-dubbing-audio",
    shardId: "gen-ai-3d-llm-local",
    titleKo: "상업 안전 오픈소스 3D(Trellis) 및 다화자 더빙·BGM 런타임 내재화 부족",
    benchmarkPeers: "Microsoft Trellis, Tencent Hunyuan3D 2.5, ElevenLabs, ACE-Step(MIT)",
    severity: "P1",
    currentStatus: "partial",
    honestGapKo: "3D 생성은 Tripo·Meshy·Rodin 외부 유료 크레딧 API 의존도가 높고 MIT 라이선스 Trellis 같은 상업 안전 오픈 3D 모델 내재화가 없다. 오디오도 ElevenLabs 서버 음악 생성과 정적 OST 스크립트, 브라우저 Web Speech 폴백만 있어 CSV 대사표 기반 다화자 감정 더빙과 실시간 BGM 생성이 어렵다.",
    internalizationPlanKo: "P1: studio-3d-smart-broker.ts와 ToonBridge에 MIT 라이선스 Microsoft Trellis 및 Hunyuan3D 버스트 워커를 등록해 외부 3D 크레딧 소진 시에도 상업 안전 소품 생성을 대체한다. P2: ACE-Step 로컬 추론과 경량 신경망 TTS를 오디오·CSV 대사 교환 워크스페이스에 연결해 회차별 가편집 더빙과 맞춤 루프 BGM 생성을 제공한다.",
  },
  {
    id: "gap-live-escrow-payout-and-fan-commerce",
    shardId: "lettering-collab-sourcing-platform",
    titleKo: "실결제·에스크로 외주 정산 및 창작자/에셋 수익화 결제망 부재",
    benchmarkPeers: "크몽(Kmong), 위시켓, Upwork, BOOTH, Gumroad, Patreon, 포스타입(Postype)",
    severity: "P0",
    currentStatus: "missing",
    honestGapKo: "DB 스키마(monetization_plan, creator_campaign, revenue_ledger)와 UI(구인 광장, /market, 3컷 트라이얼 영수증)는 구현되어 있으나 실제 PG·크로스보더 에스크로 결제·정산이 연결되어 있지 않음. 구인 광장은 모집·자리 배치와 이 기기에 저장되는 진행 단계(지시서·3컷 시안·SHA-256 확인 영수증)까지만 다루고 대금은 당사자끼리 직접 정산해 실제 외주 계약·에스크로 보호·원천징수(3.3%)·글로벌 VAT 정산·창작자 팬 멤버십 결제가 ToonStudio 내부에서 완결되지 못함.",
    internalizationPlanKo: "P0: 1) 국내 토스페이먼츠/포트원(에스크로·3.3% 원천징수 정산) 및 글로벌 Stripe Connect/Wise 어댑터를 apps/api revenue_ledger 상태 머신(pending->escrow_held->trial_verified->paid)과 직접 연결한다. 2) MmorpgRecruitmentPlazaPanel의 SHA-256 마일스톤 영수증을 3컷 트라이얼 승인 시 자동 에스크로 릴리스 트리거로 승격하고, 실제 온보딩된 어시스턴트 인증 프로필과 실거래 리뷰 원장을 분리 표기한다. 3) /market 디지털 에셋 및 creator_campaign 팬 멤버십 결제 시 Rights BOM 라이선스 키와 자동 정산 리포트를 발급한다.",
  },
  {
    id: "gap-tms-xliff-and-translator-portal",
    shardId: "lettering-collab-sourcing-platform",
    titleKo: "표준 CAT/TMS(XLIFF·TMX) 교환 및 외부 번역가 경량 검수 포털 미비",
    benchmarkPeers: "Crowdin, Lokalise, Phrase, Smartcat, DeepL Pro, 파파고(Papago), 플리토(Flitto)",
    severity: "P0",
    currentStatus: "partial",
    honestGapKo: "로컬 ONNX 말풍선 OCR, 6단계 현지화 상태기, RFC-4180 대사표 CSV/JSON 교환, SQLite 번역 메모리, MQM/길이 팽창 QA까지는 탄탄하지만 전문 현지화 에이전시·플랫폼이 쓰는 표준 CAT/TMS 포맷(XLIFF 1.2/2.0, TMX, TBX)과 외부 번역가 전용 경량 검수 포털(전체 스튜디오 미노출)이 없음. 기계번역 역시 사용자 키 또는 범용 무료 텍스트 AI에 의존해 DeepL Pro의 격식·용어집 강제 API나 파파고의 한국어 구어체/높임말 정밀도, 플리토식 원어민 교정 마켓 연동에 못 미침.",
    internalizationPlanKo: "P0: 1) studio-dialogue-csv-exchange.ts 옆에 XLIFF 1.2/2.0·TMX(번역 메모리)·TBX(용어집) 양방향 직렬화·파서 모듈을 추가해 외부 CAT 툴과 무손실 연동한다. 2) 토큰 스코프 기반의 외부 번역가·식자 검수자 전용 경량 웹 포털(/localize/:shareToken)을 신설해 원고 전체 편집 권한 없이 컷 미리보기+말풍선 길이 제한+화자 관계 카드만 보고 번역/승인할 수 있게 한다. 3) BYOK 설정에 DeepL Pro(formality·glossary_id 지원)와 Papago 어댑터를 1급 프로바이더로 추가하고, TM 퍼지 매칭 점수(>=75%) 재사용 자동화를 붙인다.",
  },
  {
    id: "gap-realtime-plaza-sync-review-and-studio-pm",
    shardId: "lettering-collab-sourcing-platform",
    titleKo: "실시간 WebRTC 가상 협업·라이브 드로잉 오버 검수 및 다회차 스튜디오 PM 부족",
    benchmarkPeers: "ZEP(젭), Gather, Discord, SyncSketch, Frame.io, ShotGrid(Flow Production Tracking), Linear",
    severity: "P1",
    currentStatus: "partial",
    honestGapKo: "구인 광장(/collaborate?view=plaza)은 서버의 모집·내 상태·대화를 REST와 SSE 스트림으로 받아 6개 분야 칸에 보여 준다. 다른 사람의 걷는 위치는 서버 계약에 없어 분야 칸의 자리로만 보이고, 근접 음성·화면 공유는 없다. 또한 핀 리뷰(StudioDagTimelineAndCutPatchPanel)는 정적 스냅샷 비교 수준이라 SyncSketch/Frame.io처럼 다중 참여자가 동시에 캔버스·애니매틱 위에 라이브 드로잉 오버로 디렉팅하는 실시간 세션이 없고, 14일 마감 병목 플래너도 단일 회차 계산기에 머물러 ShotGrid·Linear처럼 다수 회차·다인 어시스턴트 의존성 보드와 알림 웹훅을 통합 관리하지 못함.",
    internalizationPlanKo: "P1: 1) 서버 광장 계약에 걷는 위치(presence 좌표) 사건을 더해 다른 사람의 움직임을 실제 사건으로 보이고, 그 위에 LiveKit 기반 WebRTC 근접 음성·화면공유 채널을 붙인다. 오프라인/게스트 환경에서는 지금처럼 분야 칸 자리로 보인다. 2) 무설치 핀 리뷰에 WebSocket 커서 동기화 + 임시 그리스펜슬 라이브 드로잉 오버 레이어 + 애니매틱 타임라인 프레임 스냅 마커를 추가한다. 3) serialization-buffer-planner.ts를 다중 회차·다중 어시스턴트 칸반/간트 의존성 모델로 확장하고 Discord/Slack 웹훅으로 마감 14일·7일 병목 경보를 푸시한다.",
  },
  {
    id: "gap-korean-webfont-supply-and-offline-font-bundle",
    shardId: "lettering-collab-sourcing-platform",
    titleKo: "상업 무료 한글 폰트 공급망, 자체 호스팅 WOFF2 및 유료 폰트 구독 브리지 부족",
    benchmarkPeers: "산돌구름, 눈누(Noonnu), Fontsource, Google Fonts, Adobe InDesign",
    severity: "P1",
    currentStatus: "partial",
    honestGapKo: "현재 스튜디오 기본 글꼴은 정적 Google Fonts 28종(19+9)과 Chromium 전용 window.queryLocalFonts() 브리지에 의존함. 로컬 PC 폰트는 전부 commercialLicenseVerified=false(UNKNOWN-LOCAL-SYSTEM)로 분류되어 상업 출고 경고가 뜨며, Safari·Firefox·모바일에서는 로컬 폰트 접근 자체가 불가함. 또한 Fontsource처럼 오프라인·CanvasKit/Skia PDF 출력까지 동일 글리프를 보장하는 자체 호스팅 WOFF2 서브셋 번들링과 산돌구름식 유료 폰트 구독 스트리밍·눈누식 수백 종 상업 무료 한글 폰트 인덱스가 부재함.",
    internalizationPlanKo: "P1: 1) 국내 상업 무료 한글 폰트(OFL·자체 무료 상업 허가) 150종 이상을 라이선스 범위 메타(인쇄·웹툰·임베딩·효과음 허용 여부)와 함께 정적 큐레이션 카탈로그로 확장하고, 유니코드 음절 서브셋 WOFF2로 OPFS/CDN 자체 호스팅해 CanvasKit·Skia·브라우저 캔버스 간 오프라인 글꼴 불일치를 제거한다. 2) 산돌구름 등 상업 폰트 구독 서비스와 OAuth/라이선스 토큰 브리지(및 ToonBridge 로컬 폰트 임베딩 영수증 검증)를 연결해 검증된 유료 폰트가 Rights BOM을 자동 통과하도록 개선한다. 3) 단행본 출고용 OpenType 커닝·대체 글리프 및 다페이지 판형 프리플라이트를 보강한다.",
  },
];
