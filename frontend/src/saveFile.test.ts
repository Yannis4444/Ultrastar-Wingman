import { fileNameOf, saveFile } from "./saveFile";

function named(disposition?: string): Response {
  return new Response(null, {
    headers:
      disposition === undefined ? {} : { "Content-Disposition": disposition },
  });
}

test.each([
  ['attachment; filename="backup.zip"', "backup.zip"],
  ["attachment; filename=backup.zip", "backup.zip"],
  // A name, never a path.
  ['attachment; filename="../../a/backup.zip"', "backup.zip"],
  ['attachment; filename="C:\\a\\backup.zip"', "backup.zip"],
  ["attachment", "fallback.zip"],
  [undefined, "fallback.zip"],
])("reads the file's name out of %j", (disposition, name) => {
  expect(fileNameOf(named(disposition), "fallback.zip")).toBe(name);
});

test("a file is saved through a link that leaves nothing behind", async () => {
  URL.createObjectURL = vi.fn(() => "blob:file");
  URL.revokeObjectURL = vi.fn();
  let saved: { href: string; name: string; attached: boolean } | undefined;
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      saved = {
        href: this.href,
        name: this.download,
        attached: this.isConnected,
      };
    });

  saveFile(new Blob(["x"]), "backup.zip");

  expect(saved).toEqual({
    href: "blob:file",
    name: "backup.zip",
    attached: true,
  });
  expect(document.querySelector("a")).toBeNull();
  // Not before the click has gone through.
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  await vi.waitFor(() =>
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:file"),
  );
  click.mockRestore();
});
