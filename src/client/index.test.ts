/// <reference types="vite/client" />

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import { createFunctionHandle } from "convex/server";
import type { Id } from "../component/_generated/dataModel.js";
import { api, internal } from "../component/_generated/api.js";
import componentSchema from "../component/schema.js";
import {
  calculateNextRun,
  getRescheduleBaseDate,
} from "../component/schedule.js";
import { Crons } from "./index.js";
import component from "../test.js";

const componentModules = import.meta.glob("../component/**/*.ts");

function initComponentTest() {
  return convexTest(componentSchema, componentModules);
}

describe("schedule calculation helpers", () => {
  test("defaults to lastScheduled when rescheduleFrom is omitted or lastScheduled", () => {
    const scheduledTime = Date.parse("2026-01-01T01:00:00.000Z");
    const now = Date.parse("2026-01-01T04:15:00.000Z");

    const intervalDefault = { kind: "interval" as const, ms: 60_000 };
    expect(
      getRescheduleBaseDate(scheduledTime, intervalDefault, now).toISOString(),
    ).toBe("2026-01-01T01:00:00.000Z");
    expect(
      calculateNextRun(
        getRescheduleBaseDate(scheduledTime, intervalDefault, now),
        intervalDefault,
      ).toISOString(),
    ).toBe("2026-01-01T01:01:00.000Z");

    const cronExplicit = {
      kind: "cron" as const,
      cronspec: "0 * * * *",
      tz: "UTC",
      rescheduleFrom: "lastScheduled" as const,
    };
    expect(
      calculateNextRun(
        getRescheduleBaseDate(scheduledTime, cronExplicit, now),
        cronExplicit,
      ).toISOString(),
    ).toBe("2026-01-01T02:00:00.000Z");
  });

  test("uses currentTime when rescheduleFrom is currentTime", () => {
    const scheduledTime = Date.parse("2026-01-01T01:00:00.000Z");
    const now = Date.parse("2026-01-01T04:15:00.000Z");

    const intervalSchedule = {
      kind: "interval" as const,
      ms: 60_000,
      rescheduleFrom: "currentTime" as const,
    };
    expect(
      calculateNextRun(
        getRescheduleBaseDate(scheduledTime, intervalSchedule, now),
        intervalSchedule,
      ).toISOString(),
    ).toBe("2026-01-01T04:16:00.000Z");

    const cronSchedule = {
      kind: "cron" as const,
      cronspec: "0 * * * *",
      tz: "UTC",
      rescheduleFrom: "currentTime" as const,
    };
    expect(
      calculateNextRun(
        getRescheduleBaseDate(scheduledTime, cronSchedule, now),
        cronSchedule,
      ).toISOString(),
    ).toBe("2026-01-01T05:00:00.000Z");
  });

  test("respects timezone when rescheduling cron from currentTime", () => {
    // 2026-01-01T14:30:00Z is 09:30:00 EST (America/New_York, UTC-5).
    // Next 10:00 AM America/New_York is 15:00:00Z.
    const scheduledTime = Date.parse("2026-01-01T05:00:00.000Z");
    const now = Date.parse("2026-01-01T14:30:00.000Z");
    const schedule = {
      kind: "cron" as const,
      cronspec: "0 10 * * *",
      tz: "America/New_York",
      rescheduleFrom: "currentTime" as const,
    };

    const baseDate = getRescheduleBaseDate(scheduledTime, schedule, now);
    expect(calculateNextRun(baseDate, schedule).toISOString()).toBe(
      "2026-01-01T15:00:00.000Z",
    );
  });

  test("clamps base date to scheduledTime when clock runs slightly early", () => {
    const scheduledTime = Date.parse("2026-01-01T01:00:00.000Z");
    const earlyNow = scheduledTime - 1; // 00:59:59.999Z
    const cronSchedule = {
      kind: "cron" as const,
      cronspec: "0 * * * *",
      tz: "UTC",
      rescheduleFrom: "currentTime" as const,
    };

    const baseDate = getRescheduleBaseDate(
      scheduledTime,
      cronSchedule,
      earlyNow,
    );
    expect(baseDate.getTime()).toBe(scheduledTime);
    expect(calculateNextRun(baseDate, cronSchedule).toISOString()).toBe(
      "2026-01-01T02:00:00.000Z",
    );
  });
});

