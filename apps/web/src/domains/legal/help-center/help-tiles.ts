import type { SceneId } from "@/shared/components/scene/scene-media";

type Bilingual = readonly [ko: string, en: string];

export type HelpTileId = "start" | "draw" | "save" | "balloon" | "assets" | "team" | "account" | "error";

export interface HelpTile {
  readonly id: HelpTileId;
  readonly scene: SceneId;
  /** 그림 아래 이름표(2~6자). */
  readonly label: Bilingual;
  /** 답의 첫 줄: 무엇을 하면 풀리는지. */
  readonly fix: Bilingual;
  /** 그 자리로 바로 가는 단추. */
  readonly go: { readonly href: string; readonly label: Bilingual };
  /** 더 읽을 곳(매뉴얼 문서·안내 화면). */
  readonly more?: { readonly href: string; readonly label: Bilingual };
  /** 이 그림에 딸린 자주 묻는 질문(HelpCenterPage의 QUESTIONS href). */
  readonly questionHref?: string;
}

/** 도움말 첫 화면의 그림 타일 여덟 장. 답은 실제로 있는 화면과 매뉴얼 문서로만 이어진다.
 *  머리 띠(story)와 겹치지 않고, 같은 원화를 쓰는 두 장은 서로 다른 자리를 잘라 쓴다. */
export const HELP_TILES: readonly HelpTile[] = [
  {
    id: "start",
    scene: "map",
    label: ["처음", "First steps"],
    fix: ["새로 만들기에서 만들 것을 고르면 바로 시작해요.", "Pick what to make in New and you are drawing."],
    go: { href: "/studio/new", label: ["새로 만들기", "New work"] },
    more: { href: "/studio/manual/getting-started", label: ["첫 작업 안내", "First-work guide"] },
    questionHref: "/studio/new",
  },
  {
    id: "draw",
    scene: "brush",
    label: ["그리기", "Drawing"],
    fix: ["도구 레일에서 브러시를 고르고 캔버스에 그어 보세요.", "Pick a brush on the tool rail and draw on the canvas."],
    go: { href: "/studio/brushes", label: ["브러시 열기", "Open brushes"] },
    more: { href: "/studio/manual/brushes", label: ["브러시 안내", "Brush guide"] },
  },
  {
    id: "save",
    scene: "layer",
    label: ["저장", "Saving"],
    fix: ["중요한 원고는 파일로 내보내 두세요. 로컬 저장은 이 기기·브라우저에만 남아요.", "Export important pages to a file. Local saves stay on this device and browser only."],
    go: { href: "/studio", label: ["내 작업 열기", "Open my work"] },
    more: { href: "/studio/manual/save-recovery", label: ["저장·복구 안내", "Save & recovery guide"] },
    questionHref: "/studio/manual",
  },
  {
    id: "balloon",
    scene: "balloon",
    label: ["말풍선", "Balloons"],
    fix: ["웹툰 구성에서 대사를 넣고 읽는 순서를 확인하세요.", "Add dialogue in Webtoon layout and check the reading order."],
    go: { href: "/studio/comic", label: ["웹툰 구성 열기", "Open layout"] },
    more: { href: "/studio/manual/lettering", label: ["말풍선 안내", "Balloon guide"] },
  },
  {
    id: "assets",
    scene: "drawer",
    label: ["소재", "Assets"],
    fix: ["소재마다 라이선스·상업 이용·재배포 조건을 먼저 확인하세요.", "Check each asset's license, commercial use and redistribution terms first."],
    go: { href: "/market", label: ["소재 마켓", "Asset market"] },
    more: { href: "/studio/manual/assets", label: ["소재 안내", "Asset guide"] },
    questionHref: "/market",
  },
  {
    id: "team",
    scene: "crew",
    label: ["팀", "Team"],
    fix: ["함께할 사람은 팀 공간과 구인 광장에서 찾아요.", "Find people to work with in Team and Recruiting."],
    go: { href: "/team", label: ["팀 공간", "Team space"] },
    more: { href: "/team/recruiting", label: ["구인 광장", "Recruiting"] },
  },
  {
    id: "account",
    scene: "adjust",
    label: ["계정", "Account"],
    fix: ["로그인 없이도 둘러보기와 이 기기의 편집은 바로 돼요.", "Browsing and editing on this device work without signing in."],
    go: { href: "/settings", label: ["설정 열기", "Open settings"] },
    more: { href: "/status", label: ["서비스 상태", "Service status"] },
    questionHref: "/status",
  },
  {
    id: "error",
    scene: "lost",
    label: ["오류", "Errors"],
    fix: ["작업부터 내보내 지키고, 서비스 상태를 확인한 뒤 제보해 주세요.", "Export your work first, check service status, then report it."],
    go: { href: "/status", label: ["상태 보기", "Check status"] },
    more: { href: "/studio/manual/troubleshooting", label: ["문제 해결 안내", "Troubleshooting guide"] },
  },
];

export function findHelpTile(id: string | null): HelpTile | undefined {
  return HELP_TILES.find((tile) => tile.id === id);
}
