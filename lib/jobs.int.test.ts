import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runJob } from "@/lib/jobs";
import { createTestBrand, localDb } from "@/test/db";

const db = localDb();
let brandId: string;
let cleanup: () => Promise<void>;

beforeAll(async () => {
  ({ brand: { id: brandId }, cleanup } = await createTestBrand(db));
});
afterAll(() => cleanup());

const getJob = async (id: string) => (await db.from("jobs").select("*").eq("id", id).single()).data!;

describe("runJob", () => {
  it("records a succeeded call with output, cost, model and timing", async () => {
    let jobId = "";
    const result = await runJob(
      { brandId, kind: "ad_image", model: "openai/gpt-image-2", input: { prompt: "marble vanity" } },
      async (id) => {
        jobId = id;
        const running = await getJob(id);
        expect(running).toMatchObject({ status: "running", finished_at: null });
        expect(running.started_at).not.toBeNull();
        return { result: "image-bytes", output: { generationId: "gen_1" }, costUsd: 0.016569, model: "openai/gpt-image-2" };
      },
      { db },
    );

    expect(result).toBe("image-bytes");
    const job = await getJob(jobId);
    expect(job).toMatchObject({
      brand_id: brandId,
      kind: "ad_image",
      status: "succeeded",
      model: "openai/gpt-image-2",
      input: { prompt: "marble vanity" },
      output: { generationId: "gen_1" },
      cost_usd: 0.016569,
      attempt: 1,
      error: null,
    });
    expect(new Date(job.finished_at!).getTime()).toBeGreaterThanOrEqual(new Date(job.started_at!).getTime());
  });

  it("records a failed call and rethrows the original error", async () => {
    let jobId = "";
    const boom = new Error("content policy violation");
    await expect(
      runJob(
        { brandId, kind: "ad_image", attempt: 2 },
        async (id) => {
          jobId = id;
          throw boom;
        },
        { db },
      ),
    ).rejects.toBe(boom);

    expect(await getJob(jobId)).toMatchObject({ status: "failed", error: "content policy violation", attempt: 2 });
  });

  it("does not run the work if the job cannot be recorded", async () => {
    let ran = false;
    await expect(
      runJob({ brandId: crypto.randomUUID(), kind: "crawl" }, async () => {
        ran = true;
        return { result: null };
      }, { db }),
    ).rejects.toMatchObject({ code: "23503" }); // brand does not exist
    expect(ran).toBe(false);
  });
});
