import { TEAM_SPECIALIST_NAME_MAX, type TeamSpecialist } from "@t3tools/contracts/teamSpace";
import * as Equal from "effect/Equal";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { useId, useState } from "react";

import { readLocalApi } from "../../localApi";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button, InlineButton } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { ScrollArea } from "../ui/scroll-area";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { channelNameFrom } from "./team.logic";
import { useTeamContext } from "./teamContext";
import { reportFailure } from "./TeamEntryMenu";
import { teamFailure } from "./teamErrors";
import { NoteRow, PanelSection, WorkingRow } from "./TeamKnowledgePanel";
import { TeamModelPicker } from "./TeamModelPicker";
import { TeamRoutines } from "./TeamRoutines";
import {
  SpecialistFace,
  specialistLabel,
  specialistMention,
  specialistSummary,
} from "./teamSpecialists";
import { useTeamAgentModel } from "./useTeamAgentModel";

const LATEST_WORK = 8;

function SpecialistForm({ specialist }: { readonly specialist: TeamSpecialist | null }) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const navigate = useNavigate();
  const { environmentId, canWrite, channels } = useTeamContext();
  const save = useAtomCommand(serverEnvironment.saveTeamSpecialist);
  const [name, setName] = useState(specialist?.name ?? "");
  const [instructions, setInstructions] = useState(specialist?.instructions ?? "");
  const [model, setModel] = useState(specialist?.model ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agent = useTeamAgentModel({
    environmentId,
    channel: channels[0]!,
    picked: model,
    preferred: null,
    mention: null,
  });
  const custom = specialist === null || specialist.role === "custom";
  const typedName = name.trim();
  const handle = custom ? channelNameFrom(typedName) : specialist.handle;
  const changed =
    specialist === null ||
    typedName !== (specialist.name ?? "") ||
    instructions.trim() !== specialist.instructions ||
    !Equal.equals(model, specialist.model);
  const complete = handle !== "" && (!custom || instructions.trim() !== "");

  return (
    <form
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        const result = await save({
          environmentId,
          input: {
            id: specialist?.id ?? null,
            handle,
            name: typedName === "" ? null : typedName,
            instructions: instructions.trim(),
            model,
            active: specialist?.active ?? true,
          },
        });
        setSaving(false);
        setError(teamFailure(result, m));
        if (result._tag === "Success" && result.value.handle !== specialist?.handle) {
          void navigate({
            to: "/team",
            search: { env: environmentId, view: "specialist", specialist: result.value.handle },
          });
        }
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-name`}>
          <T context="the name of a team specialist">Name</T>
        </Label>
        <Input
          id={`${id}-name`}
          value={name}
          maxLength={TEAM_SPECIALIST_NAME_MAX}
          disabled={!canWrite}
          placeholder={
            specialist === null
              ? gt({ context: "example name of a team specialist" })`Design`
              : specialistLabel({ ...specialist, name: null }, m)
          }
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-instructions`}>
          <T>How you want it to work</T>
        </Label>
        <Textarea
          id={`${id}-instructions`}
          rows={5}
          value={instructions}
          disabled={!canWrite}
          placeholder={gt`For example: visit bakeries that close at 21:00 first, and never offer a discount.`}
          onChange={(event) => setInstructions(event.target.value)}
        />
        {custom ? null : (
          <p className="text-xs text-muted-foreground">
            <T>It already knows its job. Write here only what your team does differently.</T>
          </p>
        )}
      </div>
      <div className="flex flex-col items-start gap-1.5">
        <span className="text-sm font-medium">
          <T>Model</T>
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <TeamModelPicker environmentId={environmentId} agent={agent} onPick={setModel} />
          {model === null ? null : (
            <InlineButton
              type="button"
              tone="muted"
              touchTarget="padded"
              onClick={() => setModel(null)}
            >
              <T>Use the usual one</T>
            </InlineButton>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {model === null ? (
            <T>It uses the usual model of whoever calls it.</T>
          ) : (
            <T>If whoever calls it does not have this one, it uses their usual model.</T>
          )}
        </p>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-xs text-destructive-foreground">
          {error}
        </p>
      )}
      <Button type="submit" size="sm" disabled={!canWrite || saving || !changed || !complete}>
        {specialist === null ? (
          <T>Create specialist</T>
        ) : (
          <T context="button, saves a specialist's settings">Save</T>
        )}
      </Button>
    </form>
  );
}