describe("rescheduler integration", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function getNextScheduledTime(
    t: ReturnType<typeof initComponentTest>,
    cronId: Id<"crons">,
  ): Promise<number> {
    return t.run(async (ctx) => {
      const cron = await ctx.db.get("crons", cronId);
      if (!cron?.schedulerJobId) {
        throw new Error("Expected cron to have a schedulerJobId");
      }
      const job = await ctx.db.system.get(
        "_scheduled_functions",
        cron.schedulerJobId,
      );
      if (!job) {
        throw new Error("Expected scheduled job to exist");
      }
      return job.scheduledTime;
    });
  }

  test("interval schedule skips past missed runs when rescheduleFrom is currentTime", async () => {
    const defaultT = initComponentTest();
    const fromNowT = initComponentTest();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

    // Use a valid internal mutation handle within the component for execution.
    const defaultHandle = await defaultT.run(async () =>
      createFunctionHandle(api.public.del),
    );
    const fromNowHandle = await fromNowT.run(async () =>
      createFunctionHandle(api.public.del),
    );

    const defaultId = await defaultT.mutation(api.public.register, {
      name: "interval-default",
      schedule: { kind: "interval", ms: 60_000 },
      functionHandle: defaultHandle,
      args: { identifier: { name: "nonexistent" } },
    });
    const fromNowId = await fromNowT.mutation(api.public.register, {
      name: "interval-from-now",
      schedule: {
        kind: "interval",
        ms: 60_000,
        rescheduleFrom: "currentTime",
      },
      functionHandle: fromNowHandle,
      args: { identifier: { name: "nonexistent" } },
    });

    // Both initially schedule their first run at 00:01:00Z.
    expect(
      new Date(await getNextScheduledTime(defaultT, defaultId)).toISOString(),
    ).toBe("2026-01-01T00:01:00.000Z");
    expect(
      new Date(await getNextScheduledTime(fromNowT, fromNowId)).toISOString(),
    ).toBe("2026-01-01T00:01:00.000Z");

    // Simulate downtime: wall clock jumps 10m30s ahead before rescheduler runs.
    vi.setSystemTime(new Date("2026-01-01T00:10:30.000Z"));
    await defaultT.mutation(internal.public.rescheduler, { id: defaultId });
    await fromNowT.mutation(internal.public.rescheduler, { id: fromNowId });

    // Default walks forward from lastScheduled (00:01:00 + 60s = 00:02:00Z).
    expect(
      new Date(await getNextScheduledTime(defaultT, defaultId)).toISOString(),
    ).toBe("2026-01-01T00:02:00.000Z");
    // currentTime anchors on now (00:10:30 + 60s = 00:11:30Z).
    expect(
      new Date(await getNextScheduledTime(fromNowT, fromNowId)).toISOString(),
    ).toBe("2026-01-01T00:11:30.000Z");
  });

  test("cron schedule skips past missed ticks when rescheduleFrom is currentTime", async () => {
    const t = initComponentTest();
    vi.setSystemTime(new Date("2026-01-01T00:30:00.000Z"));

    const dummyHandle = await t.run(async () =>
      createFunctionHandle(api.public.del),
    );

    const defaultId = await t.mutation(api.public.register, {
      name: "cron-default",
      schedule: { kind: "cron", cronspec: "0 * * * *", tz: "UTC" },
      functionHandle: dummyHandle,
      args: { identifier: { name: "nonexistent" } },
    });
    const fromNowId = await t.mutation(api.public.register, {
      name: "cron-from-now",
      schedule: {
        kind: "cron",
        cronspec: "0 * * * *",
        tz: "UTC",
        rescheduleFrom: "currentTime",
      },
      functionHandle: dummyHandle,
      args: { identifier: { name: "nonexistent" } },
    });

    expect(
      new Date(await getNextScheduledTime(t, defaultId)).toISOString(),
    ).toBe("2026-01-01T01:00:00.000Z");
    expect(
      new Date(await getNextScheduledTime(t, fromNowId)).toISOString(),
    ).toBe("2026-01-01T01:00:00.000Z");

    // Simulate 3+ hours of downtime before rescheduler runs.
    vi.setSystemTime(new Date("2026-01-01T04:15:00.000Z"));

    await t.mutation(internal.public.rescheduler, { id: defaultId });
    await t.mutation(internal.public.rescheduler, { id: fromNowId });

    // Default walks forward from 01:00:00Z -> 02:00:00Z.
    expect(
      new Date(await getNextScheduledTime(t, defaultId)).toISOString(),
    ).toBe("2026-01-01T02:00:00.000Z");
    // currentTime jumps straight to the next future hour -> 05:00:00Z.
    expect(
      new Date(await getNextScheduledTime(t, fromNowId)).toISOString(),
    ).toBe("2026-01-01T05:00:00.000Z");
  });

  test("cron with rescheduleFrom currentTime does not double-fire on early jitter", async () => {
    const t = initComponentTest();
    vi.setSystemTime(new Date("2026-01-01T00:30:00.000Z"));

    const dummyHandle = await t.run(async () =>
      createFunctionHandle(api.public.del),
    );

    const cronId = await t.mutation(api.public.register, {
      name: "cron-jitter",
      schedule: {
        kind: "cron",
        cronspec: "0 * * * *",
        tz: "UTC",
        rescheduleFrom: "currentTime",
      },
      functionHandle: dummyHandle,
      args: { identifier: { name: "nonexistent" } },
    });

    expect(new Date(await getNextScheduledTime(t, cronId)).toISOString()).toBe(
      "2026-01-01T01:00:00.000Z",
    );

    // Simulate rescheduler firing 1ms before 01:00:00.000Z.
    vi.setSystemTime(new Date("2026-01-01T00:59:59.999Z"));
    await t.mutation(internal.public.rescheduler, { id: cronId });

    // Must advance to 02:00:00Z rather than re-scheduling 01:00:00Z.
    expect(new Date(await getNextScheduledTime(t, cronId)).toISOString()).toBe(
      "2026-01-01T02:00:00.000Z",
    );
  });

  test("Crons client persists and returns rescheduleFrom via register, get, and list", async () => {
    const t = initComponentTest();
    const cronsComponent = component.register(t);
    const crons = new Crons(cronsComponent);

    await t.run(async (ctx) => {
      const id = await crons.register(
        ctx,
        {
          kind: "interval",
          ms: 60_000,
          rescheduleFrom: "currentTime",
        },
        api.public.del,
        { identifier: { name: "nonexistent" } },
        "client-from-now",
      );

      const fetched = await crons.get(ctx, { id });
      expect(fetched).not.toBeNull();
      expect(fetched?.schedule).toEqual({
        kind: "interval",
        ms: 60_000,
        rescheduleFrom: "currentTime",
      });

      const listed = await crons.list(ctx);
      expect(listed).toHaveLength(1);
      expect(listed[0]?.schedule).toEqual({
        kind: "interval",
        ms: 60_000,
        rescheduleFrom: "currentTime",
      });

      await crons.delete(ctx, { name: "client-from-now" });
      expect(await crons.get(ctx, { name: "client-from-now" })).toBeNull();
    });
  });
});
