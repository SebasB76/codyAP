import * as Schedule from "effect/Schedule";

export const OPEN_RETRY = { schedule: Schedule.spaced("250 millis"), times: 20 };
