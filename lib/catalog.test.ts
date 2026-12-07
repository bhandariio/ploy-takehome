import { describe, expect, it } from "vitest";
import { htmlToText, toCents } from "@/lib/catalog";

describe("toCents", () => {
  it.each([
    ["12.99", 1299],
    ["25", 2500],
    ["6.5", 650],
    ["0.00", 0],
    ["19.999", 1999],
    [42.1, 4210],
    // Floats that do not survive x100: 0.29 * 100 = 28.999999999999996
    ["0.29", 29],
    ["1.15", 115],
  ])("%s -> %i", (input, cents) => expect(toCents(input)).toBe(cents));

  it.each([null, undefined, "", "abc", "-1.00", "1,299.00"])("%s -> null", (input) => {
    expect(toCents(input)).toBeNull();
  });
});

describe("htmlToText", () => {
  it("keeps paragraphs and list items, drops tags, styles and entities", () => {
    const html =
      '<p style="color:red"><meta charset="utf-8"><strong>Fits&nbsp;Series 10 &amp; 11</strong></p>' +
      "<style>.x{}</style><ul><li>Grip</li><li>Reach &#8482;</li></ul><p>Don&rsquo;t drop</p>";
    expect(htmlToText(html)).toBe("Fits Series 10 & 11\n\n- Grip\n- Reach ™\nDon’t drop");
  });

  it("returns null for empty input", () => {
    expect(htmlToText("")).toBeNull();
    expect(htmlToText("<p> </p>")).toBeNull();
    expect(htmlToText(null)).toBeNull();
  });
});
