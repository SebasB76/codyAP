import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";

const FIRST_INHERITED_FD = 3;

export const inheritedSocketOptions = Effect.map(
  HostProcess.Environment,
  (env): { readonly fd?: number } =>
    env.LISTEN_FDS === "1" && env.LISTEN_PID === String(process.pid)
      ? { fd: FIRST_INHERITED_FD }
      : {},
);
