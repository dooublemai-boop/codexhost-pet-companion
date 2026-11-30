import { describe, expect, it } from "vitest";
import { groupSessionFamilies } from "../shared/session-families.mjs";

const session = (threadId, parentThreadId) => ({
  threadId,
  ...(parentThreadId ? { parentThreadId } : {}),
});

describe("groupSessionFamilies", () => {
  it("attaches dispatched Agent sessions to their parent card", () => {
    const parent = session("parent");
    const agentA = session("agent-a", "parent");
    const agentB = session("agent-b", "parent");
    const otherParent = session("other-parent");

    expect(groupSessionFamilies([parent, agentA, agentB, otherParent])).toEqual([
      { session: parent, agents: [agentA, agentB] },
      { session: otherParent, agents: [] },
    ]);
  });

  it("shows legacy and orphan sessions as independent cards", () => {
    const legacy = session("legacy");
    const orphan = session("orphan", "not-present");

    expect(groupSessionFamilies([legacy, orphan])).toEqual([
      { session: legacy, agents: [] },
      { session: orphan, agents: [] },
    ]);
  });

  it("collects nested dispatched sessions under the top-level card", () => {
    const parent = session("parent");
    const agent = session("agent", "parent");
    const delegatedAgent = session("delegated-agent", "agent");

    expect(groupSessionFamilies([parent, agent, delegatedAgent])).toEqual([
      { session: parent, agents: [agent, delegatedAgent] },
    ]);
  });

  it("handles circular parent references without dropping sessions", () => {
    const first = session("first", "second");
    const second = session("second", "first");

    expect(groupSessionFamilies([first, second])).toEqual([
      { session: first, agents: [second] },
    ]);
  });
});
