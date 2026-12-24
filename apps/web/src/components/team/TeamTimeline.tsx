import type { TeamEntry } from "@t3tools/contracts/teamSpace";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { Button } from "../ui/button";
import { buildTimeline, recentDays, type TeamTimelineDay } from "./team.logic";
import { TeamEntryRow } from "./TeamEntryRow";

const PAGE_ROWS = 60;

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

function DayDivider({ day }: { readonly day: TeamTimelineDay }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const now = new Date(useNowMinute());
  const date = new Date(day.at);
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const label =
    daysAgo === 0
      ? gt({ context: "day of a message" })`Today`
      : daysAgo === 1
        ? gt({ context: "day of a message" })`Yesterday`
        : new Intl.DateTimeFormat(locale, {
            weekday: "long",
            day: "numeric",
            month: "long",
            ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
          }).format(date);
  return (
    <h3 className="mt-5 mb-1 flex items-center gap-3 px-3 text-xs font-medium text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
      {label}
    </h3>
  );
}

export function TeamTimeline({
  entries,
  focusId,
  focusKey,
  onExpand,
}: {
  readonly entries: ReadonlyArray<TeamEntry>;
  readonly focusId: string | undefined;
  readonly focusKey: string;
  readonly onExpand: () => void;
}) {
  const [limit, setLimit] = useState(PAGE_ROWS);
  const { days, hidden } = recentDays(buildTimeline(entries), limit, focusId);
  return (
    <div className="mx-auto w-full max-w-(--chat-content-max-width) pb-3">
      {hidden > 0 ? (
        <div className="flex justify-center pt-4">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onExpand();
              setLimit(limit + PAGE_ROWS);
            }}
          >
            <T>Show earlier messages</T>
          </Button>
        </div>
      ) : null}
      {days.map((day) => (
        <section key={day.key}>
          <DayDivider day={day} />
          <ol>
            {day.rows.map((row) => {
              const focused =
                row.entry.id === focusId || row.work.some((entry) => entry.id === focusId);
              return (
                <TeamEntryRow
                  key={focused ? `${row.entry.id}:${focusKey}` : row.entry.id}
                  row={row}
                  focusId={focusId}
                  onExpand={onExpand}
                />
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
