import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type { TeamAuthor } from "@t3tools/contracts/teamSpace";
import { msg } from "gt-react";
import { BotIcon } from "lucide-react";

import type { MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";

const DRIVERS = Object.entries(PROVIDER_DISPLAY_NAMES)
  .map(([driver, name]) => ({ driver: ProviderDriverKind.make(driver), name: name ?? driver }))
  .toSorted((a, b) => b.driver.length - a.driver.length);

const driverOf = (instanceId: string) =>
  DRIVERS.find(({ driver }) => instanceId.toLowerCase().startsWith(driver.toLowerCase()));

export const teamAuthorName = (author: TeamAuthor, me: string, resolve: MessageResolver) => {
  if (author.agent === null) return author.member;
  const agent = driverOf(author.agent)?.name;
  if (agent === undefined) {
    return author.member === me
      ? resolve(msg("Your agent"))
      : resolve(msg`${{ member: author.member }}'s agent`);
  }
  return author.member === me
    ? resolve(msg({ context: "the user's own Claude or Codex" })`Your ${{ agent }}`)
    : resolve(
        msg({
          context: "a teammate's Claude or Codex",
        })`${{ member: author.member }}'s ${{ agent }}`,
      );
};

export function TeamAgentIcon({
  agent,
  className,
}: {
  readonly agent: string;
  readonly className?: string;
}) {
  const driver = driverOf(agent);
  return driver === undefined ? (
    <BotIcon aria-hidden className={cn("size-4 shrink-0 text-muted-foreground", className)} />
  ) : (
    <ProviderInstanceIcon
      driverKind={driver.driver}
      displayName={driver.name}
      iconClassName={cn("size-4", className)}
    />
  );
}
