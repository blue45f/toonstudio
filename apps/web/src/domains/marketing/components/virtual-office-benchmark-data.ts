/**
 * 가상 오피스·공간 협업 서비스 6종 상호 비교 벤치마크 데이터 (`/about/technology/virtual-office-benchmarks`).
 *
 * - 기본 프리셋은 실제 가상 오피스·공간 협업 4종(Gather vs ZEP vs SoWork vs FigJam / Miro)을 직접 대조한다.
 * - ToonStudio는 선택 가능한 자체 포지션 피어로 분리한다.
 */

import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";

export const VIRTUAL_OFFICE_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "virtual-office-benchmarks",
  path: "/about/technology/virtual-office-benchmarks",
  routeSlug: "virtual-office-benchmarks",
  testIdPrefix: "office-peer",
  eyebrow: {
    ko: "VIRTUAL OFFICE & SPATIAL PRESENCE · PEER-TO-PEER",
    en: "VIRTUAL OFFICE & SPATIAL PRESENCE · PEER-TO-PEER",
  },
  title: {
    ko: "가상 오피스·공간 협업 서비스 6종 상호 비교",
    en: "6 Virtual Office & Spatial Collaboration Services Peer-to-Peer Benchmark",
  },
  subtitle: {
    ko: "Gather, ZEP, SoWork, Discord / Huddle, FigJam / Miro를 공간 존재감·음성 저지연·화이트보드·스튜디오 작품 연동 8대 축으로 직접 대조합니다.",
    en: "Compare Gather, ZEP, SoWork, Discord / Huddle and FigJam / Miro side by side across 8 presence, audio, whiteboard and studio-link axes.",
  },
  honestyBannerTitle: {
    ko: "공개 스펙 편집 지수 · 상시 음성·공간 협업 도구 간 정직한 대조",
    en: "Public-Spec Rubric · Honest Spatial Office & Comms Comparison",
  },
  honestyBannerBody: {
    ko: "점수(0~5)는 웹툰 제작팀·원격 스튜디오의 일상 협업 관점 편집 지수입니다. Discord의 초저지연 음성 안정성, Gather의 공간 메타포, FigJam/Miro의 화이트보드 깊이를 있는 그대로 인정합니다.",
    en: "Scores (0–5) evaluate remote creative studio workflows from public capabilities, honestly crediting Discord's low-latency audio, Gather's spatial presence and FigJam/Miro's whiteboarding depth.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 동시 접속 인원 제한과 무료 티어 조건은 각 서비스 공식 요금표 기준입니다.",
    en: "Snapshot 2026-12-01 · Concurrent room caps and free-tier rules follow current official pricing.",
  },
  categories: [
    { id: "spatial-office", label: { ko: "2D/3D 가상 오피스", en: "Spatial Offices" } },
    { id: "voice-board", label: { ko: "음성·화이트보드", en: "Voice & Boards" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "spatial-presence",
      label: { ko: "공간 존재감·근접 오디오", en: "Spatial Presence & Proximity Audio" },
      shortLabel: { ko: "공간 존재감·근접", en: "Spatial Presence" },
      description: { ko: "자리 착석·접근 시 자연스러운 대화 시작과 팀 현존감", en: "Natural proximity conversations and shared desk awareness" },
    },
    {
      id: "korean-community-fit",
      label: { ko: "한국어·창작 커뮤니티 친화", en: "Korean & Creative Community Fit" },
      shortLabel: { ko: "한국어·커뮤니티", en: "Korean Fit" },
      description: { ko: "한국어 UI 완성도, 모각작(함께 그리기) 모임·행사 적합성", en: "Korean UI polish and suitability for co-drawing sessions" },
    },
    {
      id: "whiteboard-ideation",
      label: { ko: "화이트보드·공동 기획", en: "Whiteboarding & Ideation" },
      shortLabel: { ko: "화이트보드·기획", en: "Whiteboarding" },
      description: { ko: "포스트잇·플로우차트·레퍼런스 보드 공동 정리력", en: "Sticky notes, diagrams and collaborative reference boards" },
    },
    {
      id: "voice-screenshare",
      label: { ko: "음성·화면공유 저지연 안정성", en: "Low-Latency Voice & Screen Share" },
      shortLabel: { ko: "음성·화면공유", en: "Voice & Screen" },
      description: { ko: "장시간 작업 통화와 고해상도 캔버스 화면공유 안정성", en: "Reliable long-duration audio calls and crisp screen sharing" },
    },
    {
      id: "studio-canvas-link",
      label: { ko: "작업 캔버스·작품 직접 연결", en: "Direct Canvas & Episode Link" },
      shortLabel: { ko: "작업실·작품 연결", en: "Studio Link" },
      description: { ko: "가상 책상에서 회차 원고·검수 핀·에셋으로 즉시 이동", en: "Jumping straight from a virtual desk into live episodes and pins" },
    },
    {
      id: "space-custom-npc",
      label: { ko: "공간 꾸미기·오브젝트/NPC", en: "Room Customization & Objects" },
      shortLabel: { ko: "공간 꾸미기·NPC", en: "Customization" },
      description: { ko: "맵 배치, 인터랙티브 오브젝트, 갤러리 전시 연출 자유도", en: "Map editing, interactive props and gallery exhibition support" },
    },
    {
      id: "browser-lightweight",
      label: { ko: "브라우저 경량·모바일 접근", en: "Browser Weight & Mobile Access" },
      shortLabel: { ko: "경량 실행·모바일", en: "Lightweight Web" },
      description: { ko: "별도 설치 없는 웹 실행과 저사양·모바일 접속 편의", en: "Zero-install browser entry and mobile/low-spec accessibility" },
    },
    {
      id: "free-team-cost",
      label: { ko: "무료 티어·소규모 팀 비용", en: "Free Tier & Small-Team Cost" },
      shortLabel: { ko: "무료·소규모 비용", en: "Small-Team Cost" },
      description: { ko: "2~10인 웹툰 팀이나 독자 모각작 모임의 운영 비용 부담", en: "Affordability for 2–10 person teams or co-working rooms" },
    },
  ],
  services: [
    {
      id: "gather",
      name: "Gather",
      shortName: "Gather",
      categoryId: "spatial-office",
      roleBadge: { ko: "2D 가상 오피스 대표 표준", en: "2D Virtual Office Standard" },
      summary: {
        ko: "픽셀 아트 2D 오피스 공간에 근접 화상·음성, 회의실 프라이빗 존, 인터랙티브 오브젝트를 결합한 원격 오피스 표준입니다.",
        en: "Benchmark 2D pixel-art virtual office pairing proximity audio/video with private zones and map objects.",
      },
      strengths: {
        ko: "근접 오디오 UX와 팀 데스크·회의실 공간 메타포가 성숙하고 웹으로 바로 입장할 수 있습니다.",
        en: "Mature proximity audio UX, clear desk/meeting zones and quick browser entry.",
      },
      limits: {
        ko: "작화 캔버스·원고 버전과 연결되지 않으며, 유료 좌석 단가가 소규모 창작팀에 부담이 될 수 있습니다.",
        en: "Disconnected from drawing files and episodes; per-user pricing climbs for small studios.",
      },
      bestPairing: {
        ko: "전일 상주 원격 팀의 출근·회의 공간으로 쓰며 실제 작화는 별도 툴에서 진행",
        en: "Daily remote team presence paired with external production tools",
      },
      pricing: { ko: "소규모 무료 + 좌석당 월 구독", en: "Small free tier + per-user plan" },
      platform: { ko: "웹 · 데스크톱 앱", en: "Web · Desktop app" },
      officialUrl: "https://www.gather.town",
      scores: {
        "spatial-presence": 5, "korean-community-fit": 3, "whiteboard-ideation": 3, "voice-screenshare": 4,
        "studio-canvas-link": 1, "space-custom-npc": 4, "browser-lightweight": 4, "free-team-cost": 3,
      },
    },
    {
      id: "zep",
      name: "ZEP",
      shortName: "ZEP",
      categoryId: "spatial-office",
      roleBadge: { ko: "한국형 메타버스·대규모 모임", en: "Korean 2D Spatial Platform" },
      summary: {
        ko: "한국어 친화 UI와 미니게임·대규모 행사 수용력을 갖춘 2D 메타버스 공간 플랫폼입니다.",
        en: "Korean-first 2D spatial platform built for large events, classrooms and co-working rooms.",
      },
      strengths: {
        ko: "한국어 지원과 모바일 접근성, 대규모 팬미팅·모각작·교육 행사 수용력이 뛰어납니다.",
        en: "Strong Korean localization, mobile accessibility and large-crowd co-working capacity.",
      },
      limits: {
        ko: "웹툰 원고 검수·레이어 작업 연계는 없고 상업 스튜디오 전용 워크플로 통합은 외부 링크에 의존합니다.",
        en: "No native manuscript review or studio canvas linkage beyond external embeds.",
      },
      bestPairing: {
        ko: "독자 행사·웹툰 아카데미·대규모 모각작 이벤트 공간으로 활용",
        en: "Fan events, classrooms and large community co-drawing meetups",
      },
      pricing: { ko: "무료 + 공간·인원 구독", en: "Free + room capacity tiers" },
      platform: { ko: "웹 · 모바일 웹", en: "Web · Mobile web" },
      officialUrl: "https://zep.us",
      scores: {
        "spatial-presence": 4, "korean-community-fit": 5, "whiteboard-ideation": 2, "voice-screenshare": 3,
        "studio-canvas-link": 1, "space-custom-npc": 5, "browser-lightweight": 5, "free-team-cost": 4,
      },
    },
    {
      id: "sowork",
      name: "SoWork",
      shortName: "SoWork",
      categoryId: "spatial-office",
      roleBadge: { ko: "업무 중심 가상 오피스", en: "Team-Focused Virtual Office" },
      summary: {
        ko: "원격 업무 팀을 위해 깔끔한 사무실 레이아웃, 1클릭 호출, 회의 요약 기능을 묶은 가상 오피스입니다.",
        en: "Work-oriented virtual office featuring clean floorplans, quick desk drop-ins and meeting notes.",
      },
      strengths: {
        ko: "비즈니스 팀의 회의·상태 표시·빠른 자리 호출 흐름이 정돈돼 있고 시각 소음이 적습니다.",
        en: "Calm visual hierarchy tuned for daily standups, status cues and quick desk huddles.",
      },
      limits: {
        ko: "한국어·웹툰 창작 특화 오브젝트나 작품 갤러리·캔버스 연동 기능은 제공하지 않습니다.",
        en: "Limited Korean creative community features and no direct art canvas or gallery bindings.",
      },
      bestPairing: {
        ko: "일반 원격 소프트웨어·기획 조직의 상시 업무 공간",
        en: "General remote product and operations teams",
      },
      pricing: { ko: "무료 티어 + 좌석당 월 구독", en: "Free tier + per-seat monthly" },
      platform: { ko: "웹 · 데스크톱 앱", en: "Web · Desktop app" },
      officialUrl: "https://www.sowork.com",
      scores: {
        "spatial-presence": 4, "korean-community-fit": 2, "whiteboard-ideation": 2, "voice-screenshare": 4,
        "studio-canvas-link": 1, "space-custom-npc": 3, "browser-lightweight": 4, "free-team-cost": 3,
      },
    },
    {
      id: "discord-huddle",
      name: "Discord / Huddle",
      shortName: "Discord/Huddle",
      categoryId: "voice-board",
      roleBadge: { ko: "초저지연 음성·화면공유 표준", en: "Low-Latency Voice & Screen" },
      summary: {
        ko: "웹툰 작가·어시스턴트 팀이 작업 중 상시 음성 채널과 고화질 화면공유로 소통할 때 가장 널리 쓰는 도구입니다.",
        en: "Go-to always-on voice channels and crisp screen sharing used by remote webtoon crews.",
      },
      strengths: {
        ko: "음성 지연·잡음 억제·화면공유 화질 안정성이 업계 최고 수준이며 무료로 바로 시작할 수 있습니다.",
        en: "Best-in-class low-latency audio, noise suppression and screen sharing at zero baseline cost.",
      },
      limits: {
        ko: "2D/3D 공간 존재감이나 공유 화이트보드, 작품 좌표 핀 검수 기능은 별도 도구를 붙여야 합니다.",
        en: "No spatial room presence, built-in visual whiteboard or manuscript pin proofing.",
      },
      bestPairing: {
        ko: "작업 중 상시 음성 통화 + 화면공유 백본으로 거의 모든 드로잉 툴과 병행",
        en: "Always-on voice and screen-share backbone paired with any drawing software",
      },
      pricing: { ko: "무료 (Nitro/Pro 선택)", en: "Free (optional Nitro / Pro)" },
      platform: { ko: "데스크톱 · 웹 · 모바일", en: "Desktop · Web · Mobile" },
      officialUrl: "https://discord.com",
      scores: {
        "spatial-presence": 1, "korean-community-fit": 4, "whiteboard-ideation": 1, "voice-screenshare": 5,
        "studio-canvas-link": 1, "space-custom-npc": 1, "browser-lightweight": 5, "free-team-cost": 5,
      },
    },
    {
      id: "figjam-miro",
      name: "FigJam / Miro",
      shortName: "FigJam/Miro",
      categoryId: "voice-board",
      roleBadge: { ko: "무한 화이트보드·공동 기획 표준", en: "Infinite Whiteboard Standard" },
      summary: {
        ko: "세계관 관계도, 컷 콘티 브레인스토밍, 레퍼런스 보드 정리에 특화된 실시간 무한 화이트보드 도구입니다.",
        en: "Real-time infinite whiteboards excelling at lore maps, thumbnail brainstorming and reference walls.",
      },
      strengths: {
        ko: "관계도·포스트잇·투표·레퍼런스 이미지 배치와 다인 동시 커서 협업 완성도가 매우 높습니다.",
        en: "Top-tier diagramming, sticky-note ideation, voting and multi-cursor reference curation.",
      },
      limits: {
        ko: "가상 오피스 아바타 이동·근접 오디오·상시 자리 착석 개념은 약하며 작화 툴은 아닙니다.",
        en: "Not a spatial avatar office or proximity-audio space; separate from production canvases.",
      },
      bestPairing: {
        ko: "시즌 기획·인물 관계도 회의 후 제작 스튜디오로 안건 이관",
        en: "Season planning and relationship maps prior to episode production",
      },
      pricing: { ko: "무료 + 좌석당 월 구독", en: "Free + per-seat monthly" },
      platform: { ko: "웹 · 태블릿 · 데스크톱", en: "Web · Tablet · Desktop" },
      officialUrl: "https://www.figma.com/figjam/",
      scores: {
        "spatial-presence": 2, "korean-community-fit": 3, "whiteboard-ideation": 5, "voice-screenshare": 3,
        "studio-canvas-link": 2, "space-custom-npc": 2, "browser-lightweight": 4, "free-team-cost": 4,
      },
    },
    {
      id: "toonstudio",
      name: "ToonStudio (자체 포지션)",
      nameEn: "ToonStudio (Self-Position)",
      shortName: "ToonStudio",
      categoryId: "self",
      isSelfPosition: true,
      roleBadge: { ko: "작품 직결 가상 아틀리에·캠퍼스", en: "Canvas-Linked Virtual Atelier" },
      summary: {
        ko: "팀 책상 포드, 회의 오브젝트, 작품 갤러리와 Yjs 공간 동기화를 스튜디오 캔버스·검수실과 하나의 캠퍼스로 연결합니다.",
        en: "Links team desk pods, meeting objects, art galleries and Yjs room sync directly to active episodes and review rooms.",
      },
      strengths: {
        ko: "가상 책상에서 작업 중인 원고·검수 핀·3D 장면으로 바로 전환되며 한국 웹툰 팀 분업 구조에 맞습니다.",
        en: "Direct desk-to-episode jumps and Korean webtoon crew presets inside the same browser tab.",
      },
      limits: {
        ko: "수백 명 동시 접속 이벤트(ZEP)나 전용 게이밍 음성 코덱 수준(Discord)의 대규모 미디어 릴레이는 아직 목표 범위입니다.",
        en: "Mass-event concurrency (ZEP) and gaming-grade global voice relays (Discord) remain outside current scale.",
      },
      bestPairing: {
        ko: "소규모 웹툰 팀의 작업실·검수실·개인 아틀리에 통합 공간 (대규모 음성 시 Discord 병행 가능)",
        en: "Integrated crew desk and gallery hub (optionally paired with Discord for long voice calls)",
      },
      pricing: { ko: "웹 즉시 입장 · 팀 스튜디오 포함", en: "Instant web entry · included with studio" },
      platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
      officialUrl: "https://www.toonstudio.cloud",
      scores: {
        "spatial-presence": 4, "korean-community-fit": 5, "whiteboard-ideation": 3, "voice-screenshare": 3,
        "studio-canvas-link": 5, "space-custom-npc": 4, "browser-lightweight": 4, "free-team-cost": 5,
      },
    },
  ],
  presets: [
    {
      id: "office-core-four",
      label: { ko: "가상 오피스·보드 핵심 4종", en: "Virtual Office & Board 4" },
      description: { ko: "Gather · ZEP · SoWork · FigJam/Miro", en: "Gather · ZEP · SoWork · FigJam/Miro" },
      serviceIds: ["gather", "zep", "sowork", "figjam-miro"],
    },
    {
      id: "presence-vs-voice",
      label: { ko: "공간 오피스 vs 상시 음성", en: "Spatial Office vs Voice" },
      description: { ko: "Gather · ZEP · Discord/Huddle", en: "Gather · ZEP · Discord/Huddle" },
      serviceIds: ["gather", "zep", "discord-huddle"],
    },
    {
      id: "team-comms-vs-self",
      label: { ko: "팀 소통 도구 + 자체 비교", en: "Team Comms + Optional Self" },
      description: { ko: "SoWork · Discord/Huddle · ToonStudio", en: "SoWork · Discord/Huddle · ToonStudio" },
      serviceIds: ["sowork", "discord-huddle", "toonstudio"],
    },
    {
      id: "creative-space-vs-self",
      label: { ko: "창작 공간·기획 + 자체 비교", en: "Creative Space + Self" },
      description: { ko: "Gather · FigJam/Miro · ToonStudio", en: "Gather · FigJam/Miro · ToonStudio" },
      serviceIds: ["gather", "figjam-miro", "toonstudio"],
    },
  ],
  defaultPresetId: "office-core-four",
  selfPositionHeading: {
    ko: "가상 오피스 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Virtual Offices",
  },
  selfPositionIntro: {
    ko: "단독 메타버스 채팅방이 아니라 실제 웹툰 원고·검수·갤러리와 이어지는 작업실 공간으로 설계했습니다.",
    en: "Built not as a detached chat map, but as a spatial studio layer directly wired into manuscripts, reviews and galleries.",
  },
  selfPositionPoints: [
    {
      id: "office-current-yjs",
      maturity: "current",
      title: { ko: "Yjs 공간 상태 동기화 · 책상 포드 · 회의 오브젝트", en: "Yjs Spatial Sync, Desk Pods & Meeting Objects" },
      detail: {
        ko: "오피스 내비게이션, 팀 책상 포드, 회의 오브젝트, 앱 현존감 상태와 WebRTC 진단 도구가 구현돼 있습니다.",
        en: "Office navigation, team desk pods, meeting objects, app presence hooks and RTC diagnostics are live in code.",
      },
    },
    {
      id: "office-current-canvas",
      maturity: "current",
      title: { ko: "작업실·3D 아바타(VRMA 모션)·갤러리 직결", en: "Direct Links to Canvas, VRMA Emotes & Galleries" },
      detail: {
        ko: "가상 공간에서 곧바로 프로젝트 원고·검수·3D 배경·전시 갤러리로 이동하는 캠퍼스 바인딩을 유지합니다.",
        en: "Maintains direct campus navigation from virtual desks into active drafts, review pins and 3D galleries.",
      },
    },
    {
      id: "office-target-sfu",
      maturity: "target",
      title: { ko: "다중 참여자 근접 오디오·화면공유 SFU 확장", en: "Multi-Participant Proximity Audio & SFU Scaling" },
      detail: {
        ko: "소규모 P2P를 넘어 20인+ 합동 모각작과 고화질 캔버스 화면공유를 안정 지원하는 SFU 릴레이를 목표 과제로 둡니다.",
        en: "Scaling beyond small P2P rooms toward 20+ co-drawing sessions with dedicated SFU media relays.",
      },
    },
    {
      id: "office-target-mobile",
      maturity: "target",
      title: { ko: "모바일·태블릿 경량 2D/3D 자동 전환 최적화", en: "Mobile & Tablet Lightweight Presence Optimization" },
      detail: {
        ko: "저전력 모바일 브라우저에서도 배터리 소모를 낮춘 경량 공간 모드로 빠르게 합류할 수 있도록 최적화할 예정입니다.",
        en: "Adding battery-friendly lightweight room entry so mobile and tablet assistants can drop in quickly.",
      },
    },
  ],
  insightsHeading: {
    ko: "가상 오피스 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Virtual Office Peers",
  },
  insights: [
    {
      id: "insight-desk-pods",
      sourceService: "Gather · SoWork",
      title: { ko: "웹툰 팀 책상 포드와 오피스 내비게이션 구조화", en: "Structured Webtoon Desk Pods & Office Navigation" },
      takeaway: {
        ko: "어시스턴트·작가 자리 구역(데스크 포드)과 회의 오브젝트를 Yjs 문서로 동기화해 팀 상태를 한눈에 파악하게 했습니다.",
        en: "Modeled crew desk pods, office navigation and meeting objects over Yjs documents for calm shared awareness.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/virtual-space/studio-virtual-space-desk-pods.ts",
        "apps/web/src/domains/creator/virtual-space/studio-virtual-space-office-navigation.ts",
        "apps/web/src/domains/creator/virtual-space/crdt/studio-virtual-space-yjs-doc.ts",
      ],
    },
    {
      id: "insight-meeting-presence",
      sourceService: "Discord / Huddle · FigJam / Miro",
      title: { ko: "회의 오브젝트·현존감 훅과 RTC 사전 진단 결합", en: "Meeting Objects, Presence Hooks & Pre-Call RTC Diagnostics" },
      takeaway: {
        ko: "통화 중 끊김을 줄이기 위해 앱 현존감 상태와 WebRTC 연결 진단을 공간 오브젝트 인터랙션과 함께 통합했습니다.",
        en: "Paired interactive meeting objects with unified app presence and WebRTC diagnostics before sessions begin.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/virtual-space/studio-virtual-space-meeting-objects.ts",
        "apps/web/src/domains/creator/virtual-space/use-studio-virtual-space-app-presence.ts",
        "apps/web/src/domains/creator/virtual-space/studio-virtual-space-rtc-diagnostics.ts",
      ],
    },
  ],
};
