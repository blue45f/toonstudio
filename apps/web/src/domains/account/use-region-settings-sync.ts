import { useEffect, useRef, useState } from "react";

import { getMyProfile, updateMyProfile } from "@/platform/me-client";
import {
  patchRegionSettings,
  type RegionSettings,
  type RegionSettingsPatch,
} from "@/shared/lib/region-settings";
import { useApp } from "@/shared/lib/store";

import {
  detectBrowserRegionSettings,
  planRegionSettingsSync,
  readLocalRegionSettings,
  writeLocalRegionSettings,
} from "./region-settings-client";

export type RegionSyncStatus = "loading" | "idle" | "saving" | "saved" | "error";

function isCurrentRegionOwner(userId: string | null | undefined): boolean {
  return (useApp.getState().userId ?? null) === (userId ?? null);
}

export function useRegionSettingsSync({
  lang,
  setLang,
  userId,
}: {
  readonly lang: string;
  readonly setLang: (next: RegionSettings["language"]) => void;
  readonly userId: string | null | undefined;
}) {
  const [regionPreferences, setRegionPreferences] = useState<RegionSettings>(() =>
    detectBrowserRegionSettings(lang),
  );
  const [regionStatus, setRegionStatus] = useState<RegionSyncStatus>("loading");
  const [regionMessage, setRegionMessage] = useState<string | null>(null);
  const [regionRetryKey, setRegionRetryKey] = useState(0);
  const activeSave = useRef<{ readonly ownerId: string } | null>(null);
  const langRef = useRef(lang);
  langRef.current = lang;

  useEffect(() => {
    let cancelled = false;
    const isCurrent = () => !cancelled && isCurrentRegionOwner(userId);
    const syncRegionPreferences = async () => {
      if (!isCurrent()) return;
      setRegionStatus("loading");
      setRegionMessage(null);
      const detected = detectBrowserRegionSettings(langRef.current);
      const local = readLocalRegionSettings();
      const provisional = local ?? detected;
      if (!local) writeLocalRegionSettings(provisional);
      if (isCurrent()) {
        setRegionPreferences(provisional);
        if (provisional.language !== langRef.current) {
          setLang(provisional.language);
        }
      }

      if (!userId) {
        const plan = planRegionSettingsSync({
          local,
          remote: null,
          detected,
        });
        if (!isCurrent()) return;
        if (plan.shouldWriteLocal) writeLocalRegionSettings(plan.settings);
        setRegionPreferences(plan.settings);
        if (plan.settings.language !== langRef.current) {
          setLang(plan.settings.language);
        }
        setRegionStatus("idle");
        return;
      }
      const profile = await getMyProfile(undefined, true);
      const plan = planRegionSettingsSync({
        local,
        remote: profile.regionSettings,
        detected,
      });
      if (!isCurrent()) return;
      if (plan.shouldWriteLocal) writeLocalRegionSettings(plan.settings);
      setRegionPreferences(plan.settings);
      if (plan.settings.language !== langRef.current) {
        setLang(plan.settings.language);
      }

      if (plan.shouldPushRemote) {
        const updated = await updateMyProfile({
          regionSettings: plan.settings,
        });
        if (!isCurrent()) return;
        const canonical = updated.regionSettings ?? plan.settings;
        writeLocalRegionSettings(canonical);
        setRegionPreferences(canonical);
      }
      setRegionStatus("saved");
    };

    void syncRegionPreferences().catch(() => {
      if (!isCurrent()) return;
      setRegionStatus("error");
      setRegionMessage(
        langRef.current.startsWith("ko")
          ? "지역 설정을 서버와 동기화하지 못했어요. 이 기기의 설정은 그대로 있어요. 잠시 후 다시 시도해 주세요."
          : "Could not sync region settings. Local preferences are preserved.",
      );
    });

    return () => {
      cancelled = true;
      if (activeSave.current?.ownerId === userId) activeSave.current = null;
    };
  }, [userId, setLang, regionRetryKey]);

  const changeRegionPreference = (
    field: "country" | "language" | "currency" | "timezone",
    nextValue: string,
  ) => {
    if (!isCurrentRegionOwner(userId)) return;
    const patch: RegionSettingsPatch = { [field]: nextValue };
    const next = patchRegionSettings(regionPreferences, patch);
    if (!next) {
      setRegionStatus("error");
      setRegionMessage(
        lang.startsWith("ko")
          ? "지원하지 않는 지역 설정이에요. 다른 값을 선택해 주세요."
          : "That regional preference is not supported.",
      );
      return;
    }

    setRegionPreferences(next);
    writeLocalRegionSettings(next);
    if (field === "language") setLang(next.language);

    if (!userId) {
      setRegionStatus("saved");
      setRegionMessage(null);
      return;
    }

    const save = { ownerId: userId };
    activeSave.current = save;
    const isCurrentSave = () => activeSave.current === save && isCurrentRegionOwner(save.ownerId);
    setRegionStatus("saving");
    setRegionMessage(null);
    void updateMyProfile({ regionSettings: next })
      .then((profile) => {
        if (!isCurrentSave()) return;
        const canonical = profile.regionSettings ?? next;
        setRegionPreferences(canonical);
        writeLocalRegionSettings(canonical);
        setRegionStatus("saved");
      })
      .catch(() => {
        if (!isCurrentSave()) return;
        setRegionStatus("error");
        setRegionMessage(
          lang.startsWith("ko")
            ? "서버에 저장하지 못했어요. 이 기기의 설정은 그대로 있어요. 잠시 후 다시 시도해 주세요."
            : "Server save failed. Local preferences are preserved.",
        );
      });
  };

  return {
    regionPreferences,
    regionStatus,
    regionMessage,
    retryRegionSync: () => setRegionRetryKey((key) => key + 1),
    changeRegionPreference,
  };
}
