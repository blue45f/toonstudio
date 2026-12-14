import { ArrowRight, HardDrive, Layers, UserCheck } from "lucide-react";

import Link from "@/shared/navigation/router-link";

export type MySpaceShortcutGroup = "reader" | "creator" | "account";

export interface MySpaceShortcutItem {
  readonly title: string;
  readonly description: string;
  readonly href: string;
  readonly group: MySpaceShortcutGroup;
}

const GROUP_ORDER: readonly MySpaceShortcutGroup[] = ["reader", "creator", "account"];

const GROUP_SPECTRUM: Readonly<Record<MySpaceShortcutGroup, "3d" | "draw" | "character">> = {
  reader: "3d",
  creator: "draw",
  account: "character",
};

const DESTINATION_EMBLEMS: Readonly<Record<string, string>> = {
  "/studio": "/brand/toonstudio-premium-icons/projects.webp",
  "/me?tab=posts": "/brand/toonstudio-premium-icons/create.webp",
  "/library": "/brand/toonstudio-premium-icons/story.webp",
  "/market/library": "/brand/toonstudio-premium-icons/materials.webp",
  "/me?tab=activity": "/brand/luminous-atelier-20261114/icon-nav-discover-cuts.webp",
  "/me?tab=profile": "/brand/toonstudio-premium-icons/character.webp",
  "/messages": "/brand/toonstudio-premium-icons/community.webp",
  "/settings": "/brand/toonstudio-premium-icons/settings.webp",
  "/settings/ai": "/brand/toonstudio-premium-icons/ai-director.webp",
  "/account/points": "/brand/luminous-atelier-20261114/icon-nav-asset-market.webp",
  "/creator/revenue": "/brand/toonstudio-premium-icons/assets.webp",
  "/memberships": "/brand/toonstudio-premium-icons/team.webp",
  "/newsletter": "/brand/luminous-atelier-20261114/icon-nav-learn-collab.webp",
  "/showcase/promo": "/brand/toonstudio-premium-icons/canvas.webp",
};

const SHORT_TAGS: Readonly<Record<"ko" | "en", Readonly<Record<string, string>>>> = {
  ko: {
    "/studio": "초안 · 버전 · 복구",
    "/me?tab=posts": "연재 · 공개작 관리",
    "/library": "읽는 중 · 평가 · 컬렉션",
    "/market/library": "설치 · 관심 소재",
    "/me?tab=activity": "리뷰 · 감상 요약",
    "/me?tab=profile": "이름 · 소개 · 명함",
    "/messages": "피드백 · 협업 문의",
    "/settings": "언어 · 필터 · 백업",
    "/settings/ai": "내 AI 키 직접 연결",
    "/account/points": "지갑 · 리워드 내역",
    "/creator/revenue": "후원 · 멤버십 수익",
    "/memberships": "구독 · 후원 혜택",
    "/newsletter": "소식지 구독 · 발송",
    "/showcase/promo": "티저 · 트레일러 제작",
  },
  en: {
    "/studio": "Drafts · Versions · Recovery",
    "/me?tab=posts": "Published · Series",
    "/library": "Reading · Ratings · Lists",
    "/market/library": "Installed · Saved Assets",
    "/me?tab=activity": "Reviews · History",
    "/me?tab=profile": "Name · Bio · Public Card",
    "/messages": "Feedback · Inquiries",
    "/settings": "Language · Backup",
    "/settings/ai": "Bring Your Own AI Keys",
    "/account/points": "Wallet · Rewards",
    "/creator/revenue": "Tips · Tiers · Earnings",
    "/memberships": "Active Perks · Support",
    "/newsletter": "Subscriptions · Updates",
    "/showcase/promo": "Teasers · Trailers",
  },
};

const STARTER_CARDS = [
  { id: "create", domain: "draw" as const, image: "/assets/site-experience/site-art-v1/cards/nb-create-canvas-640.webp", koTag: "새 원고", enTag: "New Work", koTitle: "캔버스 바로 시작", enTitle: "Start on Canvas" },
  { id: "vault", domain: "3d" as const, image: "/assets/site-experience/site-art-v1/cards/nb-manage-vault-640.webp", koTag: "파일 불러오기", enTag: "Import Files", koTitle: "기존 원고 이어가기", enTitle: "Bring Existing Files" },
  { id: "sample", domain: "character" as const, image: "/assets/site-experience/site-art-v1/cards/nb-workflow-bridge-640.webp", koTag: "10분 체험", enTag: "10-Min Tour", koTitle: "샘플 공정 미리보기", enTitle: "Explore Sample Flow" },
] as const;

