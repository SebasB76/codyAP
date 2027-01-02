import type {
  TeamChannelId,
  TeamCustomer,
  TeamCustomerDetails,
  TeamCustomerStage,
} from "@t3tools/contracts/teamSpace";
import { T, useGT, useMessages } from "gt-react";
import { type ReactNode, useId, useState } from "react";

import { readLocalApi } from "../../localApi";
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
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { useTeamContext } from "./teamContext";
import { CUSTOMER_STAGES, stageLabel } from "./teamCustomerStages";
import { teamFailure } from "./teamErrors";

const NOBODY = "";

const EMPTY: TeamCustomerDetails = {
  name: "",
  stage: "lead",
  phone: null,
  place: null,
  objection: null,
  nextStep: null,
  nextStepOn: null,
  nextStepBy: null,
  source: null,
  notes: "",
};

const detailsOf = ({
  name,
  stage,
  phone,
  place,
  objection,
  nextStep,
  nextStepOn,
  nextStepBy,
  source,
  notes,
}: TeamCustomer): TeamCustomerDetails => ({
  name,
  stage,
  phone,
  place,
  objection,
  nextStep,
  nextStepOn,
  nextStepBy,
  source,
  notes,
});

const filled = (value: string | null) => (value?.trim() ? value.trim() : null);

const cleaned = (details: TeamCustomerDetails): TeamCustomerDetails => ({
  ...details,
  name: details.name.trim(),
  phone: filled(details.phone),
  place: filled(details.place),
  objection: filled(details.objection),
  nextStep: filled(details.nextStep),
  nextStepOn: filled(details.nextStepOn),
  source: filled(details.source),
  notes: details.notes.trim(),
});

function Field({
  id,
  label,
  children,
}: {
  readonly id: string;
  readonly label: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label id={`${id}-label`} htmlFor={id}>
        {label}
      </Label>
      {children}
    </div>
  );
}

