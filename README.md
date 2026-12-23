<p align="center">
  <img src="./assets/prod/logo.svg" width="80" height="80" alt="codyAP logo" />
</p>

<h1 align="center">codyAP</h1>

<p align="center">One shared place for a team and its coding agents.</p>

codyAP is a workspace for teams that build with coding agents such as Claude Code and Codex. Each person runs their own agents with their own subscription, and the whole team sees the work in one team space with a channel for each project.

## What a team gets

- **A channel for each project.** Messages, decisions and tasks sit next to the repository they are about.
- **A live card for each agent thread.** It shows the status, the final answer and the pull requests of every thread working on that project.
- **Agents that know what the team decided.** They read the project's decisions and open tasks before they start.
- **Separate accounts.** Everyone has their own server, threads, worktrees and sign-ins. Agents run on each person's own Claude or Codex plan.

## Host it for your team

You need one Linux machine with root access, and a domain whose wildcard record points to it.

```sh
sudo t3 team init agents.example.com
sudo t3 team add ana
```

`add` prints an invite link. It opens a page where that person connects their agents and GitHub from the browser.

[Host a team on one server](./docs/user/team-host.md) has the full setup, what members share and what stays private.

The command is still called `t3`. The `t3` package on npm is T3 Code, not codyAP, so build the command from this repository.

## Develop

```sh
vp i
vp run dev
```

The [development runbook](./docs/operations/00_development.md) covers the tools you need, and the [architecture overview](./docs/internals/01_architecture.md) explains how it works. [All docs](./docs/README.md) has the full list. Most of them come from T3 Code and still use its name.

## Built on T3 Code

codyAP is an unofficial fork based on the [T3 Code](https://github.com/pingdotgg/t3code) source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

The source code keeps T3 Code's [MIT License](./LICENSE). That license does not cover T3 Tools' names or logos, which are described in [TRADEMARK.md](./TRADEMARK.md). T3 Connect, T3 Chat and the T3 Code mobile and desktop apps are T3 Tools products.
