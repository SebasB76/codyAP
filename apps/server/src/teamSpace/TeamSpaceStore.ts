import {
  TeamAnswer,
  TeamApproval,
  type TeamChannel,
  TeamChannelId,
  type TeamDelivery,
  TeamEntry,
  TeamEntryId,
  TeamFile,
  type TeamFileId,
  TeamPullRequest,
  TeamRequest,
  type TeamSpaceCreateChannelInput,
  type TeamSpaceDecideInput,
  type TeamSpaceError,
  type TeamSpaceEvent,
  type TeamSpacePostInput,
  type TeamSpaceReplyInput,
  type TeamSpaceSearchInput,
  type TeamSpaceUpdateInput,
  TeamSpecialistId,
} from "@t3tools/contracts/teamSpace";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import type { TeamSpaceApprovalInput, TeamSpaceWorkInput } from "./protocol.ts";
import * as TeamCatalogStore from "./TeamCatalogStore.ts";
import { OPEN_RETRY } from "./teamSpaceOpening.ts";
import { internal, refuse } from "./teamSpaceFailures.ts";

const RECENT_PER_CHANNEL = 200;
const SEARCH_LIMIT = 40;
const GENERAL_CHANNEL = "general";
const CHANNEL_CREATOR = "codyAP";

const ChannelRow = Schema.Struct({
  id: TeamChannelId,
  name: Schema.String,
  repositoryKey: Schema.NullOr(Schema.String),
  repositoryName: Schema.NullOr(Schema.String),
  remoteUrl: Schema.NullOr(Schema.String),
  webUrl: Schema.NullOr(Schema.String),
  createdBy: Schema.String,
  createdAt: Schema.String,
});

const EntryRow = Schema.Struct({
  id: TeamEntryId,
  channelId: TeamChannelId,
  kind: TeamEntry.fields.kind,
  title: Schema.NullOr(Schema.String),
  text: Schema.String,
  status: TeamEntry.fields.status,
  member: Schema.String,
  agent: Schema.NullOr(Schema.String),
  environmentId: Schema.NullOr(Schema.String),
  threadId: Schema.NullOr(Schema.String),
  replyTo: Schema.NullOr(TeamEntryId),
  pullRequests: Schema.fromJsonString(Schema.Array(TeamPullRequest)),
  request: Schema.NullOr(Schema.fromJsonString(TeamRequest)),
  answer: Schema.NullOr(Schema.fromJsonString(TeamAnswer)),
  specialistId: Schema.NullOr(TeamSpecialistId),
  assignedBy: Schema.NullOr(TeamEntryId),
  approval: Schema.NullOr(Schema.fromJsonString(TeamApproval)),
  files: Schema.fromJsonString(Schema.Array(TeamFile)),
  delivery: TeamEntry.fields.delivery,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

const decodeChannels = Schema.decodeUnknownEffect(Schema.Array(ChannelRow));
const decodeEntries = Schema.decodeUnknownEffect(Schema.Array(EntryRow));
const encodePullRequests = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Array(TeamPullRequest)),
);
const encodeRequest = Schema.encodeEffect(Schema.NullOr(Schema.fromJsonString(TeamRequest)));
const encodeAnswer = Schema.encodeEffect(Schema.fromJsonString(TeamAnswer));
const encodeApproval = Schema.encodeEffect(Schema.NullOr(Schema.fromJsonString(TeamApproval)));
const encodeFiles = Schema.encodeEffect(Schema.fromJsonString(Schema.Array(TeamFile)));

const ADDED_COLUMNS = [
  ["request", "TEXT"],
  ["answer", "TEXT"],
  ["specialist_id", "TEXT"],
  ["assigned_by", "TEXT"],
  ["approval", "TEXT"],
  ["files", "TEXT NOT NULL DEFAULT '[]'"],
  ["delivery", "TEXT"],
] as const;

interface WrittenEntry {
  readonly channelId: TeamChannelId;
  readonly kind: Exclude<TeamEntry["kind"], "work">;
  readonly title?: string;
  readonly text: string;
  readonly member: string;
  readonly agent: string | null;
  readonly replyTo?: TeamEntryId | undefined;
  readonly specialistId?: TeamSpecialistId | null | undefined;
  readonly approval?: TeamApproval;
  readonly files?: ReadonlyArray<TeamFileId> | undefined;
  readonly delivery?: TeamDelivery;
}

