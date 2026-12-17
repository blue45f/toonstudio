import { normalizePersistedAuthRole } from "./admin-roles";

export function authResponseUser(user: {
  readonly id: string;
  readonly name?: string | null;
  readonly email?: string | null;
  readonly image?: string | null;
  readonly role?: string | null;
}) {
  const email = user.email ?? null;
  return {
    id: user.id,
    name: user.name ?? null,
    email,
    image: user.image ?? null,
    role: normalizePersistedAuthRole(user.role),
  };
}
