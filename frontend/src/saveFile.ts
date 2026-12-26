/** What the backend called the file it just made. Same-origin, so the header it
 *  set is readable; `fallback` is for a proxy that dropped it. */
export function fileNameOf(response: Response, fallback: string): string {
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const quoted = /filename="?([^";\r\n]+)"?/i.exec(disposition)?.[1]?.trim();
  // The last segment only: what goes on a download is a name, never a path.
  const name = quoted?.split(/[\\/]/).pop();
  return name !== undefined && name !== "" ? name : fallback;
}

/**
 * Hand a file to the browser. The bytes come back from a POST, which cannot be
 * a link, so they become an object URL that a synthetic anchor clicks.
 *
 * The anchor goes into the document because a click on a detached one does
 * nothing in some browsers, and the URL is released on the next tick: an object
 * URL pins its blob in memory until it is revoked, and revoking it before the
 * click would cancel the download rather than start it.
 */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
