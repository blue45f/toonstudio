import { BriefcaseBusiness, LayoutDashboard, UsersRound } from "lucide-react";
import { useLocation } from "react-router-dom";

import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  TEAM_AREA_DESTINATIONS,
  teamAreaSectionForPath,
  type TeamAreaSection,
} from "./team-area-navigation-model";

const ICONS: Readonly<Record<TeamAreaSection, typeof LayoutDashboard>> = {
  overview: LayoutDashboard,
  people: UsersRound,
  recruiting: BriefcaseBusiness,
};

/** 협업 화면 셋(홈·사람·인재)을 오가는 이름표 하나. 한·영 이름은 짧게 둔다. */
export function TeamAreaNavigation({ className }: { readonly className?: string }) {
  const bt = useBilingual("TeamAreaNavigation");
  const { pathname } = useLocation();
  const active = teamAreaSectionForPath(pathname);

  return (
    <SceneSwitch
      label={bt("협업 영역", "Team area")}
      className={className}
      items={TEAM_AREA_DESTINATIONS.map((item) => ({
        id: item.id,
        label: bt(...item.label),
        icon: ICONS[item.id],
        to: item.href,
        active: active === item.id,
      }))}
    />
  );
}
