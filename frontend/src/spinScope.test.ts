import {
  isSpinScope,
  readSpinScope,
  SPIN_SCOPES,
  writeSpinScope,
} from "./spinScope";

beforeEach(() => window.localStorage.clear());

test("the pools are the select's words, the whole library first", () => {
  expect(SPIN_SCOPES.map((option) => option.label)).toEqual([
    "All songs",
    "Favorites",
    "Wishlist",
    "Wishlist (weighted)",
  ]);
});

test("the pool is kept per device, and anything else reads as all songs", () => {
  expect(readSpinScope()).toBe("all");

  writeSpinScope("weighted");
  expect(readSpinScope()).toBe("weighted");
  expect(window.localStorage.getItem("wingman.spinScope")).toBe("weighted");

  // A playlist is no option of this select, so its scope is garbage here.
  for (const stored of ["playlist", "Wishlist", "", "null"]) {
    window.localStorage.setItem("wingman.spinScope", stored);
    expect(readSpinScope()).toBe("all");
  }
  expect(isSpinScope("playlist")).toBe(false);
  expect(isSpinScope("favorites")).toBe(true);
});

test("a storage that throws is a default, not a crash", () => {
  const getItem = vi
    .spyOn(Storage.prototype, "getItem")
    .mockImplementation(() => {
      throw new Error("blocked");
    });
  const setItem = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new Error("blocked");
    });

  expect(readSpinScope()).toBe("all");
  expect(() => writeSpinScope("favorites")).not.toThrow();

  getItem.mockRestore();
  setItem.mockRestore();
});
