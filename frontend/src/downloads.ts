import { DOCS_LINKS, docsUrl } from "./links";

/** What a yt-dlp failure links to, and the words of that link. */
export const DOWNLOAD_HELP_URL = docsUrl(DOCS_LINKS.downloadFails);
export const DOWNLOAD_HELP_LABEL = "Help with failed downloads";

/**
 * Whether a failed download's reason is one the download help can help with:
 * yt-dlp's, the program that fetches the video, where a sign-in, a bot check
 * or a mistyped option of the host's lands. The backend names yt-dlp in every
 * such reason, whatever the configured program's file is called
 * (`downloads/media.py`), and in no other: a refused USDB login, a folder
 * that already exists or ffmpeg's own failure get no link.
 */
export function isYtdlpFailure(error: string | null | undefined): boolean {
  return error != null && /yt-dlp/i.test(error);
}
