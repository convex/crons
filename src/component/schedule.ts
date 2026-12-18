import parser from "cron-parser";

/**
 * Controls which timestamp is used as the base when calculating the next run
 * inside the rescheduler:
 * - `"lastScheduled"` (default): computes the next occurrence relative to the
 *   previous job's scheduled time.
 * - `"currentTime"`: computes the next occurrence relative to the current
 *   system time (clamped so it never goes earlier than the previous scheduled
 *   time), avoiding catch-up walks after downtime or delayed runs.
 */
export type RescheduleFrom = "lastScheduled" | "currentTime";

// TODO (james): should we add helpers for minutely, hourly, etc schedules?
export type Schedule =
  | {
      /** A schedule using a cron specification string. */
      kind: "cron";
      /**
       * A cron specification string.
       * ```
       *  *  *  *  *  *  *
       *  ┬  ┬  ┬  ┬  ┬  ┬
       *  │  │  │  │  │  |
       *  │  │  │  │  │  └── day of week (0 - 7, 1L - 7L) (0 or 7 is Sun)
       *  │  │  │  │  └───── month (1 - 12)
       *  │  │  │  └──────── day of month (1 - 31, L)
       *  │  │  └─────────── hour (0 - 23)
       *  │  └────────────── minute (0 - 59)
       *  └───────────────── second (0 - 59, optional)
       * ```
       */
      cronspec: string;
      tz?: string; // Optional timezone, e.g. "America/New_York".
      /** Base time for computing subsequent runs. Defaults to `"lastScheduled"`. */
      rescheduleFrom?: RescheduleFrom;
    }
  | {
      /** A schedule using an interval in milliseconds. */
      kind: "interval";
      /** The interval in milliseconds. */
      ms: number;
      /** Base time for computing subsequent runs. Defaults to `"lastScheduled"`. */
      rescheduleFrom?: RescheduleFrom;
    };

export function validateSchedule(schedule: Schedule) {
  if (schedule.kind === "interval" && schedule.ms < 1000) {
    throw new Error("Interval must be >= 1000ms");
  }
  if (schedule.kind === "cron") {
    try {
      parser.parseExpression(schedule.cronspec, { tz: schedule.tz });
    } catch {
      throw new Error(`Invalid cronspec: "${schedule.cronspec}"`);
    }
  }
}

export function getRescheduleBaseDate(
  scheduledTime: number,
  schedule: Schedule,
  now: number = Date.now(),
): Date {
  if (schedule.rescheduleFrom === "currentTime") {
    // Clamp to at least `scheduledTime` so slight early clock jitter cannot
    // cause a cron expression to double-fire the same boundary tick.
    return new Date(Math.max(now, scheduledTime));
  }
  return new Date(scheduledTime);
}

export function calculateNextRun(baseDate: Date, schedule: Schedule): Date {
  if (schedule.kind === "interval") {
    return new Date(baseDate.getTime() + schedule.ms);
  } else {
    const cron = parser.parseExpression(schedule.cronspec, {
      currentDate: baseDate,
      tz: schedule.tz,
    });
    return cron.next().toDate();
  }
}
