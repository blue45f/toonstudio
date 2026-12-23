import {
  Archive, BadgeCheck, BookOpen, Box, Cable, Coins, Cpu, Database, FileCheck2, Files, Gamepad2, Globe, HardDrive, House,
  KeyRound, Landmark, Laptop, MessageCircle, Mic, MoonStar, OctagonX, Phone, Save, Scissors, Server, ShieldCheck, Sparkles, Split, Waypoints, Zap,
  CreditCard, Gift,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import type { InfraDiagramTabId } from "./studio-infra-architecture-diagrams";

interface MapText { readonly ko: string; readonly en: string }

/** 그림 구성도의 한 칸. 자리는 네 칸짜리 모눈의 열·행이고, 자세한 규칙은 도면 자료(`InfraSvgNode`)가 갖고 있다. */
export interface InfraMapNode {
  readonly id: string;
  readonly name: MapText;
  readonly line: MapText;
  readonly icon: LucideIcon;
  readonly col: number;
  readonly row: number;
}

export interface InfraMapView {
  readonly id: InfraDiagramTabId;
  readonly name: MapText;
  readonly icon: LucideIcon;
  readonly rows: number;
  /** 처음에 골라 둘 칸. */
  readonly start: string;
  readonly nodes: readonly InfraMapNode[];
  /** 곧게 이으면 다른 칸을 지나는 연결만, 꺾는 자리를 적는다. */
  readonly corners?: Readonly<Record<string, InfraMapPoint>>;
}

export interface InfraMapPoint { readonly col: number; readonly row: number }

export const INFRA_MAP_COLUMNS = 4;

const node = (
  id: string, col: number, row: number, icon: LucideIcon, ko: string, en: string, lineKo: string, lineEn: string,
): InfraMapNode => ({ id, col, row, icon, name: { ko, en }, line: { ko: lineKo, en: lineEn } });

export const INFRA_MAP_VIEWS: readonly InfraMapView[] = [
  {
    id: "edge-seoul-topology",
    name: { ko: "전체 흐름", en: "Overview" },
    icon: Globe,
    rows: 3,
    start: "browser-opfs",
    nodes: [
      node("browser-opfs", 0, 1, Laptop, "내 기기", "Device", "그린 것은 여기에 먼저 저장돼요", "Your drawing is saved here first"),
      node("cf-static-edge", 1, 1, Globe, "가까운 곳", "Edge", "화면을 가까운 서버에서 바로 보내요", "Pages come from a nearby server"),
      node("cf-six-lane-gateway", 2, 1, Split, "갈림길", "Gateway", "요청을 알맞은 곳으로 나눠 보내요", "Sends each request the right way"),
      node("seoul-onpod-core", 3, 1, Server, "서울 서버", "Seoul", "계정과 작품의 원본을 지켜요", "Keeps accounts and works safe"),
      node("multi-storage-ring", 1, 0, HardDrive, "파일 창고", "Files", "그림과 3D 파일을 나눠 보관해요", "Stores images and 3D files"),
      node("sharded-free-db-ring", 2, 0, Database, "읽기 창고", "Reads", "보기만 하는 요청을 대신 받아요", "Answers read-only requests"),
      node("onpod-h100-burst", 3, 0, Cpu, "큰 GPU", "Big GPU", "승인한 큰 작업에만 켜요", "Runs only for approved heavy jobs"),
      node("browser-ryw", 0, 2, Save, "방금 저장", "Just saved", "저장 직후 10초는 원본을 보여 줘요", "Shows the original for 10 seconds"),
    ],
    corners: { e2: { col: 0, row: 0 }, e6: { col: 3, row: 2 } },
  },
  {
    id: "six-lane-api-matrix",
    name: { ko: "요청 길", en: "Requests" },
    icon: Split,
    rows: 3,
    start: "lane-public-read",
    nodes: [
      node("lane-large-asset", 0, 0, Box, "큰 파일", "Files", "그림과 3D는 창고에서 바로 보내요", "Large files skip the main server"),
      node("lane-core", 1, 0, Landmark, "계정·작품", "Core", "로그인과 저장은 한 곳에서만 해요", "Sign-in and saving stay in one place"),
      node("lane-public-read", 0, 1, BookOpen, "둘러보기", "Browse", "작품 목록은 미리 만들어 둬요", "Listings are prepared ahead"),
      node("ring-hardcap-compute", 1, 1, Gift, "무료 서버", "Free", "한도에 닿으면 저절로 멈춰요", "Stops by itself at the limit"),
      node("ring-card-guarded-compute", 2, 1, CreditCard, "보조 서버", "Backup", "무료 한도의 85%에서 멈춰요", "Stops at 85% of the free limit"),
      node("lane-playground", 3, 1, Gamepad2, "체험", "Try-outs", "체험 계산은 따로 돌려요", "Try-outs run separately"),
      node("lane-realtime", 0, 2, Phone, "협업", "Live", "함께 그릴 때 기기끼리 바로 이어요", "Devices connect to each other"),
      node("lane-social", 1, 2, MessageCircle, "커뮤니티", "Social", "댓글과 리뷰를 나눠 처리해요", "Comments and reviews are spread out"),
    ],
    corners: { m3: { col: 2, row: 2 } },
  },
  {
    id: "byok-ai-waterfall",
    name: { ko: "AI 순서", en: "AI order" },
    icon: Sparkles,
    rows: 2,
    start: "ai-p0-byok",
    nodes: [
      node("ai-p0-byok", 0, 0, KeyRound, "내 AI 키", "My key", "내 키가 있으면 가장 먼저 써요", "Your own key goes first"),
      node("ai-l0-webgpu", 1, 0, House, "내 컴퓨터", "My PC", "내 기기와 집 PC로 처리해요", "Runs on your device or home PC"),
      node("ai-l1a-private", 2, 0, Gift, "무료 AI", "Free AI", "원고를 학습하지 않는 AI만 써요", "Only AI that never trains on drafts"),
      node("ai-l1c-l2-h100", 3, 0, Coins, "크레딧", "Credits", "큰 작업만 월 크레딧으로 해요", "Heavy jobs use monthly credits"),
      node("ai-privacy-gate", 1, 1, ShieldCheck, "원고 보호", "Privacy", "미공개 원고는 여기서 막아요", "Unpublished drafts stop here"),
      node("ai-l1b-public", 2, 1, BookOpen, "공개 글", "Public", "이미 공개된 내용만 보내요", "Only public text is sent"),
      node("ai-hard-stop-95", 3, 1, OctagonX, "멈춤", "Stop", "예산의 95%에서 멈춰요", "Stops at 95% of the budget"),
    ],
  },
  {
    id: "turn-c2pa-fastcdc",
    name: { ko: "통화·증명", en: "Calls & proof" },
    icon: Cable,
    rows: 2,
    start: "turn-stun-first",
    nodes: [
      node("turn-stun-first", 0, 0, Waypoints, "바로 연결", "Direct", "먼저 기기끼리 바로 이어요", "Devices connect directly first"),
      node("turn-auth-media-gate", 1, 0, Mic, "중계 확인", "Relay check", "안 되면 확인 뒤 소리를 중계해요", "If not, voice is relayed after a check"),
      node("turn-850-cutoff", 2, 0, OctagonX, "한도", "Limit", "850 GiB에서 중계를 멈춰요", "Relaying stops at 850 GiB"),
      node("turn-do-hibernation", 3, 0, MoonStar, "대기", "Standby", "쉬는 동안에는 요금이 없어요", "Idle time costs nothing"),
      node("fastcdc-chunker", 0, 1, Scissors, "바뀐 곳만", "Changes", "고친 조각만 골라 올려요", "Uploads only what changed"),
      node("c2pa-merkle-tsa", 1, 1, BadgeCheck, "창작 증명", "Proof", "내 기기에서 만든 사람을 새겨요", "Signs your work on your device"),
      node("edge-verify-json", 2, 1, FileCheck2, "확인서", "Verify", "누구나 증명을 확인할 수 있어요", "Anyone can check the proof"),
    ],
  },
];

/** 접기 제목에 쓰는 그림. */
export const INFRA_FOLD_ICONS = { blueprint: Waypoints, home: House, limits: Zap, providers: Files, burst: Cpu, boundaries: Archive } as const;

/** 연결선이 지나는 모눈 자리. 꺾는 곳은 많아야 하나다. */
export function infraMapRoute(view: InfraMapView, edge: { readonly id: string; readonly fromId: string; readonly toId: string }): readonly InfraMapPoint[] {
  const from = view.nodes.find((item) => item.id === edge.fromId);
  const to = view.nodes.find((item) => item.id === edge.toId);
  if (!from || !to) return [];
  const corner = view.corners?.[edge.id];
  return [from, ...(corner ? [corner] : []), to].map(({ col, row }) => ({ col, row }));
}
