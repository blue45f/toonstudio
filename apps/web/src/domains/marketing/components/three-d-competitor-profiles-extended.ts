/**
 * 확장 3D 비교군 8종 프로필 데이터:
 * - 하이엔드 실사 캐릭터(DAZ 3D / Character Creator)
 * - AI 3D 생성·내부 에셋 공장군(Tripo Studio, Meshy, Hyper3D Rodin / Spline)
 * - 전문 DCC·CAD 참고군(Blender 5.x GP3, SketchUp + ACON3D, Shapr3D)
 * - ToonStudio 자체 포지션(선택 비교 · Current vs Target · 내부 오프라인 에셋 공장 원칙 명시)
 */

import {
  deriveOfficialHostname,
  type ThreeDAxisAssessment,
  type ThreeDBilingualText,
  type ThreeDScoreLevel,
  type ThreeDServiceProfile,
} from "./three-d-competitor-benchmark-data";

const t = (ko: string, en: string): ThreeDBilingualText => ({ ko, en });
const a = (score: ThreeDScoreLevel, ko: string, en: string): ThreeDAxisAssessment => ({
  score,
  note: { ko, en },
});

function withDomain(
  profile: Omit<ThreeDServiceProfile, "officialDomain">,
): ThreeDServiceProfile {
  return {
    ...profile,
    officialDomain: deriveOfficialHostname(profile.officialUrl),
  };
}

