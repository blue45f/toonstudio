import { Download, Music2, Settings2 } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { openPwaInstallShowcase } from "@/shared/pwa/pwa-install-showcase-schedule";

/**
 * 설정·음악·앱 설치는 본문 위를 가리지 않고 전체 메뉴의 같은 자리에서 찾는다.
 * 떠 있는 음악 알약과 설치 안내는 저절로 나타나지 않는다.
 */
export function SiteMenuUtilities({ onOpenMusic, onLeave, settingsActive = false }: {
  readonly onOpenMusic: () => void;
  /** 판을 닫고 다른 창을 열 때(앱 설치). */
  readonly onLeave?: () => void;
  readonly settingsActive?: boolean;
}) {
  const bt = useBilingual("site-menu-utilities");
  return <section className="site-menu-dock__set" aria-label={bt("화면과 음악", "Display and music")}>
    <Link href="/settings" className="site-menu-dock__item" aria-current={settingsActive ? "page" : undefined}>
      <Settings2 size={22} strokeWidth={1.8} aria-hidden="true" />
      <span>{bt("화면·언어", "Display")}</span>
    </Link>
    <button type="button" data-site-menu-ost="true" className="site-menu-dock__item" onClick={onOpenMusic}>
      <Music2 size={22} strokeWidth={1.8} aria-hidden="true" />
      <span>{bt("배경 음악", "Music")}</span>
    </button>
    <button type="button" data-site-menu-install="true" className="site-menu-dock__item" onClick={() => { onLeave?.(); openPwaInstallShowcase(); }}>
      <Download size={22} strokeWidth={1.8} aria-hidden="true" />
      <span>{bt("앱 설치", "Install")}</span>
    </button>
  </section>;
}
