import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../auth";
import {
  explainUsdxProblems,
  NOT_SET_UP,
  NOT_STARTED,
  startFailed,
} from "../errors";
import {
  settingPath,
  SONGS_FOLDER_SETTING,
  USDX_FOLDER_SETTING,
} from "../settings";
import Modal from "./Modal";
import "./UsdxSetupGuide.css";

interface UsdxSetupGuideProps {
  /** What the backend reported. A caller who may not see the settings gets an
      empty list, or the bare word that the program did not start. */
  problems: string[];
  onClose: () => void;
}

/** What the link to each setting that fixes a problem says. */
const FIX_LABELS: Record<string, string> = {
  [USDX_FOLDER_SETTING]: "Set the Ultrastar Deluxe folder",
  // The override under Advanced, where it is the thing that is wrong: the
  // link opens that fold and lands in that field.
  "usdx.executable": "Correct the program file",
  [SONGS_FOLDER_SETTING]: "Set the songs folder",
};

/**
 * Why no song can be started, and the way to each setting that fixes it.
 *
 * Titled by the consequence and not by a cause: the same dialog carries a
 * missing Ultrastar Deluxe folder, a songs folder that is not there and a
 * program that would not start. A problem a setting fixes gets a link that
 * lands on that setting's own row (`settingPath`), and the Settings page's
 * back arrow returns to wherever this dialog was opened (`backLink.ts`). A
 * problem no setting fixes — the program of a bundled Ultrastar Deluxe gone —
 * gets its sentence and no link: the Settings page has nothing for it.
 *
 * The links are for `settings.manage`. A reader who may only see the settings
 * reads what is wrong and to ask the host, and everybody else one line, which
 * tells a program that did not start from one that is not set up: a list of
 * repairs is no help to somebody who cannot make one.
 */
export default function UsdxSetupGuide({
  problems,
  onClose,
}: UsdxSetupGuideProps) {
  const auth = useAuth();
  const { pathname } = useLocation();
  const mayView = auth.can("settings.view");
  const mayFix = mayView && auth.can("settings.manage");

  // Not left to the backend alone, which names no setting and no path to the
  // same readers.
  const listed = mayView ? explainUsdxProblems(problems) : [];
  // Nothing the host has to set up: "not set up yet" would send them looking.
  const notStarted = startFailed(problems);
  // One link per setting, however many problems name it, in their order.
  const fixes = [
    ...new Set(
      listed.flatMap(({ setting }) => (setting === null ? [] : [setting])),
    ),
  ];
  // Where the Settings page's back arrow leads once the host is done there.
  const back = { back: pathname };

  return (
    <Modal title="No song can be started yet" onClose={onClose}>
      <div className="usdx-setup-guide">
        {listed.length > 0 ? (
          <ul className="usdx-setup-problems">
            {listed.map(({ sentence }) => (
              <li key={sentence}>{sentence}</li>
            ))}
          </ul>
        ) : (
          mayFix && <p>{NOT_SET_UP}</p>
        )}

        {mayFix ? (
          <div className="usdx-setup-fixes">
            {fixes.map((key, index) => (
              <Link
                key={key}
                // One primary per view: the first thing to do.
                className={index === 0 ? "button button-primary" : "button"}
                to={settingPath(key)}
                state={back}
              >
                {FIX_LABELS[key] ?? "Open the settings"}
              </Link>
            ))}
            {/* Nothing reported to this reader, so nothing to point at. */}
            {listed.length === 0 && (
              <Link
                className="button button-primary"
                to="/settings"
                state={back}
              >
                Open the settings
              </Link>
            )}
          </div>
        ) : (
          <p>
            {listed.length === 0 && `${notStarted ? NOT_STARTED : NOT_SET_UP} `}
            {notStarted ? "Tell the host." : "Ask the host to set it up."}
          </p>
        )}
      </div>
    </Modal>
  );
}
