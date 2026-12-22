import { test } from "node:test";
import assert from "node:assert/strict";
import type { AgentIntent, PolicyDecision, RequestContext } from "@4evergent/shared";
import {
  createActivity, createApproval, InMemoryActivityStore, InMemoryAgentStore,
  InMemoryApprovalStore, InMemoryScheduleStore, ResourceAuthorizationService,
} from "../src/index.js";

test("authorization checks ownership and binds nested resources to their agent", async () => {
  const activityStore = new InMemoryActivityStore();
  const approvalStore = new InMemoryApprovalStore();
  const scheduleStore = new InMemoryScheduleStore();
  const agentStore = new InMemoryAgentStore();
  const agents = new Map<string, { id: string; ownerId: string }>();
  const auth = new ResourceAuthorizationService({ activityStore, approvalStore, scheduleStore, agentStore, agents });
  const owner: RequestContext = { principal: null, ownerId: "owner-a" };
  const other: RequestContext = { principal: null, ownerId: "owner-b" };
  const agent = await agentStore.create({ id: "agent-a", displayName: "Agent A", ownerId: "owner-a" });
  assert.equal(await auth.canAccessAgent(owner, agent.id), true);
  assert.equal(agents.get(agent.id)?.ownerId, "owner-a");
  assert.equal(await auth.canAccessAgent(other, agent.id), false);
  assert.equal(await auth.canAccessAgent(owner, "missing"), false);
  assert.equal(await auth.canSubmitIntent(owner, agent.id), true);
  assert.equal(await auth.canChangeAgentStatus(other, agent.id), false);
  assert.equal(await auth.canCreateSchedule(owner, agent.id), true);

  const intent: AgentIntent = { type: "payment", asset: "XLM", destination: "GDAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", amount: "1", reason: "test" };
  const decision: PolicyDecision = { result: "allow", reason: "test", rule: "test", intent };
  const activity = createActivity(agent.id, owner.ownerId!, intent, decision);
  const approval = createApproval(activity.id, agent.id, owner.ownerId!, intent, decision, null);
  await activityStore.record(activity);
  await approvalStore.record(approval);
  assert.equal(await auth.canAccessActivity(owner, activity.id, agent.id), true);
  assert.equal(await auth.canAccessActivity(owner, activity.id, "other-agent"), false);
  assert.equal(await auth.canAccessActivity(other, activity.id), false);
  assert.equal(await auth.canAccessActivity(owner, "missing"), false);
  assert.equal(await auth.canAccessApproval(owner, approval.id), true);
  assert.equal(await auth.canApprove(owner, approval.id), true);
  assert.equal(await auth.canReject(other, approval.id), false);
  assert.equal(await auth.canAccessApproval(owner, "missing"), false);

  const now = new Date().toISOString();
  await scheduleStore.create({ id: "schedule-a", agentId: agent.id, ownerId: "owner-a", status: "active", intent, scheduleExpression: "0 0 * * *", timezone: "UTC", nextRunAt: now, lastRunAt: null, createdAt: now, updatedAt: now });
  assert.equal(await auth.canAccessSchedule(owner, "schedule-a", agent.id), true);
  assert.equal(await auth.canAccessSchedule(owner, "schedule-a", "other-agent"), false);
  assert.equal(await auth.canAccessSchedule(other, "schedule-a"), false);
  assert.equal(await auth.canAccessSchedule(owner, "missing"), false);
  assert.equal(await auth.canUpdateSchedule(owner, "schedule-a"), true);
  assert.equal(await auth.canDeleteSchedule(other, "schedule-a"), false);
  assert.equal(await auth.canPauseSchedule(owner, "schedule-a"), true);
  assert.equal(await auth.canResumeSchedule(owner, "schedule-a"), true);
  assert.equal(await auth.canDisableSchedule(owner, "schedule-a"), true);
});
