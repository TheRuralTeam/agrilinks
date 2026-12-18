import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, RefreshCw, Search, ReceiptText, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { supabase } from '../integrations/supabase/client';
import { toast } from 'sonner';
import { FONT, T } from '../lib/brand';

type FinancialTransaction = {
  transaction_code: string;
  transaction_type: string;
  amount: number;
  currency: string;
  status: string;
  occurred_at: string;
  participant_name: string;
  source: string;
  reference_id: string | null;
};

const typeLabels: Record<string,string> = {
  compra: 'Compra',
  purchase: 'Compra',
  deposit: 'Depósito',
  transfer: 'Transferência',
  refund: 'Reembolso',
  commission: 'Comissão AgriLink',
  payout: 'Repasse',
  order_payment: 'Pagamento de compra',
  payment: 'Pagamento',
  withdrawal: 'Levantamento',
  saque: 'Levantamento',
  pagamento_p2p: 'Pagamento P2P',
  repasse_motorista: 'Repasse ao motorista',
  repasse_fornecedor: 'Repasse ao fornecedor',
  alocacao_motorista: 'Alocação do motorista',
  alocacao_fornecedor: 'Alocação do fornecedor',
  comissao_plataforma: 'Comissão AgriLink',
  wallet_operation: 'Movimento de carteira',
};

const statusLabels: Record<string,string> = {
  processing: 'A processar',
  pending: 'Pendente',
  succeeded: 'Concluída',
  completed: 'Concluída',
  paid: 'Pago',
  failed: 'Falhou',
  cancelled: 'Cancelada',
  canceled: 'Cancelada',
  refunded: 'Reembolsada',
  blocked: 'Bloqueada',
  available: 'Disponível',
  released: 'Libertada',
};

const statusVariant = (status: string): 'default'|'secondary'|'destructive'|'outline' => {
  if (['succeeded','completed','paid','released','available'].includes(status)) return 'default';
  if (['failed','cancelled','canceled'].includes(status)) return 'destructive';
  if (['processing','pending','blocked'].includes(status)) return 'secondary';
  return 'outline';
};

const formatMoney = (amount: number, currency: string) => {
  try {
    return new Intl.NumberFormat('pt-AO',{style:'currency',currency:currency || 'AOA',maximumFractionDigits:2}).format(Number(amount));
  } catch {
    return `${new Intl.NumberFormat('pt-AO').format(Number(amount))} ${currency || 'AOA'}`;
  }
};

export default function AdminTransactions() {
  const navigate = useNavigate();
  const [items,setItems] = useState<FinancialTransaction[]>([]);
  const [query,setQuery] = useState('');
  const [statusFilter,setStatusFilter] = useState('all');
  const [loading,setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const {data,error} = await (supabase as any).rpc('admin_list_financial_transactions',{p_limit:250});
      if (error) throw error;
      setItems((data ?? []) as FinancialTransaction[]);
    } catch (error) {
      console.error('[AgriLink] Falha ao carregar transações financeiras',error);
      toast.error('Não foi possível carregar as transações financeiras.');
    } finally {
      setLoading(false);
    }
  },[]);

  useEffect(()=>{void load()},[load]);

  const statuses = useMemo(()=>Array.from(new Set(items.map(item=>item.status))).sort(),[items]);
  const filtered = useMemo(()=>{
    const needle=query.trim().toLocaleLowerCase('pt-AO');
    return items.filter(item=>{
      if(statusFilter!=='all' && item.status!==statusFilter) return false;
      if(!needle) return true;
      return [item.transaction_code,item.transaction_type,item.participant_name,item.source,item.status]
        .some(value=>String(value ?? '').toLocaleLowerCase('pt-AO').includes(needle));
    });
  },[items,query,statusFilter]);

  return (
    <main className="min-h-screen px-4 py-6 sm:px-6 lg:px-8" style={{background:T.canvas,fontFamily:FONT}}>
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-5">
          <div>
            <Button variant="ghost" size="sm" className="-ml-2 mb-2" onClick={()=>navigate('/admindashboard')}>
              <ArrowLeft className="mr-2 h-4 w-4"/> Administração
            </Button>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">AgriLink · Controlo financeiro</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Transações</h1>
            <p className="mt-2 text-sm text-muted-foreground">Registo central dos pagamentos, movimentos de carteira, operações P2P, alocações e repasses.</p>
          </div>
          <Button variant="outline" onClick={()=>void load()} disabled={loading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${loading?'animate-spin':''}`}/> Actualizar
          </Button>
        </header>

        <Card className="border-[#B8D7BE] bg-[#F3F8F2]">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#176B3A]" />
              <div>
                <h2 className="font-semibold text-[#174D2B]">Confirmar recebimento de fundos</h2>
                <p className="mt-1 max-w-2xl text-sm text-[#526157]">
                  Consulte o comprovativo submetido pelo comprador, confirme o crédito no canal bancário oficial e registe a referência bancária, o montante, a data e a evidência independente. O comprovativo, por si só, não confirma o recebimento.
                </p>
              </div>
            </div>
            <Button className="shrink-0" onClick={() => navigate('/admindashboard/reconciliacao-pagamentos')}>
              Abrir reconciliação bancária
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="grid gap-3 p-4 sm:grid-cols-[1fr_220px]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"/>
              <Input className="pl-9" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Pesquisar ID, tipo ou interveniente"/>
            </div>
            <select aria-label="Filtrar por estado" className="min-h-10 rounded-md border bg-background px-3 text-sm" value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}>
              <option value="all">Todos os estados</option>
              {statuses.map(status=><option key={status} value={status}>{statusLabels[status] ?? status}</option>)}
            </select>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base"><ReceiptText className="h-4 w-4"/>Movimentos financeiros</CardTitle>
            <Badge variant="outline">{filtered.length} registo(s)</Badge>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? <p className="p-8 text-center text-sm text-muted-foreground">A carregar transações…</p>
            : filtered.length===0 ? <div className="p-10 text-center"><ReceiptText className="mx-auto h-8 w-8 text-muted-foreground"/><p className="mt-3 font-medium">Nenhuma transação encontrada</p><p className="mt-1 text-sm text-muted-foreground">Os movimentos financeiros registados aparecerão aqui.</p></div>
            : <div className="divide-y">
              {filtered.map(item=>(
                <article key={item.transaction_code} className="grid gap-2 px-4 py-4 sm:grid-cols-[1.1fr_1.2fr_1fr_0.8fr_1fr] sm:items-center sm:px-5">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#176B3A]">{item.transaction_code}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{item.source}</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium">{typeLabels[item.transaction_type] ?? item.transaction_type.replace(/_/g,' ')}</p>
                    <p className="text-xs text-muted-foreground">{item.participant_name || 'Interveniente não identificado'}</p>
                  </div>
                  <p className="text-sm font-semibold tabular-nums">{formatMoney(item.amount,item.currency)}</p>
                  <div><Badge variant={statusVariant(item.status)}>{statusLabels[item.status] ?? item.status}</Badge></div>
                  <p className="text-xs text-muted-foreground">{new Date(item.occurred_at).toLocaleString('pt-AO')}</p>
                </article>
              ))}
            </div>}
          </CardContent>
        </Card>
        <p className="text-xs text-muted-foreground">A lista agrega registos existentes dos livros financeiros. A confirmação de crédito bancário e a libertação de alocações continuam nos respectivos controlos financeiros.</p>
      </div>
    </main>
  );
}
