import { describe, expect, test } from "bun:test";
import {
  formatRelativeDuration,
  renderProgressBar,
  renderQuotaCard,
} from "../src/format.ts";
import type { AccountQuota } from "../src/types.ts";

function stripAnsi(value: string): string {
  return value.replace(/\x1b\[[0-9;]*m/g, "");
}

describe("quota CLI visualization", () => {
  test("renders proportional progress bars", () => {
    expect(stripAnsi(renderProgressBar(100, 10))).toBe("██████████");
    expect(stripAnsi(renderProgressBar(50, 10))).toBe("█████░░░░░");
    expect(stripAnsi(renderProgressBar(0, 10))).toBe("░░░░░░░░░░");
  });

  test("formats relative duration", () => {
    const now = new Date("2026-12-10T01:00:00Z");
    expect(formatRelativeDuration("2026-12-13T01:00:00Z", now)).toBe("in 3d");
    expect(formatRelativeDuration("2026-12-10T05:23:00Z", now)).toBe("in 4h 23m");
    expect(formatRelativeDuration("2026-12-10T00:59:00Z", now)).toBe("now");
  });

  test("renders quota card with 5h before weekly, LOW/EMPTY tags and full state", () => {
    const quota: AccountQuota = {
      version: 1,
      updatedAt: "2026-12-10T01:00:00.000Z",
      groups: [
        {
          name: "Gemini Models",
          description: null,
          buckets: [
            {
              id: "gemini-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remainingFraction: 0.01,
              percentLeft: 1,
              resetTime: "2026-12-13T01:05:39Z",
              description: null,
            },
            {
              id: "gemini-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remainingFraction: 0.96,
              percentLeft: 96,
              resetTime: "2026-12-10T05:18:57Z",
              description: null,
            },
          ],
        },
        {
          name: "Claude and GPT models",
          description: null,
          buckets: [
            {
              id: "3p-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remainingFraction: 1,
              percentLeft: 100,
              resetTime: null,
              description: null,
            },
          ],
        },
      ],
    };

    const output = stripAnsi(
      renderQuotaCard("work", quota, {
        subtitle: "work@example.com",
        isActive: true,
        now: new Date("2026-12-10T01:00:00Z"),
      }),
    );

    expect(output).toContain("* work  active  work@example.com");
    expect(output).toContain("Gemini Models");
    expect(output).toContain("Claude and GPT models");
    expect(output).toContain("96%");
    expect(output).toContain("1% LOW");
    expect(output).toContain("100%  full");
    expect(output.indexOf("5h")).toBeLessThan(output.indexOf("weekly"));
  });
});
