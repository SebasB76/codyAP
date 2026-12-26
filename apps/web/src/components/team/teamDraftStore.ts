import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { create } from "zustand";

import type { TeamComposerMode } from "./team.logic";

export interface TeamSlowSend {
  readonly startedAt: number;
  readonly text: string;
}

export interface TeamDraft {
  readonly text: string;
  readonly mode: TeamComposerMode | null;
  readonly model: ModelSelection | null;
  readonly error: string | null;
  readonly starting: number;
  readonly slowSends: ReadonlyArray<TeamSlowSend>;
}

const EMPTY_DRAFT: TeamDraft = {
  text: "",
  mode: null,
  model: null,
  error: null,
  starting: 0,
  slowSends: [],
};

const useTeamDraftStore = create<{ readonly drafts: Readonly<Record<string, TeamDraft>> }>(() => ({
  drafts: {},
}));

export const teamDraftKey = (environmentId: string, channelId: string) =>
  `${environmentId}:${channelId}`;

export const useTeamDraft = (key: string) =>
  useTeamDraftStore((state) => state.drafts[key] ?? EMPTY_DRAFT);

export const changeTeamDraft = (key: string, change: (draft: TeamDraft) => Partial<TeamDraft>) =>
  useTeamDraftStore.setState(({ drafts }) => {
    const draft = drafts[key] ?? EMPTY_DRAFT;
    return { drafts: { ...drafts, [key]: { ...draft, ...change(draft) } } };
  });
