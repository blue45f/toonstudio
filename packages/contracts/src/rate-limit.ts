// 경량 인메모리 슬라이딩 윈도 레이트리밋 — 인증 엔드포인트 남용(열거·크리덴셜 스터핑) 완화.
// 한계: 단일 인스턴스 기준 베이스라인. 서버리스 멀티 인스턴스에선 인스턴스별로 카운트되므로
// 강건한 보호가 필요하면 공유 스토어(KV/Upstash 등)로 교체해야 한다.
interface RateLimitEntry {
  timestamps: number[];
  windowMs: number;
}

const hits = new Map<string, RateLimitEntry>();
const MAX_KEYS = 5000;

function pruneAndEvict(now: number): void {
  for (const [k, entry] of hits) {
    const live = entry.timestamps.filter((t) => now - t < entry.windowMs);
    if (live.length === 0) hits.delete(k);
    else if (live.length !== entry.timestamps.length) entry.timestamps = live;
  }
  // 정리 후에도 초과면 가장 오래 미사용(LRU) 키부터 축출 → 메모리 상한 보장.
  if (hits.size > MAX_KEYS) {
    let excess = hits.size - MAX_KEYS;
    for (const k of hits.keys()) {
      if (excess-- <= 0) break;
      hits.delete(k);
    }
  }
}

// true=허용, false=한도 초과(차단)
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = hits.get(key);
  const recent = (existing?.timestamps ?? []).filter((t) => now - t < windowMs);
  const allowed = recent.length < limit;
  if (allowed) recent.push(now);

  // 조회/갱신 시 삭제 후 재삽입해 Map 반복 순서를 LRU 순으로 유지한다.
  if (existing !== undefined) hits.delete(key);
  if (recent.length > 0) hits.set(key, { timestamps: recent, windowMs });

  // 만료 키 정리 — 허용/차단과 무관하게 맵이 임계 이상이면 각 키 자신의 windowMs로 수행.
  if (hits.size > MAX_KEYS) pruneAndEvict(now);

  return allowed;
}

// 요청에서 클라이언트 IP 추정.
// 주의: x-forwarded-for 맨 왼쪽은 클라이언트가 위조할 수 있다(베이스라인 한계). 신뢰 가능한
// 보호가 필요하면 신뢰할 수 있는 엣지가 보장하는 IP 또는 신뢰 프록시 hop 기반으로 교체할 것.
export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}
