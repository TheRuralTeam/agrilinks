/**
 * A recent authenticated heartbeat is evidence that the account is active,
 * even if a Realtime Presence snapshot has not propagated yet.
 */
export function isChatHeartbeatFresh(
  lastSeenAt: string | null,
  now = new Date(),
  maxAgeMs = 45_000,
): boolean {
  if (!lastSeenAt) return false;
  const timestamp = new Date(lastSeenAt).getTime();
  if (!Number.isFinite(timestamp)) return false;
  const ageMs = now.getTime() - timestamp;
  return ageMs >= -5_000 && ageMs <= maxAgeMs;
}

/**
 * Human-readable offline state for the direct chat.
 * The timestamp is the last persisted heartbeat, not a claim of millisecond
 * precision about when a device disconnected.
 */
export function formatChatLastSeen(lastSeenAt: string | null, now = new Date()): string {
  if (!lastSeenAt) return "Última atividade indisponível";

  const lastSeen = new Date(lastSeenAt);
  if (!Number.isFinite(lastSeen.getTime())) return "Última atividade indisponível";

  const elapsedMs = Math.max(0, now.getTime() - lastSeen.getTime());
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const todayOrdinal = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const lastSeenOrdinal = Date.UTC(lastSeen.getFullYear(), lastSeen.getMonth(), lastSeen.getDate());
  const calendarDays = Math.max(0, Math.floor((todayOrdinal - lastSeenOrdinal) / day));

  if (elapsedMs < minute) return "Offline agora mesmo";
  if (calendarDays === 1) {
    return `Offline ontem às ${lastSeen.toLocaleTimeString("pt-AO", { hour: "2-digit", minute: "2-digit" })}`;
  }
  if (calendarDays === 0 && elapsedMs < hour) {
    const minutes = Math.max(1, Math.floor(elapsedMs / minute));
    return `Offline há ${minutes} min`;
  }
  if (calendarDays === 0 && elapsedMs < day) {
    const hours = Math.max(1, Math.floor(elapsedMs / hour));
    return `Offline há ${hours} h`;
  }
  if (calendarDays < 30) {
    return `Offline há ${Math.max(2, calendarDays)} dias`;
  }

  return `Offline desde ${lastSeen.toLocaleDateString("pt-AO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })} às ${lastSeen.toLocaleTimeString("pt-AO", { hour: "2-digit", minute: "2-digit" })}`;
}
