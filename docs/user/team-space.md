# Share a team space

A team space is where a team and its agents keep what they know: a channel per project with messages, decisions, tasks and what every agent is doing. Each person still works on their own server, with their own Claude or Codex account.

Open it from **Team** in the sidebar.

## Channels

Create one channel per project and pick its repository. codyAP then connects the channel with every teammate's copy of that repository. A channel without a repository, such as #general, is for people and for questions about anything.

Everyone on the team can read and write in every channel.

## Ask your agent

Write a message, or turn on **Ask my agent** to give the message to an agent. The agent runs on your own server and counts against your own plan. If you do not have the repository yet, codyAP clones it first. The answer comes back under your question, with the pull requests the agent opened.

In a channel without a repository, the agent gets the decisions, tasks and running work of every channel.

Attach photos or files to any message with the paperclip, by pasting or by dropping them on the box: up to 6 per message, 8 MB each. Agents can open them.

**Reply** on an agent's card continues the same thread, with everything it already knows. Anyone on the team can reply. It runs on the server and plan of the person who started that work, and waits until their computer connects.

## Call a specialist

Type `@` to call one. A specialist is an agent with a role, and it works with the account of whoever calls it:

| Specialist      | What it does                                                     |
| --------------- | ---------------------------------------------------------------- |
| **Cody**        | Splits a goal between the others and says what is left to decide |
| **Sales**       | Finds customers, prepares visits and messages, and follows up    |
| **Marketing**   | Makes pages, one-pagers, posts and campaign texts                |
| **Engineering** | Builds, tests and says which version is ready to show            |
| **Research**    | Compares competitors, prices and markets, with sources           |
| **Support**     | Prepares answers and guides, and reproduces reported problems    |
| **Finance**     | Works out costs, prices and what is owed                         |

Give Cody a goal: "@cody this week one coffee shop tries our app". Cody writes the goal down, gives each part to a specialist, checks the results and leaves the team what only a person can do or decide. All of them run on your server and count against your plan, up to 6 at a time.

Open a specialist in the sidebar to change its name, tell it what your team does differently, or pick its model. Everyone shares these settings. If whoever calls it does not have that model, it uses their usual one. Support and Finance start off: they answer when someone calls them, but Cody gives them no work and their routines do not run. You can also create your own.

When you correct a specialist in a way that matters next time, it saves that for the project. See and close what it remembers on its page.

## Approve what leaves the team

Before a specialist sends a message, publishes, releases or quotes a price, it asks for approval with the exact text. The request appears in the channel and in **Right now**, and anyone on the team can approve it, ask for changes or discard it. If the text changes, it has to be approved again.

codyAP does not send messages to customers. Once a message is approved, **Open in WhatsApp** opens the conversation with the text ready, and a person sends it. Then press **I sent it**.

An approval is an instruction the agents follow, not a lock on your accounts: an agent that can already push or deploy from your computer could still do it. Keep using permission prompts and protected branches for what must never happen by accident.

## Customers

**Customers** keeps one record per shop: how far the sale is, what holds them back, the next step, its date and who does it. Specialists read it before they prepare a visit and keep it up to date. When the date of a next step arrives, it shows up in **Right now**.

## Right now

**Right now** lists, across every channel, what waits for a person: approvals, approved messages to send, messages that mention you, customers whose next step is due, routines that did not start, and agents that wait for an answer, failed or were cut off. Below are the agents working and the open pull requests. The **Team** button in the sidebar turns amber while something needs someone.

- **Answer a teammate's agent.** Pick an option or write your own. The answer goes to the agent on its owner's server, and the card shows who answered. Permission to run a command is different: only the owner can give it, in the thread, because the command runs with their account.
- **I'll take it.** Continue a teammate's work on your own server and plan. You get the conversation, the branch and the uncommitted changes in a new thread, and your agent picks up from there. The original thread stays as it was. Taking work over shares that whole conversation with you.

Both need the owner's server to be connected.

## Bring someone into a thread

In a thread's menu, choose **Bring in a teammate…** and pick who. Your agent posts a summary in the project's channel that mentions them: what you are doing, what is decided and what you need. The thread stays yours.

## Something every day

Add a routine on a specialist's page: what to do, in which channel, at what time and on which days. It runs on the server and plan of the person who added it, so that server must be on at that time. If it is off for more than ten minutes, that run is skipped.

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
