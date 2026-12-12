const VISIT_KEY = "toonstudio:tab-document:v1";
type Owner = string | null;
export interface DocumentVisit {
  readonly project: string;
  readonly document: string;
  readonly owner: Owner;
}

function valid(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 160;
}

export function routeVisit(pathname: string, owner: Owner): DocumentVisit | null {
  const match = /^\/studio\/p\/([^/]{1,720})\/d\/([^/]{1,720})\/?$/u.exec(pathname);
  if (!match?.[1] || !match[2]) return null;
  try {
    const project = decodeURIComponent(match[1]);
    const document = decodeURIComponent(match[2]);
    return valid(project) && valid(document) ? { project, document, owner } : null;
  } catch {
    return null;
  }
}

/** 로그인을 증명하는 값이 아니다. 한 탭의 힌트가 다른 계정으로 이어지는 것만 막는다. */
async function scope({ owner, project, document }: DocumentVisit) {
  if (owner === null) return "guest";
  if (!valid(owner) || !globalThis.crypto?.subtle) return null;
  const data = new TextEncoder().encode(JSON.stringify([project, document, owner]));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
}

/** 공개 화면과 작업실 사이에는 새로고침이 있다. 문서 번호는 현재 탭에만 넣고 원고·제목·계정 값은 남기지 않는다. */
export function tabDocumentVisits() {
  let memory: DocumentVisit | null = null;
  let ownerAtVisit: Owner | undefined;
  let revision = 0;
  const listeners = new Set<() => void>();

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  function notify(next: DocumentVisit | null) {
    if (memory === next) return;
    memory = next;
    for (const listener of listeners) listener();
  }

  function clear() {
    revision += 1;
    notify(null);
    try { window.sessionStorage.removeItem(VISIT_KEY); } catch { /* 탭 저장소가 없어도 현재 화면은 동작한다. */ }
  }

  function record(pathname: string, owner: Owner) {
    const switched = ownerAtVisit !== undefined && ownerAtVisit !== owner;
    ownerAtVisit = owner;
    if (switched) {
      clear();
      return;
    }
    if (!pathname.startsWith("/studio/p/") || !pathname.includes("/d/")) return;
    const next = routeVisit(pathname, owner);
    clear();
    if (!next) return;
    notify(next);
    const persist = (key: string | null) => {
      if (!key || memory !== next) return;
      try {
        window.sessionStorage.setItem(VISIT_KEY, JSON.stringify([next.project, next.document, key]));
      } catch { /* 탭 저장을 차단하면 메모리에서만 이어간다. */ }
    };
    if (owner === null) persist("guest");
    else void scope(next).then(persist).catch(() => undefined);
  }

  async function restore(owner: Owner) {
    if (memory || (ownerAtVisit !== undefined && ownerAtVisit !== owner)) return;
    const start = revision;
    try {
      const raw = window.sessionStorage.getItem(VISIT_KEY);
      if (!raw || raw.length > 2400) return;
      const tuple: unknown = JSON.parse(raw);
      if (!Array.isArray(tuple) || tuple.length !== 3) return;
      const [project, document, marker]: readonly unknown[] = tuple;
      if (!valid(project) || !valid(document) || !valid(marker)) return;
      const expected = await scope({ owner, project, document });
      if (revision !== start || window.sessionStorage.getItem(VISIT_KEY) !== raw) return;
      if (!expected || expected !== marker) {
        clear();
        return;
      }
      ownerAtVisit = owner;
      notify({ owner, project, document });
    } catch { /* 잘못된 기록은 동작을 만들지 않는다. */ }
  }
  return { record, restore, subscribe, current: () => memory };
}
