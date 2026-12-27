import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { POST as evalToken } from "@/app/api/eval/token/route";
import { POST as mcp, GET as mcpGet } from "@/app/mcp/route";
import { userFromToken } from "@/lib/auth";

export async function newUser(profile: object) {
  const res = await evalToken(
    new Request("http://test/api/eval/token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(profile) }),
    { params: Promise.resolve({}) },
  );
  const { token } = await res.json();
  return { token: token as string, user: (await userFromToken(token))! };
}

/** The official MCP client talking Streamable HTTP to our real /mcp route handler, minus the network. */
export async function connect(token: string) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://test/mcp"), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: async (url, init) => { const r = new Request(url, init); return r.method === "POST" ? mcp(r) : mcpGet(); },
  }));
  const call = async (name: string, args: object = {}) => {
    const r = await client.callTool({ name, arguments: { ...args } });
    const text = (r.content as { text: string }[])[0].text;
    let data: any; try { data = JSON.parse(text); } catch { data = { error: { code: "SCHEMA", message: text } }; }
    return { ok: !r.isError, data, text, code: data.error?.code as string | undefined };
  };
  return { client, call };
}
