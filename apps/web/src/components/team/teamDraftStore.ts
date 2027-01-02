import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { TeamFile, TeamFileId } from "@t3tools/contracts/teamSpace";
import { create } from "zustand";

import type { TeamComposerMode } from "./team.logic";

export interface TeamSlowSend {
  readonly startedAt: number;
  readonly text: string;
}

export interface TeamDraftFile {
  readonly key: string;
  readonly name: string;
  readonly uploaded: TeamFile | null;
}

export interface TeamDraft {
  readonly text: string;
  readonly mode: TeamComposerMode | null;
  readonly model: ModelSelection | null;
  readonly files: ReadonlyArray<TeamDraftFile>;
  readonly error: string | null;
  readonly starting: number;
  readonly slowSends: ReadonlyArray<TeamSlowSend>;
}

const EMPTY_DRAFT: TeamDraft = {
  text: "",
  mode: null,
  model: null,
  files: [],
  error: null,
  starting: 0,
  slowSends: [],
};

const useTeamDraftStore = create<{ readonly drafts: Readonly<Record<string, TeamDraft>> }>(() => ({
  drafts: {},
}));

export const teamDraftKey = (environmentId: string, channelId: string) =>
  `${environmentId}:${channelId}`;

export const teamReplyKey = (environmentId: string, entryId: string) =>
  `${environmentId}:reply:${entryId}`;

export const useTeamDraft = (key: string) =>
  useTeamDraftStore((state) => state.drafts[key] ?? EMPTY_DRAFT);

export const changeTeamDraft = (key: string, change: (draft: TeamDraft) => Partial<TeamDraft>) =>
  useTeamDraftStore.setState(({ drafts }) => {
    const draft = drafts[key] ?? EMPTY_DRAFT;
    return { drafts: { ...drafts, [key]: { ...draft, ...change(draft) } } };
  });

export const readTeamDraft = (key: string) =>
  useTeamDraftStore.getState().drafts[key] ?? EMPTY_DRAFT;

export const uploadedFiles = (files: ReadonlyArray<TeamDraftFile>): ReadonlyArray<TeamFileId> =>
  files.flatMap(({ uploaded }) => (uploaded === null ? [] : [uploaded.id]));
