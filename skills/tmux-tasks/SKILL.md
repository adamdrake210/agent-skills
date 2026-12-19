---
name: tmux-tasks
description: Run long-running shell commands or headless agent runs asynchronously in tmux panes, so the conversation stays unblocked and the user can watch or take over. Use when a task would block for more than a few seconds, when the user wants to watch progress, or when several tasks should run in parallel.
---

# tmux tasks

Run work in tmux panes and keep talking while it runs. Two kinds of task:

1. **Shell tasks**: any long-running command (installs, data syncs, builds, migrations).
2. **Headless agent tasks**: a second agent run non-interactively (for example `claude -p`),
   with its output filtered down to tool calls and answers.

## Prerequisites

- You are inside tmux: `echo $TMUX` prints something.
- `jq` is installed, for filtering agent output.
- Scripts live in `~/tmp/` (`mkdir -p ~/tmp`). Writing a script first, rather than sending a long
  one-liner with `send-keys`, avoids quoting bugs and leaves a record of what ran.

```bash
tmux display-message -p '#S:#W.#P'   # where am I
tmux list-sessions
tmux list-windows                    # window indices may start at 0 or 1; check, don't assume
```

## Shell task in a new pane or window

```bash
cat > ~/tmp/db-sync.sh << 'EOF'
#!/usr/bin/env bash
set -euo pipefail
# commands here
echo "done"
EOF
chmod +x ~/tmp/db-sync.sh

tmux new-window -n db-sync
sleep 0.3
tmux send-keys -t :db-sync 'bash ~/tmp/db-sync.sh 2>&1 | tee ~/tmp/db-sync.log' Enter
```

`tee` to a log file so you can read the result later without scraping the pane.

## Headless agent task

```bash
cat > ~/tmp/agent-scout.sh << 'EOF'
#!/usr/bin/env bash
claude -p "YOUR PROMPT HERE" --output-format stream-json --verbose 2>&1 \
  | tee ~/tmp/agent-scout.jsonl \
  | jq -r --unbuffered '
      select(.type == "assistant") | .message.content[]
      | if .type == "tool_use" then "🔧 \(.name): \(.input | tostring | .[0:200])"
        elif .type == "text" then "💬 \(.text)"
        else empty end'
EOF
chmod +x ~/tmp/agent-scout.sh

tmux new-window -n agent-scout
sleep 0.3
tmux send-keys -t :agent-scout 'bash ~/tmp/agent-scout.sh' Enter
```

The raw stream goes to the `.jsonl` file, so nothing is lost to the filter. Another agent CLI
works the same way: swap the command and adjust the `jq` filter to its event format.

## Several tasks in parallel

```bash
tmux new-session -d -s agent-work -n tasks
tmux send-keys -t agent-work:tasks 'bash ~/tmp/task1.sh' Enter
tmux split-window -v -t agent-work:tasks
sleep 0.3
tmux send-keys -t agent-work:tasks 'bash ~/tmp/task2.sh' Enter
tmux select-layout -t agent-work:tasks tiled
```

Target panes by window name rather than index; names survive layout changes.

## Check, steer, stop

```bash
tmux capture-pane -t agent-work:tasks.0 -p | tail -20                 # read output
tmux list-panes -t agent-work -F '#{pane_index} #{pane_current_command}'  # still running?
tmux send-keys -t agent-work:tasks.0 C-c                               # interrupt
tmux kill-window -t agent-work:tasks
tmux kill-session -t agent-work
```

A pane whose `pane_current_command` is back to the shell (`zsh`, `bash`) has finished.

## When to use it

Use it for:

- package installs, data syncs, long queries, builds
- agent runs that take longer than a few seconds
- several independent tasks at once
- anything the user may want to watch or take over

Run inline instead when the command returns in a few seconds, or when you need its output
before your next step.

## Workflow

1. Write the script to `~/tmp/`.
2. Launch it in a named window.
3. Tell the user what's running and how to watch it: `tmux attach -t <session>` or switch to the
   window.
4. Carry on with the conversation.
5. Check the pane or log when the result becomes relevant.
6. Report the result, with the log path if it failed.
