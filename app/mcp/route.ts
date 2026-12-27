import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearer, rateLimit, userFromToken } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { createMcpServer } from "@/lib/mcp-server";

export const maxDuration = 60;

// Safe with any origin: access needs a bearer token, and cookies are never read here.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-session-id",
  "access-control-expose-headers": "www-authenticate, mcp-protocol-version",
};
const withCors = (res: Response) => {
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
};

/** Stateless Streamable HTTP: a new server per request, so any serverless instance can answer. */
export async function POST(req: Request) {
  try {
    const user = await userFromToken(bearer(req));
    if (!user) {
      return withCors(Response.json(
        { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Missing or invalid bearer token" } },
        { status: 401, headers: { "www-authenticate": 'Bearer realm="twiggy"' } },
      ));
    }
    await rateLimit(`mcp:${user.id}`, 240, 60);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await createMcpServer(user.id).connect(transport);
    return withCors(await transport.handleRequest(req));
  } catch (e) {
    return withCors(errorResponse(e));
  }
}

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
// No server-initiated stream or sessions in stateless mode; the spec says to answer 405.
export const GET = () => withCors(new Response(null, { status: 405, headers: { allow: "POST, OPTIONS" } }));
export const DELETE = GET;
