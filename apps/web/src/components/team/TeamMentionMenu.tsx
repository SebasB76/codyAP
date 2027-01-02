import type { TeamMember, TeamSpecialist } from "@t3tools/contracts/teamSpace";
import { msg, useGT } from "gt-react";
import { BotIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/utils";
import { matchesMention } from "./team.logic";
import { TeamMemberAvatar } from "./TeamAvatar";
import {
  SpecialistFace,
  specialistLabel,
  specialistMention,
  specialistSummary,
} from "./teamSpecialists";

export interface MentionOption {
  readonly key: string;
  readonly insert: string;
  readonly label: string;
  readonly detail: string;
  readonly icon: ReactNode;
}

export const matchingMentions = (
  typed: string,
  {
    specialists,
    members,
    me,
  }: {
    readonly specialists: ReadonlyArray<TeamSpecialist>;
    readonly members: ReadonlyArray<TeamMember>;
    readonly me: string;
  },
  resolve: MessageResolver,
): ReadonlyArray<MentionOption> => [
  ...specialists
    .toSorted((a, b) => Number(b.active) - Number(a.active))
    .map((specialist) => ({ specialist, label: specialistLabel(specialist, resolve) }))
    .filter(({ specialist, label }) => matchesMention(typed, specialist.handle, label))
    .map(({ specialist, label }) => ({
      key: specialist.id,
      insert: specialistMention(specialist, resolve),
      label,
      detail: specialistSummary(specialist, resolve),
      icon: <SpecialistFace role={specialist.role} resting={!specialist.active} />,
    })),
  ...members
    .filter(({ name }) => name !== me && matchesMention(typed, name))
    .map(({ name }) => ({
      key: `member:${name}`,
      insert: name,
      label: name,
      detail: resolve(msg("Sees it under Right now")),
      icon: <TeamMemberAvatar name={name} />,
    })),
  ...(matchesMention(typed, "agent")
    ? [
        {
          key: "agent",
          insert: "agent",
          label: resolve(msg("Your agent")),
          detail: resolve(msg("Works on it without a role")),
          icon: (
            <span className="flex size-7 items-center justify-center">
              <BotIcon aria-hidden className="size-4 text-muted-foreground" />
            </span>
          ),
        },
      ]
    : []),
];

export function TeamMentionMenu({
  options,
  highlighted,
  onPick,
}: {
  readonly options: ReadonlyArray<MentionOption>;
  readonly highlighted: number;
  readonly onPick: (option: MentionOption) => void;
}) {
  const gt = useGT();
  if (options.length === 0) return null;
  return (
    <ul
      id="team-mentions"
      role="listbox"
      aria-label={gt`Who to call`}
      className="absolute inset-x-0 bottom-full z-20 mb-2 max-h-80 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
    >
      {options.map((option, index) => (
        <li
          key={option.key}
          id={`team-mention-${index}`}
          role="option"
          aria-selected={index === highlighted}
          ref={(element) => {
            if (index === highlighted) element?.scrollIntoView({ block: "nearest" });
          }}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => onPick(option)}
          className={cn(
            "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent/50",
            index === highlighted && "bg-accent",
          )}
        >
          {option.icon}
          <span className="min-w-0">
            <span dir="auto" className="block truncate text-sm font-medium">
              {option.label}
            </span>
            <span className="block truncate text-xs text-muted-foreground">{option.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
