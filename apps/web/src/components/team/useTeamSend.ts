import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { TeamChannelId, TeamSpecialistId } from "@t3tools/contracts/teamSpace";
import { useMessages } from "gt-react";

import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import type { TeamComposerMode } from "./team.logic";
import { changeTeamDraft, type TeamDraftFile, teamDraftKey, uploadedFiles } from "./teamDraftStore";
import { teamFailure } from "./teamErrors";

const SLOW_SEND_MS = 800;

export interface TeamSendRequest {
  readonly mode: TeamComposerMode;
  readonly written: string;
  readonly text: string;
  readonly model: ModelSelection | null;
  readonly specialistId: TeamSpecialistId | null;
  readonly files: ReadonlyArray<TeamDraftFile>;
}

export function useTeamSend(environmentId: EnvironmentId, channelId: TeamChannelId) {
  const m = useMessages();
  const post = useAtomCommand(serverEnvironment.postToTeam);
  const askAgent = useAtomCommand(serverEnvironment.askTeamAgent);
  const key = teamDraftKey(environmentId, channelId);
  const announceWhenSlow = (text: string) => {
    const slow = { startedAt: performance.now(), text };
    const timer = window.setTimeout(
      () => changeTeamDraft(key, ({ slowSends }) => ({ slowSends: [...slowSends, slow] })),
      SLOW_SEND_MS,
    );
    return () => {
      window.clearTimeout(timer);
      changeTeamDraft(key, ({ slowSends }) => ({
        slowSends: slowSends.filter((send) => send !== slow),
      }));
    };
  };
  return async ({ mode, written, text, model, specialistId, files }: TeamSendRequest) => {
    const asking = mode === "ask" ? 1 : 0;
    const settled = asking === 1 ? null : announceWhenSlow(text);
    const attached = uploadedFiles(files);
    changeTeamDraft(key, (draft) => ({
      text: "",
      files: [],
      mode: null,
      error: null,
      starting: draft.starting + asking,
    }));
    const result =
      mode === "ask"
        ? await askAgent({
            environmentId,
            input: {
              channelId,
              text,
              files: attached,
              ...(model === null ? {} : { modelSelection: model }),
              ...(specialistId === null ? {} : { specialistId }),
            },
          })
        : await post({ environmentId, input: { channelId, kind: mode, text, files: attached } });
    settled?.();
    const error = teamFailure(result, m);
    changeTeamDraft(key, (draft) => ({
      starting: draft.starting - asking,
      ...(error === null
        ? {}
        : {
            error,
            mode,
            files: [...files, ...draft.files],
            text: draft.text.trim() === "" ? written : `${written}\n\n${draft.text}`,
          }),
    }));
  };
}
