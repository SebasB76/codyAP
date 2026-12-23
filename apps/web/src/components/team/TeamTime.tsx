import { useMessages } from "gt-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import {
  formatDateTimeTimestamp,
  formatDayAwareTimestamp,
  formatShortTimestamp,
} from "../../timestampFormat";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function TeamTime({
  at,
  withDate = false,
}: {
  readonly at: string;
  readonly withDate?: boolean;
}) {
  const m = useMessages();
  const now = Date.parse(useNowMinute());
  const format = useClientSettings((settings) => settings.timestampFormat);
  return (
    <SharedTooltipTrigger
      render={
        <time
          dateTime={at}
          className="shrink-0 text-xs font-normal whitespace-nowrap text-muted-foreground tabular-nums"
        />
      }
      label={formatDateTimeTimestamp(at, format)}
    >
      {withDate
        ? formatDayAwareTimestamp(at, format, now, undefined, m)
        : formatShortTimestamp(at, format)}
    </SharedTooltipTrigger>
  );
}
