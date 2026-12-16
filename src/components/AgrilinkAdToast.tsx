import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Megaphone, X } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';
import { useAuth } from '../contexts/AuthContext';
import agrilinkLogo from '../assets/agrilink-logo.png';

type Ad = {
  id: string;
  title: string;
  description: string | null;
  target_url: string;
  image_urls: string[] | null;
  advertiser_name: string | null;
  ad_category: 'client' | 'partner' | 'configured';
  display_side: 'left' | 'right';
  audience_roles: string[] | null;
};

const visitorKey = 'agrilink:share-visitor:v1';
function visitorToken(): string | null {
  try {
    const existing = localStorage.getItem(visitorKey);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const next = crypto.randomUUID();
    localStorage.setItem(visitorKey, next);
    return next;
  } catch { return null; }
}

function safeExternalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch { return null; }
}

const categoryLabel: Record<Ad['ad_category'], string> = {
  client: 'Cliente',
  partner: 'Parceiro',
  configured: 'Publicidade AgriLink',
};

export default function AgrilinkAdToast() {
  const { userProfile } = useAuth();
  const [ads, setAds] = useState<Ad[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const role = String(userProfile?.user_type ?? '').toLowerCase();

  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data, error } = await (supabase as any).from('agrilink_ads')
        .select('id,title,description,target_url,image_urls,advertiser_name,ad_category,display_side,audience_roles')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(12);
      if (!active || error) return;
      const eligible = ((data ?? []) as Ad[]).filter((ad) =>
        (!ad.audience_roles?.length || ad.audience_roles.includes(role))
        && Boolean(safeExternalUrl(ad.target_url))
        && Boolean(ad.title?.trim())
      );
      setAds(eligible);
    };
    void load();
    return () => { active = false; };
  }, [role]);

  const visibleAds = useMemo(() => ads.filter((ad) => !dismissed.includes(ad.id)), [ads, dismissed]);
  const ad = visibleAds.length ? visibleAds[index % visibleAds.length] : null;

  const adId = ad?.id;

  useEffect(() => {
    if (!adId) return;
    void (supabase as any).rpc('record_agrilink_ad_event', {
      p_ad_id: adId, p_event_type: 'impression', p_visitor_token: visitorToken(),
    });
  }, [adId]);

  useEffect(() => {
    if (visibleAds.length < 2) return;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % visibleAds.length), 18000);
    return () => window.clearInterval(timer);
  }, [visibleAds.length]);

  if (!ad) return null;
  const image = ad.image_urls?.find((url) => /^https:\/\//i.test(url));
  const href = safeExternalUrl(ad.target_url);
  const side = ad.display_side === 'left' ? 'left-3 sm:left-5' : 'right-3 sm:right-5';

  const recordClick = () => {
    void (supabase as any).rpc('record_agrilink_ad_event', {
      p_ad_id: ad.id, p_event_type: 'click', p_visitor_token: visitorToken(),
    });
  };

  return (
    <aside className={`agrilink-ad-toast fixed ${side} bottom-24 z-[70] w-[min(21rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-white/50 bg-background/90 shadow-xl backdrop-blur-xl transition-all duration-500 motion-reduce:transition-none`} style={{ animation: ad.display_side === 'left' ? 'agrilink-ad-enter-left 420ms cubic-bezier(.16,1,.3,1) both' : 'agrilink-ad-enter-right 420ms cubic-bezier(.16,1,.3,1) both' }} aria-label="Publicidade AgriLink">
      <style>{`@keyframes agrilink-ad-enter-left{from{transform:translateX(-28px);opacity:0}to{transform:translateX(0);opacity:1}}@keyframes agrilink-ad-enter-right{from{transform:translateX(28px);opacity:0}to{transform:translateX(0);opacity:1}}@media(prefers-reduced-motion:reduce){.agrilink-ad-toast{animation:none!important;transition:none!important}}`}</style>
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <span className="flex min-w-0 items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground"><img src={agrilinkLogo} alt="AgriLink" className="h-4 w-4 object-contain"/> {categoryLabel[ad.ad_category]}</span>
        <button type="button" onClick={() => setDismissed((items) => [...items, ad.id])} aria-label="Fechar publicidade" className="rounded-full p-1.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X size={14}/></button>
      </div>
      <a href={href ?? undefined} target="_blank" rel="noopener noreferrer" onClick={recordClick} className="block p-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <div className="flex items-start gap-3">
          {image ? <img src={image} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-xl object-cover"/> : <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Megaphone size={21}/></div>}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{ad.title}</p>
            {ad.advertiser_name && <p className="truncate text-xs text-muted-foreground">{ad.advertiser_name}</p>}
            {ad.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{ad.description}</p>}
            <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-primary">Saber mais <ExternalLink size={11}/></span>
          </div>
        </div>
      </a>
    </aside>
  );
}
