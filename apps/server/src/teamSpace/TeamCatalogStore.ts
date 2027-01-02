import {
  TEAM_FILE_BYTES_MAX,
  TeamChannelId,
  type TeamCustomer,
  TeamCustomerDetails,
  TeamCustomerId,
  TeamFile,
  type TeamFileContent,
  TeamFileId,
  type TeamRoutine,
  TeamRoutineId,
  TeamRoutineSchedule,
  type TeamSpaceError,
  type TeamSpaceEvent,
  type TeamSpaceSaveCustomerInput,
  type TeamSpaceSaveRoutineInput,
  type TeamSpaceSaveSpecialistInput,
  type TeamSpaceUploadInput,
  TeamSpecialist,
  TeamSpecialistId,
  type TeamSpecialistRole,
} from "@t3tools/contracts/teamSpace";
import { ModelSelection } from "@t3tools/contracts/modelSelection";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import type { TeamSpaceClaimRoutineInput, TeamSpaceFailRoutineInput } from "./protocol.ts";
import { internal, refuse } from "./teamSpaceFailures.ts";
import { OPEN_RETRY } from "./teamSpaceOpening.ts";

const RESERVED_HANDLES = new Set(["agent", "claude", "codex"]);

const BUILT_IN: ReadonlyArray<{
  readonly role: Exclude<TeamSpecialistRole, "custom">;
  readonly handle: string;
  readonly active: boolean;
}> = [
  { role: "lead", handle: "cody", active: true },
  { role: "sales", handle: "sales", active: true },
  { role: "marketing", handle: "marketing", active: true },
  { role: "engineering", handle: "engineering", active: true },
  { role: "research", handle: "research", active: true },
  { role: "support", handle: "support", active: false },
  { role: "finance", handle: "finance", active: false },
];

const SpecialistRow = Schema.Struct({
  ...TeamSpecialist.fields,
  model: Schema.NullOr(Schema.fromJsonString(ModelSelection)),
  active: Schema.BooleanFromBit,
});

const RoutineRow = Schema.Struct({
  id: TeamRoutineId,
  specialistId: TeamSpecialistId,
  channelId: TeamChannelId,
  owner: Schema.String,
  request: Schema.String,
  schedule: Schema.fromJsonString(TeamRoutineSchedule),
  changedAt: Schema.String,
  lastRunAt: Schema.NullOr(Schema.String),
  failure: Schema.NullOr(Schema.String),
});

