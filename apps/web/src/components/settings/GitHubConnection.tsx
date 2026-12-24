import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SourceControlProviderDiscoveryItem } from "@t3tools/contracts/sourceControl";
import { T, useGT } from "gt-react";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { GitHubIcon } from "../Icons";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { SignInCodePrompt, useSourceControlSignIn } from "./SourceControlAppSignInSettings";

export function GitHubConnection({
  environmentId,
  item,
  onChanged,
  children,
}: {
  readonly environmentId: EnvironmentId;
  readonly item: SourceControlProviderDiscoveryItem;
  readonly onChanged: () => void;
  readonly children?: ReactNode;
}) {
  const gt = useGT();
  const { state, permitted, signIn, cancel } = useSourceControlSignIn({
    environmentId,
    provider: item.kind,
    host: "github.com",
    onSettled: onChanged,
  });
  const logins = (item.auth.accounts ?? []).filter(
    (login) => login.host === "github.com" && login.authenticated,
  );
  const account = (logins.find((login) => login.active) ?? logins[0])?.account ?? null;
  const failure =
    state.status === "failed" && !(account !== null && state.interrupted) ? state.message : null;
  const connected = account !== null && failure === null;

  return (
    <div className="min-w-0">
      <div className="flex min-h-10 items-center gap-3 py-1">
        <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
          <GitHubIcon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">GitHub</span>
          <div className="text-xs leading-relaxed text-muted-foreground">
            {account !== null
              ? gt`Agents clone, push and open pull requests as ${{ account }}.`
              : gt`Lets your agents clone, push and open pull requests as you.`}
          </div>
        </div>
        <div className="shrink-0">
          {connected ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success-foreground">
              <CheckIcon className="size-3.5" />
              <T context="account status">Connected</T>
            </span>
          ) : state.status === "waiting" ? (
            <Button size="xs" variant="ghost" onClick={cancel}>
              <T>Cancel</T>
            </Button>
          ) : (
            <Button
              size="xs"
              variant="outline"
              aria-label={gt`Connect GitHub`}
              disabled={!permitted || state.status === "starting"}
              onClick={() => void signIn()}
            >
              {state.status === "starting" ? <Spinner /> : null}
              {failure !== null
                ? gt`Try again`
                : gt({ context: "verb, links an account" })`Connect`}
            </Button>
          )}
        </div>
      </div>
      {!connected && state.status === "waiting" ? (
        <div className="mt-2 overflow-hidden rounded-xl border border-border">
          <SignInCodePrompt prompt={state.prompt} />
        </div>
      ) : null}
      {failure !== null ? (
        <p role="alert" className="text-xs text-destructive">
          {failure}
        </p>
      ) : null}
      {connected ? children : null}
    </div>
  );
}
