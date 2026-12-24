import { expect, test } from "vitest";
import { chartTheme } from "./chartTheme";

/* The words of the app have to stay readable on every surface they stand on:
   4.5:1, computed from the tokens themselves. */

const css = Object.values(
  import.meta.glob<string>("./index.css", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];
const achievementsCss = Object.values(
  import.meta.glob<string>("./components/UserAchievements.css", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];

/** A token's channels, 0 to 255: a hex colour, or a mix of one with white. */
function token(name: string): number[] {
  const value = new RegExp(`${name}:\\s*([^;]+);`).exec(css)?.[1] ?? "";
  const mix = /var\((--[\w-]+)\)\s+(\d+)%,\s*white/.exec(value);
  if (mix) {
    const share = Number(mix[2]) / 100;
    return token(mix[1]).map((channel) => channel * share + 255 * (1 - share));
  }
  const hex = value.length === 4 ? value.replace(/\w/g, "$&$&") : value;
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
}

function luminance(color: number[]): number {
  const [r, g, b] = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(text: string, surface: string): number {
  const [dark, light] = [
    luminance(token(text)),
    luminance(token(surface)),
  ].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

test.each(["--bg", "--tile-bg", "--input-bg", "--highlight-blue-dark"])(
  "the quiet gray and the two accents as text read on %s",
  (surface) => {
    for (const text of [
      "--color-darker",
      "--highlight-pink-text",
      "--highlight-blue-text",
    ])
      expect(ratio(text, surface), text).toBeGreaterThanOrEqual(4.5);
  },
);

test("the TV's podium numerals outshine the ranks under them", () => {
  expect(ratio("--highlight-pink-text", "--bg")).toBeGreaterThan(
    ratio("--color-darker", "--bg"),
  );
});

test("what is still to be earned reads, a step under what is", () => {
  const colors = [
    ...achievementsCss.matchAll(
      /([^{}]*user-achievement-description[^{}]*)\{[^}]*?\scolor: var\((--[\w-]+)\)/g,
    ),
  ];
  const [earned, open] = colors.map((match) => match[2]);
  expect(colors[1][1]).toContain(".user-achievement-off");
  for (const surface of ["--bg", "--highlight-blue-dark"]) {
    expect(ratio(open, surface)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(earned, surface)).toBeGreaterThan(ratio(open, surface));
  }
});

test("the charts' tick labels are the quiet gray", () => {
  expect(css).toContain(`--color-darker: ${chartTheme.axisQuiet};`);
});
