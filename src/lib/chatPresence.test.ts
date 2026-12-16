import { describe, expect, it } from "vitest";
import { formatChatLastSeen, isChatHeartbeatFresh } from "./chatPresence";

describe("chat presence heartbeat", () => {
  const now = new Date("2026-12-12T12:00:00.000Z");

  it("treats a recent heartbeat as online while Realtime presence propagates", () => {
    expect(isChatHeartbeatFresh("2026-12-12T11:59:40.000Z", now)).toBe(true);
    expect(isChatHeartbeatFresh("2026-12-12T11:59:14.000Z", now)).toBe(false);
    expect(isChatHeartbeatFresh(null, now)).toBe(false);
  });

  it("rejects invalid and implausibly future timestamps", () => {
    expect(isChatHeartbeatFresh("invalid", now)).toBe(false);
    expect(isChatHeartbeatFresh("2026-12-12T12:00:10.000Z", now)).toBe(false);
  });
});

describe("formatChatLastSeen", () => {
  const now = new Date("2026-12-12T12:00:00.000Z");
  it("reports unavailable timestamps without inventing a last-seen time", () => {
    expect(formatChatLastSeen(null, now)).toBe("Última atividade indisponível");
    expect(formatChatLastSeen("invalid", now)).toBe("Última atividade indisponível");
  });
  it("formats minute and hour intervals", () => {
    expect(formatChatLastSeen("2026-12-12T11:58:00.000Z", now)).toBe("Offline há 2 min");
    expect(formatChatLastSeen("2026-12-12T09:00:00.000Z", now)).toBe("Offline há 3 h");
  });
  it("uses yesterday wording after 24 hours", () => {
    expect(formatChatLastSeen("2026-12-11T11:00:00.000Z", now)).toContain("Offline ontem às");
  });
  it("uses day counts and an absolute date for older activity", () => {
    expect(formatChatLastSeen("2026-12-08T12:00:00.000Z", now)).toBe("Offline há 4 dias");
    expect(formatChatLastSeen("2026-10-01T10:30:00.000Z", now)).toContain("Offline desde");
  });
});
