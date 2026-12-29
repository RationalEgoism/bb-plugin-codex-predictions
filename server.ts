import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { existsSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { predict } from "./predict";

const id = z.string().regex(/^thr_[a-z0-9_-]{1,48}$/i);
const suggestion = z.object({ turnId: z.string(), text: z.string() });
export const rpcContract = defineRpcContract({
  get: { input: z.object({ threadId: id }), output: suggestion.nullable() },
  dismiss: { input: z.object({ threadId: id, turnId: z.string() }), output: z.null() },
});

export default function plugin(bb: BbPluginApi) {
  const localHost = readFileSync(join(bb.server.experimental_dataDir, "host-id"), "utf8").trim();
  const adapter = createRequire(import.meta.url).resolve("bb-plugin-codex-predictions/adapter");
  const dir = bb.storage.experimental_directory();
  const link = (threadId: string) => join(dir, threadId);
  bb.providers.experimental_contributeEnv("codex", ({ threadId, hostId }) => {
    if (!threadId || localHost !== hostId || !id.safeParse(threadId).success) return [];
    const path = link(threadId);
    if (Buffer.byteLength(path) > 93) throw Error("Codex prediction socket path too long");
    const reason = "Share the local Codex App Server with composer predictions";
    return [
      { name: "BB_CODEX_BRIDGE_APP_SERVER_COMMAND", value: "node", reason },
      { name: "BB_CODEX_BRIDGE_APP_SERVER_ARGS", value: JSON.stringify([adapter, path]), reason },
    ];
  });
  const pending = new Map<string, AbortController>();
  const ready = new Map<string, z.infer<typeof suggestion>>();
  const publish = (threadId: string) => bb.realtime.publish("prediction", { threadId });
  function clear(threadId: string) {
    pending.get(threadId)?.abort();
    pending.delete(threadId);
    if (ready.delete(threadId)) publish(threadId);
  }
  bb.rpc.register(rpcContract, {
    get: ({ threadId }) => ready.get(threadId) ?? null,
    dismiss: ({ threadId, turnId }) => {
      if (ready.get(threadId)?.turnId === turnId) clear(threadId);
      return null;
    },
  });
  for (const event of ["thread.active", "thread.archived", "thread.deleted", "thread.failed"] as const)
    bb.events.on(event, ({ thread }) => clear(thread.id));
  bb.events.on("thread.idle", async ({ thread, lastAssistantText }) => {
    if (
      thread.providerId !== "codex" ||
      thread.parentThreadId ||
      thread.visibility === "hidden" ||
      thread.queuedMessageCount ||
      !lastAssistantText ||
      !id.safeParse(thread.id).success
    )
      return;
    const key = thread.id;
    if (!existsSync(link(key))) return;
    clear(key);
    const controller = new AbortController();
    pending.set(key, controller);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    try {
      const [event] = await bb.sdk.threads.events.list({
        threadId: key,
        types: ["turn/completed"],
        order: "desc",
        limit: 1,
        signal,
      });
      if (event?.type !== "turn/completed" || event.data.status !== "completed") return;
      const { providerThreadId, providerCheckpointId: turnId } = event.data;
      if (!providerThreadId || !turnId || signal.aborted) return;
      const socket = readlinkSync(link(key));
      if (!socket.startsWith(link(key) + ".") || !/^\d+$/.test(socket.slice(link(key).length + 1)))
        return;
      const text = await predict(socket, providerThreadId, turnId, signal);
      if (signal.aborted || !text) return;
      ready.set(key, { turnId, text });
      publish(key);
    } catch (error) {
      if (!signal.aborted)
        bb.log.warn(
          "Prediction skipped: " + (error instanceof Error ? error.message : "request failed"),
        );
    } finally {
      if (pending.get(key) === controller) pending.delete(key);
    }
  });
  bb.onDispose(() => {
    for (const controller of pending.values()) controller.abort();
    pending.clear();
    ready.clear();
  });
}
