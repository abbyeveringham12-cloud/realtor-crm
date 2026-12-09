import { brand } from "@brand";
import { CORS_HEADERS, json, preflight } from "@/lib/cors";
import { TOOLS, toolList, type ToolContext } from "@/lib/mcp-tools";
import { originOf, userForBearer } from "@/lib/oauth";

/**
 * The CRM's MCP server, for Claude, ChatGPT, Gemini and other AI assistants (Streamable HTTP, stateless,
 * JSON responses). Every request needs a token from the CRM's OAuth sign-in (see lib/oauth); without one
 * the 401 tells the app where to sign in.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 26;

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

type RpcRequest = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

const INSTRUCTIONS =
  `${brand.appName}: contacts, deals on a pipeline board, tasks, and a timeline of notes, calls, texts and emails. ` +
  "Use search to find people or deals, then fetch for details and history. Search before creating a contact so you don't make a duplicate. " +
  `Dates are in ${brand.timeZoneLabel} (${brand.timeZone}). Changes are made as the signed-in team member. This connection can't send emails or texts or delete anything.`;

const rpcResult = (id: RpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const rpcError = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(msg: RpcRequest, ctx: ToolContext) {
  switch (msg.method) {
    case "initialize": {
      const asked = typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "";
      return rpcResult(msg.id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "crm", title: brand.appName, version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return rpcResult(msg.id, {});
    case "tools/list":
      return rpcResult(msg.id, { tools: toolList() });
    case "tools/call": {
      const name = msg.params?.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${String(name)}`);
      const parsed = tool.input.safeParse(msg.params?.arguments ?? {});
      if (!parsed.success) {
        const why = parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
        return rpcResult(msg.id, { content: [{ type: "text", text: `Invalid input. ${why}` }], isError: true });
      }
      try {
        const out = await tool.run(parsed.data, ctx);
        return rpcResult(msg.id, { content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: out });
      } catch (e) {
        console.error(`[mcp] ${tool.name} failed`, e);
        return rpcResult(msg.id, { content: [{ type: "text", text: e instanceof Error ? e.message : "Something went wrong" }], isError: true });
      }
    }
    case "resources/list":
      return rpcResult(msg.id, { resources: [] });
    case "prompts/list":
      return rpcResult(msg.id, { prompts: [] });
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

function unauthorized(req: Request) {
  const origin = originOf(req);
  return json({ error: "invalid_token", error_description: `Connect this app to ${brand.appName} first` }, 401, {
    "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp", scope="crm"`,
  });
}

export async function POST(req: Request) {
  const auth = await userForBearer(req);
  if (!auth) return unauthorized(req);
  const body = (await req.json().catch(() => null)) as RpcRequest | RpcRequest[] | null;
  if (!body) return json(rpcError(null, -32700, "Parse error"), 400);
  const ctx: ToolContext = { user: auth.user, origin: originOf(req), appName: auth.clientName };
  const batch = Array.isArray(body) ? body : [body];
  const replies = [];
  for (const msg of batch) {
    if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      replies.push(rpcError(null, -32600, "Invalid request"));
      continue;
    }
    // Notifications (no id) and client responses get no reply.
    if (msg.id === undefined || msg.id === null) continue;
    replies.push(await handle(msg, ctx));
  }
  if (!replies.length) return new Response(null, { status: 202, headers: CORS_HEADERS });
  return json(Array.isArray(body) ? replies : replies[0]);
}

/** No server-to-app stream: this server only answers requests. */
export async function GET(req: Request) {
  if (!(await userForBearer(req))) return unauthorized(req);
  return new Response(null, { status: 405, headers: { ...CORS_HEADERS, Allow: "POST" } });
}

export async function DELETE() {
  return new Response(null, { status: 405, headers: { ...CORS_HEADERS, Allow: "POST" } });
}

export const OPTIONS = preflight;
