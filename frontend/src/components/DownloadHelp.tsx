import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import {
  COOKIE_TROUBLE_NOTES,
  COOKIES_SETTING_LABEL,
  cookieTrouble,
  DOWNLOAD_HELP_LABEL,
  DOWNLOAD_HELP_URL,
  isRepaired,
  isYtdlpFailure,
  needsSongsFolder,
  type Repair,
  SONGS_FOLDER_LABEL,
  SONGS_FOLDER_SETTING,
} from "../downloads";
import { COOKIES_SETTING, settingPath } from "../settings";
import ExternalLink from "./ExternalLink";
import "./DownloadHelp.css";

interface Props {
  /** The failed download's whole reason, as the backend gave it. */
  error: string | null | undefined;
  /** What has been put right since: no link to a setting that is in order. */
  repair: Repair;
  /** The surface's own class: where the block stands under its reason. */
  className: string;
}

/**
 * What stands under a failed download's reason: for a failure a browser's
 * cookies have to do with, one line saying so and the way to that setting (or
 * to the host, for a reader who may not change it), and for every yt-dlp
 * failure the link to the download help. Without a songs folder, the way to
 * that setting alone, for whoever may change it: the reason says the rest, the
 * host included. Nothing for any other failure.
 */
export default function DownloadHelp({ error, repair, className }: Props) {
  const auth = useAuth();
  // `loaded`: `can` says yes while /auth/me is in flight.
  const mayManage = auth.loaded && auth.can("settings.manage");

  // The look of a link in a line of text, without the glyph: this one stays in
  // Wingman, and Back returns to the downloads.
  const settingLink = (key: string, label: string) => (
    <Link
      className="external-link"
      to={settingPath(key)}
      state={{ back: "/usdb" }}
    >
      {label}
    </Link>
  );

  if (needsSongsFolder(error))
    return mayManage && !isRepaired(error, repair) ? (
      <div className={className}>
        <div className="download-help-links">
          {settingLink(SONGS_FOLDER_SETTING, SONGS_FOLDER_LABEL)}
        </div>
      </div>
    ) : null;
  if (!isYtdlpFailure(error)) return null;
  const trouble = cookieTrouble(error);

  return (
    <div className={className}>
      {trouble !== null && (
        <p className="download-help-note">
          {COOKIE_TROUBLE_NOTES[trouble]}
          {!mayManage && " Ask the host."}
        </p>
      )}
      <div className="download-help-links">
        {trouble !== null &&
          mayManage &&
          settingLink(COOKIES_SETTING, COOKIES_SETTING_LABEL)}
        <ExternalLink href={DOWNLOAD_HELP_URL}>
          {DOWNLOAD_HELP_LABEL}
        </ExternalLink>
      </div>
    </div>
  );
}
