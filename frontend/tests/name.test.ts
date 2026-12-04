import { describe, expect, it } from "vitest";
import { joinFullName, splitFullName } from "../src/utils/name";

describe("splitFullName", () => {
  it("splits a multi-word name into first and last name", () => {
    expect(splitFullName("Juan Dela Cruz")).toEqual({
      firstName: "Juan",
      lastName: "Dela Cruz",
    });
  });

  it("collapses surrounding and repeated whitespace", () => {
    expect(splitFullName("  Juan   Dela Cruz  ")).toEqual({
      firstName: "Juan",
      lastName: "Dela Cruz",
    });
  });

  it("handles a single-word name", () => {
    expect(splitFullName("Cher")).toEqual({ firstName: "Cher", lastName: "" });
  });

  it("handles empty values", () => {
    expect(splitFullName("")).toEqual({ firstName: "", lastName: "" });
    expect(splitFullName(null)).toEqual({ firstName: "", lastName: "" });
    expect(splitFullName(undefined)).toEqual({ firstName: "", lastName: "" });
  });
});

describe("joinFullName", () => {
  it("joins first and last name with a single space", () => {
    expect(joinFullName(" Juan ", " Dela Cruz ")).toBe("Juan Dela Cruz");
  });

  it("trims and omits a missing name part", () => {
    expect(joinFullName("Juan", "")).toBe("Juan");
    expect(joinFullName("", "Dela Cruz")).toBe("Dela Cruz");
    expect(joinFullName("  ", "  ")).toBe("");
  });
});
