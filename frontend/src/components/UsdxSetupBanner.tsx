import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  usdxStatusOptions,
  usdxStatusQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import { setupHeadline } from "../errors";
import { useWingmanEvent, type WingmanEvent } from "../hooks/useWingmanEvents";
import UsdxSetupGuide from "./UsdxSetupGuide";
import "./UsdxSetupBanner.css";

interface SettingChanged extends WingmanEvent {
  key: string;
}

/** The settings the backend's USDX check reads — a change to any other one
    cannot flip the verdict, so it must not cost a request. */
function affectsUsdx(key: string): boolean {
  return key.startsWith("usdx.") || key === "songs.directory";
}

/**
 * Says out loud that nobody can sing yet, instead of letting the party find out
 * on the first Play.
 */
export default function UsdxSetupBanner() {
  const queryClient = useQueryClient();
  const auth = useAuth();
  const [guideOpen, setGuideOpen] = useState(false);

  // `auth.loaded`: `can` says yes while /auth/me is in flight, and a caller
  // without songs.view would fire the request only to get a 403.
  const status = useQuery({
    ...usdxStatusOptions(),
    enabled: auth.loaded && auth.can("songs.view"),
  });

  useWingmanEvent<SettingChanged>("setting.changed", ({ key }) => {
    if (affectsUsdx(key)) {
      void queryClient.invalidateQueries({ queryKey: usdxStatusQueryKey() });
    }
  });

  // Undefined while it loads, and on an error: a banner that appears because
  // one request failed would be worse than no banner.
  if (status.data === undefined || status.data.configured) return null;
  // The dialog's own rule: the way to the settings is for whoever can use it.
  const mayFix = auth.can("settings.view") && auth.can("settings.manage");

  return (
    <>
      <section className="usdx-setup-banner" role="status">
        {/* What is wrong. What follows from it is the dialog's title. */}
        <p>{setupHeadline(status.data.problems)}</p>
        {mayFix ? (
          <button
            type="button"
            className="button button-primary"
            onClick={() => setGuideOpen(true)}
          >
            Fix it
          </button>
        ) : (
          <p className="usdx-setup-banner-hint">Ask the host to set it up.</p>
        )}
      </section>

      {guideOpen && (
        <UsdxSetupGuide
          problems={status.data.problems}
          onClose={() => setGuideOpen(false)}
        />
      )}
    </>
  );
}
