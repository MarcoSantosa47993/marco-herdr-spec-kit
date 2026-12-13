# Mod recipe: the control room

The control room is a Herdr mod that draws one herdr-spec-kit run as a dependency graph in its own tab.
It reads the run and never changes it.

## What you need

- Herdr with `herdr-app` and `hc` on your PATH.
- `python3` 3.9 or newer.
- A herdr-spec-kit run, with its coordinator running if you want the buttons to work.

## Install

1. Install the plugin in Claude Code, then install the mod once:

   ```sh
   python3 <plugin>/skills/run/scripts/hsk.py mod install
   ```

   This links `mods/herdr-spec-kit-control-room` into Herdr.

2. Open it in a new tab:

   ```sh
   herdr-app do tab.new '{"mod":"herdr-spec-kit-control-room"}'
   ```

## What it shows

- **Graph:** one box per task, with its status and dependencies.
- **Needs you:** a task waiting on you gets a button. Pressing it types one fixed sentence into the
  coordinator's terminal.
- **Peek:** click a task with a live agent to see that agent's screen. The selected tab does not change.
- **Attempt trails:** one chip per attempt, with its tier and effort, result, cost and triage class.
  Hover a chip for its start time and duration.
- **Ticker:** the run's last events, newest first.

The header switches to another live run. It follows the focused space's run until focus moves to another space.

## Limits

- It only reads `hsk runs` and `hsk report`.
- Every action is one sentence typed into the coordinator. With no coordinator running, the buttons do nothing.

## For developers

- Source: `mods/herdr-spec-kit-control-room/` (`main.js` for the view, `model.js` for the data, `layout.js`
  and `edges.js` for drawing).
- Tests: `node --test mods/herdr-spec-kit-control-room/test/`.
- Props: `{tasks_file}` opens on that run. `{fixture, fixture_prev?}` draws a saved report instead of a live
  one, for screenshots. `{fps: true}` shows the frame monitor.

More on the run itself is in [run.md](run.md#control-room).