export const THREE_D_EXTENDED_PROFILES: readonly ThreeDServiceProfile[] = [
  withDomain({
    id: "daz-cc",
    name: "DAZ 3D / Character Creator",
    koSubtitle: "다즈 3D · 캐릭터 크리에이터",
    shortName: "DAZ / CC",
    category: "character-posing",
    tier: "dcc-reference",
    role: t(
      "하이엔드 실사 인체 모핑 · 포징 · 방대한 의상·소품 마켓 생태계",
      "High-end photoreal human morphing, posing & massive wardrobe marketplace",
    ),
    platforms: t("Windows · macOS (고사양 데스크톱)", "Windows · macOS (high-spec desktop)"),
    pricingModel: t("DAZ 무료 본체 + 유료 의상/모프 마켓 · CC 유료 라이선스", "DAZ free base + paid asset store · CC paid license"),
    officialUrl: "https://www.daz3d.com",
    keyStrengths: t(
      "실사 해부학, 연령·체형 모핑, 수만 종의 정교한 의상·갑옷·표정 리깅 카탈로그가 실사풍·판타지 화풍에서 강력한 참고 기준이 됩니다.",
      "Deep realistic anatomy morphs, facial rigs and tens of thousands of detailed costumes/armor for realistic or semi-real comics.",
    ),
    honestTradeoffs: t(
      "파일 용량과 GPU 요구 사양이 매우 크고, 실사 기반이라 웹툰식 깔끔한 카툰 선화·톤으로 바꾸려면 별도 셰이더 세팅과 후가공이 필요합니다.",
      "Heavy GPU/storage footprint; photoreal output needs extra toon-shader setup and post-work to blend into crisp webtoon linework.",
    ),
    bestPairedWith: t(
      "실사·반실사 장르의 복식·근육 고증 참고 후 2D 리터칭 또는 Blender 경유 툰 셰이딩",
      "Realistic costume and anatomy reference before 2D overpaint or Blender toon-pass finishing",
    ),
    axes: {
      bgSkp: a(3, "자체 3D 환경 팩 다수 보유, 국내 `.skp` 웹툰 배경 직결은 아님", "Large native 3D set store, but not `.skp` webtoon native"),
      characterVrm: a(4, "Genesis/CC 실사 리깅 최상급(애니 VRM 1.0은 플러그인/변환 경유)", "Top photoreal rigging; anime VRM requires bridge/export"),
      posingMotion: a(4, "정교한 전신/표정 리깅과 모션 팩 풍부(무겁고 느린 편)", "Detailed body/face rigs and motion packs with heavier viewport cost"),
      ltLineart: a(2, "Iray 실사 렌더 중심, 만화 선화·톤 변환은 애드온/후가공 필요", "Photoreal Iray focus; comic line/tone requires add-ons"),
      hairBodySculpt: a(5, "인체 해부학·연령·근육·의상 모핑 깊이가 실사군 최상위", "Deepest photoreal body, age, muscle and wardrobe morph ecosystem"),
      cameraForeshortening: a(3, "물리 DSLR 렌즈 기반 카메라(만화식 과장 강원근은 수동)", "Physical camera lenses; stylized comic distortion is manual"),
      lightingNpr: a(3, "실사 PBR·Iray 라이팅 최강(웹툰 NPR 툰 룩은 별도 세팅 필요)", "Top photoreal Iray lighting; cartoon NPR requires custom shaders"),
      ai3dGen: a(2, "CC Headshot 등 사진→얼굴 보조 지원(범용 프롬프트 3D는 아님)", "Photo-to-head helpers (Headshot); not general text-to-3D"),
      webLightweight: a(0, "수십 GB 에셋·외장 GPU 필수 데스크톱 전용", "Desktop-only with multi-GB libraries and heavy GPU needs"),
      teamWorldRights: a(2, "상업 라이선스 마켓 명확하나 팀 3D 실시간 동기화·BOM은 별도", "Clear store licenses; no team live lore sync or BOM"),
    },
  }),
  withDomain({
    id: "tripo-studio",
    name: "Tripo Studio",
    koSubtitle: "트리포 스튜디오 (AI 3D)",
    shortName: "Tripo Studio",
    category: "ai-3d-factory",
    tier: "ai-factory",
    role: t(
      "P2 쿼드/HD AI 3D · 0원 4면도·소품분해·빈면복원 · 128파츠 분할 · 모션",
      "P2 quad/HD AI 3D, free multiview/split/inpaint, 128-part segmentation & motion",
    ),
    platforms: t("웹 · API · MCP/CLI (ToonStudio는 내부 오프라인 공장 전용)", "Web · API · MCP/CLI (internal offline factory only in ToonStudio)"),
    pricingModel: t("무료 크레딧 + 월/연 구독 · API 종량 크레딧", "Free starter credits + subscription / API credit billing"),
    officialUrl: "https://www.tripo3d.ai",
    keyStrengths: t(
      "쿼드 토폴로지·HD 텍스처 생성, 4면도/소품 분해/빈면 복원, 최대 128파츠 분할, 멀티세그먼트 리깅·모션까지 단일 AI 3D 팩토리로 처리합니다.",
      "Combines quad/HD mesh generation, multiview/split/inpaint prep, up to 128-part segmentation and multi-segment motion in one AI factory.",
    ),
    honestTradeoffs: t(
      "생성형 AI 3D 공장이라 2D 웹툰 컷 편집·LT 선화·`.skp` 건축 씬 조립 도구가 아니며, 상업 출고 전 수밀 토폴로지·권리 검수가 필수입니다.",
      "Generative 3D asset factory, not a 2D panel editor or `.skp` stage; requires manifold QA and rights verification before commercial use.",
    ),
    bestPairedWith: t(
      "오프라인 내부 3D 에셋 공장에서 소품·캐릭터 초안 생성 → Blender 정리 → `glbforge`/Rights BOM 검수 후 카탈로그 배포",
      "Offline internal 3D asset factory drafting → Blender cleanup → `glbforge` & Rights BOM QA before catalog release",
    ),
    axes: {
      bgSkp: a(2, "소품·단일 구조물 생성 우수, 대형 다실 `.skp` 건축 세트는 별도 조립", "Strong single props/structures; full multi-room `.skp` sets need assembly"),
      characterVrm: a(3, "AI 캐릭터 메시·자동 리깅 생성(VRM 1.0 마감은 후처리 필요)", "Generates rigged characters; VRM 1.0 finishing needs post-pass"),
      posingMotion: a(4, "자동 리깅과 멀티세그먼트 모션 프리셋 생성 지원", "Auto-rigging with multi-segment motion generation presets"),
      ltLineart: a(0, "웹툰 LT 선화·스크린톤 추출 기능 없음", "No comic LT lineart or screentone extraction"),
      hairBodySculpt: a(3, "128파츠 분할·4면도 기반 조형 편집(수동 가닥 헤어 브러시는 아님)", "128-part segmentation and multiview guidance (not manual strand hair)"),
      cameraForeshortening: a(1, "에셋 프리뷰 턴테이블 중심(웹툰 컷 카메라 도구 아님)", "Asset turntable preview rather than comic cut framing"),
      lightingNpr: a(2, "PBR 텍스처 생성 중심(웹툰 셀/날씨 씬 연출은 별도 렌더러)", "PBR material generation; comic NPR staging needs a renderer"),
      ai3dGen: a(5, "P2 쿼드/HD 생성·128파츠 분할·빈면복원 AI 3D 업계 최상급", "Leading P2 quad/HD AI 3D, 128-part splitting and inpaint tools"),
      webLightweight: a(4, "클라우드 웹/CLI 기반 실행(실제 생성에는 크레딧·대기 시간 소요)", "Cloud web/CLI interface; generation requires credits and queue time"),
      teamWorldRights: a(2, "유료 플랜 상업 이용 허용(작품별 Rights BOM 통합은 스튜디오 측 책임)", "Paid commercial terms; project-level Rights BOM belongs to studio"),
    },
  }),
  withDomain({
    id: "meshy",
    name: "Meshy",
    koSubtitle: "메시 (AI 3D · 출력)",
    shortName: "Meshy",
    category: "ai-3d-factory",
    tier: "ai-factory",
    role: t(
      "`smart-topology` 파츠 분리 · De-lit 리텍스처 · T-Pose 리깅 · 3MF 굿즈 검증",
      "Smart-topology part split, De-lit retexture, T-pose rigging & 3MF print tools",
    ),
    platforms: t("웹 · API · MCP/CLI (ToonStudio는 내부 오프라인 공장 전용)", "Web · API · MCP/CLI (internal offline factory only in ToonStudio)"),
    pricingModel: t("무료 체험 + Pro/Studio 월·연 구독 · API 크레딧", "Free tier + Pro/Studio plans & API credits"),
    officialUrl: "https://www.meshy.ai",
    keyStrengths: t(
      "구운 그림자를 제거하는 De-lit PBR 리텍스처, `smart-topology` 파츠 분리, T-Pose 자동 리깅, 7종 굿즈 프리셋과 0원 출력 진단·3MF 내보내기가 강점입니다.",
      "Excels at De-lit PBR retexturing, smart-topology part separation, T-pose auto-rigging, 7 merch presets and free 3MF printability checks.",
    ),
    honestTradeoffs: t(
      "AI 에셋 생성·리텍스처 팩토리이며, 실시간 웹툰 배경 연출·LT 벡터 선화·2D 캔버스 편집은 다루지 않습니다.",
      "Asset generation and retexturing factory; does not handle real-time webtoon background staging, vector LT or 2D canvas drawing.",
    ),
    bestPairedWith: t(
      "오프라인 3D 에셋 공장에서 De-lit 텍스처 정리·T-Pose 리깅·3MF 굿즈 검수 후 Blender/glbforge 게이트 통과",
      "Offline asset factory De-lit retexturing, T-pose rigging and 3MF checks before Blender/glbforge gates",
    ),
    axes: {
      bgSkp: a(2, "개별 가구·소품 생성에 적합, 대형 `.skp` 건축 씬 도구는 아님", "Great for furniture/props; not a large `.skp` architectural editor"),
      characterVrm: a(3, "T-Pose 자동 리깅·모션 지원(VRM 표정/SpringBone은 후처리 필요)", "T-pose auto-rigging & motion; VRM expressions need post-processing"),
      posingMotion: a(3, "자동 리깅 + 모션 라이브러리 적용(웹툰 컷 수동 IK 포저는 아님)", "Auto-rig + motion library; not an interactive comic IK poser"),
      ltLineart: a(0, "웹툰 LT 선화·톤 변환 기능 없음", "No webtoon LT lineart or tone conversion"),
      hairBodySculpt: a(3, "De-lit 리텍스처·`smart-topology` 파츠 분리 강점", "Strong De-lit retexturing and smart-topology part segmentation"),
      cameraForeshortening: a(1, "모델 검수용 프리뷰 카메라 중심", "Model inspection viewport rather than comic camera staging"),
      lightingNpr: a(3, "De-lit으로 조명 오염 제거해 툰 셰이더 재적용에 유리한 알베도 확보", "De-lit albedo cleanup makes assets far cleaner for downstream toon shaders"),
      ai3dGen: a(5, "이미지/텍스트→3D, De-lit 리텍스처, 리깅, 3MF 굿즈 진단까지 완비", "Full AI 3D suite with De-lit retexture, rigging and 3MF print checks"),
      webLightweight: a(4, "브라우저·MCP/CLI 접근 편리(클라우드 생성 크레딧 필요)", "Accessible web & MCP/CLI workflow; cloud runs consume credits"),
      teamWorldRights: a(2, "유료 플랜 비공개·상업 권리(출고 Rights BOM 증빙은 별도 관리)", "Private commercial rights on paid tiers; studio manages Rights BOM"),
    },
  }),
  withDomain({
    id: "rodin-spline",
    name: "Hyper3D Rodin / Spline",
    koSubtitle: "로딘 AI 3D · 스플라인 웹 3D",
    shortName: "Rodin / Spline",
    category: "ai-3d-factory",
    tier: "ai-factory",
    role: t(
      "고정밀 구조물 AI 3D 생성(Rodin) 및 웹 기반 경량 인터랙티브 3D(Spline)",
      "High-detail structural AI 3D (Rodin) & lightweight interactive web 3D (Spline)",
    ),
    platforms: t("웹 브라우저 (클라우드)", "Web browser (cloud)"),
    pricingModel: t("무료 제한 + 크레딧·구독 플랜", "Limited free tiers + credit/subscription plans"),
    officialUrl: "https://spline.design",
    keyStrengths: t(
      "Rodin은 복잡한 무기·갑주·건축 장식 같은 하드서페이스 구조물 AI 3D 디테일이 높고, Spline은 브라우저 무설치 실시간 웹 3D 조작성과 머티리얼 피드백이 뛰어납니다.",
      "Rodin delivers sharp hard-surface AI 3D detail for armor/props, while Spline leads in smooth zero-install browser 3D viewport UX.",
    ),
    honestTradeoffs: t(
      "두 도구 모두 웹툰 전용 컷 연출·`.skp` 변환·VRM 전신 IK·LT 선화·스크린톤 파이프라인은 제공하지 않습니다.",
      "Neither offers dedicated webtoon panel workflows, `.skp` intake, VRM full-body IK or comic LT line/tone extraction.",
    ),
    bestPairedWith: t(
      "정교한 판타지 소품 생성(Rodin) 또는 웹 인터랙티브 3D 프로토타이핑(Spline) 참고",
      "Detailed fantasy prop generation (Rodin) or interactive web 3D UI prototyping (Spline)",
    ),
    axes: {
      bgSkp: a(2, "Spline 웹 씬 배치 가능, `.skp` 웹툰 배경 생태계 직결은 제한", "Web 3D staging in Spline; limited `.skp` webtoon ecosystem support"),
      characterVrm: a(2, "기본 리깅 임포트/AI 캐릭터 초안 수준(VRM 1.0 웹툰 포저 아님)", "Basic rig import or AI draft; not a VRM comic poser"),
      posingMotion: a(2, "Spline 상태 애니메이션 중심(인체 IK 웹툰 포징 아님)", "State/keyframe animations in Spline; not human IK posing"),
      ltLineart: a(0, "만화 LT 선화·스크린톤 추출 미지원", "No comic LT lineart or halftone extraction"),
      hairBodySculpt: a(3, "Rodin의 정밀 하드서페이스·조각 디테일 생성력 우수", "Strong hard-surface and sculpted prop fidelity in Rodin"),
      cameraForeshortening: a(3, "Spline 다중 카메라 상태 전환 우수(만화 강원근 프리셋은 수동)", "Multi-camera state transitions in Spline; manual comic lenses"),
      lightingNpr: a(3, "Spline 실시간 툰/매트캡/조명 셰이더 구성 가능", "Live toon/MatCap/lighting shader setup in Spline"),
      ai3dGen: a(4, "Rodin의 고정밀 구조물 AI 3D 및 Spline AI 보조 기능", "High-precision structural AI 3D in Rodin plus Spline AI helpers"),
      webLightweight: a(5, "두 서비스 모두 브라우저 기반으로 설치 부담이 없음", "Browser-native access with zero desktop installation"),
      teamWorldRights: a(3, "Spline 실시간 웹 공동 편집 지원(웹툰 원고 Rights BOM은 별도)", "Live web co-editing in Spline; no webtoon Rights BOM"),
    },
  }),
  withDomain({
    id: "blender-gp3",
    name: "Blender 5.x (Grease Pencil 3.0)",
    koSubtitle: "블렌더 5.x · 그리즈 펜슬 3.0",
    shortName: "Blender 5.x",
    category: "dcc-cad-reference",
    tier: "dcc-reference",
    role: t(
      "오픈소스 풀스택 3D DCC · 가변 선폭 Grease Pencil 3.0 · Geometry Nodes",
      "Open-source full 3D DCC with variable-width Grease Pencil 3.0 & Geometry Nodes",
    ),
    platforms: t("Windows · macOS · Linux (설치형)", "Windows · macOS · Linux (desktop)"),
    pricingModel: t("무료 오픈소스 (GPL)", "Free open-source (GPL)"),
    officialUrl: "https://www.blender.org",
    keyStrengths: t(
      "모델링·스컬핑·리깅·EEVEE/Cycles 렌더링·Geometry Nodes·가변 선폭 Grease Pencil 3.0 LineArt까지 3D 파이프라인의 사실상 무한한 상한선을 무료로 제공합니다.",
      "Unmatched free full-stack DCC depth across modeling, sculpting, rigging, EEVEE/Cycles, Geometry Nodes and Grease Pencil 3.0 LineArt.",
    ),
    honestTradeoffs: t(
      "전문 DCC 특유의 학습 곡선과 초기 세팅 부담이 매우 크며, 웹툰 컷 레이아웃·말풍선 식자·팀 원고 검수·브라우저 무설치 실행은 지원하지 않습니다.",
      "Steep DCC learning curve and heavy setup overhead; lacks webtoon panel layout, lettering, manuscript review and zero-install web access.",
    ),
    bestPairedWith: t(
      "오프라인 에셋 정리·리토폴로지·고난도 커스텀 3D 제작 후 GLB/VRM으로 스튜디오에 납품",
      "Offline asset cleanup, retopology and bespoke 3D authoring exported as GLB/VRM into webtoon tools",
    ),
    axes: {
      bgSkp: a(4, "대형 건축 씬 처리 최강(`.skp`는 서드파티 임포터 애드온 경유)", "Handles massive scenes natively (`.skp` via community add-on)"),
      characterVrm: a(4, "VRM 애드온으로 풀 리깅·표정·천 물리까지 완벽 제어", "Full rigging, expressions and cloth via VRM add-on"),
      posingMotion: a(5, "업계 표준 리깅·IK/FK·NLA 모션 편집 완전 지원(세팅 난이도 높음)", "Full studio-grade IK/FK and NLA animation (high setup skill)"),
      ltLineart: a(5, "Grease Pencil 3.0 LineArt + Freestyle로 가변 선폭 벡터 선화 최강", "Top variable-width vector lineart via Grease Pencil 3.0 & Freestyle"),
      hairBodySculpt: a(5, "멀티레즈·Dyntopo 스컬핑 + 커브 헤어 시스템 완전 지원", "Full multires/Dyntopo sculpting and procedural curve hair"),
      cameraForeshortening: a(4, "물리 카메라·어안·다중 카메라 완전 제어(웹툰 12구도 프리셋은 수동)", "Complete camera/fisheye rigs (webtoon presets are manual)"),
      lightingNpr: a(5, "EEVEE 실시간 툰 셰이더·Cycles 패스트레이싱·컴포지터 최상", "Top-tier EEVEE NPR toon shaders, Cycles and compositor"),
      ai3dGen: a(2, "네이티브 내장 없음(외부 MCP/애드온 브리지로 확장 가능)", "No native AI 3D; extensible through MCP and add-on bridges"),
      webLightweight: a(1, "데스크톱 설치·학습 곡선 부담 큼(모바일·웹 브라우저 불가)", "Heavy desktop install with steep learning curve; no browser/mobile"),
      teamWorldRights: a(2, "파일 기반 오픈소스 자유도(팀 원고 권리 BOM·클라우드 동기화는 별도)", "Open local files; team rights BOM and cloud sync require external tools"),
    },
  }),
  withDomain({
    id: "sketchup-acon3d",
    name: "SketchUp + ACON3D",
    koSubtitle: "스케치업 · 에이콘3D (참고군)",
    shortName: "SketchUp+ACON",
    category: "dcc-cad-reference",
    tier: "dcc-reference",
    role: t(
      "국내 웹툰 건축 배경 최다 마켓(`.skp`) + 정밀 치수 건축 모델링 참고군",
      "Reference architectural `.skp` modeler paired with the Korean webtoon set catalog",
    ),
    platforms: t("Windows · macOS · iPad · Web (제한판)", "Windows · macOS · iPad · limited Web"),
    pricingModel: t("SketchUp Pro 연간 구독 + ACON3D 에셋 개별 유료 구매", "SketchUp Pro annual plan + per-asset ACON3D purchases"),
    officialUrl: "https://www.sketchup.com",
    keyStrengths: t(
      "로판·현대·무협 등 국내 웹툰 장르에 맞춘 방대한 `.skp` 배경 마켓과 직관적인 Push/Pull 건축 치수 모델링이 오랜 업계 표준으로 자리잡았습니다.",
      "Deep Korean webtoon `.skp` background catalog (modern, fantasy, historical) paired with fast Push/Pull architectural modeling.",
    ),
    honestTradeoffs: t(
      "단독 출력 은선이 경직돼 있어 ABLER·Snaptoon 같은 별도 렌더러와 2D 툴 왕복이 필수이며, 캐릭터 포징·VRM·가변 선화·2D 원고 기능은 없습니다.",
      "Rigid native hidden-line output requires round-trips through separate renderers and 2D apps; no character posing, VRM or 2D canvas.",
    ),
    bestPairedWith: t(
      "배경 원본 제작·수정 전용으로 쓰고 실제 컷 출력은 ABLER·Snaptoon·ToonStudio로 연결",
      "Original `.skp` set authoring routed into ABLER, Snaptoon or ToonStudio for comic output",
    ),
    axes: {
      bgSkp: a(5, "`.skp` 원조 네이티브 포맷과 국내 최다 웹툰 배경 마켓 생태계", "Native `.skp` origin with the deepest Korean webtoon set catalog"),
      characterVrm: a(0, "3D 캐릭터 VRM·인체 리깅 미지원", "No VRM or articulated character support"),
      posingMotion: a(0, "인체 포징·모션 편집 미지원", "No human posing or motion tools"),
      ltLineart: a(2, "기본 스타일 은선 출력(선 굵기 경직, 별도 렌더러/후보정 필수)", "Flat hidden-line styles; needs separate renderer for comic finish"),
      hairBodySculpt: a(0, "유기적 캐릭터 조형·헤어 기능 없음", "No organic character or hair sculpting"),
      cameraForeshortening: a(3, "씬 탭·2점 투시 건축 카메라 지원(액션 강원근은 아님)", "Saved scene tabs and 2-point architectural perspective"),
      lightingNpr: a(2, "기본 태양 그림자 수준(분위기·야경·날씨는 외부 렌더러 필요)", "Basic sun shadows; mood/weather lighting needs external renderers"),
      ai3dGen: a(1, "Diffusion 이미지 오버레이 보조(메시 생성 AI 3D 아님)", "Image diffusion overlay helper; not raw AI 3D mesh generation"),
      webLightweight: a(2, "웹 제한판 존재하나 대형 `.skp` 실무는 유료 데스크톱 Pro 필수", "Limited web edition; heavy `.skp` production requires desktop Pro"),
      teamWorldRights: a(3, "ACON3D 상업 라이선스 체계 확립(원고 자동 Rights BOM 연동은 별도)", "Established ACON3D commercial terms; no automated manuscript BOM"),
    },
  }),
  withDomain({
    id: "shapr3d",
    name: "Shapr3D",
    koSubtitle: "셰이퍼3D (파라메트릭 CAD 참고군)",
    shortName: "Shapr3D",
    category: "dcc-cad-reference",
    tier: "dcc-reference",
    role: t(
      "아이패드·데스크톱 Parasolid 파라메트릭 CAD 정밀 소품·무기·건축 모델러",
      "Parasolid parametric direct CAD modeler for precision props, weapons & architecture",
    ),
    platforms: t("iPad · macOS · Windows (설치형)", "iPad · macOS · Windows (native app)"),
    pricingModel: t("무료(저해상도 제한) + Pro/Enterprise 연간 구독", "Free low-res tier + Pro/Enterprise annual subscription"),
    officialUrl: "https://www.shapr3d.com",
    keyStrengths: t(
      "Parasolid 커널 기반의 정밀 치수 스케치, 탄젠트 엣지 필렛/챔퍼, 애플 펜슬 직관 CAD 조작으로 검·총기·메카·가구 소품 제작 정밀도가 뛰어납니다.",
      "Precision Parasolid B-Rep sketching, tangent fillets/chamfers and effortless Apple Pencil CAD ideal for weapons, mechs and furniture.",
    ),
    honestTradeoffs: t(
      "공학·제품 설계용 강체 CAD라 유기적 인체 캐릭터·헤어·VRM 포징·웹툰 LT 선화·`.skp` 배경 연출과는 목적이 다릅니다.",
      "Hard-surface engineering CAD; unsuitable for organic characters, hair, VRM posing, comic LT extraction or `.skp` sets.",
    ),
    bestPairedWith: t(
      "판타지 무기·SF 메카·정밀 소품을 CAD로 만든 뒤 GLB/OBJ로 3D 스테이지에 투입",
      "Authoring precision weapons, sci-fi props or furniture exported as GLB/OBJ into a 3D stage",
    ),
    axes: {
      bgSkp: a(2, "정밀 소품·건축 부재 CAD 제작 우수(`.skp` 웹툰 배경 직결 아님)", "Great precision props/parts; not a `.skp` webtoon set tool"),
      characterVrm: a(0, "캐릭터·VRM 미지원", "No character or VRM support"),
      posingMotion: a(0, "인체 포징·모션 미지원", "No posing or motion"),
      ltLineart: a(2, "2D 공학 도면(DXF/DWG) 투상도 중심(만화 톤·강약선 아님)", "Engineering 2D DXF/DWG drawings; not comic variable lineart"),
      hairBodySculpt: a(1, "강체 하드서페이스 전용(유기적 체형·헤어 부적합)", "Hard-surface only; unsuitable for organic hair/body sculpting"),
      cameraForeshortening: a(2, "정투상·제품 시각화 뷰 중심", "Orthographic and product visualization views"),
      lightingNpr: a(2, "제품 PBR 시각화 렌더 중심(웹툰 NPR 셰이더 없음)", "PBR product visualization; no webtoon NPR shaders"),
      ai3dGen: a(0, "생성형 AI 3D 메시 생성 없음", "No generative AI 3D"),
      webLightweight: a(3, "iPad·데스크톱 네이티브 최적화 우수(웹 브라우저 무설치 불가)", "Superb native iPad/desktop performance; no zero-install web mode"),
      teamWorldRights: a(3, "엔터프라이즈 CAD 리뷰 링크 제공(웹툰 세계관/Rights BOM 아님)", "Enterprise CAD review sharing; not webtoon Rights BOM"),
    },
  }),
  withDomain({
    id: "toonstudio",
    name: "ToonStudio",
    koSubtitle: "툰스튜디오 (자체 포지션 · 선택 비교)",
    shortName: "ToonStudio",
    category: "webtoon-assist",
    tier: "self-reference",
    role: t(
      "브라우저 무설치 Shared 3D Stage · 6패스 LT · OpenSKP · VRM · Rights BOM",
      "Zero-install browser Shared 3D Stage, 6-pass LT, OpenSKP, VRM & Rights BOM",
    ),
    platforms: t("웹 브라우저 (WebGPU · WebGL2 · Wasm64 · OPFS)", "Web browser (WebGPU · WebGL2 · Wasm64 · OPFS)"),
    pricingModel: t("베타 전 기능 ₩0 (내부 AI 3D 공장은 오프라인 배치 전용)", "KRW 0 beta (internal AI 3D factory runs offline only)"),
    officialUrl: "https://www.toonstudio.cloud",
    keyStrengths: t(
      "설치 없이 브라우저 한 탭에서 `.skp`/`.glb`/`.vrm` 배치, HLR·6패스 일괄 LT, CAD GLB 직출력, 1클릭 2D 투시 자 동기화, `.vrma`·2인 스냅, 4단계 공유와 Rights BOM 검수를 연결합니다.",
      "Unifies `.skp`/`.glb`/`.vrm` staging, HLR & 6-pass batch LT, CAD GLB export, 1-click 2D perspective sync, `.vrma`/duo snaps, 4-tier sharing and Rights BOM in one tab.",
    ),
    honestTradeoffs: t(
      "대형 건축 `.skp`는 브라우저 힙 보호(256 MiB)가 있으며, 10만 폴리곤 쿼드 스컬핑·천 물리 시뮬레이션·STEP/IGES OpenCASCADE 교환·외부 `.vrma` 40종 확장팩·KTX2/Meshopt 일괄 전환·편집형 벡터 LT 고도화는 목표 단계입니다.",
      "Applies 256 MiB `.skp` memory guards, while 100k-poly sculpting, cloth simulation, STEP/IGES OpenCASCADE exchange, 40 `.vrma` packs, catalog KTX2/Meshopt rollout and editable vector LT remain Target upgrades.",
    ),
    bestPairedWith: t(
      "VRoid(VRM)·ACON3D(`.skp`)·Blender(GLB) 자산을 브라우저 한곳으로 모아 2D 컷·팀 검수까지 마감",
      "Bringing VRoid (VRM), ACON3D (`.skp`) and Blender (GLB) assets into one browser studio through 2D finishing",
    ),
    axes: {
      bgSkp: a(4, "현재: OpenSKP 로컬 `.skp`(256 MiB 가드)·`.glb` + Shared 3D Stage", "Current: Local OpenSKP `.skp` (256 MiB guard), `.glb` & Shared 3D Stage"),
      characterVrm: a(4, "현재: VRM 1.0/0.x 불러오기·표정·다인 배치·턴어라운드 시트", "Current: VRM 1.0/0.x import, expressions, multi-actor staging & turnaround"),
      posingMotion: a(4, "현재: 전신 IK·24종 손 스탬프·2인 구도/손 접촉 스냅·내장 `.vrma` 6종 리타게팅/미러 / 목표: 외부 `.vrma` 40종 확장팩·물리 천 시뮬레이션", "Current: Full-body IK, 24 hand stamps, 2-person duo/contact snaps & 6 built-in `.vrma` retarget/mirror clips / Target: 40+ `.vrma` pack & cloth drag"),
      ltLineart: a(4, "현재: 6패스 LT 엔진·씬 일괄 렌더(PSD/ZIP/콘택트 시트) + 로컬 HLR SVG / 목표: 가변 선폭·필압 편집 벡터 LT 고도화", "Current: 6-pass LT engine, batch shot render (PSD/ZIP/contact sheet) & local HLR SVG / Target: variable-width editable vector LT"),
      hairBodySculpt: a(3, "현재: GLB 직접 출력 파라메트릭 CAD·가닥 헤어 프리셋/흔들림·등신 체형 슬라이더 / 목표: 10만 폴리곤 쿼드 스컬핑·STEP 교환", "Current: GLB-exporting parametric CAD, strand hair presets & head-unit sliders / Target: 100k-poly quad sculpting & STEP/IGES exchange"),
      cameraForeshortening: a(4, "현재: 14종 웹툰 연출 카메라·2점 투시 시프트·1클릭 2D 투시 자 동기화 / 목표: 부위별 실시간 과장 왜곡·상시 양방향 투시 연동", "Current: 14 webtoon camera presets, 2-point lens shift & 1-click 2D ruler sync / Target: per-limb comic distortion & live bidirectional ruler sync"),
      lightingNpr: a(4, "현재: 3D 툰/하프톤 셰이더·웹툰 분위기 프리셋·6패스 씬 일괄 내보내기 / 목표: 2D 원고 색온도 실시간 동기화·볼류메트릭 포그", "Current: Toon/halftone shaders, webtoon mood presets & batch 6-pass export / Target: live 2D Kelvin sync & volumetric fog"),
      ai3dGen: a(2, "사용자 런타임 외부 호출 없음 — Tripo/Meshy MCP는 내부 오프라인 공장 전용", "No live end-user external API calls — Tripo/Meshy MCP are offline factory only"),
      webLightweight: a(5, "현재: 무설치 브라우저 실행 + OPFS 로컬 정본 / 목표: KTX2/Meshopt 일괄 전환", "Current: Zero-install browser + OPFS local / Target: full KTX2/Meshopt"),
      teamWorldRights: a(5, "현재: 4단계 조직 공유 + Fail-Closed Rights BOM 출고 검수 내장", "Current: 4-tier organization sharing + built-in Fail-Closed Rights BOM"),
    },
    currentVsTarget: {
      current: [
        t("로컬 HLR SVG 선화, 6패스 LT 씬 일괄 렌더(PSD/ZIP), 14종 웹툰 카메라·1클릭 2D 투시 자 동기화", "Local HLR SVG lineart, batch 6-pass LT export (PSD/ZIP), 14 webtoon camera presets & 1-click 2D ruler sync"),
        t("파라메트릭 CAD 수밀 GLB 직접 출력, 가닥 헤어 프리셋/흔들림, 전신 IK·2인 스냅·내장 `.vrma` 6종 리타게팅/미러", "Watertight parametric CAD GLB export, strand hair presets/sway, full-body IK, 2-person duo snaps & 6 built-in `.vrma` clips"),
        t("Shared 3D Stage 다인 배치, OpenSKP `.skp` 로컬 변환(256 MiB 가드), 4단계 조직 공유, Fail-Closed Rights BOM", "Shared 3D Stage, local OpenSKP `.skp` conversion (256 MiB guard), 4-tier org sharing & fail-closed Rights BOM"),
      ],
      target: [
        t("OpenCASCADE WASM STEP/IGES 입출력 및 10만 폴리곤 고밀도 쿼드 스컬핑·천 물리 시뮬레이션", "OpenCASCADE WASM STEP/IGES round-trip, 100k-poly quad sculpting and cloth simulation"),
        t("편집형 벡터 LT 필압·테이퍼링 고도화 및 외부 풀바디 `.vrma` 40종 확장 모션 팩", "Enhanced pressure-tapered editable vector LT and 40+ external full-body `.vrma` motion packs"),
        t("전체 카탈로그 KTX2/Meshopt 일괄 전환, 부위별 극단 강원근·2D 원고 색온도 상시 연동", "Catalog-wide KTX2/Meshopt rollout, per-limb foreshortening and live 2D Kelvin sync"),
      ],
      internalFactoryPrinciple: t(
        "Tripo Studio · Meshy MCP 및 CLI는 사용자 브라우저 런타임에서 외부 API를 실시간 호출하는 구조가 아니라, 내부 3D 에셋 공장·오프라인 배치 생성/변환·품질 고도화 파이프라인 전용입니다. OpenAPI 지갑 크레딧이 0원인 상태에서는 로컬 배치 계획·기존 GLB 변환·`glbforge`/Rights BOM 오프라인 검증을 우선 실행합니다.",
        "Tripo Studio and Meshy MCP/CLI are NOT invoked live by end-user runtime sessions. They operate exclusively inside our internal offline 3D asset factory and batch refinement pipeline, prioritizing local batch plans, GLB transforms and offline `glbforge`/Rights BOM validation whenever OpenAPI wallet credits are zero.",
      ),
      evidencePaths: [
        "apps/web/src/domains/creator/studio-shared-3d-stage-document.ts",
        "apps/web/src/domains/creator/bg3d/StudioBg3dProductionMultiPassExporterPanel.tsx",
        "apps/web/src/domains/creator/bg3d/StudioBg3dPerspectiveSyncControl.tsx",
        "apps/web/src/domains/creator/shapr3d-parametric-cad/parametric-cad-glb.ts",
        "apps/web/src/domains/creator/vrm/StudioVrmMotionClipSection.tsx",
        "apps/web/src/domains/creator/scene-3d/StudioMannequinDuoPartnerCard.tsx",
        "apps/web/src/domains/creator/bg3d/studio-bg3d-skp-converter.ts",
        "apps/web/src/domains/creator/bg3d/StudioBg3dAssetRightsInfo.tsx",
        "scripts/3d-factory/build-mcp-3d-catalog-pack.mjs",
      ],
    },
  }),
];
