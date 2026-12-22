import { drawZodiac } from "@toonstudio/contracts/fortune";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as catalogLoader from "../../server/catalog-loader";
import { FortuneProvenanceController } from "./fortune-provenance.controller";
import { DISABLED_FORTUNE_PROVIDER, FortuneProvenanceProvider, fortuneSourceDate } from "./fortune-provenance.provider";
import { fortuneEndpoint, publicFortuneAddress } from "./fortune-provider-network";

import { FortuneService } from "./fortune.service";

const now = Date.parse("2026-09-19T16:00:00Z");
const local = { drawZodiacText: vi.fn(async () => "기존 무료 로컬 운세") };
const config = { enabled: true, providerId: "test-fixture", endpoint: "https://fortune.example.com/zodiac", allowedOrigins: ["https://fortune.example.com"], commercialPermissionVerified: true, cachePermissionVerified: true };
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); });
describe("fortune provenance and fail-closed provider", () => {
  it("keeps external providers off and labels the actual KST source date", async () => {
    const network = vi.fn(); const service = new FortuneProvenanceProvider(DISABLED_FORTUNE_PROVIDER, network, local, () => now);
    const result = await service.read("aries"); expect(network).not.toHaveBeenCalled();
    expect(result).toMatchObject({ text: "기존 무료 로컬 운세", provenance: { source: "local-deterministic", sourceDate: "2026-09-20", timeZone: "Asia/Seoul", status: "local-default", externalStatus: "disabled" } });
    expect(fortuneSourceDate(Date.parse("2026-09-19T14:59:59Z"))).toBe("2026-09-19");
  });
  it.each([
    ["aries", 3, 30], ["taurus", 4, 30], ["gemini", 5, 30], ["cancer", 6, 30],
    ["leo", 7, 30], ["virgo", 8, 30], ["libra", 9, 30], ["scorpio", 10, 30],
    ["sagittarius", 11, 30], ["capricorn", 12, 30], ["aquarius", 1, 30], ["pisces", 2, 28],
  ] as const)("preserves %s text and KST provenance without loading the catalog", async (sign, month, day) => {
    vi.useFakeTimers();
    vi.stubEnv("CATALOG_LOAD_MODE", "lazy");
    const load = vi.spyOn(catalogLoader, "loadBundledCatalog");
    const network = vi.fn();
    const provider = new FortuneProvenanceProvider(DISABLED_FORTUNE_PROVIDER, network, new FortuneService(), Date.now);
    const catalog = [{
      ageRating: "all" as const,
      genres: ["액션", "모험", "판타지", "일상", "힐링", "드라마", "SF", "미스터리", "성장", "로맨스", "감성"],
      stats: { ratingAvg: 4.5 },
    }];
    for (const [instant, kstDate] of [
      ["2026-09-19T14:59:59.000Z", "2026-09-19"],
      ["2026-09-19T15:00:00.000Z", "2026-09-20"],
    ]) {
      vi.setSystemTime(new Date(instant));
      const full = await drawZodiac(catalog, "ara", month, day);
      expect(full.zodiac.id).toBe(sign);
      expect(await provider.read(sign)).toEqual({
        sign,
        text: full.interpretation,
        provenance: { provider: "ToonStudio local", source: "local-deterministic", sourceDate: kstDate, timeZone: "Asia/Seoul", generatedAt: instant, status: "local-default", externalStatus: "disabled" },
      });
    }
    expect(load).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });
  it.each([{ commercialPermissionVerified: false }, { cachePermissionVerified: false }])("does not fetch without permission %j", async (permissions) => {
    const network = vi.fn(); const result = await new FortuneProvenanceProvider({ ...config, ...permissions }, network, local, () => now).read("leo");
    expect(result.provenance.externalStatus).toBe("disabled"); expect(network).not.toHaveBeenCalled();
  });
  it("sends only selected zodiac, coalesces and caches bounded validated current text", async () => {
    const network = vi.fn(async (url: URL) => ({ sign: url.searchParams.get("sign"), sourceDate: "2026-09-20", timeZone: "Asia/Seoul", text: "허가된 테스트 자료" }));
    const service = new FortuneProvenanceProvider(config, network, local, () => now);
    const results = await Promise.all([service.read("aries"), service.read("aries")]); await service.read("aries");
    expect(network).toHaveBeenCalledOnce(); expect([...network.mock.calls[0][0].searchParams.keys()]).toEqual(["sign"]);
    expect(results[0].provenance.source).toBe("external-licensed"); expect(local.drawZodiacText).not.toHaveBeenCalled();
  });
  it("treats actual FreeHoroscope supplier integration as unimplemented, without inventing a source date/timezone", async () => {
    const network = vi.fn(async () => ({ data: { date: "2026-02-25", period: "daily", sign: "Aries", horoscope: "공급자 원문" } }));
    const result = await new FortuneProvenanceProvider(config, network, local, () => now).read("aries");
    expect(result.provenance).toMatchObject({ source: "local-deterministic", externalStatus: "unavailable" });
    expect(result.text).not.toBe("공급자 원문"); expect(network).toHaveBeenCalledOnce();
  });
  it("rejects stale source dates and opens the circuit after three failures", async () => {
    const network = vi.fn(async () => ({ sign: "aries", sourceDate: "2026-09-18", timeZone: "Asia/Seoul", text: "오래된 자료" }));
    const service = new FortuneProvenanceProvider(config, network, local, () => now);
    for (let i = 0; i < 3; i++) expect((await service.read("aries")).provenance.status).toBe("local-after-provider-failure");
    expect((await service.read("aries")).provenance.externalStatus).toBe("circuit-open"); expect(network).toHaveBeenCalledTimes(3);
  });
  it("returns local failure provenance at the two-second timeout, with no retry", async () => {
    vi.useFakeTimers(); const network = vi.fn(() => new Promise<unknown>(() => {}));
    const pending = new FortuneProvenanceProvider(config, network, local, () => now).read("aries");
    await vi.advanceTimersByTimeAsync(2000);
    expect((await pending).provenance.externalStatus).toBe("unavailable"); expect(network).toHaveBeenCalledOnce();
  });
  it("rejects DOB/name/URL/provider injection at the controller", () => {
    const controller = new FortuneProvenanceController();
    for (const fields of [{ birthDate: "2000-01-01" }, { name: "private" }, { url: "https://evil.com" }, { provider: "paid-ai" }]) expect(() => controller.zodiac({ sign: "aries", ...fields })).toThrow();
  });
  it.each(["127.0.0.1", "10.0.0.1", "169.254.169.254", "192.168.0.1", "100.64.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "2001:db8::1", "4000::1"])('rejects non-public address %s', (ip) => expect(publicFortuneAddress(ip)).toBe(false));
  it("accepts a public address only behind fixed HTTPS allowlisting", () => {
    expect(publicFortuneAddress("8.8.8.8")).toBe(true);
    for (const url of ["http://fortune.example.com/zodiac", "https://evil.com/a", "https://u:p@fortune.example.com/a", "https://fortune.example.com:8443/a", "https://fortune.example.com/a?birth=secret", "https://localhost/a"]) expect(() => fortuneEndpoint(url, config.allowedOrigins)).toThrow();
  });
});
