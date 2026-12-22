import { AlertTriangle } from "lucide-react";

import type { ProductionProjectAggregate, ProductionTask } from "@toonstudio/contracts/production";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { DeskTone } from "./ProductionDesk";
import { DeskRoad } from "./ProductionDeskArt";
import { processArt } from "./production-desk-art";
import { productionProcessLabel } from "./production-labels";

const DONE: ReadonlySet<ProductionTask["status"]> = new Set(["approved", "done"]);
const ACTIVE: ReadonlySet<ProductionTask["status"]> = new Set(["in-progress", "internal-review", "external-review", "conditionally-approved", "changes-requested", "needs-input"]);
const MAX_STOPS = 6;

function taskTone(status: ProductionTask["status"]): DeskTone {
  if (DONE.has(status)) return "good";
  if (status === "blocked") return "bad";
  return ACTIVE.has(status) ? "wait" : "none";
}

/** 마감을 좌우하는 작업을 순서대로 잇는다. 끝낸 곳은 체크, 막힌 곳은 느낌표. */
export function CriticalPathArt({ aggregate, taskIds, caption }: {
  readonly aggregate: ProductionProjectAggregate;
  readonly taskIds: readonly string[];
  readonly caption: string;
}) {
  const bt = useBilingual("CriticalPathArt");
  const tasks = taskIds.flatMap((id) => aggregate.tasks.filter((task) => task.id === id)).slice(0, MAX_STOPS);
  return (
    <>
      {tasks.length ? (
        <DeskRoad
          label={bt("마감을 좌우하는 공정 순서", "Processes that decide the deadline, in order")}
          stops={tasks.map((task) => {
            const tone = taskTone(task.status);
            return {
              id: task.id, label: productionProcessLabel(aggregate, task.processKey, bt), picture: processArt(task.processKey), tone,
              mark: tone === "bad" ? <AlertTriangle className="size-3.5" aria-hidden="true" /> : undefined,
            };
          })}
        />
      ) : <ScenePanel scene="engineroom" ratio="photo" decorative className="w-full max-w-lg" />}
      <p className="text-base font-semibold text-fg">{caption}</p>
    </>
  );
}
