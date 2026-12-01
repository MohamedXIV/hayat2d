import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { HayatEngine } from '@hayat2d/sdk';
import {
  DirectWasmTarget,
  HttpStudioBridgeTarget,
  createHayatMcpServer,
  type HayatMcpTarget,
} from './server';

async function main(): Promise<void> {
  const bridgeUrl = process.env.HAYAT_STUDIO_BRIDGE_URL?.trim();
  const sessionId = process.env.HAYAT_MCP_SESSION_ID?.trim();
  const token = process.env.HAYAT_MCP_TOKEN?.trim();
  const agentLabel = process.env.HAYAT_MCP_AGENT_LABEL?.trim() || 'MCP Agent';

  let target: HayatMcpTarget;
  let ownedEngine: HayatEngine | null = null;

  if (bridgeUrl && sessionId && token) {
    target = new HttpStudioBridgeTarget({
      bridgeBaseUrl: bridgeUrl,
      sessionId,
      token,
      agentLabel,
    });
  } else if (process.env.HAYAT_MCP_DIRECT_FIXTURE) {
    ownedEngine = await HayatEngine.createFixture(
      process.env.HAYAT_MCP_DIRECT_FIXTURE as 'deformable-3x3-bend'
    );
    target = new DirectWasmTarget(ownedEngine);
  } else {
    process.stderr.write(
      'Hayat2D MCP requires HAYAT_STUDIO_BRIDGE_URL, HAYAT_MCP_SESSION_ID, and HAYAT_MCP_TOKEN from an active Studio MCP session.\n'
    );
    process.exit(1);
  }

  const server = createHayatMcpServer(target, { agentLabel });
  const transport = new StdioServerTransport();
  await server.connect(transport);

  const cleanup = () => {
    if (ownedEngine) {
      ownedEngine.dispose();
      ownedEngine = null;
    }
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

main().catch((err) => {
  process.stderr.write(`Hayat2D MCP server error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
