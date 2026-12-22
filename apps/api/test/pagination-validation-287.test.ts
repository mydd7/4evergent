import { test } from "node:test";
import assert from "node:assert/strict";
import type { Signer } from "@4evergent/stellar";
import type { AddressInfo } from "node:net";
import { createApiServer } from "../src/index.js";
import { DevAuthProvider } from "@4evergent/shared";

// Offline test: in-process HTTP server + in-memory stores.
// Regression tests for #287: consistent limit/offset validation across all list endpoints.

class MockSigner implements Signer {
  private id: string;
  constructor(id: string) {
    this.id = id.startsWith("G") ? id : `G${id.padEnd(55, "A").slice(0, 55)}`;
  }
  getAccountId(): string { return this.id; }
  getNetworkPassphrase(): string { return "Test SDF Network ; September 2015"; }
  async sign(transaction: any): Promise<any> {
    transaction.signatures = [{ hint: Buffer.from("mock"), signature: Buffer.from("sig") }];
    return transaction;
  }
}

const OWNER = "test";

async function startServer() {
  const server = await createApiServer({
    port: 0,
    horizonUrl: "https://horizon-testnet.stellar.org",
    signer: new MockSigner("test-agent"),
    authProvider: new DevAuthProvider({ defaultOwnerId: OWNER }),
  });

  const agent = await server.agentStore.create({
    displayName: "Pagination Test Agent",
    ownerId: OWNER,
    capabilities: [],
  });

  return new Promise<{
    baseUrl: string;
    agentId: string;
    close: () => Promise<void>;
    server: typeof server;
  }>((resolve) => {
    const http = server.server.listen(0, "127.0.0.1", () => {
      const addr = http.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        agentId: agent.id,
        close: () => server.close(),
        server,
      });
    });
  });
}

async function get(baseUrl: string, path: string) {
  const res = await fetch(`${baseUrl}${path}`);
  return { status: res.status, body: await res.json() };
}

test("all list endpoints reject non-integer or empty limit and offset with 400 VALIDATION_ERROR", async () => {
  const { baseUrl, agentId, close } = await startServer();
  try {
    const endpoints = [
      "/agents",
      `/agents/${agentId}/activity`,
      "/approvals",
      `/agents/${agentId}/approvals`,
      `/agents/${agentId}/schedules`,
      `/agents/${agentId}/executions`,
      "/executions",
      "/activity",
      "/schedules",
    ];

    const badParams = [
      "limit=abc",
      "limit=1.5",
      "limit=",
      "offset=abc",
      "offset=1.5",
      "offset=",
    ];

    for (const endpoint of endpoints) {
      for (const param of badParams) {
        const res = await get(baseUrl, `${endpoint}?${param}`);
        assert.equal(res.status, 400, `${endpoint}?${param} should return 400`);
        assert.equal(res.body.code, "VALIDATION_ERROR", `${endpoint}?${param} should return VALIDATION_ERROR`);
      }
    }
  } finally {
    await close();
  }
});

test("list endpoints clamp valid oversized limits to their existing max (100 or 200)", async () => {
  const { baseUrl, agentId, close, server } = await startServer();
  try {
    // Seed > 100 items in activityStore (max 100) and approvalStore (max 200)
    const now = new Date().toISOString();
    for (let i = 0; i < 105; i++) {
      await server.store.record({
        id: `act-${i}`,
        agentId,
        ownerId: OWNER,
        intent: {
          type: "payment",
          asset: "XLM",
          destination: "GDI73WJ4SX7LOG3XZDJC3KCK6ED6E5NBYK2JUBQSPBCNNWEG3ZN7T75U",
          amount: "1",
          reason: `seed ${i}`,
        },
        status: "submitted",
        authorizationStatus: "not_required",
        policyDecision: null,
        txHash: null,
        error: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (let i = 0; i < 205; i++) {
      await server.approvals.record({
        id: `appr-${i}`,
        agentId,
        ownerId: OWNER,
        activityId: `act-${i % 105}`,
        intent: {
          type: "payment",
          asset: "XLM",
          destination: "GDI73WJ4SX7LOG3XZDJC3KCK6ED6E5NBYK2JUBQSPBCNNWEG3ZN7T75U",
          amount: "1",
          reason: `approval ${i}`,
        },
        status: "pending_approval",
        policyDecision: {
          result: "REQUIRE_APPROVAL",
          reason: "test",
          rule: "requireHumanApprovalForAmountAbove",
        },
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
    }

    // Endpoints with max 100
    const actRes = await get(baseUrl, "/activity?limit=999");
    assert.equal(actRes.status, 200);
    assert.equal(actRes.body.activity.length, 100);
    assert.equal(actRes.body.hasMore, true);

    const agentActRes = await get(baseUrl, `/agents/${agentId}/activity?limit=999`);
    assert.equal(agentActRes.status, 200);
    assert.equal(agentActRes.body.activity.length, 100);
    assert.equal(agentActRes.body.hasMore, true);

    const agentApprRes = await get(baseUrl, `/agents/${agentId}/approvals?limit=999`);
    assert.equal(agentApprRes.status, 200);
    assert.equal(agentApprRes.body.approvals.length, 100);
    assert.equal(agentApprRes.body.hasMore, true);

    // GET /approvals has max 200
    const apprRes = await get(baseUrl, "/approvals?limit=999");
    assert.equal(apprRes.status, 200);
    assert.equal(apprRes.body.approvals.length, 200);
    assert.equal(apprRes.body.hasMore, true);
  } finally {
    await close();
  }
});
