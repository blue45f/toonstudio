import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { adminFetch, type AdminApiError } from "../../../platform/http/admin-console-client";

import type { CommerceOrderPublicEntry, CommercePaymentMethod } from "@toonstudio/contracts/commerce";

export interface CommerceAdminSettings {
  operationMode: "free" | "paid";
  provider: "toss" | "mock";
  defaultMarketPriceKrw: number;
  paymentMethods: CommercePaymentMethod[];
  freePolicyNotice: string;
  paidPolicyNotice: string;
  termsVersion: string;
  providerMode: "test" | "live" | "mock" | null;
  checkoutEnabled: boolean;
  disabledReason: string | null;
}

/** Both staff-readable resources can recover independently. Never turn a failed
 * ledger into an empty success or expose an earlier actor's response. */
export function useAdminCommerceReads(uid: string) {
  const [settings, setSettings] = useState<CommerceAdminSettings | null>(null);
  const [draft, setDraft] = useState<CommerceAdminSettings | null>(null);
  const [orders, setOrders] = useState<CommerceOrderPublicEntry[]>([]);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [ordersError, setOrdersError] = useState("");
  const settingsSequence = useRef(0);
  const ordersSequence = useRef(0);

  const loadSettings = useCallback(async () => {
    const request = ++settingsSequence.current;
    setSettingsError("");
    setSettings(null);
    setDraft(null);
    try {
      const next = await adminFetch<CommerceAdminSettings>("/commerce/settings", uid);
      if (settingsSequence.current !== request) return;
      setSettings(next);
      setDraft(next);
    } catch (error) {
      if (settingsSequence.current === request) setSettingsError((error as AdminApiError).message);
    }
  }, [uid]);

  const loadOrders = useCallback(async () => {
    const request = ++ordersSequence.current;
    setOrdersError("");
    setOrders([]);
    setOrdersLoaded(false);
    try {
      const next = await adminFetch<{ items: CommerceOrderPublicEntry[] }>("/commerce/orders", uid);
      if (ordersSequence.current !== request) return;
      setOrders(next.items);
      setOrdersLoaded(true);
    } catch (error) {
      if (ordersSequence.current === request) setOrdersError((error as AdminApiError).message);
    }
  }, [uid]);

  useLayoutEffect(() => {
    void loadSettings();
    void loadOrders();
    return () => {
      settingsSequence.current += 1;
      ordersSequence.current += 1;
    };
  }, [loadSettings, loadOrders]);

  return { settings, setSettings, draft, setDraft, orders, ordersLoaded, settingsError, ordersError, loadSettings, loadOrders };
}
