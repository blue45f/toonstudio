import { Download, Music2, Settings2 } from "lucide-react";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { openPwaInstallShowcase } from "@/shared/pwa/pwa-install-showcase-schedule";

import { SiteToolIcon } from "./icons/SiteToolIcon";

/**
 * 설정·음악은 본문 위를 가리지 않고 전체 메뉴의 같은 자리에서 찾는다. 앱 설치는 '내 공간' 안에 있다.
 * 떠 있는 음악 알약과 설치 안내는 저절로 나타나지 않는다.
 */
export function SiteMenuUtilities({ onOpenMusic, settingsActive = false, children }: {
  readonly onOpenMusic: () => void;
  readonly settingsActive?: boolean;
  /** 음악 다음에 오는 칸. */
  readonly children?: ReactNode;
}) {
  const bt = useBilingual("site-menu-utilities");
  return <section className="site-menu-dock__set" aria-label={bt("설정과 음악", "Settings and music")}>
    <Link href="/settings" className="site-menu-dock__item" aria-current={settingsActive ? "page" : undefined}>
      <SiteToolIcon id="settings" href="/settings" fallbackIcon={Settings2} size={24} bare />
      <span>{bt("설정", "Settings")}</span>
    </Link>
    <button type="button" data-site-menu-ost="true" className="site-menu-dock__item" onClick={onOpenMusic}>
      <SiteToolIcon id="site-menu-ost" fallbackIcon={Music2} size={24} bare />
      <span>{bt("배경 음악", "Music")}</span>
    </button>
    {children}
  </section>;
}

/** 한 번 쓰고 마는 일이라 첫 화면이 아니라 '내 공간'의 바로가기 끝에 둔다. 판을 닫고, 메뉴를 연 단추로 초점이 돌아간 다음 프레임에 설치 안내를 연다(닫으면 그 단추로 돌아온다). */
export function SiteMenuInstallShortcut({ onLeave }: { readonly onLeave: () => void }) {
  const bt = useBilingual("site-menu-utilities");
  return <button type="button" data-site-menu-install="true" className="site-menu-task__sublink w-full text-start" onClick={() => { onLeave(); requestAnimationFrame(() => requestAnimationFrame(openPwaInstallShowcase)); }}>
    <SiteToolIcon id="install" href="/install" fallbackIcon={Download} size={18} strokeWidth={1.7} badge scale="sm" />
    <span>{bt("앱 설치", "Install")}</span>
  </button>;
}
