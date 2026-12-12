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

  if (elapsedMs < minute) return "Offline agora mesmo";
  if (elapsedMs < hour) {
    const minutes = Math.max(1, Math.floor(elapsedMs / minute));
    return `Offline há ${minutes} min`;
  }
  if (elapsedMs < day) {
    const hours = Math.floor(elapsedMs / hour);
    return `Offline há ${hours} h`;
  }
  if (elapsedMs < 2 * day) {
    return `Offline ontem às ${lastSeen.toLocaleTimeString("pt-AO", { hour: "2-digit", minute: "2-digit" })}`;
  }
  if (elapsedMs < 30 * day) {
    const days = Math.floor(elapsedMs / day);
    return `Offline há ${days} dias`;
  }

  return `Offline desde ${lastSeen.toLocaleDateString("pt-AO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })} às ${lastSeen.toLocaleTimeString("pt-AO", { hour: "2-digit", minute: "2-digit" })}`;
}