function CustomerForm({
  customer,
  channelId,
  onDone,
}: {
  readonly customer: TeamCustomer | null;
  readonly channelId: TeamChannelId;
  readonly onDone: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const { environmentId, canWrite, channels, members } = useTeamContext();
  const saveCustomer = useAtomCommand(serverEnvironment.saveTeamCustomer);
  const removeCustomer = useAtomCommand(serverEnvironment.removeTeamCustomer);
  const [details, setDetails] = useState(customer === null ? EMPTY : detailsOf(customer));
  const [channel, setChannel] = useState(channelId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (changes: Partial<TeamCustomerDetails>) => {
    setDetails({ ...details, ...changes });
    setError(null);
  };
  const nobody = gt({ context: "no person is in charge of the next step" })`Nobody`;

  const finish = async (work: Promise<Parameters<typeof teamFailure>[0]>) => {
    setSaving(true);
    const failure = teamFailure(await work, m);
    setSaving(false);
    setError(failure);
    if (failure === null) onDone();
  };
  const remove = async () => {
    if (customer === null) return;
    const confirmed = await readLocalApi()?.dialogs.confirm(
      gt`Delete this for the whole team? It cannot be undone.`,
      { variant: "destructive" },
    );
    if (confirmed) {
      await finish(removeCustomer({ environmentId, input: { id: customer.id } }));
    }
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void finish(
          saveCustomer({
            environmentId,
            input: { id: customer?.id ?? null, channelId: channel, details: cleaned(details) },
          }),
        );
      }}
    >
      <DialogHeader>
        <DialogTitle>{customer === null ? <T>New customer</T> : customer.name}</DialogTitle>
        <DialogDescription>
          <T>The whole team and its agents read this before the next visit.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <fieldset disabled={!canWrite || saving} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <Field id={`${id}-name`} label={<T context="the name of a customer">Name</T>}>
            <Input
              id={`${id}-name`}
              value={details.name}
              maxLength={120}
              autoFocus={customer === null}
              onChange={(event) => change({ name: event.target.value })}
            />
          </Field>
          <Field id={`${id}-stage`} label={<T context="how far a sale is">Stage</T>}>
            <Select
              value={details.stage}
              onValueChange={(stage) => {
                if (stage !== null) change({ stage: stage as TeamCustomerStage });
              }}
            >
              <SelectTrigger id={`${id}-stage`} aria-labelledby={`${id}-stage-label`}>
                <SelectValue>{stageLabel(details.stage, m)}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {CUSTOMER_STAGES.map((stage) => (
                  <SelectItem key={stage} value={stage}>
                    {stageLabel(stage, m)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </Field>
          <Field id={`${id}-channel`} label={<T>Project</T>}>
            <Select
              value={channel}
              onValueChange={(next) => {
                if (next !== null) setChannel(next as TeamChannelId);
              }}
            >
              <SelectTrigger id={`${id}-channel`} aria-labelledby={`${id}-channel-label`}>
                <SelectValue>{`#${channels.find((one) => one.id === channel)?.name ?? ""}`}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {channels.map((one) => (
                  <SelectItem key={one.id} value={one.id}>
                    {`#${one.name}`}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </Field>
          <Field id={`${id}-phone`} label={<T>WhatsApp</T>}>
            <Input
              id={`${id}-phone`}
              type="tel"
              dir="ltr"
              value={details.phone ?? ""}
              maxLength={40}
              placeholder={gt`With country code`}
              onChange={(event) => change({ phone: event.target.value })}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field id={`${id}-place`} label={<T>Address</T>}>
              <Input
                id={`${id}-place`}
                value={details.place ?? ""}
                maxLength={500}
                onChange={(event) => change({ place: event.target.value })}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id={`${id}-next`} label={<T>Next step</T>}>
              <Textarea
                rows={1}
                id={`${id}-next`}
                value={details.nextStep ?? ""}
                maxLength={500}
                onChange={(event) => change({ nextStep: event.target.value })}
              />
            </Field>
          </div>
          <Field
            id={`${id}-on`}
            label={<T context="date of the next step with a customer">When</T>}
          >
            <Input
              id={`${id}-on`}
              type="date"
              nativeInput
              value={details.nextStepOn ?? ""}
              onChange={(event) => change({ nextStepOn: event.target.value })}
            />
          </Field>
          <Field
            id={`${id}-by`}
            label={<T context="who does the next step with a customer">Who</T>}
          >
            <Select
              value={details.nextStepBy ?? NOBODY}
              onValueChange={(next) => change({ nextStepBy: next === NOBODY ? null : next })}
            >
              <SelectTrigger id={`${id}-by`} aria-labelledby={`${id}-by-label`}>
                <SelectValue>{details.nextStepBy ?? nobody}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value={NOBODY}>{nobody}</SelectItem>
                {members.map(({ name }) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field id={`${id}-objection`} label={<T>What holds them back</T>}>
              <Textarea
                rows={1}
                id={`${id}-objection`}
                value={details.objection ?? ""}
                maxLength={500}
                onChange={(event) => change({ objection: event.target.value })}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id={`${id}-notes`} label={<T context="free text about a customer">Notes</T>}>
              <Textarea
                id={`${id}-notes`}
                rows={3}
                value={details.notes}
                onChange={(event) => change({ notes: event.target.value })}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id={`${id}-source`} label={<T>Where this came from</T>}>
              <Input
                id={`${id}-source`}
                value={details.source ?? ""}
                maxLength={500}
                onChange={(event) => change({ source: event.target.value })}
              />
            </Field>
          </div>
        </fieldset>
        {error === null ? null : (
          <p role="alert" className="mt-3 text-xs text-destructive-foreground">
            {error}
          </p>
        )}
      </DialogPanel>
      <DialogFooter>
        {customer === null ? null : (
          <Button
            type="button"
            variant="ghost-destructive"
            disabled={!canWrite || saving}
            onClick={() => void remove()}
          >
            <T context="button, deletes a customer">Delete</T>
          </Button>
        )}
        <Button type="submit" disabled={!canWrite || saving || details.name.trim() === ""}>
          <T context="button, saves a customer">Save</T>
        </Button>
      </DialogFooter>
    </form>
  );
}

export function TeamCustomerDialog({
  open,
  onOpenChange,
  customer,
  channelId,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly customer: TeamCustomer | null;
  readonly channelId: TeamChannelId;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-xl">
        <CustomerForm
          customer={customer}
          channelId={channelId}
          onDone={() => onOpenChange(false)}
        />
      </DialogPopup>
    </Dialog>
  );
}
