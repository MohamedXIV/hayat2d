import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

/**
 * Real `@modelcontextprotocol/sdk` CLI client that spawns `@hayat2d/mcp` over stdio
 * and executes a requested tool against an authorized live Studio session.
 *
 * Usage:
 *   HAYAT_STUDIO_BRIDGE_URL=http://localhost:3000/api/mcp-bridge \
 *   HAYAT_MCP_SESSION_ID=... \
 *   HAYAT_MCP_TOKEN=... \
 *   npx tsx packages/mcp/src/studio-e2e-client.ts <toolName> '<jsonArgs>'
 */
async function main(): Promise<void> {
  const toolName = process.argv[2] ?? 'inspect_scene';
  const rawArgs = process.argv[3] ? JSON.parse(process.argv[3]) : {};

  const env: Record<string, string> = {};
  for (const [key, val] of Object.entries(process.env)) {
    if (typeof val === 'string') env[key] = val;
  }

  const transport = new StdioClientTransport({
    command: 'npx',
    args: ['tsx', 'packages/mcp/src/cli.ts'],
    cwd: process.cwd(),
    env,
  });

  const client = new Client({
    name: 'hayat2d-real-mcp-cli',
    version: '0.1.0',
  });

  try {
    await client.connect(transport);
    if (toolName === 'list_tools') {
      const listed = await client.listTools();
      process.stdout.write(`${JSON.stringify(listed.tools.map((t) => t.name), null, 2)}\n`);
      return;
    }
    const res = await client.callTool({
      name: toolName,
      arguments: rawArgs,
    });
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    if (res.isError) {
      process.exitCode = 2;
    }
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
