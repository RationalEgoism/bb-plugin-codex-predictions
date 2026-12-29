# Codex Predictions for bb

Local plugin for bb 0.52.1 / macOS and Codex CLI 0.180.0. Requires Node on the host PATH. Install from this directory after `npm ci`, `npm run typecheck` and `bb plugin build` with `bb plugin install .`.

After a visible, top-level local Codex thread reaches idle with a completed response, the plugin asks the same model for a possible next message at low effort. The extra inference can consume subscription quota. The model can return no suggestion. No extra account or API key is used.

- In an empty composer, press Tab or →, or swipe right to insert the proposed draft. Edit or send it yourself. Esc dismisses it.
- A new turn cancels the request and clears the previous result. Predictions are held in memory, never appended to conversation history.
- The provider environment hook launches `adapter.mjs` for local Codex sessions. It owns a private Unix socket, relays bb's stdio to the Codex App Server over WebSocket and stops the server on exit. The backend opens a separate client for `thread/sample` with a matching turn ID. No transcript is rebuilt.
- Uses experimental Codex and bb APIs and bb's stock ProseMirror placeholder. Existing sessions need a new provider launch before predictions can appear.
- To turn off both the predictions and launch hook, disable **Codex Predictions** in bb's Plugins settings. This applies to subsequent provider launches.

The adapter must stay next to the package manifest with the installed `ws` dependency. The plugin targets the Mac running the bb server, not other enrolled machines.
