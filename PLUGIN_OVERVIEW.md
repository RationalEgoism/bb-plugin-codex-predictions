## What you get

After Codex replies, a suggested follow-up can appear in the empty message box. Press Tab or →, or swipe right, to turn it into an editable draft. Press Esc to dismiss it. Typing hides the suggestion. Only you can send the message.

## How it works

The plugin asks the running Codex session for a suggestion using `thread/sample`. It uses the current conversation and model. The prediction stays out of your chat history. Codex may return no suggestion.

## Requirements and usage

Tested on macOS with bb 0.52.1 and Codex CLI 0.180.0. Requires Node.js and a signed-in Codex CLI on the Mac running bb. Each eligible reply can trigger an additional model request, including in background threads. This uses your Codex quota. The plugin changes how bb launches local Codex sessions and relies on experimental APIs.