function ActiveSwitch({ specialist }: { readonly specialist: TeamSpecialist }) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const { environmentId, canWrite } = useTeamContext();
  const save = useAtomCommand(serverEnvironment.saveTeamSpecialist);
  if (specialist.role === "lead") return null;
  const { role: _role, active, ...rest } = specialist;
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
      <div>
        <Label htmlFor={id}>
          <T>Works on its own</T>
        </Label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {active ? (
            <T>Cody gives it work and its routines run.</T>
          ) : (
            <T>It only answers when someone calls it.</T>
          )}
        </p>
      </div>
      <Switch
        id={id}
        checked={active}
        disabled={!canWrite}
        onCheckedChange={async (next) => {
          const result = await save({ environmentId, input: { ...rest, active: next } });
          reportFailure(gt`Could not save the change`, teamFailure(result, m));
        }}
      />
    </div>
  );
}

function RemoveSpecialist({ specialist }: { readonly specialist: TeamSpecialist }) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const { environmentId, canWrite } = useTeamContext();
  const remove = useAtomCommand(serverEnvironment.removeTeamSpecialist);
  if (specialist.role !== "custom") return null;
  return (
    <Button
      size="sm"
      variant="destructive-outline"
      disabled={!canWrite}
      onClick={async () => {
        const confirmed = await readLocalApi()?.dialogs.confirm(
          gt`Delete this specialist and its routines for the whole team?`,
          { variant: "destructive" },
        );
        if (!confirmed) return;
        const result = await remove({ environmentId, input: { id: specialist.id } });
        reportFailure(gt`Could not delete it`, teamFailure(result, m));
        if (result._tag === "Success") {
          void navigate({ to: "/team", search: { env: environmentId } });
        }
      }}
    >
      <T>Delete specialist</T>
    </Button>
  );
}

export function TeamSpecialistPage({ specialist }: { readonly specialist: TeamSpecialist | null }) {
  const gt = useGT();
  const m = useMessages();
  const { entries, channels } = useTeamContext();
  const label = specialist === null ? gt`New specialist` : specialistLabel(specialist, m);
  const own = entries.toReversed().filter(({ specialistId }) => specialistId === specialist?.id);
  const memories = own.filter(({ kind, status }) => kind === "memory" && status === "open");
  const work = own.filter(({ kind }) => kind === "work").slice(0, LATEST_WORK);
  return (
    <ScrollArea className="min-h-0 flex-1">
      <section aria-label={label} className="mx-auto w-full max-w-2xl space-y-6 px-4 pt-6 pb-10">
        <header className="flex items-center gap-3">
          <SpecialistFace role={specialist?.role ?? "custom"} size="lg" />
          <div className="min-w-0">
            <h2 dir="auto" className="truncate text-lg font-semibold">
              {label}
            </h2>
            <p className="text-sm text-muted-foreground">
              {specialist === null ? (
                <T>A new role for work that repeats.</T>
              ) : (
                specialistSummary(specialist, m)
              )}
            </p>
          </div>
        </header>
        {specialist === null ? null : (
          <>
            <p className="text-sm text-muted-foreground">
              <T>
                Call it from any channel with <Var>{`@${specialistMention(specialist, m)}`}</Var>.
                It works with the account of whoever calls it.
              </T>
            </p>
            <ActiveSwitch specialist={specialist} />
          </>
        )}
        <SpecialistForm key={specialist?.id ?? "new"} specialist={specialist} />
        {specialist === null ? null : (
          <div className="-mx-2">
            <TeamRoutines specialist={specialist} />
            <PanelSection title={<T>What it remembers</T>} count={memories.length}>
              {memories.length === 0 ? (
                <p className="px-2 text-xs text-muted-foreground">
                  <T>Correct it in a reply. What matters for next time stays here, per project.</T>
                </p>
              ) : (
                <ul>
                  {memories.map((entry) => (
                    <NoteRow
                      key={entry.id}
                      entry={entry}
                      place={channels.find(({ id }) => id === entry.channelId)?.name}
                    />
                  ))}
                </ul>
              )}
            </PanelSection>
            {work.length === 0 ? null : (
              <PanelSection title={<T>Latest work</T>} count={0}>
                <ul>
                  {work.map((entry) => (
                    <WorkingRow key={entry.id} entry={entry} />
                  ))}
                </ul>
              </PanelSection>
            )}
          </div>
        )}
        {specialist === null ? null : <RemoveSpecialist specialist={specialist} />}
      </section>
    </ScrollArea>
  );
}
