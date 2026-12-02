import { describe, expect, it } from "vitest";
import { toPdfSafeText } from "../src/pages/learning/materials/materialPdf";

describe("toPdfSafeText", () => {
  it("normalises smart punctuation to ASCII", () => {
    expect(toPdfSafeText("\u201cquoted\u201d \u2018text\u2019")).toBe('"quoted" \'text\'');
    expect(toPdfSafeText("key\u2011value en\u2013dash em\u2014dash")).toBe("key-value en-dash em-dash");
    expect(toPdfSafeText("\u2022 bullet \u2026 done")).toBe("- bullet ... done");
  });

  it("replaces unsupported spaces and strips control/symbol characters", () => {
    expect(toPdfSafeText("a\u00a0b\u2009c\u202fd")).toBe("a b c d");
    expect(toPdfSafeText("before\ud83d\ude00after")).toBe("beforeafter");
    expect(toPdfSafeText("soft\u00adhyphen")).toBe("softhyphen");
  });

  it("preserves tabs and newlines", () => {
    expect(toPdfSafeText("line 1\nline 2\tvalue")).toBe("line 1\nline 2\tvalue");
    expect(toPdfSafeText("a\u000bb\u000cc\rd")).toBe("a\nb\nc\nd");
  });
});
