export interface AdminMe {
  readonly id: string;
  readonly name: string | null;
  readonly email: string | null;
  readonly role: string;
}

export const ADMIN_PRIVILEGED_ROLES = new Set(["admin", "operator"]);

export function isPrivilegedAdminRole(role: unknown): role is "admin" | "operator" {
  return typeof role === "string" && ADMIN_PRIVILEGED_ROLES.has(role.toLowerCase());
}

export function isValidAdminMe(value: unknown): value is AdminMe {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AdminMe>;
  return (
    typeof candidate.id === "string"
    && candidate.id.trim().length > 0
    && isPrivilegedAdminRole(candidate.role)
  );
}
