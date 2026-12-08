import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Download,
  Handshake,
  MapPin,
  Megaphone,
  Menu,
  MessageCircle,
  PackageCheck,
  ShieldCheck,
  ShoppingBasket,
  Smartphone,
  Sprout,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import DailyProductPriceTicker from '../components/DailyProductPriceTicker';
import { useAuth } from '../contexts/AuthContext';
import { getProvincesForCountry } from '../data/country-locations';
import { supabase } from '../integrations/supabase/client';
import { AMBER, FONT, TOMATO } from '../lib/brand';
import agrilinkLogo from '../assets/agrilink-logo.png';
import totalEnergies from '../assets/Parceiros Institucionais/total energies.png';
import totalEnergies100 from '../assets/Parceiros Institucionais/Total Energies 100 anos 100 empreendedores.png';

type LiveProduct = {
  id: string;
  name: string;
  price: number;
  unit: string;
  quantity: number;
  provinceId: string;
  municipalityId: string;
  harvestDate: string | null;
};

type ParticipantMetric = {
  label: string;
  count: number;
};

const MINIMUM_PUBLIC_COUNT = 5;
const SUPPORT_PHONE_LABEL = '+244 937 577 782';
const WHATSAPP_SUPPORT = `https://wa.me/244937577782?text=${encodeURIComponent('Olá, preciso de ajuda com a AgriLink.')}`;
const WHATSAPP_CHANNEL = 'https://whatsapp.com/channel/0029VbC3GFWLtOjH5AC9Xs45';
const highPriorityImage = { fetchpriority: 'high' };

const roles = [
  {
    name: 'Produtor',
    description: 'Vende ao comprador certo, antes da colheita.',
    profile: 'produtor',
    icon: Sprout,
  },
  {
    name: 'Comprador',
    description: 'Compra directo, com preço e prazo claros.',
    profile: 'comprador',
    icon: ShoppingBasket,
  },
  {
    name: 'Motorista',
    description: 'Mais cargas, com pagamento organizado.',
    profile: 'motorista',
    icon: Truck,
  },
  {
    name: 'Agente de campo',
    description: 'Apoia produtores no terreno e nas operações.',
    profile: 'agente',
    icon: UserCheck,
  },
];

