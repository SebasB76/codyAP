# Host a team on one server

`t3 team` gives each person on a team their own T3 Code server on one Linux machine, such as a VPS. Everyone signs in to their own Claude or Codex account, and their usage counts against their own plan.

## Set up the machine

You need root on a Linux machine with systemd, [Caddy](https://caddyserver.com/docs/install) for HTTPS, Git, [GitHub CLI](https://cli.github.com) 2.81 or newer, and a domain whose wildcard record points to the machine (`*.agents.example.com`).

```sh
sudo t3 team init agents.example.com
sudo t3 team add ana
```

Install `t3` where every account can run it, such as `/opt/t3code`, and give it to root. `init` stops if anyone else could change it, because root runs it.

```sh
sudo chown -R root:root /opt/t3code
sudo chmod -R go-w /opt/t3code
```

`init` restarts Caddy once and moves its configuration endpoint from `localhost:2019` to a socket that members cannot open. Members' servers use ports 700 to 898 and the [team space](./team-space.md) uses 699, which only root can hand out. The team space keeps its data in `/var/lib/t3code-team-space`; include it in your backups.

Members have no `sudo`, so install what their projects need before inviting them. On Ubuntu 24.04:

```sh
sudo apt install build-essential curl pkg-config python3-pip python3-venv ripgrep unzip
sudo apt install libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libdbus-1-3 libexpat1 libgbm1 libglib2.0-0t64 libnss3 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2
sudo /opt/t3code/t3 browser setup
```

The second and third lines let agents open pages in the [server's browser](./remote-access.md). Also install Node.js and the package manager your repositories use, for every account.

`add` prints a link for that person. It works once and expires after 24 hours. The link opens their Welcome page, where they connect their agents and GitHub without using a terminal. They stay signed in on that device and can pair their phone from **Settings → Sharing & access**.

| Task                                        | Command                      |
| ------------------------------------------- | ---------------------------- |
| Add someone, or bring back a removed member | `sudo t3 team add <name>`    |
| Print a new link                            | `sudo t3 team invite <name>` |
| Show addresses, service state and memory    | `sudo t3 team list`          |
| Stop a server and close its address         | `sudo t3 team remove <name>` |

Removing someone stops everything they were running and closes their Linux account. Their home folder and sign-ins stay, and adding the same name brings them back. Delete them with `sudo userdel --remove <name>` before giving the name to someone else.

A server that stopped starts again when its owner opens their address.

After replacing `t3` with a newer version, restart every server with `sudo systemctl restart t3code-team-space.service 't3code-member-*.service'`. If the team was set up before team spaces existed, run `sudo t3 team init <domain>` again instead. This stops running agents.

## Sign in to your own account

On the Welcome page, or later in **Settings → Providers**, each member signs in to Claude Code, Codex or both. The sign-in happens on the provider's own page, and the credentials stay in that member's home folder.

- **Claude**: Anthropic lets a person use their own subscription in an unmodified Claude Code that someone else hosts. It does not let you pay for, resell or handle someone else's sign-in. See [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance).
- **Codex**: Turn on device code sign-in in your ChatGPT security settings first. OpenAI does not allow sharing an account.
- **GitHub**: Select **Connect** and enter the code on GitHub. Your agents can then clone, push and open pull requests as you. This also sets your Git name and a private GitHub email for commits, unless Git already has them. Later, connect from **Settings → Source control & issues**. Once connected, select **Clone a repository** and type `owner/repo`.

## What members share, and what they don't

Each member has a separate Linux account, so nobody else on the team can read their threads, projects, worktrees or sign-ins. They share only the [team space](./team-space.md): channels, decisions, tasks, and the title, state and last answer of threads on the team's repositories.

- **An administrator can read everything.** Anyone with root on the machine can open every home folder.
- **`localhost` is shared.** A development server one member starts can be opened by the others from the same machine. T3 Code's own servers still ask for a sign-in.
- **CPU, memory and disk are shared.** There is no limit per member.
- **A development server opens in T3 Code's browser.** To open it in your own browser, use the desktop app, which forwards the port.
- **Docker is not available to members.** Adding someone to the `docker` group gives them root, and with it everyone's sign-ins.

## Work together

The [team space](./team-space.md) keeps a channel per project, and every agent starts with its decisions and open tasks.

Agents already split work into subagents and worktrees inside one member's server ([Subagents and delegation](./subagents.md)).

To let your agents start work on a teammate's server, [link both environments](./remote-access.md#link-another-environment). That work runs with your teammate's account and counts against their plan, so they choose the access level when they create the link.
