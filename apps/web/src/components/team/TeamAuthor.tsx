import type { TeamEntry } from "@t3tools/contracts/teamSpace";
import { useMessages } from "gt-react";

import { TeamAgentIcon, teamAuthorName } from "./teamAgents";
import { TeamMemberAvatar } from "./TeamAvatar";
import { useTeamContext } from "./teamContext";
import { SpecialistFace, specialistLabel } from "./teamSpecialists";

type Authored = Pick<TeamEntry, "author" | "specialistId">;

export function useEntrySpecialist({ author, specialistId }: Authored) {
  const { specialists } = useTeamContext();
  return author.agent === null ? undefined : specialists.find(({ id }) => id === specialistId);
}

export function useEntryAuthorName(entry: Authored) {
  const m = useMessages();
  const { me } = useTeamContext();
  const specialist = useEntrySpecialist(entry);
  return specialist === undefined
    ? teamAuthorName(entry.author, me, m)
    : `${specialistLabel(specialist, m)} · ${entry.author.member}`;
}

export function TeamAuthorName({ entry }: { readonly entry: Authored }) {
  return useEntryAuthorName(entry);
}

export function TeamAuthorIcon({ entry }: { readonly entry: Authored }) {
  const specialist = useEntrySpecialist(entry);
  return specialist === undefined ? (
    <TeamAgentIcon agent={entry.author.agent ?? ""} />
  ) : (
    <SpecialistFace role={specialist.role} size="sm" />
  );
}

export function TeamAuthorAvatar({ entry }: { readonly entry: Authored }) {
  const specialist = useEntrySpecialist(entry);
  if (specialist !== undefined) return <SpecialistFace role={specialist.role} />;
  return entry.author.agent === null ? (
    <TeamMemberAvatar name={entry.author.member} />
  ) : (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-card">
      <TeamAgentIcon agent={entry.author.agent} />
    </span>
  );
}
