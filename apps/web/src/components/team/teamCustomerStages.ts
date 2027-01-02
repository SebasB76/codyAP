import type { TeamCustomerStage } from "@t3tools/contracts/teamSpace";
import { msg } from "gt-react";

import type { MessageResolver } from "../../i18n/messages";

export const CUSTOMER_STAGES: ReadonlyArray<TeamCustomerStage> = [
  "lead",
  "contacted",
  "interested",
  "won",
  "lost",
];

export const stageLabel = (stage: TeamCustomerStage, resolve: MessageResolver) => {
  switch (stage) {
    case "lead":
      return resolve(msg({ context: "stage of a customer" })`Not contacted`);
    case "contacted":
      return resolve(msg({ context: "stage of a customer" })`Contacted`);
    case "interested":
      return resolve(msg({ context: "stage of a customer" })`Interested`);
    case "won":
      return resolve(msg({ context: "stage of a customer" })`Customer`);
    case "lost":
      return resolve(msg({ context: "stage of a customer" })`Not interested`);
  }
};