export function MySpaceVisualStarterStrip({ locale }: { readonly locale: "ko" | "en" }) {
  return (
    <div data-testid="my-space-visual-starter-strip" className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      {STARTER_CARDS.map((card) => (
        <figure key={card.id} data-spectrum-domain={card.domain} className="atelier-chromatic-card overflow-hidden">
          <div className="aspect-[16/9] w-full overflow-hidden bg-raised">
            <img src={card.image} alt="" aria-hidden="true" width={640} height={360} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          </div>
          <figcaption className="flex items-center justify-between gap-2 px-3 py-2 [word-break:keep-all]">
            <span className="text-xs font-bold text-fg">{locale === "ko" ? card.koTitle : card.enTitle}</span>
            <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold" style={{ backgroundColor: "var(--spectrum-domain-pigment-soft)", color: "var(--spectrum-domain-pigment)" }}>
              {locale === "ko" ? card.koTag : card.enTag}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

export function MySpaceVisualShortcutGrid({
  items,
  groupLabels,
  locale,
}: {
  readonly items: readonly MySpaceShortcutItem[];
  readonly groupLabels: Readonly<Record<MySpaceShortcutGroup, string>>;
  readonly locale: "ko" | "en";
}) {
  const shortTags = SHORT_TAGS[locale];

  return (
    <div
      data-testid="my-space-destination-results"
      data-my-space-emblem-grid="true"
      className="mt-4 grid gap-5 md:grid-cols-2 xl:grid-cols-3"
    >
      {GROUP_ORDER.map((group) => {
        const rows = items.filter((item) => item.group === group);
        if (rows.length === 0) return null;
        return (
          <div key={group} className="min-w-0" data-my-space-group={group} data-spectrum-domain={GROUP_SPECTRUM[group]}>
            <div className="mb-2.5 flex items-center gap-2 px-1">
              <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: "var(--spectrum-domain-pigment)" }} />
              <h3 className="text-xs font-bold text-fg [word-break:keep-all]">{groupLabels[group]}</h3>
              <span className="ml-auto rounded-full px-2 py-0.5 font-mono text-xs font-semibold tabular-nums" style={{ backgroundColor: "var(--spectrum-domain-pigment-soft)", color: "var(--spectrum-domain-pigment)" }}>
                {rows.length}
              </span>
            </div>
            <ul className="grid grid-cols-1 gap-2">
              {rows.map((item) => {
                const emblemSrc = DESTINATION_EMBLEMS[item.href] ?? "/brand/toonstudio-premium-icons/space.webp";
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      title={item.description}
                      className="atelier-chromatic-card group flex min-h-14 items-center gap-3 px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    >
                      <span className="atelier-emblem-stage size-10 shrink-0 rounded-xl p-1" aria-hidden="true">
                        <img src={emblemSrc} alt="" width={32} height={32} loading="lazy" decoding="async" className="size-8 object-contain" />
                      </span>
                      <span className="min-w-0 flex-1 [word-break:keep-all]">
                        <strong className="block text-sm font-bold leading-snug text-fg">{item.title}</strong>
                        <span className="mt-0.5 block truncate text-xs text-fg-2">{shortTags[item.href] ?? item.description}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function MySpaceDataLocationFlow({
  steps,
  locale,
}: {
  readonly steps: readonly string[];
  readonly locale: "ko" | "en";
}) {
  const nodes = [
    { id: "browser", domain: "3d" as const, icon: HardDrive, koTitle: "브라우저 보관", enTitle: "Browser Storage", koChip: "서재 · 기록", enChip: "Library · History", body: steps[1] ?? "" },
    { id: "account", domain: "character" as const, icon: UserCheck, koTitle: "계정 동기화", enTitle: "Account Sync", koChip: "소재 · 프로필", enChip: "Assets · Profile", body: steps[2] ?? "" },
    { id: "studio", domain: "draw" as const, icon: Layers, koTitle: "스튜디오 작품", enTitle: "Studio Works", koChip: "원고 · 복구", enChip: "Works · Recovery", body: steps[0] ?? "" },
  ] as const;

  return (
    <ol data-testid="my-space-data-location-flow" className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      {nodes.map((node, index) => {
        const Icon = node.icon;
        return (
          <li key={node.id} data-spectrum-domain={node.domain} className="atelier-chromatic-card flex min-w-0 flex-col gap-2 p-3.5">
            <div className="flex items-center gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ backgroundColor: "var(--spectrum-domain-pigment-soft)", color: "var(--spectrum-domain-pigment)" }}>
                <Icon size={16} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 [word-break:keep-all]">
                <strong className="block text-xs font-bold text-fg">{locale === "ko" ? node.koTitle : node.enTitle}</strong>
                <span className="block text-xs text-fg-3">{locale === "ko" ? node.koChip : node.enChip}</span>
              </span>
              {index < nodes.length - 1 ? <ArrowRight size={14} aria-hidden="true" className="hidden shrink-0 text-fg-3 sm:block" /> : null}
            </div>
            <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">{node.body}</p>
          </li>
        );
      })}
    </ol>
  );
}
