# Share a team space

A team space is where a team and its agents keep what they know: a channel per project with messages, decisions, tasks and what every agent is doing. Each person still works on their own server, with their own Claude or Codex account.

Open it from **Team** in the sidebar.

## Channels

Create one channel per project and pick its repository. codyAP then connects the channel with every teammate's copy of that repository. A channel without a repository, such as #general, is for people and for questions about anything.

Everyone on the team can read and write in every channel.

## Ask your agent

Write a message, or turn on **Ask my agent** to give the message to an agent. The agent runs on your own server and counts against your own plan. If you do not have the repository yet, codyAP clones it first. The answer comes back under your question, with the pull requests the agent opened.

In a channel without a repository, the agent gets the decisions, tasks and running work of every channel.

## Right now

**Right now** lists, across every channel, the agents that wait for an answer, failed or were cut off, then the ones working and the open pull requests. The **Team** button in the sidebar turns amber while an agent needs someone.

- **Answer a teammate's agent.** Pick an option or write your own. The answer goes to the agent on its owner's server, and the card shows who answered. Permission to run a command is different: only the owner can give it, in the thread, because the command runs with their account.
- **I'll take it.** Continue a teammate's work on your own server and plan. You get the conversation, the branch and the uncommitted changes in a new thread, and your agent picks up from there. The original thread stays as it was. Taking work over shares that whole conversation with you.

Both need the owner's server to be connected.

## Something every day

Ask for it in a channel: "Every day at 8:00, post a short summary here of what needs attention". Your agent schedules it and posts each summary in the channel. It runs on your server and plan, so the server must be on at that time. See and stop it in **Settings → Scheduled tasks**.

## What agents know

When an agent starts on a repository that has a channel, it receives the open decisions, the open tasks and what other agents are working on now. It can search everything the team wrote, in any channel.

Agents also write. When you settle something ("we decided…", "from now on…"), your agent saves it as a decision. When it finishes a team task, it closes it. Close a decision that no longer holds, so agents stop following it.

## What the team sees

A thread on a repository that has a channel appears there with its title, its state, its last answer and its pull requests, whether you started it in the channel or not. The rest of the conversation stays on your server until a teammate takes the work over.

Threads on any other repository, and threads with no project, are never shared.

## Set it up

On a machine set up with [`t3 team`](./team-host.md), every member is in the team space already.

To run one without `t3 team`:

```sh
t3 team space serve --data ~/team-space
t3 team space invite ana --data ~/team-space > ana.json
```

On Ana's server, with a `--url` she can reach:

```sh
t3 team space join < ana.json
```

Restart her server to open the team space. An invite is a password: send it privately. `serve` listens on this machine only; put HTTPS in front of it before giving it any other `--host`.

| Task                               | Command                                    |
| ---------------------------------- | ------------------------------------------ |
| Invite someone, or renew an invite | `t3 team space invite <name> --data <dir>` |
| Close the team space to someone    | `t3 team space revoke <name> --data <dir>` |

What someone wrote stays after they leave. The whole team space is the file `space.sqlite` in its data folder; include it in your backups.
