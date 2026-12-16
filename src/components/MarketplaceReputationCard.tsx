import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';

type Reputation = { supplier_average: number | null; supplier_review_count: number; driver_average: number | null; driver_review_count: number };

export default function MarketplaceReputationCard({ userId, userType }: { userId: string; userType: string | null }) {
  const [data, setData] = useState<Reputation | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data: result, error } = await supabase.rpc('get_marketplace_reputation', { p_user_id: userId });
      if (!active) return;
      if (!error && result?.[0]) setData(result[0] as Reputation);
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [userId]);
  const isDriver = userType === 'motorista';
  const average = isDriver ? data?.driver_average : data?.supplier_average;
  const count = isDriver ? data?.driver_review_count : data?.supplier_review_count;
  return <section className="rounded-2xl border bg-card p-4" aria-label="Reputação verificada">
    <div className="flex items-center gap-2"><Star size={17} className="text-amber-500"/><h2 className="font-semibold">Reputação AgriLink</h2></div>
    {loading ? <p className="mt-2 text-sm text-muted-foreground">A consultar avaliações verificadas…</p> : count ? <div className="mt-2 flex items-baseline gap-2"><span className="text-2xl font-bold tabular-nums">{Number(average ?? 0).toFixed(2)}</span><span className="text-sm text-muted-foreground">/ 5 · {count} {count === 1 ? 'avaliação' : 'avaliações'} de compras confirmadas</span></div> : <p className="mt-2 text-sm text-muted-foreground">Ainda não existem avaliações de compras confirmadas.</p>}
  </section>;
}
