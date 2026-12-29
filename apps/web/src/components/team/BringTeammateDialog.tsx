import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { DialogWindow } from "../DialogWindow";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { bringTeammateDialog } from "./bringTeammateDialogState";
import { TeamMemberAvatar } from "./TeamAvatar";
import { teamFailure } from "./teamErrors";
import { useTeamSpace } from "./useTeamSpace";

function BringTeammateDialog({
  threadRef: { environmentId, threadId },
  onClose,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { space, canWrite } = useTeamSpace(environmentId);
  const bring = useAtomCommand(serverEnvironment.bringTeammate);
  const [bringing, setBringing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const others = space?.members.filter(({ name }) => name !== space.me) ?? [];
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>Bring in a teammate</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Your agent posts a summary in the project's channel and mentions them. This thread
              stays yours.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {others.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <T>Nobody else is on the team yet.</T>
            </p>
          ) : (
            <ul className="-mx-2">
              {others.map(({ name, online }) => (
                <li key={name}>
                  <button
                    type="button"
                    disabled={!canWrite || bringing !== null}
                    onClick={async () => {
                      setBringing(name);
                      const result = await bring({
                        environmentId,
                        input: { threadId, member: name },
                      });
                      setBringing(null);
                      const failure = teamFailure(result, m);
                      setError(failure);
                      if (failure !== null) return;
                      toastManager.add({
                        type: "success",
                        title: gt`Your agent is writing the summary for ${{ name }}`,
                      });
                      onClose();
                    }}
                    className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-start text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-64"
                  >
                    <TeamMemberAvatar name={name} />
                    <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
                      {name}
                    </span>
                    {bringing === name ? (
                      <Spinner />
                    ) : online ? (
                      <span className="text-xs text-success-foreground">
                        <T context="a person is connected">Online</T>
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error === null ? null : (
            <p role="alert" className="mt-2 text-xs text-destructive-foreground">
              {error}
            </p>
          )}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}

export function BringTeammateDialogHost() {
  const request = useAtomValue(bringTeammateDialog.atom);
  if (request === null) return null;
  const close = () => bringTeammateDialog.close(request);
  return (
    <DialogWindow key={request.id} onWindowClosed={close}>
      <BringTeammateDialog threadRef={request.threadRef} onClose={close} />
    </DialogWindow>
  );
}
