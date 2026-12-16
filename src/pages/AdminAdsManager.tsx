import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Megaphone, Pause, Play, Plus, RefreshCw } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';
import { useAuth } from '../contexts/AuthContext';
import { toast } from '../hooks/use-toast';
import { Button } from '../components/ui/button';

type AdRow = {
  id: string; title: string; description: string | null; target_url: string;
  image_urls: string[] | null; advertiser_name: string | null; status: string;
  ad_category: 'client' | 'partner' | 'configured'; display_side: 'left' | 'right';
  audience_roles: string[]; starts_at: string | null; ends_at: string | null;
};
type AdStats = { impressions: number; clicks: number; unique_visitors: number; click_through_rate: number };
const empty = { title: '', description: '', target_url: '', advertiser_name: '', image_url: '', ad_category: 'configured' as const, display_side: 'right' as const, audience_roles: '', starts_at: '', ends_at: '' };

export default function AdminAdsManager() {
  const { user } = useAuth();
  const [ads, setAds] = useState<AdRow[]>([]);
  const [stats, setStats] = useState<Record<string, AdStats>>({});
  const [form, setForm] = useState(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).from('agrilink_ads')
      .select('id,title,description,target_url,image_urls,advertiser_name,status,ad_category,display_side,audience_roles,starts_at,ends_at')
      .order('created_at', { ascending: false });
    if (error) {
      toast({ title: 'Não foi possível carregar a publicidade', description: error.message, variant: 'destructive' });
      setLoading(false); return;
    }
    const rows = (data ?? []) as AdRow[];
    setAds(rows);
    const entries = await Promise.all(rows.map(async ad => {
      const { data: result, error: statsError } = await (supabase as any).rpc('get_agrilink_ad_analytics', { p_ad_id: ad.id });
      return [ad.id, !statsError && result?.[0] ? result[0] as AdStats : null] as const;
    }));
    setStats(Object.fromEntries(entries.filter((entry): entry is readonly [string, AdStats] => Boolean(entry[1]))));
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const createAd = async () => {
    if (!user?.id) return;
    if (form.title.trim().length < 3 || form.title.trim().length > 120) { toast({ title: 'O título deve ter entre 3 e 120 caracteres.', variant: 'destructive' }); return; }
    if (form.description.trim().length < 10 || form.description.trim().length > 3000) { toast({ title: 'A descrição deve ter entre 10 e 3000 caracteres.', variant: 'destructive' }); return; }
    if (form.advertiser_name.trim() && form.advertiser_name.trim().length < 2) { toast({ title: 'O nome do anunciante deve ter pelo menos 2 caracteres.', variant: 'destructive' }); return; }
    let url: URL;
    try { url = new URL(form.target_url); } catch { toast({ title: 'Indique um endereço válido em HTTPS.', variant: 'destructive' }); return; }
    if (url.protocol !== 'https:') { toast({ title: 'A publicidade só pode encaminhar para endereços HTTPS.', variant: 'destructive' }); return; }
    const image = form.image_url.trim();
    if (image && !/^https:\/\//i.test(image)) { toast({ title: 'A imagem deve usar HTTPS.', variant: 'destructive' }); return; }
    if (form.starts_at && form.ends_at && new Date(form.ends_at) <= new Date(form.starts_at)) { toast({ title: 'A data final deve ser posterior à data inicial.', variant: 'destructive' }); return; }
    setSaving(true);
    const { error } = await (supabase as any).from('agrilink_ads').insert({
      title: form.title.trim(), description: form.description.trim(),
      target_url: url.toString(), image_urls: image ? [image] : [],
      advertiser_name: form.advertiser_name.trim() || null,
      ad_category: form.ad_category, display_side: form.display_side, display_mode: 'toast',
      audience_roles: form.audience_roles.split(',').map(x => x.trim().toLowerCase()).filter(Boolean),
      starts_at: form.starts_at ? new Date(form.starts_at).toISOString() : null,
      ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
      status: 'paused', created_by: user.id,
    });
    setSaving(false);
    if (error) { toast({ title: 'Não foi possível criar o anúncio', description: error.message, variant: 'destructive' }); return; }
    setForm(empty);
    toast({ title: 'Publicidade criada em pausa. Reveja e active quando estiver pronta.' });
    await load();
  };

  const setStatus = async (ad: AdRow, status: 'active' | 'paused') => {
    const { error } = await (supabase as any).from('agrilink_ads').update({ status, updated_at: new Date().toISOString() }).eq('id', ad.id);
    if (error) { toast({ title: 'Não foi possível actualizar o anúncio', description: error.message, variant: 'destructive' }); return; }
    toast({ title: status === 'active' ? 'Publicidade activada.' : 'Publicidade pausada.' });
    await load();
  };

  return <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><Megaphone size={24}/><div><h1 className="text-2xl font-bold">Publicidade AgriLink</h1><p className="text-sm text-muted-foreground">Criação, segmentação, programação e resultados.</p></div></div><Button variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw size={15} className="mr-2"/>Actualizar</Button></header>
    <section className="rounded-2xl border bg-card p-4 sm:p-5 space-y-4">
      <h2 className="font-semibold">Criar publicidade</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">Título<input maxLength={120} className="w-full rounded-lg border bg-background px-3 py-2" value={form.title} onChange={e=>setForm(v=>({...v,title:e.target.value}))}/></label>
        <label className="space-y-1 text-sm">Nome do anunciante<input maxLength={120} className="w-full rounded-lg border bg-background px-3 py-2" value={form.advertiser_name} onChange={e=>setForm(v=>({...v,advertiser_name:e.target.value}))}/></label>
        <label className="space-y-1 text-sm sm:col-span-2">Descrição<textarea maxLength={400} rows={2} className="w-full rounded-lg border bg-background px-3 py-2" value={form.description} onChange={e=>setForm(v=>({...v,description:e.target.value}))}/></label>
        <label className="space-y-1 text-sm sm:col-span-2">URL de destino (HTTPS)<input type="url" className="w-full rounded-lg border bg-background px-3 py-2" value={form.target_url} onChange={e=>setForm(v=>({...v,target_url:e.target.value}))}/></label>
        <label className="space-y-1 text-sm sm:col-span-2">URL da imagem (HTTPS, opcional)<input type="url" className="w-full rounded-lg border bg-background px-3 py-2" value={form.image_url} onChange={e=>setForm(v=>({...v,image_url:e.target.value}))}/></label>
        <label className="space-y-1 text-sm">Categoria<select className="w-full rounded-lg border bg-background px-3 py-2" value={form.ad_category} onChange={e=>setForm(v=>({...v,ad_category:e.target.value as typeof empty.ad_category}))}><option value="client">Cliente</option><option value="partner">Parceiro</option><option value="configured">Publicidade AgriLink</option></select></label>
        <label className="space-y-1 text-sm">Entrada no ecrã<select className="w-full rounded-lg border bg-background px-3 py-2" value={form.display_side} onChange={e=>setForm(v=>({...v,display_side:e.target.value as typeof empty.display_side}))}><option value="left">Esquerda</option><option value="right">Direita</option></select></label>
        <label className="space-y-1 text-sm sm:col-span-2">Perfis destinatários (opcional, separados por vírgula)<input placeholder="comprador, agricultor, motorista" className="w-full rounded-lg border bg-background px-3 py-2" value={form.audience_roles} onChange={e=>setForm(v=>({...v,audience_roles:e.target.value}))}/></label>
        <label className="space-y-1 text-sm">Início<input type="datetime-local" className="w-full rounded-lg border bg-background px-3 py-2" value={form.starts_at} onChange={e=>setForm(v=>({...v,starts_at:e.target.value}))}/></label>
        <label className="space-y-1 text-sm">Fim<input type="datetime-local" className="w-full rounded-lg border bg-background px-3 py-2" value={form.ends_at} onChange={e=>setForm(v=>({...v,ends_at:e.target.value}))}/></label>
      </div>
      <div className="flex justify-end"><Button onClick={()=>void createAd()} disabled={saving || form.title.trim().length < 3 || form.description.trim().length < 10 || !form.target_url.trim()}><Plus size={15} className="mr-2"/>{saving ? 'A criar…' : 'Criar em pausa'}</Button></div>
    </section>
    <section className="space-y-3"><h2 className="font-semibold">Campanhas existentes</h2>{loading ? <p className="text-sm text-muted-foreground">A carregar…</p> : ads.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">Ainda não existem anúncios.</p> : ads.map(ad => {
      const metrics = stats[ad.id];
      return <article key={ad.id} className="rounded-2xl border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{ad.title}</h3><span className="rounded-full bg-muted px-2 py-1 text-[10px] font-semibold uppercase">{ad.ad_category}</span><span className="rounded-full bg-muted px-2 py-1 text-[10px]">{ad.status === 'active' ? 'Activo' : 'Em pausa'}</span></div><p className="mt-1 break-all text-xs text-muted-foreground">{ad.target_url}</p><p className="mt-1 text-xs text-muted-foreground">{ad.audience_roles?.length ? ad.audience_roles.join(', ') : 'Todos os perfis'} · Entrada pela {ad.display_side === 'left' ? 'esquerda' : 'direita'}</p></div><Button size="sm" variant={ad.status === 'active' ? 'outline' : 'default'} onClick={()=>void setStatus(ad,ad.status === 'active' ? 'paused' : 'active')}>{ad.status === 'active' ? <><Pause size={14} className="mr-1"/>Pausar</> : <><Play size={14} className="mr-1"/>Activar</>}</Button></div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Impressões</p><p className="text-lg font-bold tabular-nums">{metrics?.impressions ?? '—'}</p></div><div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Cliques</p><p className="text-lg font-bold tabular-nums">{metrics?.clicks ?? '—'}</p></div><div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">Visitantes</p><p className="text-lg font-bold tabular-nums">{metrics?.unique_visitors ?? '—'}</p></div><div className="rounded-lg bg-muted/50 p-3"><p className="text-xs text-muted-foreground">CTR</p><p className="text-lg font-bold tabular-nums">{metrics ? `${Number(metrics.click_through_rate).toFixed(2)}%` : '—'}</p></div></div>
        <p className="text-[11px] text-muted-foreground">Métricas aproximadas com deduplicação diária; visitantes não representam pessoas únicas verificadas.</p>
      </article>;
    })}</section>
  </main>;
}
