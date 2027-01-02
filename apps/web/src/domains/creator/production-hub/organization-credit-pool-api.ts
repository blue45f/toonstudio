import type {
  OrganizationCreditAllocation,
  OrganizationCreditPoolOverview,
} from "@toonstudio/contracts/organization-credit-pool";
import { api } from "@/platform/api";

const path = (organizationId: string): string =>
  `/production/organizations/${encodeURIComponent(organizationId)}/credit-pool`;

export function getOrganizationCreditPool(
  organizationId: string,
): Promise<OrganizationCreditPoolOverview> {
  return api.get(path(organizationId));
}

export function setOrganizationCreditAllocation(
  organizationId: string,
  userId: string,
  monthlyCap: number,
): Promise<OrganizationCreditAllocation> {
  return api.post(
    `${path(organizationId)}/allocations/${encodeURIComponent(userId)}`,
    { monthlyCap },
  );
}
