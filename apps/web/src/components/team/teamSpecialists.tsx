import type { TeamSpecialist, TeamSpecialistRole } from "@t3tools/contracts/teamSpace";
import { msg } from "gt-react";

import sales from "../../assets/hats/sales.svg";
import marketing from "../../assets/hats/marketing.svg";
import engineering from "../../assets/hats/engineering.svg";
import research from "../../assets/hats/research.svg";
import support from "../../assets/hats/support.svg";
import finance from "../../assets/hats/finance.svg";
import type { MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/utils";
import { channelNameFrom } from "./team.logic";
import { CodyapMark } from "../CodyapMark";

const HATS: Partial<Record<TeamSpecialistRole, string>> = {
  sales,
  marketing,
  engineering,
  research,
  support,
  finance,
};

export function SpecialistFace({
  role,
  size = "default",
  resting = false,
}: {
  readonly role: TeamSpecialistRole;
  readonly size?: "sm" | "default" | "lg";
  readonly resting?: boolean;
}) {
  const hat = HATS[role];
  return (
    <span
      aria-hidden
      className={cn(
        "relative block shrink-0",
        size === "sm" ? "size-5" : size === "lg" ? "size-12" : "size-7",
        resting && "opacity-50 grayscale",
      )}
    >
      <CodyapMark className="absolute start-[10%] top-[18%] w-4/5 [image-rendering:pixelated]" />
      {hat === undefined ? null : <img src={hat} alt="" className="absolute inset-0 size-full" />}
    </span>
  );
}

export const specialistLabel = (
  { name, role, handle }: Pick<TeamSpecialist, "name" | "role" | "handle">,
  resolve: MessageResolver,
): string => {
  if (name !== null) return name;
  switch (role) {
    case "lead":
      return resolve(msg("Cody"));
    case "sales":
      return resolve(msg({ context: "a team specialist" })`Sales`);
    case "marketing":
      return resolve(msg({ context: "a team specialist" })`Marketing`);
    case "engineering":
      return resolve(msg({ context: "a team specialist" })`Engineering`);
    case "research":
      return resolve(msg({ context: "a team specialist" })`Research`);
    case "support":
      return resolve(msg({ context: "a team specialist" })`Support`);
    case "finance":
      return resolve(msg({ context: "a team specialist" })`Finance`);
    case "custom":
      return handle;
  }
};

export const specialistSummary = (
  { role, instructions }: Pick<TeamSpecialist, "role" | "instructions">,
  resolve: MessageResolver,
): string => {
  switch (role) {
    case "lead":
      return resolve(
        msg("Splits a goal between the specialists and says what is left for the team to decide."),
      );
    case "sales":
      return resolve(msg("Finds customers, prepares visits and messages, and follows up."));
    case "marketing":
      return resolve(msg("Makes pages, one-pagers, posts and campaign texts."));
    case "engineering":
      return resolve(msg("Builds, tests and says which version is ready to show."));
    case "research":
      return resolve(msg("Compares competitors, prices and markets, with sources."));
    case "support":
      return resolve(msg("Prepares answers and guides, and reproduces reported problems."));
    case "finance":
      return resolve(msg("Works out costs, prices and what is owed."));
    case "custom":
      return instructions.split("\n")[0] ?? "";
  }
};

export const specialistMention = (specialist: TeamSpecialist, resolve: MessageResolver) =>
  channelNameFrom(specialistLabel(specialist, resolve)) || specialist.handle;
