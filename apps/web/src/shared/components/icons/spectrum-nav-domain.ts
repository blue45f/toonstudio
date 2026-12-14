export type SpectrumNavDomain = "draw" | "3d" | "character" | "market" | "collab";

const DOMAIN_IDS: readonly [SpectrumNavDomain, string][] = [
  ["draw", "home workspace-home make studio comic easy-comic storyworld motion-webtoon studio-assets shortcut-canvas shortcut-assets create studio-hub promo-cuts-hub start-create core"],
  ["market", "market research insights grow market-hub header-market-browse header-market-fit"],
  ["character", "explore discover ranking calendar recommend library shaper poser now fortune play shortcut-character discover-hub personal-library-hub discover-inspire header-explore-genres header-explore-cuts rest labs"],
  ["collab", "community collaborate production publish publish-file growth-lab reviews gallery opportunities workspace-team workspace-hub me notifications settings all-menu shortcut-production shortcut-team connect community-hub connect-manage header-team-people ecosystem personal"],
  ["3d", "learn help technology bg3d virtual-studio stage3d shortcut-bg3d shortcut-virtual-studio learn-prepare header-learn-manual header-learn-classroom header-learn-guide header-learn-integrations header-learn-devices"],
];

const NAV_DOMAIN = new Map<string, SpectrumNavDomain>(
  DOMAIN_IDS.flatMap(([d, list]) => list.split(" ").map((id) => [id, d] as const)),
);

export function resolveSpectrumNavDomain(id: string, href?: string): SpectrumNavDomain {
  const direct = NAV_DOMAIN.get(id);
  if (direct) return direct;
  const p = href?.split("?")[0] ?? "";
  if (/^\/(?:market|research|insights|asset-points)/u.test(p)) return "market";
  if (/^\/(?:learn|help|guide|about\/technology|tech|compare|integrations|devices|watch|studio\/(?:bg3d|space|manual|3d|lift3d))/u.test(p)) return "3d";
  if (/^\/(?:discover|explore|ranking|calendar|recommend|title|authors?|search|library|cuts(?!\/studio)|studio\/(?:assets\/characters|character|poser)|now|play|fortune)/u.test(p)) return "character";
  if (/^\/(?:community|collaborate|production|publish|studio\/(?:publish|growth)|team|reviews|showcase|opportunities|my|me|notifications|settings|hub|sitemap)/u.test(p)) return "collab";
  if (/^\/(?:$|home|create|studio|cuts\/studio)/u.test(p)) return "draw";
  return "draw";
}
