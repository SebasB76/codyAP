# Host a team on one server

`t3 team` gives each person on a team their own T3 Code server on one Linux machine, such as a VPS. Everyone signs in to their own Claude or Codex account, and their usage counts against their own plan.

## Set up the machine

You need root on a Linux machine with systemd, [Caddy](https://caddyserver.com/docs/install) for HTTPS, and a domain whose wildcard record points to the machine (`*.agents.example.com`).

```sh
sudo t3 team init agents.example.com
sudo t3 team add ana
```

Install `t3` where every account can run it, such as `/opt/t3code`. A copy inside someone's home folder does not work.

`add` prints a link for that person. It works once and expires after 24 hours. After opening it, they stay signed in on that device and can pair their phone from **Settings → Sharing & access**.

| Task                                        | Command                      |
| ------------------------------------------- | ---------------------------- |
| Add someone, or bring back a removed member | `sudo t3 team add <name>`    |
| Print a new link                            | `sudo t3 team invite <name>` |
| Show addresses, service state and memory    | `sudo t3 team list`          |
| Stop a server and close its address         | `sudo t3 team remove <name>` |

Removing someone keeps their home folder and sign-ins. Delete them with `sudo userdel --remove <name>`.

A server that stopped starts again when its owner opens their address.

After replacing `t3` with a newer version, restart every server with `sudo systemctl restart 't3code-member-*'`. This stops running agents.

## Sign in to your own account

Each member opens **Settings → Providers** and signs in to Claude Code, Codex or both. The sign-in happens on the provider's own page, and the credentials stay in that member's home folder.

- **Claude**: Anthropic lets a person use their own subscription in an unmodified Claude Code that someone else hosts. It does not let you pay for, resell or handle someone else's sign-in. See [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance).
- **Codex**: Turn on device code sign-in in your ChatGPT security settings first. OpenAI does not allow sharing an account.
- **GitHub**: Run `gh auth login` in your terminal, so commits and pull requests carry your name.

## What members share, and what they don't

Each member has a separate Linux account, so nobody else on the team can read their threads, projects, worktrees or sign-ins.

- **An administrator can read everything.** Anyone with root on the machine can open every home folder.
- **`localhost` is shared.** A development server one member starts can be opened by the others from the same machine. T3 Code's own servers still ask for a sign-in.
- **CPU, memory and disk are shared.** There is no limit per member.
- **Docker is not available to members.** Adding someone to the `docker` group gives them root, and with it everyone's sign-ins.

## Work together

Agents already split work into subagents and worktrees inside one member's server ([Subagents and delegation](./subagents.md)).

To let your agents start work on a teammate's server, [link both environments](./remote-access.md#link-another-environment). That work runs with your teammate's account and counts against their plan, so they choose the access level when they create the link.