/* Logotipos de parceiros: lê automaticamente todas as imagens de src/assets/parceiros (e subpastas). */
const partnerFiles = import.meta.glob('../assets/parceiros/**/*.{png,jpg,jpeg,webp,svg}', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

const partnerList = [
  ...Object.entries(partnerFiles).map(([path, src]) => ({ path, src })),
  { path: 'total energies.png', src: totalEnergies },
  { path: 'Total Energies 100 anos 100 empreendedores.png', src: totalEnergies100 },
].filter((item, index, all) => all.findIndex((other) => other.src === item.src) === index);

const partners = partnerList
  .map(({ path, src }) => ({
    src,
    name: (path.split('/').pop() ?? 'Parceiro')
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]?(removebg-preview|no-bg)/gi, '')
      .replace(/WhatsApp.*$/i, 'Parceiro')
      .replace(/[_-]+/g, ' ')
      .trim(),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

// repete a lista até a faixa ficar larga o suficiente para o loop contínuo
const partnerLoop = (() => {
  if (!partners.length) return [];
  const half = [...partners];
  while (half.length < 8) half.push(...partners);
  return [...half, ...half];
})();

const steps = [
  { title: 'Publica', description: 'Mostra o que tens.', icon: Sprout },
  { title: 'Negoceia', description: 'Combina preço e quantidade.', icon: Handshake },
  { title: 'Paga em garantia', description: 'O dinheiro só sai na entrega.', icon: ShieldCheck },
  { title: 'Entrega', description: 'Acompanha a carga no mapa.', icon: PackageCheck },
];

const formatPrice = (price: number) =>
  `${new Intl.NumberFormat('pt-AO', { maximumFractionDigits: 2 }).format(price)} Kz`;

const formatUnit = (unit: string | null) => unit || 'unidade';

const formatLocation = (provinceId: string, municipalityId: string) => {
  const provinces = getProvincesForCountry('AO');
  const province = provinces.find((item) => item.id === provinceId);
  const municipality = province?.municipalities.find((item) => item.id === municipalityId);
  return [municipality?.name || municipalityId, province?.name || provinceId].join(', ');
};

const getAvailability = (date: string | null) => {
  if (!date) return { label: 'Disponibilidade por confirmar', future: false };
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return { label: 'Disponibilidade por confirmar', future: false };
  const harvestDate = new Date(year, month - 1, day);
  if (harvestDate <= new Date(new Date().setHours(0, 0, 0, 0)))
    return { label: 'Disponível agora', future: false };
  return {
    label: `Colheita ${new Intl.DateTimeFormat('pt-AO', { day: '2-digit', month: '2-digit' }).format(harvestDate)}`,
    future: true,
  };
};

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.6-6 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.7 1.1 7.8 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 16.1 19 13 24 13c3 0 5.7 1.1 7.8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.4 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.5-5.2l-6.2-5.2c-2 1.4-4.5 2.4-7.3 2.4-5.3 0-9.7-3.4-11.3-8l-6.5 5C9.6 39.5 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.2 5.6l6.2 5.2c-.4.4 6.7-4.9 6.7-14.8 0-1.2-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

export default function AgriLinkLanding() {
  const navigate = useNavigate();
  const { signInWithGoogle } = useAuth();
  const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contact, setContact] = useState('');
  const [authError, setAuthError] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [products, setProducts] = useState<LiveProduct[]>([]);
  const [productError, setProductError] = useState(false);
  const [activeProductIndex, setActiveProductIndex] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [metrics, setMetrics] = useState<ParticipantMetric[]>([]);
  const [metricsError, setMetricsError] = useState(false);

  useEffect(() => {
    let active = true;
    const loadProducts = async () => {
      try {
        const { data, error } = await supabase
          .from('products_public')
          .select(
            'id, product_type, price, quantity, harvest_date, sale_unit, province_id, municipality_id, status'
          )
          .eq('status', 'active')
          .gt('quantity', 0)
          .order('created_at', { ascending: false })
          .limit(3);
        if (!active) return;
        if (error) {
          console.error('[AgriLink] Não foi possível carregar as ofertas públicas:', error);
          setProductError(true);
          return;
        }
        const validProducts = (data ?? []).flatMap((row) => {
          const price = Number(row.price);
          const quantity = Number(row.quantity);
          if (
            !row.id ||
            !row.product_type?.trim() ||
            !row.province_id ||
            !row.municipality_id ||
            !Number.isFinite(price) ||
            price <= 0 ||
            !Number.isFinite(quantity) ||
            quantity <= 0
          )
            return [];
          return [
            {
              id: row.id,
              name: row.product_type.trim(),
              price,
              unit: formatUnit(row.sale_unit),
              quantity,
              provinceId: row.province_id,
              municipalityId: row.municipality_id,
              harvestDate: row.harvest_date,
            },
          ];
        });
        setProducts(validProducts);
      } catch (error) {
        if (!active) return;
        console.error('[AgriLink] Não foi possível carregar as ofertas públicas:', error);
        setProductError(true);
      }
    };
    void loadProducts();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => setReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener('change', updatePreference);
    return () => preference.removeEventListener('change', updatePreference);
  }, []);

  useEffect(() => {
    let active = true;
    const rolesToCount = [
      { type: 'agricultor' as const, label: 'produtores' },
      { type: 'comprador' as const, label: 'compradores' },
      { type: 'motorista' as const, label: 'motoristas' },
    ];
    let failedCount = false;

    void Promise.all(
      rolesToCount.map(async ({ type, label }) => {
        const { count, error } = await supabase
          .from('public_user_profiles')
          .select('id', { count: 'exact', head: true })
          .eq('user_type', type);
        if (error) {
          failedCount = true;
          console.error(`[AgriLink] Não foi possível contar ${label}:`, error);
          return null;
        }
        return count !== null && count >= MINIMUM_PUBLIC_COUNT ? { label, count } : null;
      })
    )
      .then((results) => {
        if (!active) return;
        const availableMetrics = results.filter((item): item is ParticipantMetric => item !== null);
        setMetrics(availableMetrics);
        setMetricsError(failedCount);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('[AgriLink] Não foi possível carregar as contagens públicas:', error);
        setMetricsError(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (products.length < 2) return undefined;
    if (reducedMotion) return undefined;
    const intervalId = window.setInterval(() => {
      setActiveProductIndex((index) => (index + 1) % products.length);
    }, 6_000);
    return () => window.clearInterval(intervalId);
  }, [products.length, reducedMotion]);

  const continueRegistration = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const params = new URLSearchParams({ contact: contact.trim() });
    navigate(`/cadastro?${params.toString()}`);
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setAuthError('');
    try {
      const { error } = await signInWithGoogle('/app');
      if (error) {
        console.error('[AgriLink] Não foi possível iniciar sessão com Google:', error);
        setAuthError('Não foi possível continuar com o Google. Tenta novamente.');
      }
    } catch (error) {
      console.error('[AgriLink] Não foi possível iniciar sessão com Google:', error);
      setAuthError('Não foi possível continuar com o Google. Tenta novamente.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const activeProduct = products[activeProductIndex % Math.max(products.length, 1)];
  const availability = activeProduct ? getAvailability(activeProduct.harvestDate) : null;
  const registrationHref = (profile: string) => `/cadastro?perfil=${profile}`;

  return (
    <main className="landing" style={{ fontFamily: FONT }}>
      <style>{`
        .landing, .landing *, .landing *::before, .landing *::after { box-sizing: border-box; }
        .landing { --field:#06582C; --green:#08803C; --sprout:#6CC24A; --amber:${AMBER}; --tomato:${TOMATO}; --ink:#1E2A24; --linen:#FAF8F3; --tint:#EAF5ED; --amber-soft:#FDF0DC; --tomato-soft:#FBE9E5; --line:rgba(30,42,36,.16); color:var(--ink); background:var(--linen); overflow:hidden; }
        .landing a { color:inherit; text-decoration:none; }
        .landing button, .landing input { font:inherit; }
        .landing :focus-visible { outline:3px solid var(--green); outline-offset:3px; }
        .landing [id] { scroll-margin-top:128px; }
        .landing-wrap { width:min(1160px, calc(100% - 48px)); margin:0 auto; }
        .ticker-bar { height:46px; color:#fff; background:var(--field); }
        .ticker-bar .landing-wrap { display:flex; align-items:center; height:100%; }
        .ticker-bar .daily-price-ticker { color:#fff; }
        .ticker-bar .daily-price-heading,
        .ticker-bar .daily-price-heading > svg,
        .ticker-bar .daily-price-item,
        .ticker-bar .daily-price-item strong,
        .ticker-bar .daily-price-item b,
        .ticker-bar .daily-price-message,
        .ticker-bar .daily-price-refresh { color:#fff; }
        .ticker-bar .daily-price-heading > svg { color:var(--sprout); }
        .ticker-bar .daily-price-live { color:#fff; background:rgba(255,255,255,.14); }
        .site-header { position:sticky; top:0; z-index:20; background:rgba(250,248,243,.96); backdrop-filter:blur(12px); }
        .site-nav { display:flex; align-items:center; gap:30px; min-height:72px; }
        .brand-logo { display:flex; align-items:center; flex:0 0 auto; }
        .brand-logo img { display:block; width:124px; height:auto; }
        .nav-links { display:flex; align-items:center; gap:24px; margin-left:auto; }
        .nav-links a, .footer-links a { min-height:44px; display:inline-flex; align-items:center; font-size:14px; font-weight:600; color:var(--ink); }
        .nav-links a:hover, .footer-links a:hover { color:var(--green); }
        .nav-actions { display:flex; align-items:center; gap:10px; }
        .menu-toggle { display:none; }
        .landing-btn { min-height:46px; display:inline-flex; justify-content:center; align-items:center; gap:9px; padding:0 18px; border:0; border-radius:10px; font-size:14px; font-weight:700; cursor:pointer; transition:background .18s ease, transform .18s ease; }
        .landing-btn:hover { transform:translateY(-1px); }
        .landing-btn:disabled { cursor:wait; opacity:.7; }
        .landing-btn-primary { background:var(--green); color:#fff !important; }
        .landing-btn-primary:hover { background:var(--field); }
        .landing-btn-outline { background:var(--tint); color:var(--field); }
        .landing-btn-outline:hover { background:#DCEFE1; }
        .hero { min-height:calc(100svh - 118px); display:flex; align-items:center; padding:48px 0 56px; }
        .hero-grid { display:grid; grid-template-columns:minmax(0,1.04fr) minmax(0,.96fr); grid-template-rows:auto auto auto; align-items:center; column-gap:56px; row-gap:12px; }
        .hero-copy { grid-column:1; grid-row:1; max-width:540px; }
        .hero h1 { max-width:540px; margin:0; font-size:clamp(48px,6.1vw,76px); line-height:1.04; letter-spacing:-.055em; font-weight:800; }
        .hero h1 span { display:block; color:var(--green); }
        .hero-description { max-width:530px; margin:22px 0 0; color:rgba(30,42,36,.78); font-size:17px; line-height:1.55; }
        .signup-card { max-width:460px; margin-top:30px; }
        .contact-label { display:block; margin-bottom:8px; font-size:13px; font-weight:700; }
        .contact-input { width:100%; min-height:52px; padding:0 15px; border:2px solid transparent; border-radius:10px; color:var(--ink); background:#fff; }
        .contact-input:focus { border-color:var(--green); outline:none; }
        .contact-input::placeholder { color:rgba(30,42,36,.58); }
        .continue-btn { width:100%; margin-top:10px; min-height:52px; }
        .divider { display:flex; align-items:center; gap:12px; margin:14px 0; color:rgba(30,42,36,.68); font-size:13px; }
        .divider::before, .divider::after { content:""; height:1px; flex:1; background:var(--line); }
        .google-btn { width:100%; min-height:52px; gap:10px; background:#fff; color:var(--ink); }
        .google-btn:hover { background:rgba(30,42,36,.04); }
        .login-note { margin:13px 0 0; color:rgba(30,42,36,.76); font-size:13px; }
        .login-note a { color:var(--green); font-weight:700; text-decoration:underline !important; text-underline-offset:3px; }
        .hero-error { margin:12px 0 0; padding:10px 12px; border-radius:8px; background:var(--tomato-soft); color:#B8341E; font-size:13px; line-height:1.5; }
        .social-proof { grid-column:1; grid-row:2; display:flex; flex-wrap:wrap; gap:7px 16px; margin:0; padding:0; list-style:none; color:rgba(30,42,36,.78); font-size:13px; font-weight:600; }
        .legal-note { grid-column:1; grid-row:3; margin:0; color:rgba(30,42,36,.68); font-size:11px; line-height:1.5; }
        .legal-note a { display:inline-flex; min-height:44px; align-items:center; text-decoration:underline; text-underline-offset:2px; }
        .hero-visual { position:relative; grid-column:2; grid-row:1 / span 3; min-width:0; height:min(590px, calc(100svh - 180px)); min-height:430px; overflow:hidden; border-radius:22px; background:var(--field); }
        .hero-photo { display:block; width:100%; height:100%; object-fit:cover; }
        .hero-visual::after { content:""; position:absolute; inset:0; background:linear-gradient(145deg,rgba(6,88,44,.24),rgba(8,128,60,.06) 48%,rgba(6,88,44,.48)); pointer-events:none; }
        .offer-card { position:absolute; z-index:1; right:22px; bottom:22px; left:22px; padding:19px; border-radius:16px; background:rgba(250,248,243,.97); }
        .offer-heading { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:14px; }
        .live-badge, .available-badge { display:inline-flex; align-items:center; gap:7px; color:var(--field); font-size:12px; font-weight:700; }
        .live-dot { width:8px; height:8px; border-radius:50%; background:var(--sprout); }
        .available-badge { padding:6px 9px; border-radius:999px; background:rgba(108,194,74,.18); }
        .available-badge.is-future { color:#7A4A06; background:var(--amber-soft); }
        .offer-name { margin:0; font-size:22px; line-height:1.25; letter-spacing:-.02em; }
        .offer-price { margin:7px 0 0; color:var(--green); font-size:18px; font-weight:800; }
        .offer-details { display:flex; flex-wrap:wrap; gap:8px 16px; margin-top:13px; color:rgba(30,42,36,.76); font-size:12px; }
        .offer-details span { display:inline-flex; align-items:center; gap:5px; }
        .offer-empty { position:relative; z-index:1; display:flex; flex-direction:column; justify-content:center; height:100%; padding:28px; color:#fff; }
        .offer-empty p { max-width:300px; margin:8px 0 0; line-height:1.55; }
        .how-section { padding:34px 0; color:#fff; background:var(--field); }
        .how-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:20px; }
        .how-step { display:grid; grid-template-columns:38px 1fr; align-items:start; column-gap:12px; }
        .how-icon { grid-row:span 2; display:grid; place-items:center; width:38px; height:38px; border-radius:10px; color:var(--sprout); background:rgba(255,255,255,.12); }
        .how-number { color:rgba(255,255,255,.68); font-size:11px; font-weight:700; }
        .how-step h2 { margin:3px 0 0; font-size:15px; line-height:1.3; }
        .how-step p { grid-column:2; margin:5px 0 0; color:rgba(255,255,255,.84); font-size:12px; line-height:1.5; }
        .app-section { padding:56px 0; background:#fff; }
        .app-card { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); align-items:start; gap:32px; padding:32px; border-radius:18px; background:var(--linen); }
        .app-kicker { display:inline-flex; align-items:center; gap:7px; color:var(--green); font-size:13px; font-weight:700; }
        .app-title { margin:12px 0 0; font-size:clamp(26px,3vw,36px); letter-spacing:-.04em; }
        .app-description { margin:12px 0 16px; color:rgba(30,42,36,.78); font-size:15px; line-height:1.6; }
        .app-facts { display:flex; flex-wrap:wrap; gap:8px; margin:0 0 20px; padding:0; list-style:none; }
        .app-facts li { padding:6px 12px; border-radius:999px; background:var(--tint); color:var(--field); font-size:12px; font-weight:700; }
        .app-download { min-height:52px; width:100%; max-width:340px; }
        .app-download-note { margin:12px 0 0; color:rgba(30,42,36,.72); font-size:13px; line-height:1.5; }
        .app-help { margin-top:24px; }
        .app-help p { margin:0 0 10px; color:rgba(30,42,36,.78); font-size:13px; font-weight:600; }
        .app-help-links { display:flex; flex-wrap:wrap; gap:10px; }
        .app-side { padding:24px; border-radius:14px; background:#fff; }
        .app-steps-title { margin:0 0 16px; font-size:17px; letter-spacing:-.02em; }
        .app-steps { display:grid; gap:16px; margin:0; padding:0; list-style:none; }
        .app-steps li { display:grid; grid-template-columns:32px 1fr; align-items:start; column-gap:12px; }
        .app-step-num { display:grid; place-items:center; width:32px; height:32px; border-radius:50%; background:var(--green); color:#fff; font-size:14px; font-weight:800; }
        .app-steps strong { display:block; margin-top:5px; font-size:14px; line-height:1.3; }
        .app-steps p { margin:3px 0 0; color:rgba(30,42,36,.78); font-size:13px; line-height:1.5; }
        .app-steps details { margin-top:4px; }
        .app-steps summary { display:flex; align-items:center; min-height:44px; color:var(--green); font-size:13px; font-weight:700; cursor:pointer; }
        .app-steps details p { padding:10px 12px; border-radius:8px; background:var(--linen); }
        .app-security-note { margin:18px 0 0; padding:12px 14px; border-radius:8px; background:var(--amber-soft); color:#7A4A06; font-size:12px; line-height:1.55; }
        .roles-section { padding:54px 0 62px; }
        .roles-heading { margin:0 0 20px; font-size:clamp(24px,3vw,34px); letter-spacing:-.035em; }
        .roles-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; }
        .role-card { display:flex; flex-direction:column; align-items:flex-start; min-height:210px; padding:22px; border-radius:14px; background:#fff; }
        .role-icon { display:grid; place-items:center; width:42px; height:42px; border-radius:11px; color:var(--green); background:rgba(108,194,74,.16); }
        .role-card h3 { margin:15px 0 0; font-size:18px; }
        .role-card p { margin:8px 0 18px; color:rgba(30,42,36,.78); font-size:14px; line-height:1.5; }
        .role-card .landing-btn { margin-top:auto; }
        .partners-section { padding:8px 0 64px; }
        .partners-heading { margin:0 0 6px; font-size:clamp(22px,2.6vw,30px); letter-spacing:-.035em; }
        .partners-sub { margin:0 0 22px; color:rgba(30,42,36,.72); font-size:14px; }
        .partners-marquee { position:relative; overflow:hidden; padding:6px 0; -webkit-mask-image:linear-gradient(90deg,transparent,#000 10%,#000 90%,transparent); mask-image:linear-gradient(90deg,transparent,#000 10%,#000 90%,transparent); }
        .partners-track { display:flex; align-items:center; gap:56px; width:max-content; animation:partners-scroll 38s linear infinite; }
        .partners-marquee:hover .partners-track { animation-play-state:paused; }
        .partner-logo { display:flex; align-items:center; justify-content:center; flex:0 0 auto; height:56px; }
        .partner-logo img { display:block; height:44px; width:auto; max-width:150px; object-fit:contain; transition:transform .2s ease; }
        .partner-logo:hover img { transform:scale(1.06); }
        @keyframes partners-scroll { from { transform:translateX(0); } to { transform:translateX(-50%); } }
        .site-footer { color:#fff; background:var(--ink); }
        .footer-content { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px 24px; min-height:74px; padding:12px 0; }
        .footer-brand { display:flex; align-items:center; gap:14px; }
        .footer-brand img { display:block; width:100px; height:auto; filter:brightness(0) invert(1); }
        .footer-brand span { color:rgba(255,255,255,.9); font-size:13px; }
        .footer-links { display:flex; flex-wrap:wrap; align-items:center; gap:4px 16px; }
        .footer-links a { min-height:44px; color:rgba(255,255,255,.9); font-size:12px; }
        .footer-location { display:inline-flex; align-items:center; gap:6px; color:rgba(255,255,255,.9); font-size:12px; }
        .footer-copy { color:rgba(255,255,255,.72); font-size:11px; }
        @media (max-width:900px) {
          .app-card { grid-template-columns:1fr; }
          .site-nav { gap:18px; }
          .nav-links { gap:12px; }
          .hero-grid { grid-template-columns:minmax(0,1fr) minmax(0,.9fr); gap:28px; }
          .hero h1 { font-size:clamp(46px,6vw,64px); }
          .hero-description { font-size:15px; }
          .hero-visual { min-height:390px; }
          .how-grid { gap:14px; }
          .roles-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
        }
        @media (max-width:680px) {
          .landing-wrap { width:min(100% - 32px, 1160px); }
          .landing [id] { scroll-margin-top:112px; }
          .ticker-bar { height:46px; }
          .site-nav { position:relative; min-height:64px; gap:8px; }
          .brand-logo img { width:105px; }
          .nav-links { display:none; }
          .nav-links.open { position:absolute; top:100%; right:0; left:0; display:flex; flex-direction:column; align-items:stretch; gap:0; padding:6px 16px; border-radius:0 0 12px 12px; background:#fff; }
          .nav-links.open a { min-height:46px; }
          .menu-toggle { width:44px; min-height:44px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:0; border-radius:10px; background:var(--tint); color:var(--field); }
          .nav-actions { margin-left:auto; gap:7px; }
          .nav-actions .landing-btn { min-height:44px; padding:0 12px; font-size:13px; }
          .hero { min-height:unset; padding:22px 0 24px; }
          .hero-grid { grid-template-columns:1fr; grid-template-rows:auto auto auto auto; gap:12px; }
          .hero-copy { grid-column:1; grid-row:1; }
          .hero h1 { font-size:clamp(38px,10.5vw,46px); }
          .hero-description { margin-top:10px; font-size:14px; line-height:1.45; }
          .signup-card { margin-top:12px; }
          .contact-label { margin-bottom:6px; }
          .contact-input { min-height:48px; }
          .continue-btn { min-height:48px; margin-top:8px; }
          .divider { margin:8px 0; }
          .google-btn { min-height:48px; }
          .login-note { margin-top:10px; }
          .social-proof { grid-column:1; grid-row:2; margin:0; font-size:12px; }
          .legal-note { grid-column:1; grid-row:4; margin:0; font-size:10px; }
          .hero-visual { grid-column:1; grid-row:3; height:200px; min-height:200px; border-radius:16px; }
          .offer-card { right:12px; bottom:12px; left:12px; padding:14px; }
          .offer-heading { margin-bottom:9px; }
          .offer-name { font-size:19px; }
          .offer-price { font-size:16px; }
          .offer-details { margin-top:9px; font-size:11px; }
          .how-section { padding:24px 0; }
          .how-grid { grid-template-columns:1fr; gap:13px; }
          .how-step { grid-template-columns:36px 1fr; }
          .how-icon { width:36px; height:36px; }
          .how-step p { margin-top:2px; }
          .app-section { padding:34px 0; }
          .app-card { grid-template-columns:1fr; gap:22px; padding:20px; }
          .app-side { padding:18px; }
          .app-download { max-width:none; }
          .app-help-links .landing-btn { flex:1 1 100%; }
          .roles-section { padding:34px 0 40px; }
          .roles-grid { grid-template-columns:1fr; gap:10px; }
          .partners-section { padding:0 0 44px; }
          .partners-track { gap:40px; animation-duration:30s; }
          .partner-logo img { height:36px; max-width:120px; }
          .role-card { min-height:unset; display:grid; grid-template-columns:42px 1fr; column-gap:12px; padding:16px; }
          .role-icon { grid-row:span 2; }
          .role-card h3 { margin:0; }
          .role-card p { margin:4px 0 12px; }
          .role-card .landing-btn { grid-column:2; justify-self:start; }
          .footer-content { align-items:flex-start; flex-direction:column; gap:9px; padding:18px 0; }
          .footer-brand { flex-wrap:wrap; }
          .footer-links { gap:0 10px; }
        }
        @media (max-width:380px) {
          .landing-wrap { width:calc(100% - 28px); }
          .brand-logo img { width:94px; }
          .nav-actions .landing-btn { padding:0 9px; font-size:12px; }
          .hero h1 { font-size:38px; }
          .offer-card { right:8px; bottom:8px; left:8px; padding:12px; }
          .offer-details { gap:6px 10px; }
        }
        @media (prefers-reduced-motion:reduce) {
          .partners-marquee { overflow-x:auto; -webkit-mask-image:none; mask-image:none; }
          .partners-track { animation:none; }
          .landing *, .landing *::before, .landing *::after { scroll-behavior:auto !important; animation-duration:.01ms !important; animation-iteration-count:1 !important; transition-duration:.01ms !important; }
        }
      `}</style>

      <div className="ticker-bar">
        <div className="landing-wrap">
          <DailyProductPriceTicker />
        </div>
      </div>

      <header className="site-header">
        <div className="landing-wrap site-nav">
          <Link className="brand-logo" to="/" aria-label="AgriLink">
            <img src={agrilinkLogo} alt="AgriLink" width="500" height="210" />
          </Link>
          <nav
            className={`nav-links${menuOpen ? ' open' : ''}`}
            aria-label="Navegação principal"
            onClick={() => setMenuOpen(false)}
          >
            <a href="#mercado">Mercado</a>
            <a href="#como-funciona">Como funciona</a>
            <a href="#app-android">App Android</a>
          </nav>
          <div className="nav-actions">
            <button
              className="menu-toggle"
              type="button"
              aria-label={menuOpen ? 'Fechar navegação' : 'Abrir navegação'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? (
                <X size={18} aria-hidden="true" />
              ) : (
                <Menu size={18} aria-hidden="true" />
              )}
            </button>
            <Link className="landing-btn landing-btn-outline" to="/login">
              Entrar
            </Link>
            <Link className="landing-btn landing-btn-primary" to="/cadastro">
              Começar
            </Link>
          </div>
        </div>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <div className="landing-wrap hero-grid">
          <div className="hero-copy">
            <h1 id="hero-title">
              Conecta-te <span>ao mercado.</span>
            </h1>
            <p className="hero-description">
              O espaço de negociação do agro angolano: publica, negoceia, paga em garantia e
              entrega.
            </p>

            <form className="signup-card" onSubmit={continueRegistration}>
              <label className="contact-label" htmlFor="signup-contact">
                Email ou telefone
              </label>
              <input
                className="contact-input"
                id="signup-contact"
                name="contact"
                type="text"
                autoComplete="on"
                placeholder="O teu email ou telefone"
                value={contact}
                onChange={(event) => setContact(event.target.value)}
                required
              />
              <button className="landing-btn landing-btn-primary continue-btn" type="submit">
                Continuar <ArrowRight size={17} aria-hidden="true" />
              </button>
              <div className="divider" aria-hidden="true">
                ou
              </div>
              <button
                className="landing-btn google-btn"
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={googleLoading}
              >
                <GoogleMark />
                {googleLoading ? 'A ligar ao Google…' : 'Continuar com o Google'}
              </button>
              {authError && (
                <p className="hero-error" role="alert">
                  {authError}
                </p>
              )}
              <p className="login-note">
                Já tens conta? <Link to="/login">Entrar</Link>
              </p>
            </form>
          </div>

          <div className="hero-visual" id="mercado">
            <img
              {...highPriorityImage}
              className="hero-photo"
              src="/agrilink-market-hero.webp"
              alt="Rede AgriLink de produtores e compradores"
              width="1024"
              height="1024"
              decoding="async"
            />
            {activeProduct ? (
              <article className="offer-card" aria-live="polite">
                <div className="offer-heading">
                  <span className="live-badge">
                    <i className="live-dot" aria-hidden="true" />
                    Ao vivo
                  </span>
                  <span className={`available-badge${availability?.future ? ' is-future' : ''}`}>
                    {availability?.label}
                  </span>
                </div>
                <h2 className="offer-name">{activeProduct.name}</h2>
                <p className="offer-price">
                  {formatPrice(activeProduct.price)} / {activeProduct.unit}
                </p>
                <div className="offer-details">
                  <span>
                    <MapPin size={14} aria-hidden="true" />
                    {formatLocation(activeProduct.provinceId, activeProduct.municipalityId)}
                  </span>
                  <span>
                    {activeProduct.quantity.toLocaleString('pt-AO')} {activeProduct.unit}{' '}
                    disponíveis
                  </span>
                </div>
              </article>
            ) : (
              <div className="offer-empty" role={productError ? 'alert' : undefined}>
                <span className="live-badge">
                  <i className="live-dot" aria-hidden="true" />
                  Ao vivo
                </span>
                <p>
                  {productError
                    ? 'Não foi possível carregar as ofertas agora.'
                    : 'Ainda não há ofertas publicadas neste momento.'}
                </p>
              </div>
            )}
          </div>
          <ul className="social-proof" aria-label="Números públicos da rede">
            {metrics.map((metric) => (
              <li key={metric.label}>
                {metric.count.toLocaleString('pt-AO')} {metric.label}
              </li>
            ))}
            {metricsError && <li>Os números da rede estão temporariamente indisponíveis.</li>}
          </ul>
          <p className="legal-note">
            Ao continuares, aceitas os <Link to="/termos-publicidade">Termos de publicação</Link> e
            a <Link to="/privacidade">Política de privacidade</Link>.
          </p>
        </div>
      </section>

      <section className="how-section" id="como-funciona" aria-label="Como funciona">
        <div className="landing-wrap how-grid">
          {steps.map(({ title, description, icon: Icon }, index) => (
            <article className="how-step" key={title}>
              <span className="how-icon">
                <Icon size={20} aria-hidden="true" />
              </span>
              <span className="how-number">0{index + 1}</span>
              <h2>{title}</h2>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="app-section" id="app-android" aria-labelledby="app-title">
        <div className="landing-wrap app-card">
          <div>
            <span className="app-kicker">
              <Smartphone size={16} aria-hidden="true" /> Aplicação Android
            </span>
            <h2 className="app-title" id="app-title">
              Leva a AgriLink contigo.
            </h2>
            <p className="app-description">
              Instala diretamente no telemóvel, sem loja. A aplicação ainda não está na Play Store.
            </p>
            <ul className="app-facts" aria-label="Sobre o ficheiro">
              <li>Android</li>
              <li>Cerca de 54 MB</li>
              <li>Instalação direta</li>
            </ul>
            <a
              className="landing-btn landing-btn-primary app-download"
              href="/downloads/agrilink-android.apk"
              download="agrilink-android.apk"
            >
              <Download size={18} aria-hidden="true" /> Descarregar para Android
            </a>
            {!isAndroid && (
              <p className="app-download-note">
                Estás num computador? Abre esta página no telemóvel Android, ou descarrega aqui e
                envia o ficheiro para o telemóvel.
              </p>
            )}
            <div className="app-help">
              <p>Precisas de ajuda a instalar?</p>
              <div className="app-help-links">
                <a
                  className="landing-btn landing-btn-outline"
                  href={WHATSAPP_SUPPORT}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={17} aria-hidden="true" /> Suporte no WhatsApp
                </a>
                <a
                  className="landing-btn landing-btn-outline"
                  href={WHATSAPP_CHANNEL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Megaphone size={17} aria-hidden="true" /> Canal AgriLink
                </a>
              </div>
            </div>
          </div>
          <div className="app-side">
            <h3 className="app-steps-title">Como instalar</h3>
            <ol className="app-steps">
              <li>
                <span className="app-step-num" aria-hidden="true">
                  1
                </span>
                <div>
                  <strong>Descarrega o ficheiro</strong>
                  <p>Abre-o nas notificações ou na pasta Transferências.</p>
                </div>
              </li>
              <li>
                <span className="app-step-num" aria-hidden="true">
                  2
                </span>
                <div>
                  <strong>Permite a instalação</strong>
                  <p>
                    Se o Android pedir, ativa “Permitir desta origem” para o navegador ou gestor de
                    ficheiros que estás a usar.
                  </p>
                  <details>
                    <summary>Onde fica esta opção?</summary>
                    <p>
                      Definições &gt; Aplicações &gt; Acesso especial a aplicações &gt; Instalar
                      aplicações desconhecidas. Os nomes dos menus podem variar conforme o
                      dispositivo.
                    </p>
                  </details>
                </div>
              </li>
              <li>
                <span className="app-step-num" aria-hidden="true">
                  3
                </span>
                <div>
                  <strong>Confirma e abre</strong>
                  <p>Volta ao instalador e confirma a instalação da AgriLink.</p>
                </div>
              </li>
              <li>
                <span className="app-step-num" aria-hidden="true">
                  4
                </span>
                <div>
                  <strong>Desativa a permissão</strong>
                  <p>Depois de instalar, desativa novamente a permissão para essa origem.</p>
                </div>
              </li>
            </ol>
            <p className="app-security-note">
              Instala apenas o APK descarregado desta página. Não desatives o Play Protect; se
              aparecer um alerta de segurança, interrompe a instalação e contacta a AgriLink.
            </p>
          </div>
        </div>
      </section>

      <section className="roles-section" aria-labelledby="roles-title">
        <div className="landing-wrap">
          <h2 className="roles-heading" id="roles-title">
            Entra na rede que faz sentido para ti.
          </h2>
          <div className="roles-grid">
            {roles.map(({ name, description, profile, icon: Icon }) => (
              <article className="role-card" key={profile}>
                <span className="role-icon">
                  <Icon size={22} aria-hidden="true" />
                </span>
                <h3>{name}</h3>
                <p>{description}</p>
                <Link className="landing-btn landing-btn-outline" to={registrationHref(profile)}>
                  Criar conta <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
        </div>
      </section>

      {partnerLoop.length > 0 && (
        <section className="partners-section" aria-labelledby="partners-title">
          <div className="landing-wrap">
            <h2 className="partners-heading" id="partners-title">
              Parceiros
            </h2>
            <p className="partners-sub">Quem caminha connosco no agro angolano.</p>
            <div className="partners-marquee">
              <div className="partners-track">
                {partnerLoop.map((partner, index) => (
                  <div
                    className="partner-logo"
                    key={`${partner.name}-${index}`}
                    aria-hidden={index >= partnerLoop.length / 2}
                  >
                    <img
                      src={partner.src}
                      alt={index >= partnerLoop.length / 2 ? '' : partner.name}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      <footer className="site-footer">
        <div className="landing-wrap footer-content">
          <div className="footer-brand">
            <img src={agrilinkLogo} alt="AgriLink" width="500" height="210" loading="lazy" />
            <span>Conecta-te ao mercado.</span>
          </div>
          <nav className="footer-links" aria-label="Informações">
            <a href="mailto:contacto@agrilink.ao">contacto@agrilink.ao</a>
            <a href="mailto:daf@agrilink.ao">daf@agrilink.ao</a>
            <a href={WHATSAPP_SUPPORT} target="_blank" rel="noopener noreferrer">
              WhatsApp {SUPPORT_PHONE_LABEL}
            </a>
            <a href={WHATSAPP_CHANNEL} target="_blank" rel="noopener noreferrer">
              Canal no WhatsApp
            </a>
            <Link to="/ajuda">Ajuda</Link>
            <Link to="/termos-publicidade">Termos de publicação</Link>
            <Link to="/privacidade">Privacidade</Link>
          </nav>
          <span className="footer-location">
            <MapPin size={14} aria-hidden="true" /> Luanda, Talatona, Centro Logístico
          </span>
          <span className="footer-copy">© {new Date().getFullYear()} AgriLink</span>
        </div>
      </footer>
    </main>
  );
}
