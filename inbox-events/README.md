# inbox-events

A small MCP server that sends one MCP Event, `email.received`, by poll or push. It goes with the MCPJam post [What Are MCP Events? How Your MCP Server Can Notify AI Agents](https://www.mcpjam.com/blog/mcp-events-explained-and-tested)

The inbox is a mock, so no real email is sent. It's kept in memory, so restarting the server clears it.

## Start it

You need Node.js 22 or later.

```bash
npm install
npm start
```

The server runs at `http://127.0.0.1:3005/mcp`. Set `PORT` to change the port.

## What it has

- **Event:** `email.received`, with an optional `from` filter
- **Tool:** `send_test_email`, which adds a fake email to the inbox and sends the event

## Test it with the MCPJam CLI

Subscribe to emails from billing:

```bash
npx -y @mcpjam/cli@latest events watch email.received --url http://127.0.0.1:3005/mcp \
  --mode push --event-args '{"from":"billing@acme.com"}'
```

In another terminal, send a newsletter and then a refund email. Only the refund prints:

```bash
npx -y @mcpjam/cli@latest tools call --url http://127.0.0.1:3005/mcp --tool-name send_test_email \
  --tool-args '{"from":"news@acme.com","subject":"Your December newsletter"}'
npx -y @mcpjam/cli@latest tools call --url http://127.0.0.1:3005/mcp --tool-name send_test_email \
  --tool-args '{"from":"billing@acme.com","subject":"Your refund has been processed"}'
```

Check it against the MCP Events spec:

```bash
npx -y @mcpjam/cli@latest events conformance --url http://127.0.0.1:3005/mcp \
  --event-args 'email.received={"from":"billing@acme.com"}' \
  --trigger-tool send_test_email \
  --trigger-args '{"from":"billing@acme.com","subject":"Your refund has been processed"}'
```

To see an agent react to the event, follow the demo in the post.
