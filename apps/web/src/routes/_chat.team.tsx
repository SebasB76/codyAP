import { createFileRoute } from "@tanstack/react-router";

import { TeamPage, type TeamSearch } from "../components/team/TeamPage";

const readParam = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

const VIEWS = ["now", "customers", "specialist"] as const;

export const Route = createFileRoute("/_chat/team")({
  validateSearch: (raw: Record<string, unknown>): TeamSearch => ({
    env: readParam(raw.env),
    channel: readParam(raw.channel),
    entry: readParam(raw.entry),
    view: VIEWS.find((view) => view === raw.view),
    specialist: readParam(raw.specialist),
  }),
  component: TeamPage,
});
