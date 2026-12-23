/**
 * 서비스 비교 11종 그림판. 하는 일과 단계를 고르면 관계있는 칸만 또렷해진다.
 */

import { useState, type ReactElement } from "react";

import {
  BENCHMARK_PEER_DOMAIN_CATALOG,
  CREATOR_BENCHMARK_ROLES,
  PRODUCTION_LIFECYCLE_STAGES,
  type CreatorBenchmarkRoleId,
  type ProductionLifecycleStageId,
} from "./benchmark-hub-roles-data";
import { pickBenchmarkText, type BenchmarkLocale } from "./benchmark-types";

import { DOMAIN_BENCHMARK_NAV_ITEMS } from "@/domains/marketing/public/benchmark-navigation";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { cn } from "@/shared/lib/utils";

export interface BenchmarkHubRoleExplorerProps {
  readonly locale: BenchmarkLocale;
  readonly selectedRoleId: CreatorBenchmarkRoleId;
  readonly onSelectRole: (roleId: CreatorBenchmarkRoleId) => void;
}

/** 하는 일과 제작 단계는 그림이 이름보다 먼저 읽힌다. 모두 보기에는 그림을 주지 않는다. */
const ROLE_SCENES: Partial<Record<CreatorBenchmarkRoleId, SceneId>> = {
  solo: "attic", writer: "story", "line-color": "color", "bg3d-pose": "model", "pd-editor": "pact",
};
const STAGE_SCENES: Readonly<Record<ProductionLifecycleStageId, SceneId>> = {
  "story-script": "story", "draw-3d": "draw", "collab-plaza-sourcing": "crew", "qa-rights-bom": "seal",
  "lettering-l10n": "types", "delivery-serial-ops": "post", "ops-fandom-auto": "bars",
};

const COPY = {
  ko: { grid: "서비스 비교", role: "하는 일", stage: "제작 단계", allStages: "모든 단계" },
  en: { grid: "Service comparisons", role: "Your role", stage: "Stage", allStages: "All stages" },
} as const;

export function BenchmarkHubRoleExplorer({ locale, selectedRoleId, onSelectRole }: BenchmarkHubRoleExplorerProps): ReactElement {
  const copy = COPY[locale];
  const [stageId, setStageId] = useState<ProductionLifecycleStageId | "all">("all");
  const role = CREATOR_BENCHMARK_ROLES.find((item) => item.id === selectedRoleId);
  const stage = PRODUCTION_LIFECYCLE_STAGES.find((item) => item.id === stageId);
  const status = [
    role && role.id !== "all" ? pickBenchmarkText(role.summary, locale) : "",
    stage ? pickBenchmarkText(stage.scope, locale) : "",
  ].filter(Boolean).join(" ");

  return (
    <section aria-label={copy.grid} className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <MoreMenu
          label={copy.role}
          text={role && role.id !== "all" ? pickBenchmarkText(role.label, locale) : copy.role}
          items={CREATOR_BENCHMARK_ROLES.map((item) => ({
            id: item.id,
            label: pickBenchmarkText(item.label, locale),
            scene: ROLE_SCENES[item.id],
            active: item.id === selectedRoleId,
            onSelect: () => onSelectRole(item.id),
          }))}
        />
        <MoreMenu
          label={copy.stage}
          text={stage ? `${stage.stepNumber}/${PRODUCTION_LIFECYCLE_STAGES.length}` : copy.stage}
          items={[
            { id: "all", label: copy.allStages, active: stageId === "all", onSelect: () => setStageId("all") },
            ...PRODUCTION_LIFECYCLE_STAGES.map((item) => ({
              id: item.id,
              label: `${item.stepNumber}. ${pickBenchmarkText(item.label, locale)}`,
              scene: STAGE_SCENES[item.id],
              active: item.id === stageId,
              onSelect: () => setStageId(item.id),
            })),
          ]}
        />
      </div>
      <p role="status" aria-live="polite" data-testid="benchmark-role-status" className="max-w-3xl text-sm leading-6 text-fg-2 empty:hidden">{status}</p>

      <div data-testid="benchmark-peer-domains-grid">
        <PictureGrid min="10rem" label={copy.grid}>
          {BENCHMARK_PEER_DOMAIN_CATALOG.map((domain) => {
            const nav = DOMAIN_BENCHMARK_NAV_ITEMS.find((item) => item.id === domain.id);
            const roleMatch = selectedRoleId !== "all" && domain.roleIds.includes(selectedRoleId);
            const stageMatch = stageId !== "all" && domain.lifecycleStageIds.includes(stageId);
            const dimmed = (selectedRoleId !== "all" && !roleMatch) || (stageId !== "all" && !stageMatch);
            return (
              <div
                key={domain.id}
                data-testid={`benchmark-peer-domain-card-${domain.id}`}
                data-role-highlighted={roleMatch ? "true" : "false"}
                data-stage-highlighted={stageMatch ? "true" : "false"}
                className={cn("transition-opacity motion-reduce:transition-none", dimmed && "opacity-40")}
              >
                <PictureTile
                  label={nav ? nav.label[locale] : pickBenchmarkText(domain.label, locale)}
                  scene={nav?.scene ?? "podium"}
                  to={domain.path}
                  note={domain.serviceCount}
                  description={pickBenchmarkText(domain.summary, locale)}
                />
              </div>
            );
          })}
        </PictureGrid>
      </div>
    </section>
  );
}
