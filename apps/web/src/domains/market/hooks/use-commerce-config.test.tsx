// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { getCommerceConfig, type CommerceConfigResponse } from "../commerce-api";
import { useCommerceConfig } from "./use-commerce-config";

const recordFailure = vi.hoisted(() => vi.fn());
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return {
    ...react,
    useState<T>(initial: T) {
      const [state, setState] = react.useState(initial);
      return [state, (next: Parameters<typeof setState>[0]) => {
        if (initial === false && next === true) recordFailure();
        setState(next);
      }] as const;
    },
  };
});
vi.mock("../commerce-api", () => ({ getCommerceConfig: vi.fn() }));

const EVENT = "toonspectrum:commerce-config-changed";
const PAID_CONFIG: CommerceConfigResponse = {
  operationMode: "paid",
  provider: "mock",
  providerMode: "mock",
  checkoutEnabled: true,
  disabledReason: null,
  clientKey: null,
  currency: "KRW",
  paymentMethods: [],
  defaultMarketPriceKrw: 1000,
  policyNotice: "",
  termsVersion: "test",
};

afterEach(cleanup);

it("notifies only mounted consumers on failure, preserving shared refreshes and retries", async () => {
  const load = Promise.withResolvers<CommerceConfigResponse>();
  const retry = Promise.withResolvers<CommerceConfigResponse>();
  const finalRefresh = Promise.withResolvers<CommerceConfigResponse>();
  const client = vi.mocked(getCommerceConfig);
  client.mockReturnValueOnce(load.promise).mockReturnValueOnce(retry.promise)
    .mockReturnValueOnce(finalRefresh.promise);

  const removed = renderHook(useCommerceConfig);
  const active = renderHook(useCommerceConfig);
  expect(active.result.current.loading).toBe(true);
  expect(client).toHaveBeenCalledTimes(1);
  removed.unmount();
  await act(async () => { load.reject(new Error("config unavailable")); });
  // React discards updates after unmount, so also observe dispatch attempts.
  expect(recordFailure).toHaveBeenCalledTimes(1);
  expect(active.result.current).toMatchObject({ loading: false, failed: true });

  act(() => { window.dispatchEvent(new Event(EVENT)); });
  expect(client).toHaveBeenCalledTimes(2);
  await act(async () => { retry.resolve(PAID_CONFIG); });
  expect(active.result.current).toMatchObject({ config: PAID_CONFIG, failed: false, isPaidMode: true });

  act(() => { window.dispatchEvent(new Event(EVENT)); });
  expect(client).toHaveBeenCalledTimes(3);
  active.unmount();
  await act(async () => { finalRefresh.reject(new Error("discarded refresh")); });
  expect(recordFailure).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new Event(EVENT));
  expect(client).toHaveBeenCalledTimes(3);
});
