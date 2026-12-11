/* eslint-disable */
/**
 * Generated `ComponentApi` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { FunctionReference } from "convex/server";

/**
 * A utility for referencing a Convex component's exposed API.
 *
 * Useful when expecting a parameter like `components.myComponent`.
 * Usage:
 * ```ts
 * async function myFunction(ctx: QueryCtx, component: ComponentApi) {
 *   return ctx.runQuery(component.someFile.someQuery, { ...args });
 * }
 * ```
 */
export type ComponentApi<Name extends string | undefined = string | undefined> =
  {
    public: {
      del: FunctionReference<
        "mutation",
        "internal",
        { identifier: { id: string } | { name: string } },
        null,
        Name
      >;
      get: FunctionReference<
        "query",
        "internal",
        { identifier: { id: string } | { name: string } },
        {
          args: Record<string, any>;
          functionHandle: string;
          id: string;
          name?: string;
          schedule:
            | {
                kind: "interval";
                ms: number;
                rescheduleFrom?: "lastScheduled" | "currentTime";
              }
            | {
                cronspec: string;
                kind: "cron";
                rescheduleFrom?: "lastScheduled" | "currentTime";
                tz?: string;
              };
        } | null,
        Name
      >;
      list: FunctionReference<
        "query",
        "internal",
        {},
        Array<{
          args: Record<string, any>;
          functionHandle: string;
          id: string;
          name?: string;
          schedule:
            | {
                kind: "interval";
                ms: number;
                rescheduleFrom?: "lastScheduled" | "currentTime";
              }
            | {
                cronspec: string;
                kind: "cron";
                rescheduleFrom?: "lastScheduled" | "currentTime";
                tz?: string;
              };
        }>,
        Name
      >;
      register: FunctionReference<
        "mutation",
        "internal",
        {
          args: Record<string, any>;
          functionHandle: string;
          name?: string;
          schedule:
            | {
                kind: "interval";
                ms: number;
                rescheduleFrom?: "lastScheduled" | "currentTime";
              }
            | {
                cronspec: string;
                kind: "cron";
                rescheduleFrom?: "lastScheduled" | "currentTime";
                tz?: string;
              };
        },
        string,
        Name
      >;
    };
  };
