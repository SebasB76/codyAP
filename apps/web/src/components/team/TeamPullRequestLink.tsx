import type { TeamPullRequest } from "@t3tools/contracts/teamSpace";
import { useMessages } from "gt-react";

import { cn } from "../../lib/utils";
import { textDirection } from "../../textDirection";
import { PULL_REQUEST_STATE_PRESENTATION } from "../pullRequest/pullRequestIcons";
import { Badge } from "../ui/badge";

const presentationOf = (state: string | null) =>
  state !== null && Object.hasOwn(PULL_REQUEST_STATE_PRESENTATION, state)
    ? PULL_REQUEST_STATE_PRESENTATION[state as keyof typeof PULL_REQUEST_STATE_PRESENTATION]
    : null;

export function TeamPullRequestIcon({ state }: { readonly state: string | null }) {
  const m = useMessages();
  const presentation = presentationOf(state);
  const Icon = (presentation ?? PULL_REQUEST_STATE_PRESENTATION.open).Icon;
  return (
    <Icon
      role="img"
      aria-label={presentation ? m(presentation.label) : undefined}
      aria-hidden={presentation === null}
      className={cn("size-3.5 shrink-0", presentation?.toneClassName ?? "text-muted-foreground")}
    />
  );
}

export function TeamPullRequestChip({ pullRequest }: { readonly pullRequest: TeamPullRequest }) {
  const m = useMessages();
  const presentation = presentationOf(pullRequest.state);
  return (
    <Badge
      size="lg"
      variant="outline"
      className="max-w-full"
      render={<a href={pullRequest.url} target="_blank" rel="noreferrer" />}
    >
      <TeamPullRequestIcon state={pullRequest.state} />
      <span className="shrink-0 tabular-nums">#{pullRequest.number}</span>
      {pullRequest.title === null ? null : (
        <span
          dir={textDirection(pullRequest.title)}
          className="max-w-64 min-w-0 truncate font-normal text-muted-foreground"
        >
          {pullRequest.title}
        </span>
      )}
      {presentation === null ? null : (
        <span aria-hidden className={cn("shrink-0 font-normal", presentation.toneClassName)}>
          {m(presentation.label)}
        </span>
      )}
    </Badge>
  );
}
