import { describe, expect, it } from "vitest";
import { PAGE_SIZE, fetchAll } from "@/lib/supabase/fetch-all";

const table = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("fetchAll", () => {
  it("pages past the row cap until a short page", async () => {
    const rows = table(PAGE_SIZE * 2 + 5);
    const calls: [number, number][] = [];
    const all = await fetchAll(async (from, to) => {
      calls.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    });
    expect(all).toEqual(rows);
    expect(calls).toEqual([
      [0, PAGE_SIZE - 1],
      [PAGE_SIZE, PAGE_SIZE * 2 - 1],
      [PAGE_SIZE * 2, PAGE_SIZE * 3 - 1],
    ]);
  });

  it("asks once more after an exactly full page", async () => {
    const rows = table(PAGE_SIZE);
    let calls = 0;
    const all = await fetchAll(async (from, to) => {
      calls++;
      return { data: rows.slice(from, to + 1), error: null };
    });
    expect(all).toHaveLength(PAGE_SIZE);
    expect(calls).toBe(2);
  });

  it("throws the query error", async () => {
    const error = { message: "boom" };
    await expect(fetchAll(async () => ({ data: null, error }))).rejects.toBe(error);
  });
});
