import { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { supabase } from '../../integrations/supabase/client';

type Analytics = { visits: number; clicks: number; conversions: number; unique_visitors: number };
export default function ProductShareAnalyticsCard({ productId }: { productId: string }) {
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data: result, error } = await supabase.rpc('get_product_share_analytics', { p_product_id: productId });
      if (!active) return;
      if (!error && result?.[0]) setData(result[0] as Analytics);
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [productId]);
  return <section className="mt-4 rounded-2xl border bg-card p-4" aria-label="Estatísticas de partilha do produto">
    <div className="flex items-center gap-2"><BarChart3 size={17}/><h3 className="font-semibold">Desempenho da partilha</h3></div>
    {loading ? <p className="mt-2 text-sm text-muted-foreground">A consultar métricas…</p> : data ? <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {[['Visitas',data.visits],['Cliques',data.clicks],['Conversões',data.conversions],['Visitantes aprox.',data.unique_visitors]].map(([label,value])=><div key={String(label)} className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-bold tabular-nums">{Number(value).toLocaleString('pt-AO')}</p></div>)}
    </div> : <p className="mt-2 text-sm text-muted-foreground">As métricas ainda não estão disponíveis.</p>}
    <p className="mt-2 text-[11px] text-muted-foreground">Visitantes são aproximações pseudónimas com deduplicação diária, não pessoas únicas verificadas.</p>
  </section>;
}
