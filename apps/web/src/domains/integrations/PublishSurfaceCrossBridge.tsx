import { BookOpenCheck, HeartHandshake, Send, ShieldCheck } from "lucide-react";

import Link from "@/shared/navigation/router-link";

const LINKS = [
  { href: "/studio/publish", icon: Send, ko: "회차 게시 설정", en: "Episode publishing settings" },
  { href: "/about/technology/architecture", icon: BookOpenCheck, ko: "기술·데이터 아틀라스", en: "Engineering & Data Atlas" },
  { href: "/creator-support", icon: HeartHandshake, ko: "창작자 후원·지원", en: "Creator Support" },
  { href: "/accessibility", icon: ShieldCheck, ko: "신뢰·접근성 약속", en: "Trust & Accessibility" },
] as const;

/** 게시 정보 파일과 이어지는 화면들. */
export function PublishSurfaceCrossBridge({ ko }: { readonly ko: boolean }) {
  return (
    <nav
      aria-label={ko ? "출고·기술 아틀라스·신뢰 허브 바로가기" : "Studio export, engineering atlas, and trust hub links"}
      data-testid="publish-surface-cross-bridge"
      className="flex flex-wrap gap-2"
    >
      {LINKS.map(({ href, icon: Icon, ko: korean, en }) => (
        <Link key={href} href={href} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3.5 text-sm font-semibold text-fg-2 hover:border-accent hover:text-fg">
          <Icon size={16} aria-hidden="true" />
          {ko ? korean : en}
        </Link>
      ))}
    </nav>
  );
}
