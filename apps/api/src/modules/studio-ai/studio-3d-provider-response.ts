export function providerIdentity(value: unknown, depth = 0): unknown | undefined {
  if (depth > 8 || !value || typeof value !== "object") return undefined;
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object).map((key) => key.toLowerCase());
  if (keys.some((key) => key === "taskid" || key === "task_id" || key === "uuid" || key === "taskuuid")) return value;
  for (const entry of Object.values(object)) {
    const found = providerIdentity(entry, depth + 1);
    if (found) return found;
  }
  return undefined;
}

export function providerIdentityString(identity: unknown, names: readonly string[]): string | undefined {
  if (!identity || typeof identity !== "object") return undefined;
  const object = identity as Record<string, unknown>;
  for (const [key, value] of Object.entries(object)) {
    if (names.includes(key.toLowerCase()) && typeof value === "string" && value.trim()) return value.trim();
  }
  for (const value of Object.values(object)) {
    const found = providerIdentityString(value, names);
    if (found) return found;
  }
  return undefined;
}

export function providerState(value: unknown): string {
  const states: string[] = [];
  const visit = (entry: unknown, depth = 0): void => {
    if (depth > 7 || entry === undefined || entry === null) return;
    if (typeof entry === "string") {
      states.push(entry.toLowerCase());
      return;
    }
    if (Array.isArray(entry)) {
      entry.forEach((item) => visit(item, depth + 1));
      return;
    }
    if (typeof entry === "object") {
      for (const [key, item] of Object.entries(entry as Record<string, unknown>)) {
        if (/status|state|phase|message|error/iu.test(key)) visit(item, depth + 1);
      }
    }
  };
  visit(value);
  return states.join(" ");
}
