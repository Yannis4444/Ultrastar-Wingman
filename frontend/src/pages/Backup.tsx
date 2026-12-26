import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { BackupStatus, RestoreOutcome, StagedRestore } from "../api";
import { exportBackup } from "../api";
import {
  discardRestoreMutation,
  getBackupStatusOptions,
  getBackupStatusQueryKey,
  restoreBackupMutation,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import ConfirmModal from "../components/ConfirmModal";
import ExternalLink from "../components/ExternalLink";
import { Icon } from "../components/icons";
import LoadError from "../components/LoadError";
import Loading from "../components/Loading";
import PageHeader from "../components/PageHeader";
import { cardDate, shortTime } from "../duration";
import { askForAccess, complaint } from "../errors";
import { headingBefore, useFocusHeir } from "../focus";
import { DOCS_LINKS, docsUrl } from "../links";
import { fileNameOf, saveFile } from "../saveFile";
import "./Settings.css";
import "./Backup.css";

const GIGABYTE = 1024 ** 3;

/** "the backup of 24 Dec 2026, 20:00 (Wingman 2.0.0)": which one it is, out of
 *  several a host may have saved. */
function backupLabel({
  created_at,
  app_version,
}: Pick<RestoreOutcome, "created_at" | "app_version">): string {
  const when =
    created_at === null
      ? ""
      : ` of ${cardDate(created_at)}, ${shortTime(created_at)}`;
  const version = app_version === null ? "" : ` (Wingman ${app_version})`;
  return `backup${when}${version}`;
}

/** Everything Wingman remembers, as one file the browser saves. */
function DownloadSection() {
  const download = useMutation({
    // The file's name is a header on the response, which the generated
    // mutation option does not hand back.
    mutationFn: async () => {
      const { data, response } = await exportBackup({
        parseAs: "blob",
        throwOnError: true,
      });
      return {
        backup: data as Blob,
        filename: fileNameOf(response, "wingman-backup.zip"),
      };
    },
    onSuccess: ({ backup, filename }) => saveFile(backup, filename),
  });

  return (
    <section className="backup-section">
      <h2>Download a backup</h2>
      <p className="section-note">
        One file with everything Wingman remembers: accounts, players and their
        pictures, scores, wishes, playlists, tags, achievements, settings, and
        player selectors with their cards.
      </p>
      <p className="section-note">
        Not in it: your songs, Ultrastar Deluxe's own files, and the tools
        Wingman downloaded.
      </p>
      <p className="backup-warning">
        <Icon name="alert" />
        <span>
          The file holds passwords, the one for USDB included. Keep it private.
        </span>
      </p>
      <div className="backup-action">
        <button
          type="button"
          className="button button-primary backup-button"
          aria-busy={download.isPending}
          onClick={() => {
            if (!download.isPending) download.mutate();
          }}
        >
          <Icon name="download" />
          {download.isPending ? "Making the backup…" : "Download backup"}
        </button>
      </div>
      {download.isError && (
        <p className="error-notice backup-notice" role="alert">
          {complaint(download.error, "Could not make a backup. Try again.")}
        </p>
      )}
    </section>
  );
}

interface WaitingProps {
  staged: StagedRestore;
  /** Whether this browser is the host, which gets its rights back by itself. */
  isHost: boolean;
  busy: boolean;
  onCancel: () => void;
}

/** The backup the next start restores, and what the host has to do for it. */
function Waiting({ staged, isHost, busy, onCancel }: WaitingProps) {
  // The button goes away with its own press.
  const button = useFocusHeir<HTMLButtonElement>((leaving) => [
    headingBefore(leaving),
  ]);
  return (
    <div className="backup-state">
      <p role="status">The {backupLabel(staged)} is ready to be restored.</p>
      <ol>
        <li>Close Wingman's window on the karaoke PC.</li>
        <li>Start Wingman again.</li>
        <li>
          Everybody is logged out then.{" "}
          {isHost
            ? "The host screen opens on the karaoke PC. If it does not, open the host link from Wingman's window."
            : "Log in here with an account from the backup."}
        </li>
      </ol>
      <p>
        Nothing changes before that, but everything done in Wingman until then
        is replaced too.
      </p>
      <button
        ref={button}
        type="button"
        className="button"
        aria-busy={busy}
        onClick={() => {
          if (!busy) onCancel();
        }}
      >
        Cancel restore
      </button>
    </div>
  );
}

/** How the last one went, once Wingman has started again. */
function LastRestore({ last }: { last: RestoreOutcome }) {
  if (last.outcome === "failed")
    return (
      <p className="error-notice backup-notice">
        The {backupLabel(last)} could not be restored, so everything stayed as
        it was. {last.error}
      </p>
    );
  return (
    <div className="backup-state">
      <p>
        The {backupLabel(last)} was restored on {cardDate(last.finished_at)},{" "}
        {shortTime(last.finished_at)}.
      </p>
    </div>
  );
}

function Restore({
  status,
  isHost,
}: {
  status: BackupStatus;
  isHost: boolean;
}) {
  const queryClient = useQueryClient();
  // Picked, and not sent before the reader has said yes to what it does.
  const [picked, setPicked] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = useMutation({
    ...restoreBackupMutation(),
    onSuccess: (answer) =>
      queryClient.setQueryData<BackupStatus>(getBackupStatusQueryKey(), answer),
    onError: (cause) =>
      setError(
        complaint(cause, "Could not send that backup to Wingman. Try again."),
      ),
  });
  const cancel = useMutation({
    ...discardRestoreMutation(),
    onSuccess: () =>
      queryClient.setQueryData<BackupStatus>(
        getBackupStatusQueryKey(),
        (old) => (old === undefined ? old : { ...old, staged: null }),
      ),
    onError: (cause) =>
      setError(complaint(cause, "Could not cancel the restore. Try again.")),
  });

  const pick = (input: HTMLInputElement): void => {
    const file = input.files?.[0];
    // Cleared right away, so picking the very same file again after a refusal
    // is another change event and not a click that does nothing.
    input.value = "";
    if (!file) return;
    setError(null);
    if (file.size > status.max_bytes) {
      setError(
        `That file is larger than ${Math.floor(status.max_bytes / GIGABYTE)} GB, so it is no backup Wingman can restore.`,
      );
      return;
    }
    setPicked(file);
  };

  return (
    <>
      <p className="section-note">
        A backup replaces everything in Wingman when Wingman next starts, so
        nothing changes in the middle of a party.
      </p>

      {status.staged !== null ? (
        <Waiting
          staged={status.staged}
          isHost={isHost}
          busy={cancel.isPending}
          onCancel={() => {
            setError(null);
            cancel.mutate({});
          }}
        />
      ) : (
        status.last_restore !== null && (
          <LastRestore last={status.last_restore} />
        )
      )}

      {/* Whatever happened since: the documentation sends the host here for
          the name of the folder. "A restore", because it need not be the last
          one, which may have failed or been taken back. */}
      {status.previous_data !== null && (
        <p className="section-note backup-previous">
          The data a restore replaced is in the {status.previous_data} folder of
          Wingman's data folder.{" "}
          <ExternalLink href={docsUrl(DOCS_LINKS.takeBackRestore)}>
            How to take back a restore
          </ExternalLink>
        </p>
      )}

      <div className="backup-action">
        <label className="button backup-button">
          <Icon name="upload" />
          <span>
            {upload.isPending
              ? "Checking the backup…"
              : status.staged === null
                ? "Choose a backup…"
                : "Choose another backup…"}
          </span>
          <input
            type="file"
            className="visually-hidden"
            accept=".zip,application/zip"
            aria-busy={upload.isPending}
            onClick={(event) => {
              // Busy, never disabled: that would drop the keyboard's focus.
              if (upload.isPending) event.preventDefault();
            }}
            onChange={(event) => pick(event.target)}
          />
        </label>
      </div>

      {error !== null && (
        <p className="error-notice backup-notice" role="alert">
          {error}
        </p>
      )}

      {picked !== null && (
        <ConfirmModal
          title="Restore this backup?"
          message={`"${picked.name}" replaces everything when Wingman next starts: accounts, players, scores, wishes, and settings. Everybody has to log in again.`}
          confirmLabel="Restore"
          danger
          onConfirm={() => {
            setPicked(null);
            upload.mutate({ body: { file: picked } });
          }}
          onCancel={() => setPicked(null)}
        />
      )}
    </>
  );
}

/** `/user/backup`: everything Wingman remembers as a file, and back again. */
export default function Backup() {
  const auth = useAuth();
  const allowed = auth.loaded && auth.can("backup.manage");
  const status = useQuery({ ...getBackupStatusOptions(), enabled: allowed });

  return (
    <div className="backup-page page-foot">
      <PageHeader title="Backup" back="/user" />
      {auth.loaded && !allowed && (
        <p className="settings-notice">
          Backups are the host's to make. {askForAccess(auth.user)}
        </p>
      )}
      {allowed && (
        <>
          <DownloadSection />
          <section className="backup-section">
            {/* In every state: it is what *Try again* hands the focus to. */}
            <h2>Restore a backup</h2>
            {status.data !== undefined ? (
              <Restore status={status.data} isHost={auth.isHost} />
            ) : status.isError ? (
              <LoadError
                className="backup-notice"
                message="Could not load whether a backup is waiting."
                error={status.error}
                onRetry={() => void status.refetch()}
              />
            ) : (
              <Loading />
            )}
          </section>
        </>
      )}
    </div>
  );
}