const CustomerRow = Schema.Struct({
  id: TeamCustomerId,
  channelId: TeamChannelId,
  details: Schema.fromJsonString(TeamCustomerDetails),
  member: Schema.String,
  agent: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

const FileRow = Schema.Struct({ ...TeamFile.fields, content: Schema.Uint8Array });

const decodeSpecialists = Schema.decodeUnknownEffect(Schema.Array(SpecialistRow));
const decodeRoutines = Schema.decodeUnknownEffect(Schema.Array(RoutineRow));
const decodeCustomers = Schema.decodeUnknownEffect(Schema.Array(CustomerRow));
const decodeFiles = Schema.decodeUnknownEffect(Schema.Array(TeamFile));
const decodeContents = Schema.decodeUnknownEffect(Schema.Array(FileRow));
const encodeModel = Schema.encodeEffect(Schema.NullOr(Schema.fromJsonString(ModelSelection)));
const encodeSchedule = Schema.encodeEffect(Schema.fromJsonString(TeamRoutineSchedule));
const encodeDetails = Schema.encodeEffect(Schema.fromJsonString(TeamCustomerDetails));

const toCustomer = (row: typeof CustomerRow.Type): TeamCustomer => ({
  ...row.details,
  id: row.id,
  channelId: row.channelId,
  updatedBy: { member: row.member, agent: row.agent },
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export class TeamCatalogStore extends Context.Service<
  TeamCatalogStore,
  {
    readonly changes: PubSub.PubSub<TeamSpaceEvent>;
    readonly read: Effect.Effect<
      {
        readonly specialists: ReadonlyArray<TeamSpecialist>;
        readonly routines: ReadonlyArray<TeamRoutine>;
        readonly customers: ReadonlyArray<TeamCustomer>;
      },
      TeamSpaceError
    >;
    readonly saveSpecialist: (
      input: TeamSpaceSaveSpecialistInput,
    ) => Effect.Effect<TeamSpecialist, TeamSpaceError>;
    readonly removeSpecialist: (id: TeamSpecialistId) => Effect.Effect<void, TeamSpaceError>;
    readonly saveRoutine: (
      member: string,
      input: TeamSpaceSaveRoutineInput,
    ) => Effect.Effect<TeamRoutine, TeamSpaceError>;
    readonly removeRoutine: (id: TeamRoutineId) => Effect.Effect<void, TeamSpaceError>;
    readonly claimRoutine: (
      member: string,
      input: TeamSpaceClaimRoutineInput,
    ) => Effect.Effect<boolean, TeamSpaceError>;
    readonly failRoutine: (
      member: string,
      input: TeamSpaceFailRoutineInput,
    ) => Effect.Effect<void, TeamSpaceError>;
    readonly saveCustomer: (
      member: string,
      input: TeamSpaceSaveCustomerInput & { readonly agent: string | null },
    ) => Effect.Effect<TeamCustomer, TeamSpaceError>;
    readonly contacted: (member: string, id: TeamCustomerId) => Effect.Effect<void, TeamSpaceError>;
    readonly removeCustomer: (id: TeamCustomerId) => Effect.Effect<void, TeamSpaceError>;
    readonly upload: (
      member: string,
      input: TeamSpaceUploadInput,
    ) => Effect.Effect<TeamFile, TeamSpaceError>;
    readonly files: (
      ids: ReadonlyArray<TeamFileId>,
    ) => Effect.Effect<ReadonlyArray<TeamFile>, TeamSpaceError>;
    readonly download: (id: TeamFileId) => Effect.Effect<TeamFileContent, TeamSpaceError>;
  }
>()("t3/teamSpace/TeamCatalogStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;
  const changes = yield* PubSub.unbounded<TeamSpaceEvent>();
  const announce = (event: TeamSpaceEvent) => PubSub.publish(changes, event).pipe(Effect.asVoid);
  const now = Effect.map(DateTime.now, DateTime.formatIso);

  yield* sql`PRAGMA busy_timeout = 5000`;
  yield* sql`PRAGMA journal_mode = WAL`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS specialists (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      handle TEXT NOT NULL UNIQUE,
      name TEXT,
      instructions TEXT NOT NULL DEFAULT '',
      model TEXT,
      active INTEGER NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS routines (
      id TEXT PRIMARY KEY,
      specialist_id TEXT NOT NULL REFERENCES specialists (id),
      channel_id TEXT NOT NULL REFERENCES channels (id),
      owner TEXT NOT NULL,
      request TEXT NOT NULL,
      schedule TEXT NOT NULL,
      changed_at TEXT NOT NULL,
      last_run_at TEXT,
      failure TEXT
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES channels (id),
      details TEXT NOT NULL,
      member TEXT NOT NULL,
      agent TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      content BLOB NOT NULL,
      member TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;
  yield* Effect.forEach(
    BUILT_IN,
    ({ role, handle, active }) => sql`
      INSERT OR IGNORE INTO specialists (id, role, handle, active)
      VALUES (${role}, ${role}, ${handle}, ${active ? 1 : 0})
    `,
    { discard: true },
  );

  const routineColumns = sql`id, specialist_id AS "specialistId", channel_id AS "channelId", owner,
    request, schedule, changed_at AS "changedAt", last_run_at AS "lastRunAt", failure`;
  const customerColumns = sql`id, channel_id AS "channelId", details, member, agent,
    created_at AS "createdAt", updated_at AS "updatedAt"`;
  const fileColumns = sql`id, name, mime_type AS "mimeType", size`;

  const specialists = sql`
    SELECT id, role, handle, name, instructions, model, active FROM specialists ORDER BY rowid
  `.pipe(Effect.flatMap(decodeSpecialists));
  const routines = sql`SELECT ${routineColumns} FROM routines ORDER BY rowid`.pipe(
    Effect.flatMap(decodeRoutines),
  );
  const customers = sql`SELECT ${customerColumns} FROM customers ORDER BY rowid`.pipe(
    Effect.flatMap(decodeCustomers),
    Effect.map((rows) => rows.map(toCustomer)),
  );

  const announceRoutine = Effect.fn("TeamCatalogStore.announceRoutine")(function* (rows: unknown) {
    const [routine] = yield* decodeRoutines(rows);
    if (routine === undefined) return undefined;
    yield* announce({ type: "routine", routine });
    return routine;
  });

  const removeRoutine = Effect.fn("TeamCatalogStore.removeRoutine")(function* (id: TeamRoutineId) {
    yield* sql`DELETE FROM routines WHERE id = ${id}`;
    yield* announce({ type: "routine-removed", id });
  }, internal);

  const saveCustomer = Effect.fn("TeamCatalogStore.saveCustomer")(function* (
    member: string,
    {
      id,
      channelId,
      details,
      agent,
    }: TeamSpaceSaveCustomerInput & { readonly agent: string | null },
  ) {
    const known = yield* customers;
    const namesake = known.find(
      (customer) =>
        customer.id !== id &&
        customer.channelId === channelId &&
        customer.name.toLowerCase() === details.name.toLowerCase(),
    );
    if (namesake !== undefined) {
      return yield* refuse(
        "name_taken",
        `${namesake.name} is already in this channel's customers, with id ${namesake.id}.`,
      );
    }
    if (id !== null && !known.some((customer) => customer.id === id)) {
      return yield* refuse("not_found", "That customer no longer exists.");
    }
    const at = yield* now;
    const [row] = yield* sql`
      INSERT INTO customers (id, channel_id, details, member, agent, created_at, updated_at)
      VALUES (${id ?? (yield* random.uuidV4())}, ${channelId}, ${yield* encodeDetails(details)},
        ${member}, ${agent}, ${at}, ${at})
      ON CONFLICT (id) DO UPDATE SET channel_id = excluded.channel_id, details = excluded.details,
        member = excluded.member, agent = excluded.agent, updated_at = excluded.updated_at
      RETURNING ${customerColumns}
    `.pipe(Effect.flatMap(decodeCustomers));
    if (row === undefined) return yield* refuse("not_found", "That customer no longer exists.");
    const customer = toCustomer(row);
    yield* announce({ type: "customer", customer });
    return customer;
  }, internal);

  return TeamCatalogStore.of({
    changes,
    read: Effect.all({ specialists, routines, customers }).pipe(internal),
    saveSpecialist: Effect.fn("TeamCatalogStore.saveSpecialist")(function* (input) {
      const known = yield* specialists;
      const current = known.find(({ id }) => id === input.id);
      if (input.id !== null && current === undefined) {
        return yield* refuse("not_found", "That specialist no longer exists.");
      }
      const role = current?.role ?? "custom";
      const handle = current === undefined || role === "custom" ? input.handle : current.handle;
      if (
        RESERVED_HANDLES.has(handle) ||
        known.some((other) => other.id !== input.id && other.handle === handle)
      ) {
        return yield* refuse("name_taken", `@${handle} is already taken.`);
      }
      const specialist: TeamSpecialist = {
        id: current?.id ?? TeamSpecialistId.make(yield* random.uuidV4()),
        role,
        handle,
        name: input.name,
        instructions: input.instructions,
        model: input.model,
        active: role === "lead" || input.active,
      };
      yield* sql`
        INSERT INTO specialists (id, role, handle, name, instructions, model, active)
        VALUES (${specialist.id}, ${role}, ${handle}, ${input.name}, ${input.instructions},
          ${yield* encodeModel(input.model)}, ${specialist.active ? 1 : 0})
        ON CONFLICT (id) DO UPDATE SET handle = excluded.handle, name = excluded.name,
          instructions = excluded.instructions, model = excluded.model, active = excluded.active
      `;
      yield* announce({ type: "specialist", specialist });
      return specialist;
    }, internal),
    removeSpecialist: Effect.fn("TeamCatalogStore.removeSpecialist")(function* (id) {
      const specialist = (yield* specialists).find((known) => known.id === id);
      if (specialist?.role !== "custom") {
        return yield* refuse("not_found", "Only specialists the team created can be deleted.");
      }
      const owned = (yield* routines).filter((routine) => routine.specialistId === id);
      yield* Effect.forEach(owned, (routine) => removeRoutine(routine.id), { discard: true });
      yield* sql`DELETE FROM specialists WHERE id = ${id}`;
      yield* announce({ type: "specialist-removed", id });
    }, internal),
    saveRoutine: Effect.fn("TeamCatalogStore.saveRoutine")(function* (member, input) {
      const current = (yield* routines).find(({ id }) => id === input.id);
      if (current !== undefined && current.owner !== member) {
        return yield* refuse("not_yours", `Only ${current.owner} can change this routine.`);
      }
      const saved = yield* sql`
        INSERT INTO routines (id, specialist_id, channel_id, owner, request, schedule, changed_at)
        VALUES (${current?.id ?? (yield* random.uuidV4())}, ${input.specialistId},
          ${input.channelId}, ${member}, ${input.request}, ${yield* encodeSchedule(input.schedule)},
          ${yield* now})
        ON CONFLICT (id) DO UPDATE SET specialist_id = excluded.specialist_id,
          channel_id = excluded.channel_id, request = excluded.request,
          schedule = excluded.schedule, changed_at = excluded.changed_at, failure = NULL
        RETURNING ${routineColumns}
      `.pipe(Effect.flatMap(announceRoutine));
      return saved ?? (yield* refuse("not_found", "That routine no longer exists."));
    }, internal),
    removeRoutine,
    claimRoutine: Effect.fn("TeamCatalogStore.claimRoutine")(function* (member, { id, slot }) {
      const claimed = yield* sql`
        UPDATE routines SET last_run_at = ${slot}, failure = NULL
        WHERE id = ${id} AND owner = ${member} AND changed_at < ${slot}
          AND (last_run_at IS NULL OR last_run_at < ${slot})
        RETURNING ${routineColumns}
      `.pipe(Effect.flatMap(announceRoutine));
      return claimed !== undefined;
    }, internal),
    failRoutine: Effect.fn("TeamCatalogStore.failRoutine")(function* (member, { id, failure }) {
      yield* sql`
        UPDATE routines SET failure = ${failure} WHERE id = ${id} AND owner = ${member}
        RETURNING ${routineColumns}
      `.pipe(Effect.flatMap(announceRoutine));
    }, internal),
    saveCustomer,
    contacted: Effect.fn("TeamCatalogStore.contacted")(function* (member, id) {
      const customer = (yield* customers).find((known) => known.id === id);
      if (customer?.stage !== "lead") return;
      const {
        id: _id,
        channelId,
        updatedBy: _by,
        createdAt: _c,
        updatedAt: _u,
        ...details
      } = customer;
      yield* saveCustomer(member, {
        id,
        channelId,
        details: { ...details, stage: "contacted" },
        agent: null,
      });
    }, internal),
    removeCustomer: Effect.fn("TeamCatalogStore.removeCustomer")(function* (id) {
      yield* sql`DELETE FROM customers WHERE id = ${id}`;
      yield* announce({ type: "customer-removed", id });
    }, internal),
    upload: Effect.fn("TeamCatalogStore.upload")(function* (member, { name, mimeType, content }) {
      if (content.byteLength > TEAM_FILE_BYTES_MAX) {
        return yield* refuse("too_large", "Files can be up to 8 MB.");
      }
      const file: TeamFile = {
        id: TeamFileId.make(yield* random.uuidV4()),
        name,
        mimeType,
        size: content.byteLength,
      };
      yield* sql`
        INSERT INTO files (id, name, mime_type, size, content, member, created_at)
        VALUES (${file.id}, ${name}, ${mimeType}, ${file.size}, ${content}, ${member}, ${yield* now})
      `;
      return file;
    }, internal),
    files: Effect.fn("TeamCatalogStore.files")(function* (ids) {
      if (ids.length === 0) return [];
      const found = yield* sql`SELECT ${fileColumns} FROM files WHERE ${sql.in("id", ids)}`.pipe(
        Effect.flatMap(decodeFiles),
      );
      const ordered = ids.flatMap((id) => found.filter((file) => file.id === id));
      return ordered.length === ids.length
        ? ordered
        : yield* refuse("not_found", "One of those files did not arrive. Attach it again.");
    }, internal),
    download: Effect.fn("TeamCatalogStore.download")(function* (id) {
      const [row] = yield* sql`SELECT ${fileColumns}, content FROM files WHERE id = ${id}`.pipe(
        Effect.flatMap(decodeContents),
      );
      if (row === undefined) return yield* refuse("not_found", "That file no longer exists.");
      const { content, ...file } = row;
      return { file, content };
    }, internal),
  });
});

export const layer = Layer.effect(TeamCatalogStore, make.pipe(Effect.retry(OPEN_RETRY)));
