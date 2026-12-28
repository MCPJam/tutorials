// inbox-events: a tiny MCP server that emits one MCP Event, email.received.
import http from "node:http";
import { createMcpHandler, Server } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { z } from "zod";

const EVENTS = "io.modelcontextprotocol/events";
const anyParams = { params: z.looseObject({}) };

const EMAIL_RECEIVED = {
  name: "email.received",
  description: "Fires when a new email arrives in the inbox",
  delivery: ["poll", "push"],
  inputSchema: { type: "object", properties: { from: { type: "string", description: "Only emails from this address" } } },
  payloadSchema: { type: "object", properties: { messageId: { type: "string" }, from: { type: "string" }, subject: { type: "string" } } },
};

// Shared state. createMcpHandler builds a new Server per request, so it lives out here.
const inbox = [];          // every email.received occurrence, in order
const streams = new Map(); // open push subscriptions

const cursorAt = (n) => `c${n}`;
const positionOf = (cursor) => (cursor ? Number(String(cursor).slice(1)) : inbox.length);
const matches = (args, data) => !args.from || args.from === data.from;

function notFound(name) {
  const err = new Error(`Unknown event ${name}`);
  err.code = -32023;
  err.data = { kind: "event" };
  return err;
}

function buildServer() {
  const server = new Server(
    { name: "inbox-events", version: "0.1.0" },
    { capabilities: { tools: {}, extensions: { [EVENTS]: {} } } },
  );

  // A test tool that drops a fake email into the inbox, so we can trigger the event on demand.
  server.setRequestHandler("tools/list", async () => ({
    tools: [{
      name: "send_test_email",
      description: "Drop a fake email into the inbox. Fires email.received.",
      inputSchema: { type: "object", properties: { from: { type: "string" }, subject: { type: "string" } }, required: ["from", "subject"] },
    }],
  }));

  server.setRequestHandler("tools/call", async ({ params }) => {
    const { from, subject } = params.arguments;
    const id = `msg_${inbox.length + 1}`;
    const event = { eventId: id, name: "email.received", timestamp: new Date().toISOString(), data: { messageId: id, from, subject } };
    inbox.push(event);
    for (const s of streams.values()) {
      if (matches(s.args, event.data)) await s.notify("notifications/events/event", { ...event, cursor: cursorAt(inbox.length) });
    }
    return { content: [{ type: "text", text: `Delivered ${id} from ${from}` }] };
  });

  server.setRequestHandler("events/list", anyParams, async () => ({ resultType: "complete", events: [EMAIL_RECEIVED] }));

  // Poll: stateless. A null cursor means "start from now"; otherwise return what happened since the cursor.
  server.setRequestHandler("events/poll", anyParams, async (p) => {
    if (p.name !== EMAIL_RECEIVED.name) throw notFound(p.name);
    const args = p.arguments ?? {};
    const events = p.cursor == null ? [] : inbox.slice(positionOf(p.cursor)).filter((e) => matches(args, e.data));
    return { resultType: "complete", events, cursor: cursorAt(inbox.length), truncated: false, hasMore: false, nextPollMs: 5000 };
  });

  // Push: the client keeps this request open; the server sends notifications on it until the client cancels.
  server.setRequestHandler("events/stream", anyParams, async (p, ctx) => {
    if (p.name !== EMAIL_RECEIVED.name) throw notFound(p.name);
    const id = ctx.mcpReq.id;
    const _meta = { "io.modelcontextprotocol/subscriptionId": id };
    const notify = (method, params) => ctx.mcpReq.notify({ method, params: { ...params, _meta } });
    const heartbeatMs = 15000;

    await notify("notifications/events/active", { cursor: cursorAt(inbox.length), truncated: false, heartbeatMs });
    streams.set(id, { args: p.arguments ?? {}, notify });
    const beat = setInterval(() => notify("notifications/events/heartbeat", { cursor: cursorAt(inbox.length) }).catch(() => {}), heartbeatMs);

    await new Promise((done) => ctx.mcpReq.signal.addEventListener("abort", done, { once: true }));
    clearInterval(beat);
    streams.delete(id);
    return { resultType: "complete", _meta };
  });

  return server;
}

const port = Number(process.env.PORT ?? 3005);
http.createServer(toNodeHandler(createMcpHandler(() => buildServer())))
  .listen(port, "127.0.0.1", () => console.error(`inbox-events listening on http://127.0.0.1:${port}/mcp`));
