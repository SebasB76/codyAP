import type { TeamChannel } from "@t3tools/contracts/teamSpace";
import { T, useGT } from "gt-react";
import { BotIcon, HashIcon, SignpostIcon, SquareCheckIcon, TargetIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { TeamComposerMode } from "./team.logic";

function FirstStep({
  icon,
  title,
  description,
  onClick,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly description: string;
  readonly onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full cursor-pointer items-start gap-3 rounded-lg px-3 py-3 text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
      >
        {icon}
        <span className="min-w-0">
          <span className="block text-sm font-medium">{title}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>
        </span>
      </button>
    </li>
  );
}

export function TeamEmptyChannel({
  channel,
  onlyChannel,
  onStart,
  onNewChannel,
}: {
  readonly channel: TeamChannel;
  readonly onlyChannel: boolean;
  readonly onStart: (mode: TeamComposerMode | null, text?: string) => void;
  readonly onNewChannel: () => void;
}) {
  const gt = useGT();
  const name = channel.name;
  return (
    <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center px-3 py-8">
      <h2 className="px-3 text-lg font-semibold">{gt`Start #${{ name }}`}</h2>
      <p className="mt-1 px-3 text-sm text-muted-foreground">
        <T>Pick one. The rest of the team sees it right away.</T>
      </p>
      <ul className="mt-4">
        {onlyChannel ? (
          <FirstStep
            icon={<HashIcon aria-hidden />}
            title={gt`Add your first project`}
            description={gt`Give it a channel. Agents that work on its repository show up there.`}
            onClick={onNewChannel}
          />
        ) : null}
        <FirstStep
          icon={<TargetIcon aria-hidden />}
          title={gt`Give Cody a goal`}
          description={gt`It splits the work between the specialists and brings you what is left to decide.`}
          onClick={() => onStart(null, "@cody ")}
        />
        <FirstStep
          icon={<BotIcon aria-hidden />}
          title={gt`Ask your agent`}
          description={gt`It works with your own subscription and answers here, for everyone.`}
          onClick={() => onStart("ask")}
        />
        <FirstStep
          icon={<SignpostIcon aria-hidden />}
          title={gt`Write down a decision`}
          description={gt`Every teammate's agent reads it before it works.`}
          onClick={() => onStart("decision")}
        />
        {onlyChannel ? null : (
          <FirstStep
            icon={<SquareCheckIcon aria-hidden />}
            title={gt`Leave a task`}
            description={gt`It stays on the list until someone finishes it.`}
            onClick={() => onStart("task")}
          />
        )}
      </ul>
    </div>
  );
}
