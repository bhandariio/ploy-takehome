import { describe, expect, it } from "vitest";
import { errorMessage } from "@/lib/errors";

describe("errorMessage", () => {
  it("reads Error instances, PostgREST error objects and anything else", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage({ code: "23503", message: "violates foreign key constraint", details: null })).toBe(
      "violates foreign key constraint",
    );
    expect(errorMessage("plain")).toBe("plain");
    expect(errorMessage({ code: "x" })).toBe("[object Object]");
  });
});
