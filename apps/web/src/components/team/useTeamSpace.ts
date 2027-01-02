import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { TeamChannelId, TeamSpaceSnapshot } from "@t3tools/contracts/teamSpace";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useEnvironmentConnected } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { localDay, neededCount, teamNow, type TeamSeenEntries, unreadChannels } from "./team.logic";

const SeenEntries = Schema.Record(Schema.String, Schema.String);
const NOTHING_SEEN: TeamSeenEntries = {};

const seenKey = (environmentId: EnvironmentId | null) => `t3code.teamSeen:${environmentId ?? ""}`;

export function useTeamSpace(environmentId: EnvironmentId) {
  const live = useEnvironmentQuery(serverEnvironment.teamSpaceLive({ environmentId, input: {} }));
  const serverConnected = useEnvironmentConnected(environmentId);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const online = serverConnected && live.data?.connected === true;
  return {
    space: live.data?.space ?? null,
    loading: live.data === null && live.error === null,
    error: live.error,
    online,
    canWrite: online && canOperate,
  };
}

export function useUnreadChannels(environmentId: EnvironmentId | null) {
  const live = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.teamSpaceLive({ environmentId, input: {} }),
  );
  const [seen] = useLocalStorage(seenKey(environmentId), NOTHING_SEEN, SeenEntries);
  const space = live.data?.space;
  return space ? unreadChannels(space, seen) : new Set<TeamChannelId>();
}

export function useTeamNow(environmentId: EnvironmentId, space: TeamSpaceSnapshot) {
  const [seen] = useLocalStorage(seenKey(environmentId), NOTHING_SEEN, SeenEntries);
  return teamNow(space, seen, localDay(new Date(useNowMinute())));
}

export function useTeamNeedsSomeone(environmentId: EnvironmentId | null) {
  const live = useEnvironmentQuery(
    environmentId === null ? null : serverEnvironment.teamSpaceLive({ environmentId, input: {} }),
  );
  const [seen] = useLocalStorage(seenKey(environmentId), NOTHING_SEEN, SeenEntries);
  const today = localDay(new Date(useNowMinute()));
  const space = live.data?.space;
  return space ? neededCount(teamNow(space, seen, today)) > 0 : false;
}

export function useMarkChannelSeen(
  environmentId: EnvironmentId,
  channelId: TeamChannelId,
  latestAt: string,
) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves what the reader has seen when entries arrive or the tab becomes visible again
  useEffect(() => {
    const markSeen = () => {
      if (latestAt === "" || document.visibilityState !== "visible") return;
      const key = seenKey(environmentId);
      const seen = readLocalStorageValue(key, NOTHING_SEEN, SeenEntries);
      if ((seen[channelId] ?? "") >= latestAt) return;
      writeLocalStorageValue(key, { ...seen, [channelId]: latestAt }, NOTHING_SEEN, SeenEntries);
    };
    markSeen();
    document.addEventListener("visibilitychange", markSeen);
    return () => document.removeEventListener("visibilitychange", markSeen);
  }, [environmentId, channelId, latestAt]);
}
