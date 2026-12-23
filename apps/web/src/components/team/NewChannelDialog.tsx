import type { TeamChannel } from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages } from "gt-react";
import { HashIcon } from "lucide-react";
import { useId, useState } from "react";

import { useProjects } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import {
  availableRepositories,
  channelNameFrom,
  repositoryShortName,
  typedChannelName,
} from "./team.logic";
import { useTeamContext } from "./teamContext";
import { teamFailure } from "./teamErrors";

const NO_REPOSITORY = "";

function NewChannelForm({
  channels,
  onCreated,
}: {
  readonly channels: ReadonlyArray<TeamChannel>;
  readonly onCreated: (channel: TeamChannel) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const { environmentId, canWrite } = useTeamContext();
  const createChannel = useAtomCommand(serverEnvironment.createTeamChannel);
  const repositories = availableRepositories(useProjects(), channels);
  const [repositoryKey, setRepositoryKey] = useState(NO_REPOSITORY);
  const [typedName, setTypedName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const repository = repositories.find(({ key }) => key === repositoryKey) ?? null;
  const suggested = repository === null ? "" : channelNameFrom(repositoryShortName(repository));
  const shownName = typedName ?? suggested;
  const name = channelNameFrom(shownName);

  const submit = async () => {
    if (name === "" || saving || !canWrite) return;
    setSaving(true);
    setError(null);
    const result = await createChannel({ environmentId, input: { name, repository } });
    setSaving(false);
    if (result._tag === "Success") onCreated(result.value);
    else setError(teamFailure(result, m));
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>New channel</T>
        </DialogTitle>
        <DialogDescription>
          <T>
            Agents that work on its repository show up here and read the channel's decisions first.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label id={`${id}-repository`}>
              <T>Repository</T>
            </Label>
            <Select
              value={repositoryKey}
              itemToStringValue={(key) => key || "none"}
              onValueChange={(key) => setRepositoryKey(key ?? NO_REPOSITORY)}
            >
              <SelectTrigger aria-labelledby={`${id}-repository`}>
                <SelectValue>{repository?.name ?? gt`No repository`}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value={NO_REPOSITORY}>{gt`No repository`}</SelectItem>
                {repositories.map(({ key, name: repositoryName }) => (
                  <SelectItem key={key} value={key}>
                    {repositoryName}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-name`}>
              <T context="the name of a team channel">Name</T>
            </Label>
            <InputGroup>
              <InputGroupAddon>
                <HashIcon aria-hidden className="size-4" />
              </InputGroupAddon>
              <InputGroupInput
                id={`${id}-name`}
                value={shownName}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={gt({ context: "example name of a team channel" })`my-project`}
                aria-invalid={error !== null}
                aria-describedby={error === null ? undefined : `${id}-error`}
                onChange={(event) => {
                  setTypedName(typedChannelName(event.target.value));
                  setError(null);
                }}
              />
            </InputGroup>
            {error === null ? null : (
              <p id={`${id}-error`} role="alert" className="text-xs text-destructive-foreground">
                {error}
              </p>
            )}
          </div>
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button type="submit" disabled={name === "" || saving || !canWrite}>
          <T>Create channel</T>
        </Button>
      </DialogFooter>
    </form>
  );
}

export function NewChannelDialog({
  open,
  onOpenChange,
  channels,
  onCreated,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly channels: ReadonlyArray<TeamChannel>;
  readonly onCreated: (channel: TeamChannel) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-md">
        <NewChannelForm channels={channels} onCreated={onCreated} />
      </DialogPopup>
    </Dialog>
  );
}
