import { describe, expect, test } from "bun:test";
import { fetchAgyQuota, parseAgyUsageOutput } from "../src/agy.ts";

const SAMPLE_USAGE_JSON = JSON.stringify({
  conversation_id: "",
  status: "SUCCESS",
  response: "Gemini Models\tWeekly Limit Remaining\t1%\t2026-12-13T01:05:39Z\n",
  command: {
    name: "usage",
    data: {
      description: "Quota description",
      groups: [
        {
          name: "Gemini Models",
          description: "Models within this group: Gemini 4 Neon",
          buckets: [
            {
              id: "gemini-weekly",
              name: "Weekly Limit Remaining",
              description: "You have used some of your weekly limit.",
              window: "weekly",
              remaining_fraction: 0.01024151686578989,
              reset_time: "2026-12-13T01:05:39Z",
            },
            {
              id: "gemini-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 0.9560382962226868,
              reset_time: "2026-12-10T05:18:57Z",
            },
          ],
        },
        {
          name: "Claude and GPT models",
          buckets: [
            {
              id: "3p-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 1,
            },
            {
              id: "3p-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 1,
            },
          ],
        },
      ],
    },
  },
});

describe("agy usage parser", () => {
  test("parses standard agy usage --json output", () => {
    const now = new Date("2026-12-10T01:00:00Z");
    const quota = parseAgyUsageOutput(SAMPLE_USAGE_JSON, now);

    expect(quota.version).toBe(1);
    expect(quota.updatedAt).toBe("2026-12-10T01:00:00.000Z");
    expect(quota.groups).toHaveLength(2);
    expect(quota.groups[0]?.name).toBe("Gemini Models");
    expect(quota.groups[0]?.buckets[0]).toMatchObject({
      id: "gemini-weekly",
      window: "weekly",
      percentLeft: 1,
      resetTime: "2026-12-13T01:05:39Z",
    });
    expect(quota.groups[0]?.buckets[1]).toMatchObject({
      id: "gemini-5h",
      window: "5h",
      percentLeft: 96,
      resetTime: "2026-12-10T05:18:57Z",
    });
    expect(quota.groups[1]?.buckets[0]).toMatchObject({
      id: "3p-weekly",
      percentLeft: 100,
      resetTime: null,
    });
  });

  test("extracts JSON line even when CLI prepends log lines", () => {
    const noisy = `I1210 08:52:08 Starting language server\n${SAMPLE_USAGE_JSON}\n`;
    const quota = parseAgyUsageOutput(noisy);
    expect(quota.groups).toHaveLength(2);
  });

  test("throws when status is not SUCCESS", () => {
    const failed = JSON.stringify({ status: "ERROR", response: "not authenticated" });
    expect(() => parseAgyUsageOutput(failed)).toThrow("not authenticated");
  });

  test("fetchAgyQuota invokes agy usage --json", async () => {
    const calls: Array<{ file: string; args: string[] }> = [];
    const quota = await fetchAgyQuota({
      agyBin: "/usr/local/bin/agy",
      exec: async (file, args) => {
        calls.push({ file, args });
        return { stdout: SAMPLE_USAGE_JSON, stderr: "" };
      },
    });
    expect(calls).toEqual([
      {
        file: "/usr/local/bin/agy",
        args: ["usage", "--json"],
      },
    ]);
    expect(quota.groups[0]?.buckets[0]?.percentLeft).toBe(1);
  });
});
