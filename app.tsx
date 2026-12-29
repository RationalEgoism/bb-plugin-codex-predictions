import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { definePluginApp, useComposer, useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "./server";

function editorFor(anchor: HTMLElement) {
  // bb 0.52's banner and editor are siblings inside the composer.
  for (let root = anchor.parentElement; root && root !== document.body; root = root.parentElement) {
    const editors = root.querySelectorAll<HTMLElement>(
      'form[data-promptbox] .ProseMirror[contenteditable="true"]',
    );
    if (editors.length) return editors.length === 1 ? editors[0] : null;
  }
  return null;
}

function Prediction() {
  const composer = useComposer();
  const rpc = useRpc<typeof rpcContract>();
  const anchor = useRef<HTMLSpanElement>(null);
  const threadId = composer.scope.kind === "thread" ? composer.scope.threadId : null;
  const [value, setValue] = useState<{ threadId: string; turnId: string; text: string } | null>(null);
  const [version, refresh] = useState(0);
  useRealtime("prediction", (payload) => {
    if ((payload as { threadId?: string })?.threadId === threadId) refresh((n) => n + 1);
  });
  const running = composer.isRunning || composer.isSubmitting;
  useEffect(() => {
    let current = true;
    setValue(null);
    if (threadId && !running && composer.selection?.providerId === "codex") {
      void rpc.call("get", { threadId }).then(
        (result) => {
          if (current && result) setValue({ threadId, ...result });
        },
        () => {},
      );
    }
    return () => {
      current = false;
    };
  }, [rpc, threadId, running, version, composer.selection?.providerId]);

  const shown =
    value &&
    threadId === value.threadId &&
    !running &&
    composer.isEmpty &&
    !composer.text &&
    !composer.attachmentCount &&
    composer.selection?.providerId === "codex"
      ? value
      : null;
  useLayoutEffect(() => {
    if (!shown || !anchor.current) return;
    const editor = editorFor(anchor.current);
    if (!editor) return;
    const style = document.createElement("style");
    style.textContent = `
      [data-codex-prediction] p.is-editor-empty:first-child::before {
        content: var(--codex-prediction) "   ⇥ Tab" !important;
        max-width: 100%; white-space: nowrap; overflow: hidden;
        text-overflow: ellipsis; height: auto !important; margin-bottom: -1.5em;
      }
      @media (pointer:coarse) {
        [data-codex-prediction] p.is-editor-empty:first-child::before {
          content: var(--codex-prediction) "   →" !important;
        }
      }`;
    document.head.append(style);
    editor.dataset.codexPrediction = "";
    editor.style.setProperty("--codex-prediction", JSON.stringify(shown.text));
    function choose(accept: boolean) {
      if (
        !composer.isEmpty ||
        composer.text ||
        composer.attachmentCount ||
        composer.isRunning ||
        composer.isSubmitting ||
        composer.scope.kind !== "thread" ||
        composer.scope.threadId !== shown!.threadId
      )
        return;
      setValue(null);
      if (accept) {
        composer.insert(shown!.text, { at: "end" });
        composer.focus();
      }
      void rpc.call("dismiss", { threadId: shown!.threadId, turnId: shown!.turnId }).catch(() => {});
    }
    const keydown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.shiftKey ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !["Tab", "ArrowRight", "Escape"].includes(event.key) ||
        !(event.target instanceof Node) ||
        !editor.contains(event.target) ||
        !editor.querySelector("p.is-editor-empty")
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      choose(event.key !== "Escape");
    };
    let start: Touch | undefined;
    const down = (e: TouchEvent) => {
      start = e.touches.length === 1 ? e.touches[0] : undefined;
    };
    const up = (e: TouchEvent) => {
      const first = start,
        last = e.changedTouches[0];
      start = undefined;
      if (
        !first ||
        !last ||
        first.identifier !== last.identifier ||
        first.clientX < 25 ||
        last.clientX - first.clientX < 55 ||
        Math.abs(last.clientY - first.clientY) > 28
      )
        return;
      if (e.cancelable) e.preventDefault();
      choose(true);
    };
    document.addEventListener("keydown", keydown, true);
    editor.addEventListener("touchstart", down, { passive: true });
    editor.addEventListener("touchend", up, { passive: false });
    return () => {
      document.removeEventListener("keydown", keydown, true);
      editor.removeEventListener("touchstart", down);
      editor.removeEventListener("touchend", up);
      style.remove();
      delete editor.dataset.codexPrediction;
      editor.style.removeProperty("--codex-prediction");
    };
  }, [composer, shown, rpc, composer.layout]);
  return (
    <span ref={anchor} className="sr-only" aria-live="polite">
      {shown ? shown.text + " · Tab" : ""}
    </span>
  );
}

export default definePluginApp((app) => {
  app.composer.customize({
    id: "codex-predictions",
    scopes: ["thread"],
    banners: [{ id: "prediction", chrome: "bare", component: Prediction }],
  });
});