const toChannel = (row: typeof ChannelRow.Type): TeamChannel => ({
  id: row.id,
  name: row.name,
  repository:
    row.repositoryKey === null || row.repositoryName === null || row.remoteUrl === null
      ? null
      : {
          key: row.repositoryKey,
          name: row.repositoryName,
          remoteUrl: row.remoteUrl,
          webUrl: row.webUrl,
        },
  createdBy: row.createdBy,
  createdAt: row.createdAt,
});

const toEntry = (row: typeof EntryRow.Type): TeamEntry => ({
  id: row.id,
  channelId: row.channelId,
  kind: row.kind,
  title: row.title,
  text: row.text,
  status: row.status,
  author: { member: row.member, agent: row.agent },
  thread:
    row.environmentId === null || row.threadId === null
      ? null
      : ({ environmentId: row.environmentId, threadId: row.threadId } as TeamEntry["thread"]),
  replyTo: row.replyTo,
  pullRequests: row.pullRequests,
  request: row.request,
  answer: row.answer,
  specialistId: row.specialistId,
  assignedBy: row.assignedBy,
  approval: row.approval,
  files: row.files,
  delivery: row.delivery,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const searchWords = (query: string) =>
  query
    .toLowerCase()
    .split(/[^\p{L}\p{N}-]+/u)
    .filter((word) => word !== "");

const prefixes = (words: ReadonlyArray<string>, join: " AND " | " OR ") =>
  words.map((word) => `"${word}"*`).join(join);

export class TeamSpaceStore extends Context.Service<
  TeamSpaceStore,
  {
    readonly changes: PubSub.PubSub<TeamSpaceEvent>;
    readonly issueToken: (member: string) => Effect.Effect<string, TeamSpaceError>;
    readonly revoke: (member: string) => Effect.Effect<void, TeamSpaceError>;
    readonly memberOf: (token: string) => Effect.Effect<string | undefined, TeamSpaceError>;
    readonly members: Effect.Effect<ReadonlyArray<string>, TeamSpaceError>;
    readonly read: Effect.Effect<
      { readonly channels: ReadonlyArray<TeamChannel>; readonly entries: ReadonlyArray<TeamEntry> },
      TeamSpaceError
    >;
    readonly createChannel: (
      member: string,
      input: TeamSpaceCreateChannelInput,
    ) => Effect.Effect<TeamChannel, TeamSpaceError>;
    readonly post: (
      member: string,
      input: TeamSpacePostInput & { readonly agent: string | null },
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly update: (input: TeamSpaceUpdateInput) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly remove: (member: string, id: TeamEntryId) => Effect.Effect<void, TeamSpaceError>;
    readonly reportWork: (
      member: string,
      input: TeamSpaceWorkInput,
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly entry: (id: TeamEntryId) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly reply: (
      member: string,
      input: TeamSpaceReplyInput,
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly requestApproval: (
      member: string,
      input: TeamSpaceApprovalInput,
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly decide: (
      member: string,
      input: TeamSpaceDecideInput,
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly markSent: (
      member: string,
      id: TeamEntryId,
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly settleDeliveries: (
      member: string,
      ids: ReadonlyArray<TeamEntryId>,
    ) => Effect.Effect<void, TeamSpaceError>;
    readonly recordAnswer: (
      id: TeamEntryId,
      request: TeamRequest,
      answer: TeamAnswer,
    ) => Effect.Effect<TeamEntry, TeamSpaceError>;
    readonly search: (
      input: TeamSpaceSearchInput,
    ) => Effect.Effect<ReadonlyArray<TeamEntry>, TeamSpaceError>;
  }
>()("t3/teamSpace/TeamSpaceStore") {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;
  const digest = yield* Digest.Digest;
  const catalog = yield* TeamCatalogStore.TeamCatalogStore;
  const hashToken = (token: string) =>
    digest
      .digest(Digest.sha256, new TextEncoder().encode(token))
      .pipe(Effect.map((hash) => Buffer.from(hash).toString("hex")));
  const { changes } = catalog;
  const announce = (event: TeamSpaceEvent) => PubSub.publish(changes, event).pipe(Effect.asVoid);
  const now = Effect.map(DateTime.now, DateTime.formatIso);

  yield* sql`
    CREATE TABLE IF NOT EXISTS members (
      name TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      repository_key TEXT UNIQUE,
      repository_name TEXT,
      remote_url TEXT,
      web_url TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE TABLE IF NOT EXISTS entries (
      position INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE,
      channel_id TEXT NOT NULL REFERENCES channels (id),
      kind TEXT NOT NULL,
      title TEXT,
      text TEXT NOT NULL,
      status TEXT,
      member TEXT NOT NULL,
      agent TEXT,
      environment_id TEXT,
      thread_id TEXT,
      reply_to TEXT,
      pull_requests TEXT NOT NULL DEFAULT '[]',
      request TEXT,
      answer TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (member, thread_id)
    )
  `;
  const known = yield* sql<{ name: string }>`SELECT name FROM pragma_table_info('entries')`;
  for (const [column, type] of ADDED_COLUMNS) {
    if (!known.some(({ name }) => name === column)) {
      yield* sql`ALTER TABLE entries ADD COLUMN ${sql(column)} ${sql.literal(type)}`;
    }
  }
  yield* sql`CREATE INDEX IF NOT EXISTS entries_by_channel ON entries (channel_id, position)`;
  yield* sql`
    CREATE VIRTUAL TABLE IF NOT EXISTS entries_search USING fts5(
      title, text, content='entries', content_rowid='position',
      tokenize="unicode61 remove_diacritics 2"
    )
  `;
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS entries_added AFTER INSERT ON entries BEGIN
      INSERT INTO entries_search (rowid, title, text) VALUES (new.position, new.title, new.text);
    END
  `;
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS entries_removed AFTER DELETE ON entries BEGIN
      INSERT INTO entries_search (entries_search, rowid, title, text)
        VALUES ('delete', old.position, old.title, old.text);
    END
  `;
  yield* sql`
    CREATE TRIGGER IF NOT EXISTS entries_changed AFTER UPDATE OF title, text ON entries BEGIN
      INSERT INTO entries_search (entries_search, rowid, title, text)
        VALUES ('delete', old.position, old.title, old.text);
      INSERT INTO entries_search (rowid, title, text) VALUES (new.position, new.title, new.text);
    END
  `;
  yield* sql`
    INSERT OR IGNORE INTO channels (id, name, created_by, created_at)
    VALUES (${GENERAL_CHANNEL}, ${GENERAL_CHANNEL}, ${CHANNEL_CREATOR}, ${yield* now})
  `;

  const channelColumns = sql`id, name, repository_key AS "repositoryKey",
    repository_name AS "repositoryName", remote_url AS "remoteUrl", web_url AS "webUrl",
    created_by AS "createdBy", created_at AS "createdAt"`;
  const entryColumns = sql`entries.id, channel_id AS "channelId", kind, entries.title, entries.text,
    status, member, agent, environment_id AS "environmentId", thread_id AS "threadId",
    reply_to AS "replyTo", pull_requests AS "pullRequests", request, answer,
    specialist_id AS "specialistId", assigned_by AS "assignedBy", approval, files, delivery,
    created_at AS "createdAt",
    updated_at AS "updatedAt"`;

  const channels = sql`SELECT ${channelColumns} FROM channels ORDER BY created_at, name`.pipe(
    Effect.flatMap(decodeChannels),
    Effect.map((rows) => rows.map(toChannel)),
  );

  const announceEntry = Effect.fn("TeamSpaceStore.announceEntry")(function* (rows: unknown) {
    const [row] = yield* decodeEntries(rows);
    if (row === undefined) return yield* refuse("not_found", "That entry no longer exists.");
    const entry = toEntry(row);
    yield* announce({ type: "entry", entry });
    return entry;
  });

  const requireChannel = Effect.fn("TeamSpaceStore.requireChannel")(function* (id: TeamChannelId) {
    const found = yield* sql`SELECT 1 FROM channels WHERE id = ${id}`;
    if (found.length === 0) return yield* refuse("not_found", "That channel does not exist.");
  });

  const newId = random.uuidV4().pipe(Effect.map((id) => TeamEntryId.make(id)));

  const entry = Effect.fn("TeamSpaceStore.entry")(function* (id: TeamEntryId) {
    const [row] = yield* sql`SELECT ${entryColumns} FROM entries WHERE id = ${id}`.pipe(
      Effect.flatMap(decodeEntries),
    );
    return row === undefined
      ? yield* refuse("not_found", "That entry no longer exists.")
      : toEntry(row);
  }, internal);

  const write = Effect.fn("TeamSpaceStore.write")(function* (written: WrittenEntry) {
    const at = yield* now;
    const files = yield* encodeFiles(yield* catalog.files(written.files ?? []));
    return yield* sql`
      INSERT INTO entries
        (id, channel_id, kind, title, text, status, member, agent, reply_to, specialist_id,
          approval, files, delivery, created_at, updated_at)
      VALUES (${yield* newId}, ${written.channelId}, ${written.kind}, ${written.title ?? null},
        ${written.text}, ${written.kind === "message" ? null : "open"}, ${written.member},
        ${written.agent}, ${written.replyTo ?? null}, ${written.specialistId ?? null},
        ${yield* encodeApproval(written.approval ?? null)}, ${files}, ${written.delivery ?? null},
        ${at}, ${at})
      RETURNING ${entryColumns}
    `.pipe(Effect.flatMap(announceEntry));
  });

  const settleApproval = Effect.fn("TeamSpaceStore.settleApproval")(function* (
    id: TeamEntryId,
    verdict: Omit<NonNullable<TeamApproval["verdict"]>, "at">,
    delivery: TeamDelivery | null,
  ) {
    const { approval, status } = yield* entry(id);
    if (approval === null) return yield* refuse("not_found", "That is not an approval.");
    if (status !== "open") {
      return yield* refuse("already_answered", "Someone already decided this.");
    }
    const at = yield* now;
    const [decided] = yield* sql`
      UPDATE entries SET status = 'closed', delivery = ${delivery}, updated_at = ${at},
        approval = ${yield* encodeApproval({ ...approval, verdict: { ...verdict, at } })}
      WHERE id = ${id} AND status = 'open' RETURNING ${entryColumns}
    `.pipe(Effect.flatMap(decodeEntries));
    if (decided === undefined) {
      return yield* refuse("already_answered", "Someone already decided this.");
    }
    yield* announce({ type: "entry", entry: toEntry(decided) });
    return toEntry(decided);
  });

  return TeamSpaceStore.of({
    changes,
    issueToken: Effect.fn("TeamSpaceStore.issueToken")(function* (member) {
      const token = Buffer.from(yield* random.randomBytes(32)).toString("base64url");
      yield* sql`
        INSERT INTO members (name, token_hash, created_at)
        VALUES (${member}, ${yield* hashToken(token)}, ${yield* now})
        ON CONFLICT (name) DO UPDATE SET token_hash = excluded.token_hash
      `;
      return token;
    }, internal),
    revoke: Effect.fn("TeamSpaceStore.revoke")(function* (member) {
      yield* sql`DELETE FROM members WHERE name = ${member}`;
    }, internal),
    memberOf: Effect.fn("TeamSpaceStore.memberOf")(function* (token) {
      const rows = yield* sql<{ name: string }>`
        SELECT name FROM members WHERE token_hash = ${yield* hashToken(token)}
      `;
      return rows[0]?.name;
    }, internal),
    members: sql<{ name: string }>`SELECT name FROM members ORDER BY name`.pipe(
      Effect.map((rows) => rows.map((row) => row.name)),
      internal,
    ),
    read: Effect.gen(function* () {
      const entries = yield* sql`
        SELECT ${entryColumns} FROM (
          SELECT *, ROW_NUMBER() OVER (PARTITION BY channel_id ORDER BY position DESC) AS recency
          FROM entries
        ) AS entries
        WHERE recency <= ${RECENT_PER_CHANNEL}
          OR status IN ('open', 'working', 'waiting', 'failed', 'interrupted')
          OR delivery = 'pending'
          OR id IN (
            SELECT reply_to FROM entries WHERE status = 'open' OR delivery = 'pending'
            UNION SELECT assigned_by FROM entries WHERE delivery = 'pending'
          )
        ORDER BY position
      `.pipe(Effect.flatMap(decodeEntries));
      return { channels: yield* channels, entries: entries.map(toEntry) };
    }).pipe(internal),
    createChannel: Effect.fn("TeamSpaceStore.createChannel")(function* (member, input) {
      const existing = yield* channels;
      if (existing.some((channel) => channel.name === input.name)) {
        return yield* refuse("name_taken", `#${input.name} already exists.`);
      }
      const sameRepository = existing.find(
        (channel) =>
          channel.repository !== null && channel.repository.key === input.repository?.key,
      );
      if (sameRepository !== undefined) {
        return yield* refuse(
          "repository_taken",
          `#${sameRepository.name} already follows that repository.`,
        );
      }
      const channel: TeamChannel = {
        id: TeamChannelId.make(yield* random.uuidV4()),
        name: input.name,
        repository: input.repository,
        createdBy: member,
        createdAt: yield* now,
      };
      yield* sql`
        INSERT INTO channels
          (id, name, repository_key, repository_name, remote_url, web_url, created_by, created_at)
        VALUES (${channel.id}, ${channel.name}, ${input.repository?.key ?? null},
          ${input.repository?.name ?? null}, ${input.repository?.remoteUrl ?? null},
          ${input.repository?.webUrl ?? null}, ${member}, ${channel.createdAt})
      `;
      yield* announce({ type: "channel", channel });
      return channel;
    }, internal),
    post: Effect.fn("TeamSpaceStore.post")(function* (member, input) {
      yield* requireChannel(input.channelId);
      if (input.kind === "memory" && input.specialistId === undefined) {
        return yield* refuse("not_found", "Only a specialist can remember something.");
      }
      return yield* write({ ...input, member, replyTo: input.partOf });
    }, internal),
    reply: Effect.fn("TeamSpaceStore.reply")(function* (member, { id, text, files }) {
      const work = yield* entry(id);
      if (work.kind !== "work" || work.thread === null) {
        return yield* refuse("not_found", "That entry is not an agent's work.");
      }
      const said = { channelId: work.channelId, kind: "message", replyTo: id } as const;
      const [previous] = yield* sql<{ text: string }>`
        SELECT text FROM entries WHERE reply_to = ${id} AND kind = 'message' AND agent IS NOT NULL
        ORDER BY position DESC LIMIT 1
      `;
      if (work.text !== "" && work.status !== "working" && previous?.text !== work.text) {
        yield* write({ ...said, ...work.author, text: work.text, specialistId: work.specialistId });
      }
      return yield* write({ ...said, member, agent: null, text, files, delivery: "pending" });
    }, internal),
    requestApproval: Effect.fn("TeamSpaceStore.requestApproval")(function* (member, input) {
      const work = yield* entry(input.workId);
      if (work.author.member !== member || work.kind !== "work") {
        return yield* refuse("not_yours", "Only the agent that did the work can ask for approval.");
      }
      if (input.replaces !== null) {
        const replaced = yield* entry(input.replaces);
        if (replaced.replyTo === work.id && replaced.status === "open") {
          yield* settleApproval(replaced.id, { outcome: "replaced", member, comment: null }, null);
        }
      }
      return yield* write({
        channelId: work.channelId,
        kind: "approval",
        title: input.title,
        text: input.text,
        member,
        agent: work.author.agent,
        replyTo: work.id,
        specialistId: work.specialistId,
        files: input.files,
        approval: {
          action: input.action,
          recipient: input.recipient,
          phone: input.phone,
          customerId: input.customerId,
          verdict: null,
          sentBy: null,
        },
      });
    }, internal),
    decide: Effect.fn("TeamSpaceStore.decide")(function* (member, { id, outcome, comment }) {
      return yield* settleApproval(id, { outcome, member, comment: comment ?? null }, "pending");
    }, internal),
    markSent: Effect.fn("TeamSpaceStore.markSent")(function* (member, id) {
      const { approval } = yield* entry(id);
      if (approval?.verdict?.outcome !== "approved") {
        return yield* refuse("not_found", "Only an approved message can be sent.");
      }
      const sent = yield* sql`
        UPDATE entries SET updated_at = ${yield* now},
          approval = ${yield* encodeApproval({ ...approval, sentBy: approval.sentBy ?? member })}
        WHERE id = ${id} RETURNING ${entryColumns}
      `.pipe(Effect.flatMap(announceEntry));
      if (approval.customerId !== null) yield* catalog.contacted(member, approval.customerId);
      return sent;
    }, internal),
    settleDeliveries: Effect.fn("TeamSpaceStore.settleDeliveries")(function* (member, ids) {
      if (ids.length === 0) return;
      const settled = yield* sql`
        UPDATE entries SET delivery = 'delivered'
        WHERE ${sql.in("id", ids)} AND delivery = 'pending'
          AND ((member = ${member} AND kind <> 'message') OR reply_to IN (SELECT id FROM entries WHERE member = ${member}))
        RETURNING ${entryColumns}
      `.pipe(Effect.flatMap(decodeEntries));
      yield* Effect.forEach(settled, (row) => announce({ type: "entry", entry: toEntry(row) }), {
        discard: true,
      });
    }, internal),
    update: Effect.fn("TeamSpaceStore.update")(function* (input) {
      return yield* sql`
        UPDATE entries SET status = COALESCE(${input.status ?? null}, status),
          text = COALESCE(${input.text ?? null}, text), updated_at = ${yield* now}
        WHERE id = ${input.id} AND kind IN ('decision', 'task', 'goal', 'memory')
        RETURNING ${entryColumns}
      `.pipe(Effect.flatMap(announceEntry));
    }, internal),
    remove: Effect.fn("TeamSpaceStore.remove")(function* (member, id) {
      const removed = yield* sql`
        DELETE FROM entries WHERE id = ${id} AND member = ${member} RETURNING id
      `;
      if (removed.length === 0) {
        return yield* refuse("not_yours", "Only the person who wrote it can delete it.");
      }
      yield* announce({ type: "entry-removed", id });
    }, internal),
    reportWork: Effect.fn("TeamSpaceStore.reportWork")(function* (member, input) {
      yield* requireChannel(input.channelId);
      const at = yield* now;
      const pullRequests = yield* encodePullRequests(input.pullRequests);
      return yield* sql`
        INSERT INTO entries
          (id, channel_id, kind, title, text, status, member, agent, environment_id, thread_id,
            reply_to, pull_requests, request, specialist_id, assigned_by, created_at, updated_at)
        VALUES (${yield* newId}, ${input.channelId}, 'work', ${input.title}, ${input.text},
          ${input.status}, ${member}, ${input.agent}, ${input.thread.environmentId},
          ${input.thread.threadId}, ${input.replyTo}, ${pullRequests},
          ${yield* encodeRequest(input.request)}, ${input.specialistId}, ${input.assignedBy},
          ${at}, ${at})
        ON CONFLICT (member, thread_id) DO UPDATE SET
          title = excluded.title, text = excluded.text, status = excluded.status,
          agent = excluded.agent, pull_requests = excluded.pull_requests,
          request = excluded.request,
          answer = CASE WHEN excluded.request IS NULL THEN entries.answer END,
          reply_to = COALESCE(entries.reply_to, excluded.reply_to),
          specialist_id = COALESCE(entries.specialist_id, excluded.specialist_id),
          assigned_by = COALESCE(entries.assigned_by, excluded.assigned_by),
          delivery = CASE
            WHEN COALESCE(entries.assigned_by, excluded.assigned_by) IS NOT NULL
              AND entries.status IN ('working', 'waiting')
              AND excluded.status NOT IN ('working', 'waiting') THEN 'pending'
            ELSE entries.delivery END,
          updated_at = excluded.updated_at
        RETURNING ${entryColumns}
      `.pipe(Effect.flatMap(announceEntry));
    }, internal),
    entry,
    recordAnswer: Effect.fn("TeamSpaceStore.recordAnswer")(function* (id, request, answer) {
      return yield* sql`
        UPDATE entries SET answer = ${yield* encodeAnswer(answer)}, request = CASE
          WHEN json_extract(request, '$.id') <> ${request.id} THEN request END
        WHERE id = ${id} RETURNING ${entryColumns}
      `.pipe(Effect.flatMap(announceEntry));
    }, internal),
    search: Effect.fn("TeamSpaceStore.search")(function* ({ query, channelId }) {
      const asked = searchWords(query);
      const named =
        channelId === undefined
          ? (yield* channels).find((channel) => asked.includes(channel.name))
          : undefined;
      const within = channelId ?? named?.id ?? null;
      const words = asked.filter((word) => word !== named?.name);
      if (words.length === 0) {
        if (within === null) return [];
        const latest = yield* sql`
          SELECT ${entryColumns} FROM entries WHERE channel_id = ${within}
          ORDER BY status = 'open' DESC, position DESC LIMIT ${SEARCH_LIMIT}
        `.pipe(Effect.flatMap(decodeEntries));
        return latest.map(toEntry);
      }
      const matching = (expression: string) =>
        sql`
          SELECT ${entryColumns} FROM entries_search
          JOIN entries ON entries.position = entries_search.rowid
          WHERE entries_search MATCH ${expression} AND (${within} IS NULL OR channel_id = ${within})
          ORDER BY rank LIMIT ${SEARCH_LIMIT}
        `.pipe(Effect.flatMap(decodeEntries));
      const exact = yield* matching(prefixes(words, " AND "));
      const rows = exact.length > 0 ? exact : yield* matching(prefixes(words, " OR "));
      return rows.map(toEntry);
    }, internal),
  });
});

export const layer = (filename: string) =>
  Layer.effect(TeamSpaceStore, make.pipe(Effect.retry(OPEN_RETRY))).pipe(
    Layer.provideMerge(TeamCatalogStore.layer),
    Layer.provide(NodeSqliteClient.layer({ filename })),
  );
