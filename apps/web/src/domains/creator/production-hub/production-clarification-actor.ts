import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

export function activeClarificationAssignmentIds(
  aggregate: Pick<ProductionProjectAggregate, "parties" | "assignments">,
  actorId: string | null | undefined,
): ReadonlySet<string> {
  if (!actorId) return new Set();
  const partyId = aggregate.parties.find((party) => party.accountUserId === actorId)?.id;
  if (!partyId) return new Set();
  return new Set(aggregate.assignments
    .filter((assignment) => assignment.partyId === partyId && assignment.status === "active")
    .map((assignment) => assignment.id));
}
