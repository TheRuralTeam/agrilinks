import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Clock3, History, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { supabase } from "../../integrations/supabase/client";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";

type ApprovalEvent = {
  id: string;
  entity_type: string;
  entity_id: string;
  stage: string;
  previous_state: string | null;
  new_state: string;
  actor_id: string | null;
  actor_name: string | null;
  reason: string | null;
  evidence_reference: string | null;
  occurred_at: string;
};

const ENTITY_LABELS: Record<string, string> = {
  product: "Produto",
  driver_license: "Carta de condução",
  driver_vehicle: "Veículo",
  p2p_application: "Candidatura P2P",
  p2p_bank_account: "Conta bancária P2P",
  payout_beneficiary: "Beneficiário de payout",
  payment_recipient: "Destinatário de pagamento",
};

const STATE_LABELS: Record<string, string> = {
  pending_approval: "Pendente",
  pending_review: "Pendente de revisão",
  approved: "Aprovado",
  active: "Activo",
  rejected: "Rejeitado",
  verified: "Verificado",
  unverified: "Não verificado",
  suspended: "Suspenso",
  needs_information: "Informação necessária",
  updated: "Actualizado",
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat("pt-AO", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export default function AdminApprovalHistory() {
  const [events, setEvents] = useState<ApprovalEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcError } = await (supabase as any).rpc("admin_list_approval_events", {
        p_entity_type: filter === "all" ? null : filter,
        p_entity_id: null,
        p_limit: 250,
      });
      if (rpcError) throw rpcError;
      setEvents((data ?? []) as ApprovalEvent[]);
    } catch (cause) {
      const message = cause && typeof cause === "object" && "message" in cause
        ? String((cause as { message: unknown }).message)
        : "Não foi possível carregar o histórico administrativo.";
      setError(message);
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { void load(); }, [load]);

  const visibleEvents = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return events;
    return events.filter((event) => [
      event.entity_id,
      event.actor_name,
      event.actor_id,
      event.reason,
      event.evidence_reference,
      event.new_state,
      event.previous_state,
    ].some((value) => value?.toLocaleLowerCase().includes(term)));
  }, [events, search]);

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-foreground">
            <History className="h-5 w-5 text-primary" /> Histórico de decisões administrativas
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Registo cronológico partilhado das alterações de estado e dos respectivos responsáveis.
          </p>
        </div>
        <Button variant="outline" onClick={() => void load()} disabled={loading} className="gap-2">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Actualizar
        </Button>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar por ID, administrador, motivo ou evidência" className="pl-9" />
        </div>
        <select value={filter} onChange={(event) => setFilter(event.target.value)} className="h-10 rounded-md border bg-background px-3 text-sm sm:w-64">
          <option value="all">Todos os processos</option>
          {Object.entries(ENTITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between text-base">
            <span>Eventos registados</span>
            <Badge variant="secondary">{visibleEvents.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </div>
          )}
          {loading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">A carregar o histórico…</div>
          ) : !error && visibleEvents.length === 0 ? (
            <div className="py-10 text-center">
              <ShieldCheck className="mx-auto mb-3 h-9 w-9 text-muted-foreground/50" />
              <p className="font-medium">Ainda não existem eventos para este filtro.</p>
              <p className="mt-1 text-sm text-muted-foreground">As decisões futuras registadas pelos fluxos ligados ao ledger aparecerão aqui.</p>
            </div>
          ) : (
            <ol className="divide-y">
              {visibleEvents.map((event) => (
                <li key={event.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{ENTITY_LABELS[event.entity_type] ?? event.entity_type}</span>
                      <Badge variant="outline">{STATE_LABELS[event.new_state] ?? event.new_state}</Badge>
                      <Badge variant="secondary">{event.stage === "second_review" ? "Segunda validação" : event.stage === "resubmission" ? "Nova submissão" : event.stage === "suspension" ? "Suspensão" : event.stage === "revocation" ? "Revogação" : "Registo inicial"}</Badge>
                    </div>
                    <p className="break-all font-mono text-xs text-muted-foreground">{event.entity_id}</p>
                    <p className="text-sm text-muted-foreground">
                      Estado anterior: <strong className="text-foreground">{STATE_LABELS[event.previous_state ?? ""] ?? event.previous_state ?? "—"}</strong>
                      {" "}→ Estado registado: <strong className="text-foreground">{STATE_LABELS[event.new_state] ?? event.new_state}</strong>
                    </p>
                    {event.reason && <p className="whitespace-pre-wrap text-sm">{event.reason}</p>}
                    {event.evidence_reference && <p className="break-all text-xs text-muted-foreground">Evidência: {event.evidence_reference}</p>}
                    <p className="text-xs text-muted-foreground">Responsável: {event.actor_name || event.actor_id || "Não identificado"}</p>
                  </div>
                  <div className="flex items-start gap-1 text-xs text-muted-foreground sm:justify-end">
                    <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {formatDate(event.occurred_at)}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      <p className="rounded-lg border bg-muted/30 p-3 text-xs leading-5 text-muted-foreground">
        Este ecrã apresenta o ledger de auditoria existente. Não executa nem representa, por si só, uma segunda aprovação. KYC, validação bancária independente, custódia, reconciliação e activação operacional continuam a obedecer aos respectivos fluxos e permissões.
      </p>
    </section>
  );
}
