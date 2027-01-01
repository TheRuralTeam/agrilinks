import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../integrations/supabase/client';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';
import { Checkbox } from '../components/ui/checkbox';
import Loader from '../components/ui/Loader';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Bell,
  Download,
  Menu,
  X,
  Users,
  ShoppingCart,
  DollarSign,
  Activity,
  Send,
  MessageSquare,
  Eye,
  Trash2,
  Search,
  CheckCircle,
  XCircle,
  Clock,
  MapPin,
  MoreVertical,
  Package,
  FileText,
  TrendingUp,
  RefreshCw,
  BadgeCheck,
  ShieldCheck,
  ShieldX,
  Check,
  AlertCircle,
  Crown,
  Shield,
  UserCog,
  Lock,
  Star,
  Truck,
  Settings2,
  KeyRound,
  Route as RouteIcon,
  Landmark,
  WalletCards,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import {
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import agrilinkLogo from '../assets/agrilink-logo.png';
import AdminManagement from '../components/admin/AdminManagement';
import AdminFreightOperations from '../components/admin/AdminFreightOperations';
import SourcingOperations from '../components/admin/SourcingOperations';
import WorkSessionTimer from '../components/admin/WorkSessionTimer';
import MarketPricesManager from '../components/admin/MarketPricesManager';
import FreightPricingSettings from '../components/admin/FreightPricingSettings';
import AdminRouteDirectory from '../components/admin/AdminRouteDirectory';
import AdminFinance from './AdminFinance';
import { MetricCard } from '../components/admin/AdminUi';
import { downloadFichaRecebimentoPdf } from '../lib/fichaRecebimentoPdf';
import { downloadMarketplaceTransactionReceipt } from '../features/orders/transactionReceipts';
import { createP2PBeneficiaryApplicationForUser } from '../features/p2p/financeAdminService';

import { useWorkSession } from '../hooks/useWorkSession';
import {
  getAdminPreOrderStatusLabel,
  isAdminPreOrderStatusFinal,
  type AdminPreOrderStatus,
} from '../features/orders/adminPreOrderStatus';
import { setAdminPreOrderStatus } from '../features/orders/adminPreOrderService';
import { angolaProvinces } from '../data/angola-locations';
import { SOURCING_UNITS } from '../features/sourcing/sourcingCatalog';
import { FONT, T } from '../lib/brand';

type AdminPermission =
  | 'manage_users'
  | 'manage_products'
  | 'manage_orders'
  | 'manage_support'
  | 'manage_sourcing'
  | 'view_analytics'
  | 'manage_admins'
  | 'manage_payments';

// --- Tipos ---
interface Product {
  id: string;
  product_type: string;
  quantity: number;
  price: number;
  logistics_access: string;
  user_id: string;
  created_at: string | null;
  sale_unit?: string | null;
  min_order_quantity?: number | null;
  package_weight_kg?: number | null;
  product_variety?: string | null;
  product_condition?: string | null;
  packaging_type?: string | null;
  description?: string | null;
  harvest_date?: string | null;
  province_id?: string | null;
  municipality_id?: string | null;
}

interface User {
  id: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  user_type?: string | null;
  created_at?: string | null;
  verified?: boolean;
  verified_at?: string | null;
  is_root_admin?: boolean | null;
}

interface Order {
  id: string;
  user_id: string;
  product_id: string;
  quantity: number;
  location: string;
  status: string;
  created_at: string | null;
  updated_at?: string | null;
  destination_lat?: number | null;
  destination_lng?: number | null;
  unit_price?: number | null;
  payment_status?: string | null;
  stock_reserved?: boolean | null;
  reservation_expires_at?: string | null;
}

interface Transaction {
  id: string;
  wallet_id: string;
  type: string;
  status: string;
  amount: number;
  description?: string | null;
  related_user_id?: string | null;
  created_at: string;
}

interface Notification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  created_at: string;
}

interface Ficha {
  id: string;
  user_id: string;
  nome_ficha: string;
  produto: string;
  tipo_negocio: string;
  qualidade?: string | null;
  embalagem?: string | null;
  transporte?: string | null;
  locais_entrega?: unknown;
  telefone?: string | null;
  descricao_final?: string | null;
  observacoes?: string | null;
  created_at: string | null;
  updated_at?: string | null;
}

type TabType =
  | 'dashboard'
  | 'products'
  | 'users'
  | 'transactions'
  | 'notifications'
  | 'orders'
  | 'fichas'
  | 'sourcing'
  | 'market'
  | 'prices'
  | 'admins'
  | 'referrals'
  | 'deliveries'
  | 'freight'
  | 'routes'
  | 'finance';

interface SourcingRequest {
  id: string;
  user_id: string;
  product_name: string;
  quantity: number;
  unit: string;
  delivery_date: string;
  quality_specification: string | null;
  delivery_province_id: string | null;
  delivery_municipality_id: string | null;
  delivery_location: string | null;
  description: string | null;
  status: string;
  admin_notes: string | null;
  created_at: string;
}

interface TopAgent {
  agent_id: string;
  agent_name: string;
  agent_avatar: string | null;
  total_referrals: number;
  total_points: number;
}

interface Referral {
  id: string;
  agent_id: string;
  referred_user_id: string;
  points: number;
  created_at: string;
  agent_name: string;
  agent_avatar: string | null;
  agent_code: string;
  referred_user_name: string;
}

const TAB_TITLES: Record<TabType, string> = {
  dashboard: 'Dashboard',
  orders: 'Pedidos',
  products: 'Produtos',
  users: 'Usuários',
  transactions: 'Transações',
  notifications: 'Notificações',
  fichas: 'Fichas de Recebimento',
  sourcing: 'AgriLink Sourcing',
  market: 'Mercado',
  prices: 'Preços de Mercado',
  admins: 'Administradores',
  referrals: 'Indicações',
  deliveries: 'Controlo de Entregas',
  freight: 'Configuração do Frete',
  routes: 'Rotas da Aplicação',
  finance: 'Financeiro',
};

// --- Componentes Auxiliares ---
const Detail = ({
  label,
  value,
  multiline = false,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) => (
  <div className="rounded-xl border border-[#E5EDE6] bg-white p-3.5">
    <div className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#758A79]">
      {label}
    </div>
    <div
      className={
        multiline
          ? 'mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-[#111714]'
          : 'mt-1 break-words text-sm font-semibold text-[#111714]'
      }
    >
      {value}
    </div>
  </div>
);

const COLORS = ['#22c55e', '#f59e0b', '#ef4444', '#3b82f6'];

// Cores e rótulos semânticos para o gráfico de estado das transações.
const STATUS_CHART_COLORS: Record<string, string> = {
  completed: '#16a34a',
  pending: '#d97706',
  failed: '#dc2626',
  blocked: '#64748b',
};
const STATUS_CHART_LABELS: Record<string, string> = {
  completed: 'Concluídas',
  pending: 'Pendentes',
  failed: 'Falhadas',
  blocked: 'Bloqueadas',
};

const compactNumber = (value: number) =>
  Math.abs(value) >= 1_000_000
    ? `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')} M`
    : Math.abs(value) >= 1_000
      ? `${(value / 1_000).toFixed(1).replace(/\.0$/, '')} mil`
      : String(value);

// --- Navegação lateral (fundo verde profundo) ---
const NavGroup = ({
  label,
  visible = true,
  children,
}: {
  label: string;
  visible?: boolean;
  children: React.ReactNode;
}) =>
  visible ? (
    <div className="mb-5">
      <p
        className="mb-1.5 px-3 text-[10.5px] font-extrabold uppercase tracking-[0.14em]"
        style={{ color: '#89958C' }}
      >
        {label}
      </p>
      <div className="space-y-0.5">{children}</div>
    </div>
  ) : null;

const NavItem = ({
  active,
  onClick,
  icon,
  badge,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  badge?: number;
  children: React.ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    className="adm-nav relative flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold transition-[background,color,transform] duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#08803c] active:scale-[0.99]"
    style={{
      background: active ? 'rgba(8,128,60,0.095)' : 'transparent',
      color: active ? '#075B30' : '#59665D',
    }}
  >
    {active && (
      <span
        className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#08803c]"
        aria-hidden="true"
      />
    )}
    <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center">{icon}</span>
    <span className="min-w-0 flex-1 truncate">{children}</span>
    {typeof badge === 'number' && badge > 0 && (
      <span
        className="flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold"
        style={{ background: '#E5F2E8', color: '#075B30' }}
      >
        {badge > 99 ? '99+' : badge}
      </span>
    )}
  </button>
);

// --- Indicador do dashboard ---
const StatTile = ({
  title,
  value,
  icon,
  trend,
}: {
  title: string;
  value: number | string;
  icon: React.ReactNode;
  trend: number | null;
}) => (
  <div className="adm-tile rounded-2xl bg-white p-5" style={{ border: `1px solid ${T.rule}` }}>
    <div className="flex items-start justify-between gap-3">
      <div
        className="flex h-11 w-11 items-center justify-center rounded-xl"
        style={{ background: T.g50, color: T.g700 }}
      >
        {icon}
      </div>
      {trend === null ? (
        <span
          className="rounded-full px-2.5 py-1 text-[11px] font-bold"
          style={{ background: T.canvas, color: T.muted }}
        >
          Sem comparação
        </span>
      ) : (
        <span
          className="rounded-full px-2.5 py-1 text-[11px] font-extrabold"
          style={{
            background: trend >= 0 ? T.g50 : '#FEECEC',
            color: trend >= 0 ? T.g900 : '#B42318',
          }}
        >
          {trend >= 0 ? '▲' : '▼'} {Math.abs(trend)}%
        </span>
      )}
    </div>
    <p
      className="mt-4 text-[30px] font-extrabold leading-none tracking-tight tabular-nums"
      style={{ color: T.ink }}
    >
      {typeof value === 'number' ? value.toLocaleString('pt-AO') : value}
    </p>
    <p className="mt-2 text-[13px] font-semibold" style={{ color: T.muted }}>
      {title}
    </p>
    <p className="mt-0.5 text-[11.5px]" style={{ color: T.faint }}>
      vs. 30 dias anteriores
    </p>
  </div>
);

const ChartCard = ({
  title,
  subtitle,
  className = '',
  children,
}: {
  title: string;
  subtitle?: string;
  className?: string;
  children: React.ReactNode;
}) => (
  <section
    className={`rounded-2xl bg-white p-5 ${className}`}
    style={{ border: `1px solid ${T.rule}` }}
  >
    <header className="mb-4">
      <h3 className="text-[15px] font-extrabold" style={{ color: T.ink }}>
        {title}
      </h3>
      {subtitle && (
        <p className="mt-0.5 text-xs" style={{ color: T.faint }}>
          {subtitle}
        </p>
      )}
    </header>
    {children}
  </section>
);

const ChartEmpty = ({ message }: { message: string }) => (
  <div
    className="flex h-[200px] flex-col items-center justify-center rounded-xl text-center"
    style={{ background: T.canvas }}
  >
    <Activity className="mb-2 h-6 w-6" style={{ color: T.faint }} />
    <p className="text-sm font-semibold" style={{ color: T.muted }}>
      {message}
    </p>
  </div>
);

const ChartTooltip = ({
  active,
  payload,
  label,
  suffix = '',
}: {
  active?: boolean;
  payload?: Array<{ value: number; name?: string }>;
  label?: string;
  suffix?: string;
}) => {
  if (!active || !payload?.length) return null;
  return (
    <div
      className="rounded-lg bg-white px-3 py-2 text-xs shadow-lg"
      style={{ border: `1px solid ${T.rule}` }}
    >
      {label && (
        <p className="mb-0.5 font-bold" style={{ color: T.ink }}>
          {label}
        </p>
      )}
      <p className="font-semibold tabular-nums" style={{ color: T.g700 }}>
        {Number(payload[0].value).toLocaleString('pt-AO')}
        {suffix}
      </p>
    </div>
  );
};

// --- Componente Principal ---
const AdminDashboard = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [orders, setOrders] = useState<Order[]>([]);
  const [updatingOrders, setUpdatingOrders] = useState<Set<string>>(() => new Set());
  const [adminFreightPrice, setAdminFreightPrice] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [selectedFicha, setSelectedFicha] = useState<Ficha | null>(null);
  const [changingUserType, setChangingUserType] = useState<Set<string>>(() => new Set());
  const [p2pNominationTarget, setP2PNominationTarget] = useState<User | null>(null);
  const [p2pNominationBusy, setP2PNominationBusy] = useState(false);
  const [orderRemovalTarget, setOrderRemovalTarget] = useState<Order | null>(null);
  const [adminDeleteTarget, setAdminDeleteTarget] = useState<{
    table: string;
    ids: string[];
  } | null>(null);
  const [adminDeleteLoading, setAdminDeleteLoading] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [fichas, setFichas] = useState<Ficha[]>([]);
  const [sourcingRequests, setSourcingRequests] = useState<SourcingRequest[]>([]);
  const [sourcingNoteTarget, setSourcingNoteTarget] = useState<SourcingRequest | null>(null);
  const [sourcingNote, setSourcingNote] = useState('');
  const [topAgents, setTopAgents] = useState<TopAgent[]>([]);
  const [allReferrals, setAllReferrals] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [dataLoadErrors, setDataLoadErrors] = useState<Record<string, string>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const requestedTab = new URLSearchParams(location.search).get('tab');
    const supportedTabs = new Set<TabType>([
      'dashboard',
      'products',
      'users',
      'transactions',
      'notifications',
      'orders',
      'fichas',
      'sourcing',
      'market',
      'prices',
      'admins',
      'referrals',
      'deliveries',
      'freight',
      'routes',
      'finance',
    ]);
    return requestedTab && supportedTabs.has(requestedTab as TabType)
      ? (requestedTab as TabType)
      : 'dashboard';
  });

  const [notificationModalOpen, setNotificationModalOpen] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const [notificationTitle, setNotificationTitle] = useState('');
  const [notificationType, setNotificationType] = useState('info');
  const [targetUser, setTargetUser] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [analyzingMarket, setAnalyzingMarket] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isRootAdmin, setIsRootAdmin] = useState(false);
  const [isSuperRoot, setIsSuperRoot] = useState(false);
  const [isSupportAgent, setIsSupportAgent] = useState(false);
  const [userPermissions, setUserPermissions] = useState<AdminPermission[]>([]);
  const [adminPermissionsLoaded, setAdminPermissionsLoaded] = useState(false);
  const [canViewFinance, setCanViewFinance] = useState(false);
  const [canManageFinanceViewers, setCanManageFinanceViewers] = useState(false);
  const [selectedUsers, setSelectedUsers] = useState<Set<string>>(new Set());
  const [selectedProducts, setSelectedProducts] = useState<Set<string>>(new Set());
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [savingProductEdit, setSavingProductEdit] = useState(false);
  const [productEditForm, setProductEditForm] = useState({
    product_type: '',
    quantity: '',
    price: '',
    sale_unit: 'kg',
    min_order_quantity: '1',
    package_weight_kg: '',
    product_variety: '',
    product_condition: '',
    packaging_type: '',
    description: '',
    harvest_date: '',
    province_id: '',
    municipality_id: '',
    logistics_access: 'sim',
  });
  // Work session tracking for support agents
  const {
    elapsedTimeFormatted,
    isSessionActive,
    stats: workSessionStats,
    endSession,
  } = useWorkSession(currentUserId, isSupportAgent);

  // Check admin permissions on mount
  useEffect(() => {
    const checkAdminStatus = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      setCurrentUserId(user.id);

      // Check if root admin or super root
      const { data: userData } = await supabase
        .from('users')
        .select('is_root_admin, is_super_root')
        .eq('id', user.id)
        .single();

      if (userData?.is_root_admin) {
        setIsRootAdmin(true);
        setUserPermissions([
          'manage_users',
          'manage_products',
          'manage_orders',
          'manage_support',
          'manage_sourcing',
          'view_analytics',
          'manage_admins',
          'manage_payments',
        ]);
      }

      if ((userData as any)?.is_super_root) {
        setIsSuperRoot(true);
      }

      // Check if support agent
      const { data: isSupportAgentData } = await supabase.rpc('is_support_agent', {
        _user_id: user.id,
      });
      if (isSupportAgentData) {
        setIsSupportAgent(true);
      }

      // Get specific permissions for non-root admins
      if (!userData?.is_root_admin) {
        const { data: permissions } = await supabase
          .from('admin_permissions')
          .select('permission')
          .eq('user_id', user.id);

        if (permissions) {
          setUserPermissions(permissions.map((p) => p.permission as AdminPermission));
        }
      }

      setAdminPermissionsLoaded(true);
    };

    checkAdminStatus();
  }, []);

  // Helper to check if user has a specific permission
  const hasPermission = useCallback(
    (permission: AdminPermission) => {
      return isRootAdmin || userPermissions.includes(permission);
    },
    [isRootAdmin, userPermissions]
  );

  useEffect(() => {
    let active = true;
    if (!currentUserId) {
      setCanViewFinance(false);
      setCanManageFinanceViewers(false);
      return;
    }
    void (async () => {
      const { data, error } = await (supabase as any).rpc('get_admin_finance_access');
      if (!active) return;
      if (error) {
        console.error('Não foi possível carregar o acesso financeiro:', error);
        setCanViewFinance(false);
        setCanManageFinanceViewers(false);
        return;
      }
      const access = Array.isArray(data) ? data[0] : data;
      setCanViewFinance(Boolean(access?.can_view));
      setCanManageFinanceViewers(Boolean(access?.can_manage_viewers));
    })();
    return () => {
      active = false;
    };
  }, [currentUserId]);

  const canOpenAdminTab = useCallback(
    (tab: TabType) => {
      switch (tab) {
        case 'products':
          return hasPermission('manage_products');
        case 'users':
          return hasPermission('manage_users');
        case 'sourcing':
          return hasPermission('manage_sourcing');
        case 'finance':
          return canViewFinance;
        case 'routes':
        case 'market':
        case 'referrals':
          return hasPermission('view_analytics');
        case 'admins':
          return isRootAdmin || hasPermission('manage_admins');
        case 'deliveries':
          return hasPermission('manage_orders');
        case 'orders':
        case 'freight':
          return hasPermission('manage_orders');
        default:
          return true;
      }
    },
    [hasPermission, isRootAdmin, canViewFinance]
  );

  useEffect(() => {
    if (!currentUserId || !adminPermissionsLoaded) return;
    const requestedTab = new URLSearchParams(location.search).get('tab');
    const supportedTabs = new Set<TabType>([
      'dashboard',
      'products',
      'users',
      'transactions',
      'notifications',
      'orders',
      'fichas',
      'sourcing',
      'market',
      'prices',
      'admins',
      'referrals',
      'deliveries',
      'freight',
      'routes',
      'finance',
    ]);
    if (!requestedTab || !supportedTabs.has(requestedTab as TabType)) return;

    const tab = requestedTab as TabType;
    if (canOpenAdminTab(tab)) {
      setActiveTab(tab);
    } else {
      setActiveTab('dashboard');
      toast.error('O seu perfil não tem permissão para abrir esta secção administrativa.');
      navigate(location.pathname, { replace: true });
    }
  }, [
    currentUserId,
    adminPermissionsLoaded,
    location.pathname,
    location.search,
    canOpenAdminTab,
    navigate,
  ]);

  useEffect(() => {
    if (!currentUserId) return;
    const channel = supabase
      .channel(`admin-notifications-${currentUserId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${currentUserId}`,
        },
        (payload) => {
          setNotifications((prev) => {
            const incoming = payload.new as Notification;
            return prev.some((item) => item.id === incoming.id) ? prev : [incoming, ...prev];
          });
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId]);

  const fetchAllData = useCallback(
    async (silent = false) => {
      // Atualizações periódicas não devem desmontar o painel nem interromper a interação.
      if (!silent) setLoading(true);
      const reportDataError = (key: string, label: string, error: unknown) => {
        const detail =
          error && typeof error === 'object' && 'message' in error
            ? String((error as { message: unknown }).message)
            : 'Verifique a ligação e tente novamente.';
        setDataLoadErrors((previous) => ({ ...previous, [key]: `${label}: ${detail}` }));
      };
      const clearDataError = (key: string) => {
        setDataLoadErrors((previous) => {
          if (!(key in previous)) return previous;
          const next = { ...previous };
          delete next[key];
          return next;
        });
      };
      clearDataError('general');
      try {
        const [
          prodRes,
          usersRes,
          transRes,
          notRes,
          fichasRes,
          sourcingRes,
          topAgentsRes,
          referralsRes,
          ordersRes,
        ] = await Promise.all([
          supabase.from('products').select('*').order('created_at', { ascending: false }),
          supabase.from('users').select('*').order('created_at', { ascending: false }),
          supabase.from('transactions').select('*').order('created_at', { ascending: false }),
          supabase
            .from('notifications')
            .select('*')
            .eq('user_id', currentUserId ?? '')
            .order('created_at', { ascending: false }),
          supabase.from('fichas_recebimento').select('*').order('created_at', { ascending: false }),
          supabase.from('sourcing_requests').select('*').order('created_at', { ascending: false }),
          supabase.rpc('get_top_agents_by_referrals', { limit_count: 3 }),
          supabase.from('agent_referrals').select('*').order('created_at', { ascending: false }),
          supabase
            .from('pre_orders')
            .select('*')
            .is('deleted_at', null)
            .order('created_at', { ascending: false }),
        ]);
        // Preservar os dados actuais quando uma consulta falha; não transformar falhas
        // temporárias de rede/RLS em listas vazias no painel.
        if (prodRes.error) {
          console.error('Erro ao carregar produtos:', prodRes.error);
          reportDataError('products', 'Produtos', prodRes.error);
        } else {
          setProducts(prodRes.data || []);
          clearDataError('products');
        }

        if (usersRes.error) {
          console.error('Erro ao carregar utilizadores:', usersRes.error);
          reportDataError('users', 'Utilizadores', usersRes.error);
        } else {
          setUsers(usersRes.data || []);
          clearDataError('users');
        }

        if (transRes.error) {
          console.error('Erro ao carregar transações:', transRes.error);
          reportDataError('transactions', 'Transacções', transRes.error);
        } else {
          setTransactions(transRes.data || []);
          clearDataError('transactions');
        }

        if (notRes.error) {
          console.error('Erro ao carregar notificações:', notRes.error);
          reportDataError('notifications', 'Notificações', notRes.error);
        } else {
          setNotifications(notRes.data || []);
          clearDataError('notifications');
        }

        if (fichasRes.error) {
          console.error('Erro ao carregar fichas:', fichasRes.error);
          reportDataError('fichas', 'Fichas de recebimento', fichasRes.error);
        } else {
          setFichas(fichasRes.data || []);
          clearDataError('fichas');
        }

        if (sourcingRes.error) {
          console.error('Erro ao carregar pedidos de sourcing:', sourcingRes.error);
          reportDataError('sourcing', 'Pedidos de sourcing', sourcingRes.error);
        } else {
          setSourcingRequests(sourcingRes.data || []);
          clearDataError('sourcing');
        }

        if (topAgentsRes.error) {
          console.error('Erro ao carregar agentes:', topAgentsRes.error);
          reportDataError('agents', 'Agentes', topAgentsRes.error);
        } else {
          setTopAgents(topAgentsRes.data || []);
          clearDataError('agents');
        }
        if (ordersRes.error) {
          console.error('Erro ao carregar pedidos:', ordersRes.error);
          reportDataError('orders', 'Pedidos', ordersRes.error);
        } else {
          setOrders(ordersRes.data || []);
          clearDataError('orders');
        }

        if (referralsRes.error) {
          console.error('Erro ao carregar referências:', referralsRes.error);
          reportDataError('referrals', 'Referências de agentes', referralsRes.error);
        } else {
          clearDataError('referrals');
        }
        // Process referrals only when both source queries succeeded.
        if (!referralsRes.error && !usersRes.error && referralsRes.data && usersRes.data) {
          const usersMap = new Map(usersRes.data.map((u) => [u.id, u]));
          const processedReferrals: Referral[] = referralsRes.data.map((r: any) => {
            const agent = usersMap.get(r.agent_id);
            const referred = usersMap.get(r.referred_user_id);
            return {
              id: r.id,
              agent_id: r.agent_id,
              referred_user_id: r.referred_user_id,
              points: r.points,
              created_at: r.created_at,
              agent_name: agent?.full_name || 'Agente não encontrado',
              agent_avatar: agent?.avatar_url || null,
              agent_code: agent?.agent_code || 'N/A',
              referred_user_name: referred?.full_name || 'Usuário não encontrado',
            };
          });
          setAllReferrals(processedReferrals);
        }
      } catch (error) {
        console.error('Erro ao carregar dados:', error);
        reportDataError('general', 'Painel administrativo', error);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [currentUserId]
  );

  useEffect(() => {
    if (!currentUserId) return;
    void fetchAllData();
    const interval = setInterval(() => {
      void fetchAllData(true);
    }, 30000);
    return () => clearInterval(interval);
  }, [currentUserId, fetchAllData]);

  const sendNotification = useCallback(async () => {
    if (!hasPermission('manage_support') && !isSuperRoot) {
      toast.error('Não tem permissão para enviar notificações.');
      return;
    }
    if (!targetUser || !notificationMessage.trim() || !notificationTitle.trim()) {
      toast.error('Preencha todos os campos!');
      return;
    }
    try {
      const { data, error } = await supabase.rpc('admin_send_notification', {
        p_user_id: targetUser,
        p_type: notificationType,
        p_title: notificationTitle.trim(),
        p_message: notificationMessage.trim(),
        p_metadata: {},
      });
      if (error) throw error;
      if (!data) throw new Error('O servidor não confirmou o envio da notificação.');
      setNotificationModalOpen(false);
      setNotificationMessage('');
      setNotificationTitle('');
      setTargetUser(null);
      toast.success('Notificação enviada com sucesso.');
    } catch (error) {
      console.error('Erro ao enviar notificação administrativa:', error);
      toast.error(
        error instanceof Error ? error.message : 'Não foi possível enviar a notificação.'
      );
    }
  }, [
    hasPermission,
    isSuperRoot,
    targetUser,
    notificationMessage,
    notificationTitle,
    notificationType,
  ]);

  const canDeleteAdminRecords = useCallback(
    (table: string) => {
      if (table === 'users') return hasPermission('manage_users');
      if (table === 'products') return hasPermission('manage_products');
      if (table === 'fichas_recebimento')
        return hasPermission('manage_orders') || hasPermission('manage_support');
      return false;
    },
    [hasPermission]
  );

  const handleDelete = useCallback(
    (table: string, id: string) => {
      if (!canDeleteAdminRecords(table)) {
        toast.error('Não tem permissão para remover este tipo de registo.');
        return;
      }
      setAdminDeleteTarget({ table, ids: [id] });
    },
    [canDeleteAdminRecords]
  );

  const handleBulkDelete = useCallback(
    (table: string, ids: Set<string>) => {
      if (!canDeleteAdminRecords(table)) {
        toast.error('Não tem permissão para remover este tipo de registo.');
        return;
      }
      if (ids.size === 0) {
        toast.error('Nenhum item seleccionado.');
        return;
      }
      setAdminDeleteTarget({ table, ids: Array.from(ids) });
    },
    [canDeleteAdminRecords]
  );

  const confirmAdminDelete = useCallback(async () => {
    const target = adminDeleteTarget;
    if (!target || adminDeleteLoading) return;
    if (!canDeleteAdminRecords(target.table)) {
      setAdminDeleteTarget(null);
      toast.error('A sua permissão para remover este registo não está activa.');
      return;
    }
    setAdminDeleteLoading(true);
    try {
      const ids = target.ids;
      if (target.table === 'users') {
        const { data, error } = await supabase.rpc(
          ids.length === 1 ? 'admin_delete_user' : 'admin_bulk_delete_users',
          ids.length === 1 ? { p_user_id: ids[0] } : { p_user_ids: ids }
        );
        if (error) throw error;
        setUsers((prev) => prev.filter((item) => !ids.includes(item.id)));
        setProducts((prev) => prev.filter((p) => !ids.includes(p.user_id)));
        setSelectedUsers(new Set());
        toast.success(`${Number(data || ids.length)} utilizador(es) removido(s).`);
      } else if (target.table === 'products') {
        const { data, error } = await supabase.rpc(
          ids.length === 1 ? 'admin_delete_product' : 'admin_bulk_delete_products',
          ids.length === 1 ? { p_product_id: ids[0] } : { p_product_ids: ids }
        );
        if (error) throw error;
        setProducts((prev) => prev.filter((item) => !ids.includes(item.id)));
        setSelectedProducts(new Set());
        toast.success(`${Number(data || ids.length)} produto(s) removido(s).`);
      } else if (target.table === 'fichas_recebimento') {
        const { data, error } = await supabase.rpc(
          ids.length === 1
            ? 'admin_delete_ficha_recebimento'
            : 'admin_bulk_delete_fichas_recebimento',
          ids.length === 1 ? { p_ficha_id: ids[0] } : { p_ficha_ids: ids }
        );
        if (error) throw error;
        setFichas((prev) => prev.filter((item) => !ids.includes(item.id)));
        toast.success(`${Number(data || ids.length)} ficha(s) removida(s).`);
      } else {
        throw new Error('Tipo de registo administrativo não suportado.');
      }
      setAdminDeleteTarget(null);
    } catch (error) {
      console.error('Erro ao remover registos:', error);
      toast.error(error instanceof Error ? error.message : 'Não foi possível concluir a remoção.');
    } finally {
      setAdminDeleteLoading(false);
    }
  }, [adminDeleteTarget, adminDeleteLoading, canDeleteAdminRecords]);

  const toggleSelectUser = useCallback((id: string) => {
    setSelectedUsers((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectProduct = useCallback((id: string) => {
    setSelectedProducts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAllUsers = useCallback((allUsers: User[]) => {
    setSelectedUsers((prev) =>
      prev.size === allUsers.length ? new Set() : new Set(allUsers.map((u) => u.id))
    );
  }, []);

  const toggleSelectAllProducts = useCallback((allProducts: Product[]) => {
    setSelectedProducts((prev) =>
      prev.size === allProducts.length ? new Set() : new Set(allProducts.map((p) => p.id))
    );
  }, []);

  const markNotificationAsRead = useCallback(
    async (id: string) => {
      if (!currentUserId) {
        toast.error('Não foi possível identificar a sessão administrativa actual.');
        return;
      }

      const previous = notifications.find((notification) => notification.id === id);
      if (!previous || previous.read || previous.user_id !== currentUserId) return;

      try {
        const { data, error } = await supabase
          .from('notifications')
          .update({ read: true })
          .eq('id', id)
          .eq('user_id', currentUserId)
          .select('id')
          .maybeSingle();

        if (error) throw error;
        if (!data) throw new Error('O servidor não confirmou a actualização desta notificação.');

        setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      } catch (error) {
        console.error('Erro ao marcar notificação como lida:', error);
        toast.error(
          error instanceof Error ? error.message : 'Não foi possível actualizar a notificação.'
        );
      }
    },
    [currentUserId, notifications]
  );

  const requestRemovePreOrder = useCallback(
    (order: Order) => {
      if (!hasPermission('manage_orders') && !isSupportAgent) {
        toast.error('Sem permissão para remover pedidos.');
        return;
      }
      setSelectedOrder(null);
      setOrderRemovalTarget(order);
    },
    [hasPermission, isSupportAgent]
  );

  const confirmRemovePreOrder = useCallback(async () => {
    if (!hasPermission('manage_orders') && !isSupportAgent) {
      setOrderRemovalTarget(null);
      toast.error('Não tem permissão para remover pedidos.');
      return;
    }

    const order = orderRemovalTarget;
    if (!order) return;
    setOrderRemovalTarget(null);
    setUpdatingOrders((previous) => new Set(previous).add(order.id));
    try {
      const { error } = await supabase.rpc('admin_remove_pre_order', {
        p_order_id: order.id,
        p_reason: 'Removido pelo painel administrativo',
      });
      if (error) throw error;
      setOrders((prev) => prev.filter((item) => item.id !== order.id));
      toast.success('Pedido movido para a lixeira por 15 dias.');
    } catch (error) {
      console.error('Erro ao remover pedido:', error);
      toast.error(error instanceof Error ? error.message : 'Não foi possível remover o pedido.');
    } finally {
      setUpdatingOrders((previous) => {
        const next = new Set(previous);
        next.delete(order.id);
        return next;
      });
    }
  }, [hasPermission, isSupportAgent, orderRemovalTarget]);

  const updateOrderStatus = useCallback(
    async (orderId: string, newStatus: AdminPreOrderStatus) => {
      if (!isSupportAgent && !hasPermission('manage_orders')) {
        toast.error('Não tem permissão para gerir pedidos.');
        return;
      }

      setUpdatingOrders((previous) => new Set(previous).add(orderId));
      try {
        const updatedOrder = await setAdminPreOrderStatus(orderId, newStatus);

        setOrders((previous) =>
          previous.map((order) =>
            order.id === updatedOrder.id ? { ...order, status: updatedOrder.status } : order
          )
        );
        toast.success(`Pedido atualizado: ${getAdminPreOrderStatusLabel(updatedOrder.status)}.`);
      } catch (error) {
        console.error('Erro ao atualizar pedido:', error);
        toast.error(
          error instanceof Error ? error.message : 'Não foi possível atualizar o pedido.'
        );
      } finally {
        setUpdatingOrders((previous) => {
          const next = new Set(previous);
          next.delete(orderId);
          return next;
        });
      }
    },
    [hasPermission, isSupportAgent]
  );

  const acceptPreOrderWithFreight = useCallback(
    async (order: Order) => {
      if (!hasPermission('manage_orders') && !isSupportAgent) {
        toast.error('Não tem permissão para gerir pré-compras.');
        return;
      }
      const freight = Number(adminFreightPrice);
      if (
        !adminFreightPrice.trim() ||
        !Number.isFinite(freight) ||
        freight < 0 ||
        freight > 1000000000000
      ) {
        toast.error('Introduza um preço de frete válido em Kz.');
        return;
      }
      setUpdatingOrders((previous) => new Set(previous).add(order.id));
      try {
        const { data, error } = await supabase.rpc(
          'admin_accept_pre_order_with_freight' as never,
          {
            p_order_id: order.id,
            p_freight_price: freight,
          } as never
        );
        if (error) throw error;
        if (data == null) throw new Error('O servidor não devolveu a aceitação da pré-compra.');
        const result = (Array.isArray(data) ? data[0] : data) as {
          id?: string;
          status?: string;
        } | null;
        if (!result?.id) throw new Error('O servidor não confirmou a aceitação da pré-compra.');
        setOrders((previous) =>
          previous.map((item) =>
            item.id === order.id ? { ...item, status: result.status || 'accepted' } : item
          )
        );
        setSelectedOrder((previous) =>
          previous?.id === order.id
            ? { ...previous, status: result.status || 'accepted' }
            : previous
        );
        setAdminFreightPrice('');
        toast.success('Pré-compra aceite e preço do frete registado.');
      } catch (error) {
        console.error('Erro ao aceitar pré-compra com frete:', error);
        const message =
          error && typeof error === 'object' && 'message' in error
            ? String((error as { message: unknown }).message)
            : 'Não foi possível aceitar a pré-compra e definir o frete.';
        toast.error(message);
      } finally {
        setUpdatingOrders((previous) => {
          const next = new Set(previous);
          next.delete(order.id);
          return next;
        });
      }
    },
    [adminFreightPrice, hasPermission, isSupportAgent]
  );

  const updateSourcingStatus = useCallback(
    async (id: string, newStatus: string, adminNotes?: string): Promise<boolean> => {
      if (!hasPermission('manage_sourcing')) {
        toast.error('Não tem permissão para gerir pedidos de sourcing.');
        return false;
      }

      const allowedStatuses = new Set([
        'pending',
        'in_progress',
        'reviewing',
        'quoted',
        'approved',
        'fulfilled',
        'completed',
        'rejected',
        'cancelled',
      ]);
      if (!allowedStatuses.has(newStatus)) {
        toast.error('Estado de sourcing inválido.');
        return false;
      }

      const notes = adminNotes;
      if (['completed', 'rejected'].includes(newStatus) && !notes?.trim()) {
        const request = sourcingRequests.find((item) => item.id === id);
        if (!request) {
          toast.error(
            'O pedido de sourcing já não está disponível. Atualize a lista e tente novamente.'
          );
          return false;
        }
        setSourcingNoteTarget({ ...request, status: newStatus });
        setSourcingNote('');
        return false;
      }

      try {
        const { error } = await supabase.rpc('admin_update_sourcing_request_status', {
          p_request_id: id,
          p_status: newStatus,
          p_admin_notes: notes?.trim() || undefined,
        });
        if (error) throw error;

        const normalizedStatus = newStatus === 'in_progress' ? 'reviewing' : newStatus;
        const updateData: { status: string; admin_notes?: string | null } = {
          status: normalizedStatus,
        };
        if (notes !== undefined) updateData.admin_notes = notes.trim() || null;
        setSourcingRequests((prev) =>
          prev.map((request) => (request.id === id ? { ...request, ...updateData } : request))
        );
        toast.success('Pedido de sourcing actualizado.');
        return true;
      } catch (error) {
        const message =
          error && typeof error === 'object' && 'message' in error
            ? String((error as { message: unknown }).message)
            : 'Não foi possível actualizar o pedido de sourcing.';
        toast.error(message);
        return false;
      }
    },
    [hasPermission, sourcingRequests]
  );

  const changeUserType = useCallback(
    async (userId: string, userType: User['user_type']) => {
      if (!userType || !hasPermission('manage_users')) {
        toast.error('Não tem permissão para alterar o tipo de utilizador.');
        return;
      }
      setChangingUserType((prev) => new Set(prev).add(userId));
      try {
        const enumMap: Record<string, 'agricultor' | 'comprador' | 'agente' | 'motorista'> = {
          agricultor: 'agricultor',
          comprador: 'comprador',
          agente: 'agente',
          motorista: 'motorista',
        };
        const nextType = enumMap[userType];
        if (!nextType) throw new Error('Tipo de utilizador inválido.');
        const { data, error } = await supabase.rpc('admin_set_user_type', {
          p_user_id: userId,
          p_user_type: nextType,
        });
        if (error) throw error;
        const updated = data?.[0];
        if (!updated) throw new Error('O servidor não confirmou a alteração.');
        setUsers((prev) =>
          prev.map((u) => (u.id === userId ? { ...u, user_type: updated.user_type } : u))
        );
        toast.success('Tipo de utilizador atualizado.');
      } catch (error) {
        console.error('Erro ao alterar tipo de utilizador:', error);
        toast.error(error instanceof Error ? error.message : 'Não foi possível alterar o tipo.');
      } finally {
        setChangingUserType((prev) => {
          const next = new Set(prev);
          next.delete(userId);
          return next;
        });
      }
    },
    [hasPermission]
  );

  const createP2PNomination = async () => {
    if (!p2pNominationTarget || !hasPermission('manage_users')) return;
    setP2PNominationBusy(true);
    try {
      await createP2PBeneficiaryApplicationForUser(p2pNominationTarget.id);
      toast.success('Candidatura P2P pendente criada', {
        description:
          'O utilizador precisa confirmar os dados; a aprovação financeira e a verificação continuam obrigatórias.',
      });
      setP2PNominationTarget(null);
    } catch (error) {
      console.error('Erro ao criar candidatura P2P:', error);
      toast.error('Não foi possível iniciar a candidatura P2P', {
        description:
          error instanceof Error
            ? error.message
            : 'Verifique se já existe uma candidatura ou perfil de beneficiário.',
      });
    } finally {
      setP2PNominationBusy(false);
    }
  };

  const toggleUserVerification = useCallback(
    async (userId: string, currentVerified: boolean) => {
      if (!hasPermission('manage_users')) {
        toast.error('Não tem permissão para gerir a verificação de utilizadores.');
        return;
      }

      const targetUser = users.find((user) => user.id === userId);
      if (!targetUser || Boolean(targetUser.verified) !== currentVerified) {
        toast.error('Os dados do utilizador mudaram. Atualize a lista e tente novamente.');
        return;
      }

      const verifiedAt = currentVerified ? null : new Date().toISOString();
      try {
        const { data, error } = await supabase
          .from('users')
          .update({ verified: !currentVerified, verified_at: verifiedAt })
          .eq('id', userId)
          .select('id, verified, verified_at')
          .maybeSingle();

        if (error) throw error;
        if (!data) {
          throw new Error(
            'O servidor não confirmou a alteração. Verifique as permissões de acesso.'
          );
        }

        setUsers((prev) =>
          prev.map((user) =>
            user.id === userId
              ? { ...user, verified: data.verified, verified_at: data.verified_at }
              : user
          )
        );
        toast.success(
          data.verified ? 'Utilizador verificado com sucesso.' : 'Verificação removida.'
        );
      } catch (error) {
        console.error('Erro ao atualizar verificação:', error);
        toast.error(
          error instanceof Error ? error.message : 'Não foi possível atualizar a verificação.'
        );
      }
    },
    [hasPermission, users]
  );

  const generateMarketAnalysis = useCallback(async () => {
    if (products.length === 0) {
      toast.error('Sem produtos para analisar');
      return;
    }
    setAnalyzingMarket(true);
    try {
      const savedLang = localStorage.getItem('agrilink_language') || 'pt';
      const { data, error } = await supabase.functions.invoke('market-analysis', {
        body: { products, language: savedLang },
      });
      if (error) throw error;
      setAiAnalysis(data.analysis);
      toast.success('Análise gerada com sucesso!');
    } catch (error) {
      console.error('Error generating analysis:', error);
      toast.error('Erro ao gerar análise');
    } finally {
      setAnalyzingMarket(false);
    }
  }, [products]);

  const get30DayTrend = useCallback((items: Array<{ created_at?: string | null }>) => {
    const now = Date.now();
    const currentStart = now - 30 * 24 * 60 * 60 * 1000;
    const previousStart = now - 60 * 24 * 60 * 60 * 1000;
    const current = items.filter((item) => {
      const t = item.created_at ? new Date(item.created_at).getTime() : NaN;
      return Number.isFinite(t) && t >= currentStart;
    }).length;
    const previous = items.filter((item) => {
      const t = item.created_at ? new Date(item.created_at).getTime() : NaN;
      return Number.isFinite(t) && t >= previousStart && t < currentStart;
    }).length;
    if (previous === 0) return current === 0 ? null : null;
    return Math.round(((current - previous) / previous) * 100);
  }, []);

  const productTrend = useMemo(() => get30DayTrend(products), [products, get30DayTrend]);
  const userTrend = useMemo(() => get30DayTrend(users), [users, get30DayTrend]);
  const orderTrend = useMemo(() => get30DayTrend(orders), [orders, get30DayTrend]);
  const transactionTrend = useMemo(
    () => get30DayTrend(transactions),
    [transactions, get30DayTrend]
  );

  // --- Dados para Gráficos ---
  const chartDataRevenue = useMemo(() => {
    const data: Record<string, number> = {};
    transactions.forEach((t) => {
      const date = new Date(t.created_at).toLocaleDateString('pt-BR', {
        month: 'short',
        day: 'numeric',
      });
      data[date] = (data[date] || 0) + t.amount;
    });
    return Object.entries(data)
      .slice(-7)
      .map(([date, amount]) => ({ date, amount }));
  }, [transactions]);

  const chartDataProducts = useMemo(() => {
    const data: Record<string, number> = {};
    products.forEach((p) => {
      data[p.product_type] = (data[p.product_type] || 0) + 1;
    });
    return Object.entries(data)
      .slice(0, 5)
      .map(([name, value]) => ({ name, value }));
  }, [products]);

  const chartDataTransactionStatus = useMemo(() => {
    const data: Record<string, number> = { completed: 0, pending: 0, failed: 0, blocked: 0 };
    transactions.forEach((t) => {
      if (data[t.status] !== undefined) data[t.status]++;
    });
    return Object.entries(data)
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({ name, value }));
  }, [transactions]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (filterStatus === 'unread') return !n.read;
      if (filterStatus === 'read') return n.read;
      return true;
    });
  }, [notifications, filterStatus]);

  const filteredProducts = useMemo(
    () => products.filter((p) => p.product_type.toLowerCase().includes(searchTerm.toLowerCase())),
    [products, searchTerm]
  );
  const filteredUsers = useMemo(
    () => users.filter((u) => (u.full_name || '').toLowerCase().includes(searchTerm.toLowerCase())),
    [users, searchTerm]
  );
  const filteredFichas = useMemo(
    () =>
      fichas.filter(
        (f) =>
          f.nome_ficha.toLowerCase().includes(searchTerm.toLowerCase()) ||
          f.produto.toLowerCase().includes(searchTerm.toLowerCase())
      ),
    [fichas, searchTerm]
  );
  // Um pedido com vários produtos é gravado num único INSERT; created_at é comum
  // às fichas desse grupo. A chave também inclui utilizador e nome para isolar pedidos.
  const groupedFilteredFichas = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; nome: string; userId: string; createdAt: string; items: Ficha[] }
    >();
    for (const ficha of filteredFichas) {
      const key = [ficha.user_id, ficha.nome_ficha, ficha.created_at || ''].join('::');
      const existing = groups.get(key);
      if (existing) existing.items.push(ficha);
      else
        groups.set(key, {
          key,
          nome: ficha.nome_ficha,
          userId: ficha.user_id,
          createdAt: ficha.created_at || '',
          items: [ficha],
        });
    }
    return Array.from(groups.values());
  }, [filteredFichas]);

  const getSourcingStatusLabel = (status: string) =>
    ({
      pending: 'Pendente',
      in_progress: 'Em análise',
      reviewing: 'Em análise',
      quoted: 'Com cotações',
      approved: 'Compra aprovada',
      fulfilled: 'Entregue',
      completed: 'Concluído',
      rejected: 'Rejeitado',
      cancelled: 'Cancelado',
    })[status] || status;

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      completed: 'bg-green-100 text-green-700',
      concluida: 'bg-green-100 text-green-700',
      accepted: 'bg-green-100 text-green-700',
      pending: 'bg-amber-100 text-amber-700',
      aguardando: 'bg-amber-100 text-amber-700',
      rejected: 'bg-red-100 text-red-700',
      in_progress: 'bg-blue-100 text-blue-700',
      reviewing: 'bg-blue-100 text-blue-700',
      quoted: 'bg-violet-100 text-violet-700',
      approved: 'bg-emerald-100 text-emerald-700',
      fulfilled: 'bg-green-100 text-green-700',
      failed: 'bg-red-100 text-red-700',
      cancelado: 'bg-red-100 text-red-700',
      cancelled: 'bg-red-100 text-red-700',
      blocked: 'bg-gray-100 text-gray-700',
    };
    return colors[status] || 'bg-gray-100 text-gray-600';
  };

  if (loading && products.length === 0) {
    return <Loader />;
  }

  return (
    <div className="min-h-screen" style={{ background: T.canvas, color: T.ink, fontFamily: FONT }}>
      {Object.keys(dataLoadErrors).length > 0 && (
        <div
          role="alert"
          className="mx-4 mt-4 flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <div>
            <p className="font-semibold">Alguns dados do painel não puderam ser actualizados.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {Object.entries(dataLoadErrors).map(([key, message]) => (
                <li key={key}>{message}</li>
              ))}
            </ul>
          </div>
          <Button
            variant="outline"
            className="self-start"
            onClick={() => void fetchAllData()}
            disabled={loading}
          >
            Tentar novamente
          </Button>
        </div>
      )}

      <style>{`
        .adm-nav:hover { background: rgba(255,255,255,0.09) !important; color: #fff !important; }
        .adm-tile { transition: transform .2s ease, box-shadow .2s ease; }
        .adm-tile:hover { transform: translateY(-2px); box-shadow: 0 10px 24px rgba(8,128,60,0.10); }
        .adm-side-scroll::-webkit-scrollbar { width: 6px; }
        .adm-side-scroll::-webkit-scrollbar-thumb { background: rgba(75,105,82,0.20); border-radius: 6px; }
        @media (prefers-reduced-motion: reduce) { .adm-tile { transition: none; } .adm-tile:hover { transform: none; } }
      `}</style>

      {/* ═══ SIDEBAR (navegação vertical agrupada) ═════════════════════════ */}
      <aside
        className={`fixed top-0 left-0 z-40 flex h-screen w-64 flex-col transition-transform duration-300 ease-out ${menuOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}
        style={{ background: 'linear-gradient(180deg, #FAFCFA 0%, #F3F7F3 100%)', borderRight: '1px solid rgba(39,75,49,0.09)', boxShadow: '8px 0 32px rgba(28,55,36,0.035)' }}
      >
        <div
          className="flex min-h-[88px] flex-shrink-0 items-center gap-3 px-4 py-4"
          style={{ borderBottom: '1px solid rgba(39,75,49,0.09)', background: 'linear-gradient(115deg, rgba(255,255,255,0.92), rgba(246,250,246,0.72))' }}
        >
          <span className="flex h-[58px] w-[58px] flex-shrink-0 items-center justify-center rounded-[19px] border border-white/90 bg-white p-2 shadow-[0_5px_18px_rgba(25,65,38,0.10),inset_0_1px_0_rgba(255,255,255,0.95)]" style={{ outline: '1px solid rgba(8,128,60,0.07)' }}>
            <img src={agrilinkLogo} alt="Logótipo oficial AgriLink" className="h-full w-full object-contain" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[17px] font-extrabold leading-tight tracking-[-0.035em]" style={{ color: '#173D27' }}>AgriLink</p>
            <p className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.11em]" style={{ color: '#87948A' }}>
              Painel administrativo
            </p>
          </div>
          <button
            aria-label="Fechar menu"
            className="ml-auto flex-shrink-0 rounded-xl p-2 text-[#66756A] transition-colors hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#08803c] md:hidden"
            onClick={() => setMenuOpen(false)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav
          className="adm-side-scroll flex-1 overflow-y-auto px-3 py-5"
          aria-label="Navegação do painel"
        >
          <NavGroup label="Geral">
            <NavItem
              active={activeTab === 'dashboard'}
              onClick={() => {
                setActiveTab('dashboard');
                setMenuOpen(false);
              }}
              icon={<Activity className="h-4 w-4" />}
            >
              Dashboard
            </NavItem>
            <NavItem
              active={activeTab === 'notifications'}
              onClick={() => {
                setActiveTab('notifications');
                setMenuOpen(false);
              }}
              icon={<Bell className="h-4 w-4" />}
              badge={unreadCount}
            >
              Notificações
            </NavItem>
          </NavGroup>

          <NavGroup label="Operações">
            {hasPermission('manage_orders') && (
              <NavItem
                active={activeTab === 'orders'}
                onClick={() => {
                  setActiveTab('orders');
                  setMenuOpen(false);
                }}
                icon={<ShoppingCart className="h-4 w-4" />}
              >
                Pedidos
              </NavItem>
            )}
            {(isSupportAgent || hasPermission('manage_orders')) && (
              <NavItem
                active={activeTab === 'deliveries'}
                onClick={() => {
                  setActiveTab('deliveries');
                  setMenuOpen(false);
                }}
                icon={<Truck className="h-4 w-4" />}
              >
                Entregas
              </NavItem>
            )}
            {hasPermission('manage_sourcing') && (
              <NavItem
                active={activeTab === 'sourcing'}
                onClick={() => {
                  setActiveTab('sourcing');
                  setMenuOpen(false);
                }}
                icon={<TrendingUp className="h-4 w-4" />}
                badge={sourcingRequests.filter((s) => s.status === 'pending').length}
              >
                Sourcing
              </NavItem>
            )}
            {hasPermission('manage_products') && (
              <NavItem
                active={activeTab === 'products'}
                onClick={() => {
                  setActiveTab('products');
                  setMenuOpen(false);
                }}
                icon={<Package className="h-4 w-4" />}
              >
                Produtos
              </NavItem>
            )}
            <NavItem
              active={activeTab === 'fichas'}
              onClick={() => {
                setActiveTab('fichas');
                setMenuOpen(false);
              }}
              icon={<FileText className="h-4 w-4" />}
            >
              Fichas
            </NavItem>
            {hasPermission('manage_orders') && (
              <NavItem
                active={activeTab === 'freight'}
                onClick={() => {
                  setActiveTab('freight');
                  setMenuOpen(false);
                }}
                icon={<Settings2 className="h-4 w-4" />}
              >
                Configuração do Frete
              </NavItem>
            )}
          </NavGroup>

          <NavGroup label="Finanças">
            {canViewFinance && (
              <NavItem
                active={activeTab === 'finance'}
                onClick={() => {
                  setActiveTab('finance');
                  setMenuOpen(false);
                }}
                icon={<Landmark className="h-4 w-4" />}
              >
                Financeiro
              </NavItem>
            )}
            {hasPermission('manage_payments') && (
              <NavItem
                active={
                  location.pathname.startsWith('/admindashboard/financas') ||
                  location.pathname === '/admindashboard/contas-agrilink' ||
                  location.pathname === '/admindashboard/pagamentos'
                }
                onClick={() => {
                  navigate('/admindashboard/financas');
                  setMenuOpen(false);
                }}
                icon={<Landmark className="h-4 w-4" />}
              >
                Administração financeira
              </NavItem>
            )}
            <NavItem
              active={activeTab === 'transactions'}
              onClick={() => {
                setActiveTab('transactions');
                setMenuOpen(false);
              }}
              icon={<DollarSign className="h-4 w-4" />}
            >
              Transações
            </NavItem>
            <NavItem
              active={activeTab === 'prices'}
              onClick={() => {
                setActiveTab('prices');
                setMenuOpen(false);
              }}
              icon={<DollarSign className="h-4 w-4" />}
            >
              Preços de Mercado
            </NavItem>
          </NavGroup>

          <NavGroup label="Análise" visible={hasPermission('view_analytics')}>
            <NavItem
              active={activeTab === 'market'}
              onClick={() => {
                setActiveTab('market');
                setMenuOpen(false);
              }}
              icon={<Activity className="h-4 w-4" />}
            >
              Mercado
            </NavItem>
            <NavItem
              active={activeTab === 'referrals'}
              onClick={() => {
                setActiveTab('referrals');
                setMenuOpen(false);
              }}
              icon={<Star className="h-4 w-4" />}
              badge={allReferrals.length}
            >
              Indicações
            </NavItem>
            <NavItem
              active={activeTab === 'routes'}
              onClick={() => {
                setActiveTab('routes');
                setMenuOpen(false);
              }}
              icon={<RouteIcon className="h-4 w-4" />}
            >
              Rotas da aplicação
            </NavItem>
          </NavGroup>

          <NavGroup
            label="Administração"
            visible={hasPermission('manage_users') || isRootAdmin || hasPermission('manage_admins')}
          >
            {hasPermission('manage_users') && (
              <NavItem
                active={activeTab === 'users'}
                onClick={() => {
                  setActiveTab('users');
                  setMenuOpen(false);
                }}
                icon={<Users className="h-4 w-4" />}
              >
                Usuários
              </NavItem>
            )}
            {hasPermission('manage_users') && (
              <NavItem
                active={location.pathname === '/admindashboard/agentes/aprovacoes'}
                onClick={() => {
                  navigate('/admindashboard/agentes/aprovacoes');
                  setMenuOpen(false);
                }}
                icon={<ShieldCheck className="h-4 w-4" />}
              >
                Aprovações dos agentes
              </NavItem>
            )}
            {hasPermission('manage_users') && (
              <NavItem
                active={false}
                onClick={() => navigate('/admin-password-resets')}
                icon={<KeyRound className="h-4 w-4" />}
              >
                Redefinir senhas
              </NavItem>
            )}
            {(isRootAdmin || hasPermission('manage_admins')) && (
              <NavItem
                active={activeTab === 'admins'}
                onClick={() => {
                  setActiveTab('admins');
                  setMenuOpen(false);
                }}
                icon={<Crown className="h-4 w-4" />}
              >
                Admins
              </NavItem>
            )}
          </NavGroup>
        </nav>

        <div
          className="flex-shrink-0 p-3"
          style={{ borderTop: '1px solid rgba(255,255,255,0.10)' }}
        >
          {isRootAdmin && (
            <div
              className="mb-1 flex items-center gap-2 rounded-lg px-3 py-2"
              style={{ background: 'rgba(255,255,255,0.10)' }}
            >
              <Crown className="h-3.5 w-3.5 flex-shrink-0 text-white" />
              <span className="truncate text-[11.5px] font-bold text-white">
                Administrador principal
              </span>
            </div>
          )}
          <button
            onClick={() => navigate('/')}
            className="adm-nav flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] font-semibold"
            style={{ color: 'rgba(255,255,255,0.74)' }}
          >
            <ArrowLeft className="h-4 w-4" /> Voltar ao site
          </button>
        </div>
      </aside>

      {/* Overlay para fechar a sidebar em mobile */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#102b1b]/25 backdrop-blur-sm md:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}

      {/* ═══ CONTEÚDO PRINCIPAL ═══════════════════════════════════════════════ */}
      <div className="md:pl-64">
        {/* Barra superior */}
        <header
          className="sticky top-0 z-20 border-b border-white/70 bg-white/80 shadow-[0_4px_24px_rgba(18,55,34,0.045)] backdrop-blur-2xl supports-[backdrop-filter]:bg-white/72"
          style={{ borderBottomColor: 'rgba(255,255,255,0.72)' }}
        >
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 py-2 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                aria-label="Abrir menu"
                className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl border border-white/80 bg-white/65 text-gray-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] transition-colors hover:bg-white/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#08803c] md:hidden"
                onClick={() => setMenuOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <p
                  className="hidden text-[11px] font-bold uppercase tracking-[0.12em] sm:block"
                  style={{ color: T.faint }}
                >
                  Painel administrativo
                </p>
                <h1
                  className="truncate text-base font-extrabold leading-tight sm:text-lg"
                  style={{ color: T.ink }}
                >
                  {TAB_TITLES[activeTab]}
                </h1>
              </div>
            </div>
            <div className="flex flex-shrink-0 items-center gap-2">
              <button
                aria-label="Abrir notificações"
                onClick={() => setActiveTab('notifications')}
                className="relative flex h-11 w-11 items-center justify-center rounded-2xl border border-white/80 bg-white/65 text-[#08733a] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] transition-[background,transform] duration-200 hover:bg-white/90 active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#08803c]"
              >
                <Bell className="h-[18px] w-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-extrabold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
              <span
                className="flex h-10 w-10 items-center justify-center rounded-full text-sm font-extrabold text-white"
                style={{ background: T.g700 }}
                aria-hidden="true"
              >
                {(users.find((u) => u.id === currentUserId)?.full_name || 'A')
                  .charAt(0)
                  .toUpperCase()}
              </span>
            </div>
          </div>
        </header>

        <main
          className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6"
          style={{ fontFamily: FONT, color: T.ink }}
        >
          {/* Support Agent Work Timer */}
          {isSupportAgent && (
            <WorkSessionTimer
              elapsedTimeFormatted={elapsedTimeFormatted}
              isSessionActive={isSessionActive}
              stats={workSessionStats}
              onEndSession={endSession}
            />
          )}

          {activeTab === 'routes' && <AdminRouteDirectory />}
          {activeTab === 'finance' && canViewFinance && (
            <AdminFinance canManageViewers={canManageFinanceViewers} canManagePayouts={hasPermission('manage_payments')} />
          )}

          {/* DASHBOARD */}
          {activeTab === 'dashboard' && (
            <>
              {/* Cabeçalho de boas-vindas */}
              <section
                className="relative overflow-hidden rounded-2xl p-6 sm:p-7"
                style={{
                  background: `linear-gradient(120deg, ${T.g900} 0%, ${T.g700} 60%, ${T.g600} 100%)`,
                }}
              >
                <div className="relative flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p
                      className="text-xs font-bold uppercase tracking-[0.14em]"
                      style={{ color: 'rgba(255,255,255,0.7)' }}
                    >
                      {new Date().toLocaleDateString('pt-AO', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </p>
                    <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-white sm:text-[28px]">
                      Olá,{' '}
                      {
                        (users.find((u) => u.id === currentUserId)?.full_name || 'Administrador')
                          .trim()
                          .split(/\s+/)[0]
                      }
                    </h2>
                    <p className="mt-1 text-sm" style={{ color: 'rgba(255,255,255,0.85)' }}>
                      {sourcingRequests.filter((s) => s.status === 'pending').length} pedido(s) de
                      sourcing pendente(s) · {unreadCount} notificação(ões) por ler
                    </p>
                  </div>
                  <Button
                    onClick={() => setActiveTab('notifications')}
                    className="h-11 rounded-xl bg-white px-5 font-bold hover:bg-white/90"
                    style={{ color: T.g700 }}
                  >
                    <Bell className="mr-2 h-4 w-4" /> Ver notificações
                  </Button>
                </div>
              </section>

              {/* Indicadores */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                <StatTile
                  title="Produtos"
                  value={products.length}
                  icon={<Package className="h-5 w-5" />}
                  trend={productTrend}
                />
                <StatTile
                  title="Usuários"
                  value={users.length}
                  icon={<Users className="h-5 w-5" />}
                  trend={userTrend}
                />
                <StatTile
                  title="Pedidos"
                  value={orders.length}
                  icon={<ShoppingCart className="h-5 w-5" />}
                  trend={orderTrend}
                />
                <StatTile
                  title="Transações"
                  value={transactions.length}
                  icon={<DollarSign className="h-5 w-5" />}
                  trend={transactionTrend}
                />
              </div>

              {/* Gráficos principais */}
              <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
                <ChartCard title="Receita por data" subtitle="Últimos 7 dias com movimento">
                  {chartDataRevenue.length === 0 ? (
                    <ChartEmpty message="Ainda não há receita registada" />
                  ) : (
                    <ResponsiveContainer width="100%" height={230}>
                      <AreaChart
                        data={chartDataRevenue}
                        margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="admRevenueFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={T.g600} stopOpacity={0.28} />
                            <stop offset="100%" stopColor={T.g600} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={T.rule} />
                        <XAxis
                          dataKey="date"
                          tick={{ fontSize: 11, fill: T.faint }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11, fill: T.faint }}
                          axisLine={false}
                          tickLine={false}
                          tickFormatter={compactNumber}
                        />
                        <Tooltip
                          content={<ChartTooltip suffix=" Kz" />}
                          cursor={{ stroke: T.g400, strokeDasharray: '4 4' }}
                        />
                        <Area
                          type="monotone"
                          dataKey="amount"
                          stroke={T.g600}
                          strokeWidth={2.5}
                          fill="url(#admRevenueFill)"
                          dot={{ r: 3, fill: '#fff', stroke: T.g600, strokeWidth: 2 }}
                          activeDot={{ r: 5 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </ChartCard>

                <ChartCard
                  title="Produtos mais publicados"
                  subtitle="Top 5 por número de publicações"
                >
                  {chartDataProducts.length === 0 ? (
                    <ChartEmpty message="Ainda não há produtos publicados" />
                  ) : (
                    <ResponsiveContainer width="100%" height={230}>
                      <BarChart
                        data={chartDataProducts}
                        layout="vertical"
                        margin={{ top: 4, right: 12, left: 0, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={T.rule} />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: T.faint }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          dataKey="name"
                          type="category"
                          width={86}
                          tick={{ fontSize: 11, fill: T.muted }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip content={<ChartTooltip />} cursor={{ fill: T.g50 }} />
                        <Bar dataKey="value" fill={T.g600} radius={[0, 6, 6, 0]} barSize={18} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </ChartCard>
              </div>

              {/* Estado das transações + ranking de agentes */}
              <div className="grid gap-4 lg:grid-cols-5 lg:gap-6">
                <ChartCard
                  title="Estado das transações"
                  subtitle="Distribuição por estado"
                  className="lg:col-span-2"
                >
                  {chartDataTransactionStatus.length === 0 ? (
                    <ChartEmpty message="Ainda não há transações" />
                  ) : (
                    <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col xl:flex-row">
                      <div className="relative h-[170px] w-[170px] flex-shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={chartDataTransactionStatus}
                              cx="50%"
                              cy="50%"
                              innerRadius={54}
                              outerRadius={80}
                              paddingAngle={2}
                              dataKey="value"
                              stroke="none"
                            >
                              {chartDataTransactionStatus.map((item) => (
                                <Cell
                                  key={item.name}
                                  fill={STATUS_CHART_COLORS[item.name] || '#94a3b8'}
                                />
                              ))}
                            </Pie>
                            <Tooltip content={<ChartTooltip />} />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                          <span
                            className="text-2xl font-extrabold tabular-nums"
                            style={{ color: T.ink }}
                          >
                            {chartDataTransactionStatus.reduce((sum, item) => sum + item.value, 0)}
                          </span>
                          <span className="text-[11px] font-semibold" style={{ color: T.faint }}>
                            transações
                          </span>
                        </div>
                      </div>
                      <ul className="w-full space-y-2.5">
                        {chartDataTransactionStatus.map((item) => {
                          const total =
                            chartDataTransactionStatus.reduce((sum, row) => sum + row.value, 0) ||
                            1;
                          return (
                            <li
                              key={item.name}
                              className="flex items-center justify-between gap-3 text-sm"
                            >
                              <span
                                className="flex items-center gap-2 font-semibold"
                                style={{ color: T.mid }}
                              >
                                <span
                                  className="h-2.5 w-2.5 rounded-full"
                                  style={{
                                    background: STATUS_CHART_COLORS[item.name] || '#94a3b8',
                                  }}
                                />
                                {STATUS_CHART_LABELS[item.name] || item.name}
                              </span>
                              <span className="tabular-nums" style={{ color: T.ink }}>
                                <strong>{item.value}</strong>{' '}
                                <span className="text-xs" style={{ color: T.faint }}>
                                  ({Math.round((item.value / total) * 100)}%)
                                </span>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </ChartCard>

                <ChartCard
                  title="Melhores agentes"
                  subtitle="Maiores números de indicações"
                  className="lg:col-span-3"
                >
                  {topAgents.length === 0 ? (
                    <ChartEmpty message="Nenhum agente com indicações ainda" />
                  ) : (
                    <ol className="space-y-2.5">
                      {topAgents.map((agent, index) => (
                        <li
                          key={agent.agent_id}
                          className="flex items-center gap-3 rounded-xl p-3"
                          style={{ background: index === 0 ? T.g50 : T.canvas }}
                        >
                          <span
                            className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-sm font-extrabold"
                            style={{
                              background: index === 0 ? T.g700 : '#fff',
                              color: index === 0 ? '#fff' : T.g700,
                              border: index === 0 ? 'none' : `1px solid ${T.rule}`,
                            }}
                          >
                            {index + 1}
                          </span>
                          <Avatar className="h-10 w-10">
                            <AvatarImage src={agent.agent_avatar || ''} />
                            <AvatarFallback
                              className="text-sm font-bold text-white"
                              style={{ background: T.g600 }}
                            >
                              {agent.agent_name?.charAt(0) || 'A'}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold" style={{ color: T.ink }}>
                              {agent.agent_name}
                            </p>
                            <p className="text-xs" style={{ color: T.faint }}>
                              {agent.total_referrals} indicações
                            </p>
                          </div>
                          <span
                            className="flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-extrabold tabular-nums"
                            style={{ color: T.g700, border: `1px solid ${T.rule}` }}
                          >
                            <Star className="h-3 w-3" /> {agent.total_points} pts
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </ChartCard>
              </div>
            </>
          )}

          {/* PEDIDOS */}
          {activeTab === 'orders' && (
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <ShoppingCart className="h-5 w-5 text-primary" /> Pedidos ({orders.length})
                  </CardTitle>
                  {(hasPermission('manage_orders') || isSupportAgent) && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => navigate('/admindashboard/pedidos/lixeira')}
                    >
                      <Trash2 className="h-4 w-4 mr-2" /> Lixeira · 15 dias
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gray-50/80">
                      <TableHead>Produto</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Qtd</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Data</TableHead>
                      <TableHead>Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {orders.map((order) => {
                      const user = users.find((u) => u.id === order.user_id);
                      const product = products.find((p) => p.id === order.product_id);
                      return (
                        <TableRow
                          key={order.id}
                          className="hover:bg-gray-50/50 cursor-pointer"
                          onClick={() => setSelectedOrder(order)}
                        >
                          <TableCell className="font-medium">
                            <button
                              type="button"
                              className="text-left text-primary hover:underline font-semibold"
                              onClick={() => setSelectedOrder(order)}
                            >
                              {product?.product_type || 'Produto não encontrado'}
                            </button>
                          </TableCell>
                          <TableCell>
                            <button
                              type="button"
                              className="text-left hover:underline"
                              onClick={() => setSelectedOrder(order)}
                            >
                              {user?.full_name || 'Cliente não encontrado'}
                            </button>
                          </TableCell>
                          <TableCell>{order.quantity} kg</TableCell>
                          <TableCell>
                            <Badge className={getStatusColor(order.status)}>
                              {getAdminPreOrderStatusLabel(order.status)}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-sm text-gray-500">
                            {order.created_at
                              ? new Date(order.created_at).toLocaleDateString('pt-BR')
                              : '—'}
                          </TableCell>
                          <TableCell>
                            <div className="flex gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 w-8 p-0 text-gray-600 hover:bg-primary/10 hover:text-primary"
                                aria-label="Ver detalhes do pedido"
                                title="Ver detalhes"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedOrder(order);
                                }}
                              >
                                <Eye className="h-4 w-4" />
                              </Button>
                              {(hasPermission('manage_orders') || isSupportAgent) && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 w-8 p-0 text-red-600 hover:bg-red-50"
                                    aria-label="Mover pedido para a lixeira"
                                    title="Mover para lixeira por 15 dias"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      requestRemovePreOrder(order);
                                    }}
                                    disabled={updatingOrders.has(order.id)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 w-8 p-0 text-green-600"
                                    aria-label="Aceitar pedido"
                                    title="Aceitar pedido"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAdminFreightPrice('');
                                      setSelectedOrder(order);
                                    }}
                                    disabled={
                                      updatingOrders.has(order.id) ||
                                      (isAdminPreOrderStatusFinal(order.status) &&
                                        order.status !== 'expired') ||
                                      order.status === 'accepted'
                                    }
                                  >
                                    <Check className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 w-8 p-0 text-amber-600"
                                    aria-label="Voltar pedido para pendente"
                                    title="Voltar para pendente"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updateOrderStatus(order.id, 'pending');
                                    }}
                                    disabled={
                                      updatingOrders.has(order.id) ||
                                      isAdminPreOrderStatusFinal(order.status) ||
                                      order.status === 'pending' ||
                                      order.status === 'aguardando'
                                    }
                                  >
                                    <Clock className="h-4 w-4" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          <Dialog
            open={!!orderRemovalTarget}
            onOpenChange={(open) => {
              if (!open) setOrderRemovalTarget(null);
            }}
          >
            <DialogContent className="w-[calc(100vw-1rem)] max-w-md rounded-2xl border-primary/20 p-0 overflow-hidden">
              <div className="h-1.5 bg-primary" />
              <div className="p-6">
                <DialogHeader>
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white border border-primary/15 shadow-sm p-2">
                    <img
                      src={agrilinkLogo}
                      alt="AgriLink"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <DialogTitle className="text-center text-lg">
                    Mover pedido para a lixeira?
                  </DialogTitle>
                </DialogHeader>
                {orderRemovalTarget && (
                  <div className="mt-4 rounded-xl border border-primary/15 bg-primary/[0.04] p-4 text-center">
                    <p className="font-semibold text-gray-900">
                      {products.find((p) => p.id === orderRemovalTarget.product_id)?.product_type ||
                        'Pedido'}
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      {users.find((u) => u.id === orderRemovalTarget.user_id)?.full_name ||
                        'Cliente'}{' '}
                      · {orderRemovalTarget.quantity} kg
                    </p>
                    <p className="mt-3 text-xs leading-5 text-gray-500">
                      O pedido ficará no histórico de lixo durante 15 dias antes da limpeza
                      automática.
                    </p>
                  </div>
                )}
                <DialogFooter className="mt-5 gap-2 sm:justify-end">
                  <Button variant="ghost" onClick={() => setOrderRemovalTarget(null)}>
                    Cancelar
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => void confirmRemovePreOrder()}
                    disabled={!!orderRemovalTarget && updatingOrders.has(orderRemovalTarget.id)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Mover para lixeira
                  </Button>
                </DialogFooter>
              </div>
            </DialogContent>
          </Dialog>

          <Dialog
            open={!!selectedOrder}
            onOpenChange={(open) => {
              if (!open) setSelectedOrder(null);
            }}
          >
            <DialogContent className="w-[calc(100vw-1rem)] max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl">
              <DialogHeader>
                <DialogTitle>Detalhes da pré-compra</DialogTitle>
              </DialogHeader>
              {selectedOrder &&
                (() => {
                  const buyer = users.find((u) => u.id === selectedOrder.user_id);
                  const product = products.find((p) => p.id === selectedOrder.product_id);
                  const total =
                    selectedOrder.unit_price != null
                      ? Number(selectedOrder.unit_price) * Number(selectedOrder.quantity)
                      : null;
                  return (
                    <div className="space-y-4 text-sm">
                      <div className="rounded-xl border p-4 bg-gray-50">
                        <p className="text-xs text-gray-500 mb-1">CLIENTE</p>
                        <div className="flex items-center gap-3">
                          <Avatar className="h-11 w-11">
                            <AvatarFallback>
                              {(buyer?.full_name || 'C').slice(0, 1).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="font-semibold truncate">
                              {buyer?.full_name || 'Cliente não encontrado'}
                            </p>
                            <p className="text-xs text-gray-500 break-all">
                              {buyer?.phone || 'Telefone não disponível'} ·{' '}
                              {buyer?.email || 'Email não disponível'}
                            </p>
                          </div>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="sm:col-span-2 rounded-xl bg-gray-50 p-3">
                          <span className="text-xs text-gray-500">ID DO PEDIDO</span>
                          <p className="font-medium break-all">{selectedOrder.id}</p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Produto</span>
                          <p className="font-medium">
                            {product?.product_type || 'Produto não encontrado'}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Quantidade</span>
                          <p className="font-medium">{selectedOrder.quantity} kg</p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Preço unitário</span>
                          <p className="font-medium">
                            {selectedOrder.unit_price != null
                              ? Number(selectedOrder.unit_price).toLocaleString('pt-AO') + ' Kz'
                              : '—'}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Valor total estimado</span>
                          <p className="font-medium">
                            {total != null ? total.toLocaleString('pt-AO') + ' Kz' : '—'}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Estado</span>
                          <p className="font-medium">
                            {getAdminPreOrderStatusLabel(selectedOrder.status)}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Pagamento</span>
                          <p className="font-medium">{selectedOrder.payment_status || '—'}</p>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-xs text-gray-500">Local de entrega</span>
                          <p className="font-medium break-words">{selectedOrder.location || '—'}</p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Coordenadas de entrega</span>
                          <p className="font-medium">
                            {selectedOrder.destination_lat != null &&
                            selectedOrder.destination_lng != null
                              ? selectedOrder.destination_lat + ', ' + selectedOrder.destination_lng
                              : '—'}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Stock reservado</span>
                          <p className="font-medium">
                            {selectedOrder.stock_reserved ||
                            ['accepted', 'completed'].includes(selectedOrder.status)
                              ? 'Sim - Reserva Feita'
                              : 'Não'}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Criado em</span>
                          <p className="font-medium">
                            {selectedOrder.created_at
                              ? new Date(selectedOrder.created_at).toLocaleString('pt-AO')
                              : '—'}
                          </p>
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">Atualizado em</span>
                          <p className="font-medium">
                            {selectedOrder.updated_at
                              ? new Date(selectedOrder.updated_at).toLocaleString('pt-AO')
                              : '—'}
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-xs text-gray-500">ID do cliente</span>
                          <p className="font-medium break-all">{selectedOrder.user_id}</p>
                        </div>
                      </div>
                      {(hasPermission('manage_orders') || isSupportAgent) &&
                        ['pending', 'aguardando', 'expired'].includes(selectedOrder.status) && (
                          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                            <div>
                              <p className="font-semibold text-emerald-950">
                                Aceitar pré-compra e definir frete
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {selectedOrder.status === 'expired'
                                  ? 'Esta pré-compra expirou. Ao confirmar, o sistema voltará a validar o stock disponível antes de aceitar.'
                                  : 'Introduza o preço do transporte. O valor será registado na carga e apresentado no comprovativo actualizado.'}
                              </p>
                            </div>
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <div className="flex-1 space-y-1">
                                <label className="text-sm font-medium">Preço do frete (Kz)</label>
                                <Input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  placeholder="Ex.: 25000"
                                  value={adminFreightPrice}
                                  onChange={(event) => setAdminFreightPrice(event.target.value)}
                                />
                              </div>
                              <Button
                                className="self-end"
                                onClick={() => void acceptPreOrderWithFreight(selectedOrder)}
                                disabled={updatingOrders.has(selectedOrder.id)}
                              >
                                <Truck className="mr-2 h-4 w-4" /> Aceitar e definir frete
                              </Button>
                            </div>
                          </div>
                        )}
                      <div className="flex flex-col-reverse gap-2 border-t border-[#E5EDE6] pt-4 sm:flex-row sm:justify-end">
                        <Button
                          variant="outline"
                          onClick={async () => {
                            if (!selectedOrder) return;
                            try {
                              await downloadMarketplaceTransactionReceipt(selectedOrder.id);
                              toast.success('Comprovante PDF descarregado.');
                            } catch (error) {
                              toast.error(
                                error instanceof Error
                                  ? error.message
                                  : 'Não foi possível descarregar o comprovante PDF.'
                              );
                            }
                          }}
                        >
                          <FileText className="mr-2 h-4 w-4" /> Comprovante PDF
                        </Button>
                        <Button variant="ghost" onClick={() => setSelectedOrder(null)}>
                          Fechar
                        </Button>
                        {(hasPermission('manage_orders') || isSupportAgent) &&
                          !['accepted', 'completed', 'concluida'].includes(
                            selectedOrder.status
                          ) && (
                            <Button
                              variant="destructive"
                              onClick={() => requestRemovePreOrder(selectedOrder)}
                              disabled={updatingOrders.has(selectedOrder.id)}
                            >
                              <Trash2 className="mr-2 h-4 w-4" /> Mover para lixeira
                            </Button>
                          )}
                      </div>
                    </div>
                  );
                })()}
            </DialogContent>
          </Dialog>

          <Dialog
            open={!!editingProduct}
            onOpenChange={(open) => {
              if (!open && !savingProductEdit) setEditingProduct(null);
            }}
          >
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Editar publicação agrícola</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                As alterações ficam registadas no histórico administrativo. A quantidade não pode
                ficar abaixo do stock reservado.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-sm font-medium">Produto</label>
                  <Input
                    value={productEditForm.product_type}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, product_type: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Unidade de venda</label>
                  <select
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={productEditForm.sale_unit}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, sale_unit: e.target.value }))
                    }
                  >
                    <option value="kg">Quilograma (kg)</option>
                    <option value="tonelada">Tonelada</option>
                    <option value="unidade">Unidade</option>
                    <option value="caixa">Caixa</option>
                    <option value="saco">Saco</option>
                    <option value="litro">Litro</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Quantidade disponível</label>
                  <Input
                    type="number"
                    min="1"
                    step="1"
                    value={productEditForm.quantity}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, quantity: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Preço por {productEditForm.sale_unit} (Kz)
                  </label>
                  <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-muted-foreground">Antes</span>
                      <span className="font-medium tabular-nums">
                        {Number(editingProduct?.price ?? 0).toLocaleString('pt-AO', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Kz/{editingProduct?.sale_unit || 'kg'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-muted-foreground">Agora</span>
                      <span className="font-semibold tabular-nums">
                        {Number(productEditForm.price || 0).toLocaleString('pt-AO', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        Kz/{productEditForm.sale_unit}
                      </span>
                    </div>
                    {Number(productEditForm.price) !== Number(editingProduct?.price ?? 0) &&
                      Number(productEditForm.price) > 0 && (
                        <div
                          className={`rounded-md px-2.5 py-2 text-xs font-semibold ${Number(productEditForm.price) > Number(editingProduct?.price ?? 0) ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}
                        >
                          {Number(productEditForm.price) > Number(editingProduct?.price ?? 0)
                            ? 'Preço subiu'
                            : 'Preço baixou'}{' '}
                          em{' '}
                          {Math.abs(
                            ((Number(productEditForm.price) - Number(editingProduct?.price ?? 0)) /
                              Math.max(Number(editingProduct?.price ?? 0), 0.01)) *
                              100
                          ).toLocaleString('pt-AO', { maximumFractionDigits: 1 })}
                          %.
                        </div>
                      )}
                  </div>
                  <Input
                    type="number"
                    min="0.01"
                    step="any"
                    value={productEditForm.price}
                    onChange={(e) => setProductEditForm((p) => ({ ...p, price: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">
                    Se o preço mudar, os clientes que já fizeram pré-compra deste produto receberão
                    um email com o preço anterior e o actual.
                  </p>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Quantidade mínima por encomenda</label>
                  <Input
                    type="number"
                    min="1"
                    step="1"
                    value={productEditForm.min_order_quantity}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, min_order_quantity: e.target.value }))
                    }
                  />
                </div>
                {(productEditForm.sale_unit === 'caixa' ||
                  productEditForm.sale_unit === 'saco') && (
                  <div className="space-y-1">
                    <label className="text-sm font-medium">Peso por embalagem (kg)</label>
                    <Input
                      type="number"
                      min="0.001"
                      step="any"
                      value={productEditForm.package_weight_kg}
                      onChange={(e) =>
                        setProductEditForm((p) => ({ ...p, package_weight_kg: e.target.value }))
                      }
                      placeholder="Opcional"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <label className="text-sm font-medium">Variedade</label>
                  <Input
                    value={productEditForm.product_variety}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, product_variety: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Estado do produto</label>
                  <select
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={productEditForm.product_condition}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, product_condition: e.target.value }))
                    }
                  >
                    <option value="">Não especificado</option>
                    <option value="fresco">Fresco</option>
                    <option value="seco">Seco</option>
                    <option value="maduro">Maduro</option>
                    <option value="verde">Verde</option>
                    <option value="transformado">Transformado</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Acondicionamento</label>
                  <Input
                    value={productEditForm.packaging_type}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, packaging_type: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Data de colheita</label>
                  <Input
                    type="date"
                    value={productEditForm.harvest_date}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, harvest_date: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Província</label>
                  <select
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={productEditForm.province_id}
                    onChange={(e) =>
                      setProductEditForm((p) => ({
                        ...p,
                        province_id: e.target.value,
                        municipality_id: '',
                      }))
                    }
                  >
                    <option value="">Selecionar província</option>
                    {angolaProvinces.map((province) => (
                      <option key={province.id} value={province.id}>
                        {province.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Município</label>
                  <select
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={productEditForm.municipality_id}
                    disabled={!productEditForm.province_id}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, municipality_id: e.target.value }))
                    }
                  >
                    <option value="">Selecionar município</option>
                    {(
                      angolaProvinces.find(
                        (province) => province.id === productEditForm.province_id
                      )?.municipalities || []
                    ).map((municipality) => (
                      <option key={municipality.id} value={municipality.id}>
                        {municipality.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Disponibilidade logística</label>
                  <select
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={productEditForm.logistics_access}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, logistics_access: e.target.value }))
                    }
                  >
                    <option value="sim">Sim</option>
                    <option value="nao">Não</option>
                    <option value="parcial">Parcial</option>
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-sm font-medium">Descrição</label>
                  <Textarea
                    value={productEditForm.description}
                    onChange={(e) =>
                      setProductEditForm((p) => ({ ...p, description: e.target.value }))
                    }
                  />
                </div>
              </div>
              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setEditingProduct(null)}
                  disabled={savingProductEdit}
                >
                  Cancelar
                </Button>
                <Button
                  disabled={savingProductEdit}
                  onClick={async () => {
                    if (!editingProduct) return;
                    const quantity = Number(productEditForm.quantity),
                      price = Number(productEditForm.price),
                      minimum = Number(productEditForm.min_order_quantity);
                    if (
                      !productEditForm.product_type.trim() ||
                      !Number.isInteger(quantity) ||
                      quantity <= 0 ||
                      !Number.isFinite(price) ||
                      price <= 0 ||
                      !Number.isInteger(minimum) ||
                      minimum <= 0 ||
                      minimum > quantity ||
                      !productEditForm.harvest_date ||
                      !productEditForm.province_id.trim() ||
                      !productEditForm.municipality_id.trim()
                    )
                      return toast.error(
                        'Revise produto, quantidade, preço, mínimo, colheita e localização.'
                      );
                    setSavingProductEdit(true);
                    try {
                      const { error } = await supabase.rpc('admin_update_product', {
                        p_product_id: editingProduct.id,
                        p_product_type: productEditForm.product_type.trim(),
                        p_quantity: quantity,
                        p_price: price,
                        p_sale_unit: productEditForm.sale_unit,
                        p_min_order_quantity: minimum,
                        p_package_weight_kg: productEditForm.package_weight_kg
                          ? Number(productEditForm.package_weight_kg)
                          : null,
                        p_product_variety: productEditForm.product_variety,
                        p_product_condition: productEditForm.product_condition,
                        p_packaging_type: productEditForm.packaging_type,
                        p_description: productEditForm.description,
                        p_harvest_date: productEditForm.harvest_date,
                        p_province_id: productEditForm.province_id.trim(),
                        p_municipality_id: productEditForm.municipality_id.trim(),
                        p_logistics_access: productEditForm.logistics_access,
                      });
                      if (error) throw error;
                      setProducts((prev) =>
                        prev.map((p) =>
                          p.id === editingProduct.id
                            ? {
                                ...p,
                                ...productEditForm,
                                quantity,
                                price,
                                min_order_quantity: minimum,
                                package_weight_kg: productEditForm.package_weight_kg
                                  ? Number(productEditForm.package_weight_kg)
                                  : null,
                              }
                            : p
                        )
                      );
                      toast.success('Publicação atualizada e alteração registada.');
                      setEditingProduct(null);
                    } catch (error: any) {
                      toast.error(error?.message || 'Não foi possível atualizar a publicação.');
                    } finally {
                      setSavingProductEdit(false);
                    }
                  }}
                >
                  {savingProductEdit ? 'A guardar…' : 'Guardar alterações'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* PRODUTOS */}
          {activeTab === 'products' && (
            <Card className="border-0 shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Package className="h-5 w-5 text-primary" /> Produtos ({filteredProducts.length})
                </CardTitle>
                <div className="flex items-center gap-2">
                  {hasPermission('manage_products') && selectedProducts.size > 0 && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="gap-1"
                      onClick={() => handleBulkDelete('products', selectedProducts)}
                    >
                      <Trash2 className="h-4 w-4" /> Apagar ({selectedProducts.size})
                    </Button>
                  )}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <Input
                      placeholder="Buscar..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-9 w-48 h-9"
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gray-50/80">
                      <TableHead className="w-10">
                        <Checkbox
                          checked={
                            filteredProducts.length > 0 &&
                            selectedProducts.size === filteredProducts.length
                          }
                          onCheckedChange={() => toggleSelectAllProducts(filteredProducts)}
                        />
                      </TableHead>
                      <TableHead>Produto</TableHead>
                      <TableHead>Qtd</TableHead>
                      <TableHead>Preço</TableHead>
                      <TableHead>Usuário</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Data</TableHead>
                      <TableHead>Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredProducts.map((product) => {
                      const user = users.find((u) => u.id === product.user_id);
                      return (
                        <TableRow
                          key={product.id}
                          className={`hover:bg-gray-50/50 ${selectedProducts.has(product.id) ? 'bg-primary/5' : ''}`}
                        >
                          <TableCell>
                            <Checkbox
                              checked={selectedProducts.has(product.id)}
                              onCheckedChange={() => toggleSelectProduct(product.id)}
                            />
                          </TableCell>
                          <TableCell className="font-medium">{product.product_type}</TableCell>
                          <TableCell>
                            {product.quantity} {product.sale_unit || 'kg'}
                          </TableCell>
                          <TableCell>
                            {product.price?.toLocaleString('pt-AO')} Kz/{product.sale_unit || 'kg'}
                          </TableCell>
                          <TableCell>{user?.full_name || '-'}</TableCell>
                          <TableCell>
                            <span
                              className={`text-xs px-2 py-1 rounded-full font-semibold ${
                                (product as any).status === 'active'
                                  ? 'bg-green-100 text-green-700'
                                  : (product as any).status === 'pending_approval'
                                    ? 'bg-amber-100 text-amber-700'
                                    : (product as any).status === 'rejected'
                                      ? 'bg-red-100 text-red-700'
                                      : 'bg-gray-100 text-gray-700'
                              }`}
                            >
                              {(product as any).status === 'pending_approval'
                                ? 'Pendente'
                                : (product as any).status === 'active'
                                  ? 'Disponível'
                                  : (product as any).status === 'sold'
                                    ? 'Vendido'
                                    : (product as any).status === 'unavailable'
                                      ? 'Indisponível'
                                      : (product as any).status === 'inactive'
                                        ? 'Inactivo'
                                        : (product as any).status === 'rejected'
                                          ? 'Rejeitado'
                                          : (product as any).status}
                            </span>
                          </TableCell>
                          <TableCell className="text-sm text-gray-500">
                            {product.created_at
                              ? new Date(product.created_at).toLocaleDateString('pt-BR')
                              : '—'}
                          </TableCell>
                          <TableCell>
                            {(hasPermission('manage_products') ||
                              hasPermission('manage_support') ||
                              isSuperRoot) && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0"
                                    aria-label={`Acções do produto ${product.product_type || product.id}`}
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  {hasPermission('manage_products') &&
                                    (product as any).status === 'pending_approval' && (
                                      <>
                                        <DropdownMenuItem
                                          onClick={async () => {
                                            if (!hasPermission('manage_products'))
                                              return toast.error(
                                                'Não tem permissão para aprovar produtos.'
                                              );
                                            const { error } = await supabase.rpc(
                                              'admin_approve_product',
                                              { p_product_id: product.id }
                                            );
                                            if (error) return toast.error(error.message);
                                            setProducts((prev) =>
                                              prev.map((p: any) =>
                                                p.id === product.id ? { ...p, status: 'active' } : p
                                              )
                                            );
                                            toast.success('Produto aprovado e visível no feed');
                                          }}
                                          className="text-green-700"
                                        >
                                          <CheckCircle className="h-4 w-4 mr-2" /> Aprovar
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={async () => {
                                            if (!hasPermission('manage_products'))
                                              return toast.error(
                                                'Não tem permissão para rejeitar produtos.'
                                              );
                                            const { error } = await supabase.rpc(
                                              'admin_reject_product',
                                              { p_product_id: product.id }
                                            );
                                            if (error) return toast.error(error.message);
                                            setProducts((prev) =>
                                              prev.map((p: any) =>
                                                p.id === product.id
                                                  ? { ...p, status: 'rejected' }
                                                  : p
                                              )
                                            );
                                            toast.success('Produto rejeitado');
                                          }}
                                          className="text-amber-700"
                                        >
                                          <XCircle className="h-4 w-4 mr-2" /> Rejeitar
                                        </DropdownMenuItem>
                                      </>
                                    )}
                                  {hasPermission('manage_products') && (
                                    <>
                                      {(
                                        [
                                          {
                                            status: 'sold',
                                            label: 'Marcar como vendido',
                                            icon: CheckCircle,
                                            className: 'text-blue-700',
                                          },
                                          {
                                            status: 'unavailable',
                                            label: 'Marcar como indisponível',
                                            icon: XCircle,
                                            className: 'text-amber-700',
                                          },
                                          {
                                            status: 'active',
                                            label: 'Voltar a disponibilizar',
                                            icon: Package,
                                            className: 'text-green-700',
                                          },
                                        ] as const
                                      )
                                        .filter(
                                          (option) => (product as any).status !== option.status
                                        )
                                        .map((option) => (
                                          <DropdownMenuItem
                                            key={option.status}
                                            className={option.className}
                                            onClick={async () => {
                                              if (!hasPermission('manage_products'))
                                                return toast.error(
                                                  'Não tem permissão para alterar o estado dos produtos.'
                                                );
                                              const { data, error } = await supabase.rpc(
                                                'admin_set_product_status',
                                                {
                                                  p_product_id: product.id,
                                                  p_status: option.status,
                                                }
                                              );
                                              if (error)
                                                return toast.error(
                                                  error.message ||
                                                    'Não foi possível alterar o estado do produto.'
                                                );
                                              if (data !== true)
                                                return toast.error(
                                                  'O estado do produto não foi alterado. Actualize a página e tente novamente.'
                                                );
                                              setProducts((prev) =>
                                                prev.map((p: any) =>
                                                  p.id === product.id
                                                    ? { ...p, status: option.status }
                                                    : p
                                                )
                                              );
                                              toast.success(
                                                option.status === 'sold'
                                                  ? 'Produto marcado como vendido.'
                                                  : option.status === 'unavailable'
                                                    ? 'Produto marcado como indisponível.'
                                                    : 'Produto voltou a estar disponível.'
                                              );
                                            }}
                                          >
                                            <option.icon className="mr-2 h-4 w-4" /> {option.label}
                                          </DropdownMenuItem>
                                        ))}
                                    </>
                                  )}
                                  {hasPermission('manage_products') && (
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setProductEditForm({
                                          product_type: product.product_type || '',
                                          quantity: String(product.quantity ?? ''),
                                          price: String(product.price ?? ''),
                                          sale_unit: product.sale_unit || 'kg',
                                          min_order_quantity: String(
                                            product.min_order_quantity ?? 1
                                          ),
                                          package_weight_kg:
                                            product.package_weight_kg == null
                                              ? ''
                                              : String(product.package_weight_kg),
                                          product_variety: product.product_variety || '',
                                          product_condition: product.product_condition || '',
                                          packaging_type: product.packaging_type || '',
                                          description: product.description || '',
                                          harvest_date: product.harvest_date || '',
                                          province_id: product.province_id || '',
                                          municipality_id: product.municipality_id || '',
                                          logistics_access: product.logistics_access || 'sim',
                                        });
                                        setEditingProduct(product);
                                      }}
                                    >
                                      <Package className="h-4 w-4 mr-2" /> Editar publicação
                                    </DropdownMenuItem>
                                  )}
                                  {(hasPermission('manage_support') || isSuperRoot) && (
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setTargetUser(product.user_id);
                                        setNotificationModalOpen(true);
                                      }}
                                    >
                                      <Bell className="h-4 w-4 mr-2" /> Notificar
                                    </DropdownMenuItem>
                                  )}
                                  {hasPermission('manage_products') && (
                                    <DropdownMenuItem
                                      onClick={() => handleDelete('products', product.id)}
                                      className="text-red-600"
                                    >
                                      <Trash2 className="h-4 w-4 mr-2" /> Apagar
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* USUÁRIOS */}
          {activeTab === 'users' && (
            <Card className="border-0 shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Users className="h-5 w-5 text-primary" /> Usuários ({filteredUsers.length})
                </CardTitle>
                <div className="flex items-center gap-2">
                  {hasPermission('manage_users') && selectedUsers.size > 0 && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="gap-1"
                      onClick={() => handleBulkDelete('users', selectedUsers)}
                    >
                      <Trash2 className="h-4 w-4" /> Apagar ({selectedUsers.size})
                    </Button>
                  )}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                    <Input
                      placeholder="Buscar..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="pl-9 w-48 h-9"
                    />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <p className="mb-3 text-xs text-muted-foreground">
                  O perfil de beneficiário P2P é separado do tipo de utilizador. A acção P2P inicia
                  apenas uma candidatura; não activa pagamentos nem substitui o consentimento e a
                  verificação financeira.
                </p>
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gray-50/80">
                      <TableHead className="w-10">
                        <Checkbox
                          checked={
                            filteredUsers.length > 0 && selectedUsers.size === filteredUsers.length
                          }
                          disabled={!hasPermission('manage_users')}
                          onCheckedChange={() => toggleSelectAllUsers(filteredUsers)}
                        />
                      </TableHead>
                      <TableHead>Nome</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Telefone</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Data</TableHead>
                      <TableHead>Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredUsers.map((user) => (
                      <TableRow
                        key={user.id}
                        className={`hover:bg-gray-50/50 ${selectedUsers.has(user.id) ? 'bg-primary/5' : ''}`}
                      >
                        <TableCell>
                          <Checkbox
                            checked={selectedUsers.has(user.id)}
                            disabled={!hasPermission('manage_users')}
                            onCheckedChange={() => toggleSelectUser(user.id)}
                          />
                        </TableCell>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            {user.full_name}
                            {user.verified && <BadgeCheck className="h-4 w-4 text-primary" />}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-gray-500">{user.email || '-'}</TableCell>
                        <TableCell className="text-sm">{user.phone || '-'}</TableCell>
                        <TableCell>
                          <select
                            value={user.user_type || ''}
                            disabled={
                              !hasPermission('manage_users') ||
                              changingUserType.has(user.id) ||
                              !!user.is_root_admin
                            }
                            onChange={(e) =>
                              void changeUserType(user.id, e.target.value as User['user_type'])
                            }
                            className="h-8 min-w-[125px] rounded-lg border border-gray-200 bg-white px-2 text-xs font-semibold capitalize outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                            aria-label={`Tipo de utilizador de ${user.full_name}`}
                          >
                            <option value="" disabled>
                              Definir tipo
                            </option>
                            <option value="agricultor">Fornecedor</option>
                            <option value="comprador">Comprador</option>
                            <option value="agente">Agente</option>
                            <option value="motorista">Motorista</option>
                          </select>
                        </TableCell>
                        <TableCell>
                          {user.verified ? (
                            <Badge className="bg-primary/10 text-primary flex items-center gap-1 w-fit">
                              <BadgeCheck className="h-3 w-3" /> Verificado
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-gray-500">
                              Não verificado
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-gray-500">
                          {user.created_at
                            ? new Date(user.created_at).toLocaleDateString('pt-BR')
                            : '-'}
                        </TableCell>
                        <TableCell>
                          {(hasPermission('manage_users') ||
                            hasPermission('manage_support') ||
                            isSuperRoot) && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 w-8 p-0"
                                  aria-label={`Acções do utilizador ${user.full_name}`}
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {hasPermission('manage_users') &&
                                  (user.verified ? (
                                    <DropdownMenuItem
                                      onClick={() => toggleUserVerification(user.id, true)}
                                      className="text-amber-600"
                                    >
                                      <ShieldX className="h-4 w-4 mr-2" /> Remover Verificação
                                    </DropdownMenuItem>
                                  ) : (
                                    <DropdownMenuItem
                                      onClick={() => toggleUserVerification(user.id, false)}
                                      className="text-primary"
                                    >
                                      <ShieldCheck className="h-4 w-4 mr-2" /> Verificar Utilizador
                                    </DropdownMenuItem>
                                  ))}
                                {(hasPermission('manage_support') || isSuperRoot) && (
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setTargetUser(user.id);
                                      setNotificationModalOpen(true);
                                    }}
                                  >
                                    <Bell className="h-4 w-4 mr-2" /> Notificar
                                  </DropdownMenuItem>
                                )}
                                {hasPermission('manage_users') && (
                                  <DropdownMenuItem onClick={() => setP2PNominationTarget(user)}>
                                    <WalletCards className="h-4 w-4 mr-2" /> Iniciar candidatura de
                                    beneficiário P2P
                                  </DropdownMenuItem>
                                )}
                                {hasPermission('manage_users') && (
                                  <DropdownMenuItem
                                    onClick={() => handleDelete('users', user.id)}
                                    className="text-red-600"
                                  >
                                    <Trash2 className="h-4 w-4 mr-2" /> Apagar
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* TRANSAÇÕES */}
          {activeTab === 'transactions' && (
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <DollarSign className="h-5 w-5 text-primary" /> Transações ({transactions.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gray-50/80">
                      <TableHead>ID</TableHead>
                      <TableHead>Tipo</TableHead>
                      <TableHead>Valor</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Data</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactions.map((t) => (
                      <TableRow key={t.id} className="hover:bg-gray-50/50">
                        <TableCell className="font-mono text-xs">
                          {t.id.substring(0, 8)}...
                        </TableCell>
                        <TableCell className="capitalize text-sm">
                          {t.type.replace(/_/g, ' ')}
                        </TableCell>
                        <TableCell className="font-semibold">{t.amount.toFixed(2)} Kz</TableCell>
                        <TableCell>
                          <Badge className={getStatusColor(t.status)}>{t.status}</Badge>
                        </TableCell>
                        <TableCell className="text-sm text-gray-500">
                          {new Date(t.created_at).toLocaleDateString('pt-BR')}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* NOTIFICAÇÕES */}
          {activeTab === 'notifications' && (
            <Card className="border-0 shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Bell className="h-5 w-5 text-primary" /> Notificações
                </CardTitle>
                <div className="flex gap-2">
                  <div className="flex rounded-lg border overflow-hidden">
                    <button
                      onClick={() => setFilterStatus('all')}
                      className={`px-3 py-1.5 text-xs ${filterStatus === 'all' ? 'bg-primary text-white' : 'bg-white text-gray-600'}`}
                    >
                      Todas
                    </button>
                    <button
                      onClick={() => setFilterStatus('unread')}
                      className={`px-3 py-1.5 text-xs ${filterStatus === 'unread' ? 'bg-primary text-white' : 'bg-white text-gray-600'}`}
                    >
                      Não Lidas
                    </button>
                    <button
                      onClick={() => setFilterStatus('read')}
                      className={`px-3 py-1.5 text-xs ${filterStatus === 'read' ? 'bg-primary text-white' : 'bg-white text-gray-600'}`}
                    >
                      Lidas
                    </button>
                  </div>
                  {(hasPermission('manage_support') || isSuperRoot) && (
                    <Button size="sm" onClick={() => setNotificationModalOpen(true)}>
                      <Send className="h-4 w-4 mr-1" /> Enviar
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {filteredNotifications.length === 0 ? (
                  <p className="text-center text-gray-500 py-8">Nenhuma notificação</p>
                ) : (
                  filteredNotifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-4 rounded-xl border transition-all cursor-pointer ${n.read ? 'bg-gray-50 border-gray-100' : 'bg-blue-50 border-blue-200'}`}
                      onClick={() => markNotificationAsRead(n.id)}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <h4 className="font-medium text-sm truncate">{n.title}</h4>
                            {!n.read && (
                              <span className="bg-blue-500 text-white text-xs px-2 py-0.5 rounded-full">
                                Novo
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-gray-600 mt-1 line-clamp-2">{n.message}</p>
                          <p className="text-xs text-gray-400 mt-1">
                            {new Date(n.created_at).toLocaleString('pt-BR')}
                          </p>
                        </div>
                        {n.read ? (
                          <CheckCircle className="h-5 w-5 text-green-500 flex-shrink-0" />
                        ) : (
                          <Clock className="h-5 w-5 text-gray-400 flex-shrink-0" />
                        )}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          )}

          {/* FICHAS */}
          {activeTab === 'fichas' && (
            <Card className="border-0 shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <FileText className="h-5 w-5 text-primary" /> Pedidos de Fichas (
                  {groupedFilteredFichas.length} grupos · {filteredFichas.length} produtos)
                </CardTitle>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <Input
                    placeholder="Buscar..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-9 w-48 h-9"
                  />
                </div>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-gray-50/80">
                      <TableHead>Nome</TableHead>
                      <TableHead>Produto</TableHead>
                      <TableHead>Negócio</TableHead>
                      <TableHead>Qualidade</TableHead>
                      <TableHead>Telefone</TableHead>
                      <TableHead>Data</TableHead>
                      <TableHead>Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {groupedFilteredFichas.map((group) => (
                      <React.Fragment key={group.key}>
                        <TableRow className="bg-[#F4FAF5] hover:bg-[#F4FAF5]">
                          <TableCell colSpan={7} className="border-t border-[#DCE8DE] py-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="font-extrabold text-[#1C2B1E]">{group.nome}</div>
                                <div className="mt-0.5 text-xs text-[#6B7C6E]">
                                  Solicitante:{' '}
                                  {users.find((u) => u.id === group.userId)?.full_name ||
                                    'Utilizador'}{' '}
                                  · {group.items.length} produto(s) ·{' '}
                                  {group.createdAt
                                    ? new Date(group.createdAt).toLocaleDateString('pt-AO')
                                    : 'Data não indicada'}
                                </div>
                              </div>
                              <Badge variant="outline" className="bg-white">
                                {group.items.length} ficha(s) neste pedido
                              </Badge>
                            </div>
                          </TableCell>
                        </TableRow>
                        {group.items.map((f) => (
                          <TableRow
                            key={f.id}
                            className="hover:bg-gray-50/50 cursor-pointer"
                            onClick={() => setSelectedFicha(f)}
                          >
                            <TableCell className="pl-6 font-medium text-muted-foreground">
                              ↳ {f.nome_ficha}
                            </TableCell>
                            <TableCell className="font-semibold">{f.produto}</TableCell>
                            <TableCell>
                              <Badge
                                className={
                                  f.tipo_negocio === 'compra'
                                    ? 'bg-green-100 text-green-700'
                                    : 'bg-blue-100 text-blue-700'
                                }
                              >
                                {f.tipo_negocio}
                              </Badge>
                            </TableCell>
                            <TableCell>{f.qualidade || '-'}</TableCell>
                            <TableCell>{f.telefone || '-'}</TableCell>
                            <TableCell className="text-sm text-gray-500">
                              {f.created_at
                                ? new Date(f.created_at).toLocaleDateString('pt-AO')
                                : '—'}
                            </TableCell>
                            <TableCell>
                              <div className="flex gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedFicha(f);
                                  }}
                                  aria-label="Ver ficha"
                                >
                                  <Eye className="h-4 w-4" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 w-8 p-0 text-primary"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void downloadFichaRecebimentoPdf({
                                      ...f,
                                      user_name: users.find((u) => u.id === f.user_id)?.full_name,
                                      user_phone: users.find((u) => u.id === f.user_id)?.phone,
                                      user_email: users.find((u) => u.id === f.user_id)?.email,
                                    });
                                  }}
                                  aria-label="Baixar ficha em PDF"
                                >
                                  <Download className="h-4 w-4" />
                                </Button>
                                {(hasPermission('manage_orders') ||
                                  hasPermission('manage_support')) && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 w-8 p-0 text-red-600"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDelete('fichas_recebimento', f.id);
                                    }}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </React.Fragment>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {/* AGRILINK SOURCING */}
          {activeTab === 'sourcing' && (
            <Card className="border-0 shadow-sm">
              <CardHeader>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-primary" /> AgriLink Sourcing - Pedidos
                  Especiais ({sourcingRequests.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {sourcingRequests.length === 0 ? (
                  <p className="text-center text-gray-500 py-8">Nenhum pedido de sourcing</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-gray-50/80">
                        <TableHead>Cliente</TableHead>
                        <TableHead>Produto</TableHead>
                        <TableHead>Quantidade</TableHead>
                        <TableHead>Local de entrega</TableHead>
                        <TableHead>Qualidade pretendida</TableHead>
                        <TableHead>Prazo de entrega</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Pedido em</TableHead>
                        <TableHead>Ações</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sourcingRequests.map((req) => {
                        const user = users.find((u) => u.id === req.user_id);
                        return (
                          <TableRow key={req.id} className="hover:bg-gray-50/50">
                            <TableCell className="font-medium">{user?.full_name || '-'}</TableCell>
                            <TableCell>
                              <div className="font-medium">{req.product_name}</div>
                              {req.description && (
                                <div
                                  className="mt-1 max-w-xs truncate text-xs text-muted-foreground"
                                  title={req.description}
                                >
                                  {req.description}
                                </div>
                              )}
                            </TableCell>
                            <TableCell>
                              {Number(req.quantity).toLocaleString('pt-AO')}{' '}
                              {SOURCING_UNITS.find((unit) => unit.value === req.unit)?.label ||
                                req.unit ||
                                'kg'}
                            </TableCell>
                            <TableCell>
                              {(() => {
                                const province = angolaProvinces.find(
                                  (item) => item.id === req.delivery_province_id
                                );
                                const municipality = province?.municipalities.find(
                                  (item) => item.id === req.delivery_municipality_id
                                );
                                return (
                                  <div className="min-w-36 text-sm">
                                    <div>
                                      {[province?.name, municipality?.name]
                                        .filter(Boolean)
                                        .join(' · ') || 'Local não indicado'}
                                    </div>
                                    {req.delivery_location && (
                                      <div className="text-xs text-muted-foreground">
                                        {req.delivery_location}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </TableCell>
                            <TableCell className="max-w-xs text-sm whitespace-normal">
                              {req.quality_specification || 'Sem especificação'}
                            </TableCell>
                            <TableCell className="text-sm">
                              {new Date(req.delivery_date).toLocaleDateString('pt-AO')}
                            </TableCell>
                            <TableCell>
                              <Badge className={getStatusColor(req.status)}>
                                {getSourcingStatusLabel(req.status)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-sm text-gray-500">
                              {new Date(req.created_at).toLocaleDateString('pt-BR')}
                            </TableCell>
                            <TableCell>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0"
                                    disabled={
                                      !hasPermission('manage_sourcing') &&
                                      !hasPermission('manage_support') &&
                                      !isSuperRoot
                                    }
                                    aria-label={`Acções do pedido de sourcing ${req.id}`}
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48">
                                  {hasPermission('manage_sourcing') &&
                                    ![
                                      'approved',
                                      'fulfilled',
                                      'completed',
                                      'rejected',
                                      'cancelled',
                                    ].includes(req.status) && (
                                      <>
                                        {['pending', 'reviewing', 'in_progress'].includes(
                                          req.status
                                        ) && (
                                          <DropdownMenuItem
                                            onClick={() =>
                                              updateSourcingStatus(req.id, 'in_progress')
                                            }
                                          >
                                            <Clock className="h-4 w-4 mr-2 text-amber-500" /> Em
                                            análise
                                          </DropdownMenuItem>
                                        )}
                                        <DropdownMenuItem
                                          onClick={() => updateSourcingStatus(req.id, 'completed')}
                                        >
                                          <Check className="h-4 w-4 mr-2 text-green-500" /> Concluir
                                          manualmente
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={() => updateSourcingStatus(req.id, 'rejected')}
                                        >
                                          <X className="h-4 w-4 mr-2 text-red-500" /> Rejeitar
                                          pedido
                                        </DropdownMenuItem>
                                      </>
                                    )}
                                  {hasPermission('manage_sourcing') && (
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setSourcingNoteTarget(req);
                                        setSourcingNote(req.admin_notes || '');
                                      }}
                                    >
                                      <MessageSquare className="h-4 w-4 mr-2" /> Adicionar Notas
                                    </DropdownMenuItem>
                                  )}
                                  {(hasPermission('manage_support') || isSuperRoot) && (
                                    <DropdownMenuItem
                                      onClick={() => {
                                        setTargetUser(req.user_id);
                                        setNotificationModalOpen(true);
                                      }}
                                    >
                                      <Bell className="h-4 w-4 mr-2" /> Notificar Cliente
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}

                {/* Detalhes expandidos */}
                <div className="mt-6 space-y-4">
                  <h3 className="font-semibold text-sm text-gray-700">Detalhes dos Pedidos</h3>
                  {sourcingRequests
                    .filter((r) => r.description || r.admin_notes)
                    .map((req) => {
                      const user = users.find((u) => u.id === req.user_id);
                      return (
                        <div
                          key={req.id}
                          className="p-4 bg-gray-50 rounded-xl border border-gray-100"
                        >
                          <div className="flex items-start justify-between mb-2">
                            <div>
                              <span className="font-medium">{req.product_name}</span>
                              <span className="text-sm text-gray-500 ml-2">
                                - {user?.full_name}
                              </span>
                            </div>
                            <Badge className={getStatusColor(req.status)}>
                              {getSourcingStatusLabel(req.status)}
                            </Badge>
                          </div>
                          {req.description && (
                            <div className="mb-2">
                              <p className="text-xs text-gray-500 font-medium">
                                Descrição do Cliente:
                              </p>
                              <p className="text-sm text-gray-700">{req.description}</p>
                            </div>
                          )}
                          {req.admin_notes && (
                            <div className="mt-2 p-2 bg-blue-50 rounded-lg">
                              <p className="text-xs text-blue-600 font-medium">Notas do Admin:</p>
                              <p className="text-sm text-blue-800">{req.admin_notes}</p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </CardContent>
            </Card>
          )}

          {activeTab === 'sourcing' && (
            <SourcingOperations
              requests={sourcingRequests}
              canManage={hasPermission('manage_sourcing')}
            />
          )}

          {/* MARKET DATA */}
          {activeTab === 'market' && (
            <div className="space-y-6">
              {/* Estatísticas do Mercado */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <MetricCard
                  title="Total Produtos"
                  value={products.length}
                  icon={<Package className="h-6 w-6" />}
                  color="bg-primary"
                />
                <MetricCard
                  title="Volume Total (kg)"
                  value={products.reduce((acc, p) => acc + p.quantity, 0).toLocaleString()}
                  icon={<TrendingUp className="h-6 w-6" />}
                  color="bg-primary"
                />
                <MetricCard
                  title="Preço Médio (AOA)"
                  value={
                    products.length > 0
                      ? Math.round(
                          products.reduce((acc, p) => acc + p.price, 0) / products.length
                        ).toLocaleString()
                      : 0
                  }
                  icon={<DollarSign className="h-6 w-6" />}
                  color="bg-primary"
                />
                <MetricCard
                  title="Tipos de Produtos"
                  value={new Set(products.map((p) => p.product_type)).size}
                  icon={<Activity className="h-6 w-6" />}
                  color="bg-primary"
                />
              </div>

              {/* Gráficos */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Gráfico de Preços por Produto */}
                <Card className="border-0 shadow-sm">
                  <CardHeader>
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <DollarSign className="h-5 w-5 text-primary" /> Preço Médio por Produto
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart
                        data={(() => {
                          const grouped: Record<string, { total: number; count: number }> = {};
                          products.forEach((p) => {
                            if (!grouped[p.product_type])
                              grouped[p.product_type] = { total: 0, count: 0 };
                            grouped[p.product_type].total += p.price;
                            grouped[p.product_type].count++;
                          });
                          return Object.entries(grouped)
                            .map(([name, data]) => ({
                              name,
                              avgPrice: Math.round(data.total / data.count),
                            }))
                            .sort((a, b) => b.avgPrice - a.avgPrice)
                            .slice(0, 8);
                        })()}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 12 }}
                          angle={-45}
                          textAnchor="end"
                          height={80}
                        />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip
                          formatter={(value: number) => [
                            `${value.toLocaleString()} AOA`,
                            'Preço Médio',
                          ]}
                        />
                        <Bar dataKey="avgPrice" fill="#22c55e" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                {/* Gráfico de Volume por Produto */}
                <Card className="border-0 shadow-sm">
                  <CardHeader>
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <TrendingUp className="h-5 w-5 text-primary" /> Volume por Produto (kg)
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart
                        data={(() => {
                          const grouped: Record<string, number> = {};
                          products.forEach((p) => {
                            grouped[p.product_type] = (grouped[p.product_type] || 0) + p.quantity;
                          });
                          return Object.entries(grouped)
                            .map(([name, volume]) => ({ name, volume }))
                            .sort((a, b) => b.volume - a.volume)
                            .slice(0, 8);
                        })()}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis
                          dataKey="name"
                          tick={{ fontSize: 12 }}
                          angle={-45}
                          textAnchor="end"
                          height={80}
                        />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip
                          formatter={(value: number) => [`${value.toLocaleString()} kg`, 'Volume']}
                        />
                        <Bar dataKey="volume" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                {/* Distribuição por Tipo */}
                <Card className="border-0 shadow-sm">
                  <CardHeader>
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <Package className="h-5 w-5 text-primary" /> Distribuição por Tipo
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={300}>
                      <PieChart>
                        <Pie
                          data={chartDataProducts}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={100}
                          label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                          labelLine={false}
                        >
                          {chartDataProducts.map((_, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                {/* Histórico de Preços */}
                <Card className="border-0 shadow-sm">
                  <CardHeader>
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <Activity className="h-5 w-5 text-primary" /> Tendência de Publicações
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ResponsiveContainer width="100%" height={300}>
                      <LineChart
                        data={(() => {
                          const grouped: Record<string, number> = {};
                          products.forEach((p) => {
                            const date = p.created_at
                              ? new Date(p.created_at).toLocaleDateString('pt-BR', {
                                  month: 'short',
                                  day: 'numeric',
                                })
                              : 'Data indisponível';
                            grouped[date] = (grouped[date] || 0) + 1;
                          });
                          return Object.entries(grouped)
                            .slice(-14)
                            .map(([date, count]) => ({ date, count }));
                        })()}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                        <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Line
                          type="monotone"
                          dataKey="count"
                          stroke="#22c55e"
                          strokeWidth={2}
                          dot={{ fill: '#22c55e' }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>

              {/* Tabela de Preços por Produto */}
              <Card className="border-0 shadow-sm">
                <CardHeader>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <DollarSign className="h-5 w-5 text-primary" /> Tabela de Preços do Mercado
                  </CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-gray-50/80">
                        <TableHead>Produto</TableHead>
                        <TableHead>Qtd Ofertas</TableHead>
                        <TableHead>Preço Min</TableHead>
                        <TableHead>Preço Médio</TableHead>
                        <TableHead>Preço Máx</TableHead>
                        <TableHead>Volume Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(() => {
                        const grouped: Record<string, { prices: number[]; quantities: number[] }> =
                          {};
                        products.forEach((p) => {
                          if (!grouped[p.product_type])
                            grouped[p.product_type] = { prices: [], quantities: [] };
                          grouped[p.product_type].prices.push(p.price);
                          grouped[p.product_type].quantities.push(p.quantity);
                        });
                        return Object.entries(grouped)
                          .map(([name, data]) => ({
                            name,
                            count: data.prices.length,
                            minPrice: Math.min(...data.prices),
                            avgPrice: Math.round(
                              data.prices.reduce((a, b) => a + b, 0) / data.prices.length
                            ),
                            maxPrice: Math.max(...data.prices),
                            totalVolume: data.quantities.reduce((a, b) => a + b, 0),
                          }))
                          .sort((a, b) => b.count - a.count);
                      })().map((item) => (
                        <TableRow key={item.name} className="hover:bg-gray-50/50">
                          <TableCell className="font-medium">{item.name}</TableCell>
                          <TableCell>{item.count}</TableCell>
                          <TableCell className="text-green-600">
                            {item.minPrice.toLocaleString()} AOA
                          </TableCell>
                          <TableCell className="font-semibold">
                            {item.avgPrice.toLocaleString()} AOA
                          </TableCell>
                          <TableCell className="text-red-600">
                            {item.maxPrice.toLocaleString()} AOA
                          </TableCell>
                          <TableCell>{item.totalVolume.toLocaleString()} kg</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              {/* Análise IA */}
              <Card className="border-0 shadow-sm">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <Activity className="h-5 w-5 text-primary" /> Análise de Mercado com IA
                      (Google Gemini)
                    </CardTitle>
                    <Button
                      onClick={generateMarketAnalysis}
                      disabled={analyzingMarket}
                      className="gap-2"
                    >
                      {analyzingMarket ? (
                        <>
                          <Loader compact className="[&_svg]:text-primary-foreground" />
                        </>
                      ) : (
                        <>
                          <Activity className="h-4 w-4" /> Gerar Análise
                        </>
                      )}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {aiAnalysis ? (
                    <div className="prose prose-sm max-w-none">
                      <div className="p-4 bg-primary/5 rounded-xl border border-primary/15">
                        <div className="whitespace-pre-wrap text-gray-700 leading-relaxed">
                          {aiAnalysis}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-12 text-gray-500">
                      <Activity className="h-12 w-12 mx-auto mb-4 text-gray-300" />
                      <p>Clique em "Gerar Análise" para obter insights do mercado com IA</p>
                      <p className="text-sm mt-2">
                        A análise inclui: resumo do mercado, preços, tendências e recomendações
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* ADMIN MANAGEMENT */}
          {activeTab === 'prices' && <MarketPricesManager />}
          {activeTab === 'freight' && hasPermission('manage_orders') && <FreightPricingSettings />}

          {activeTab === 'admins' && currentUserId && (
            <AdminManagement
              currentUserId={currentUserId}
              isRootAdmin={isRootAdmin}
              isSuperRoot={isSuperRoot}
              hasManageAdminsPermission={hasPermission('manage_admins')}
              users={users}
              onRefresh={fetchAllData}
            />
          )}

          {/* REFERRALS TAB */}
          {activeTab === 'referrals' && (
            <div className="space-y-6">
              {/* Summary Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-primary/15 rounded-2xl p-4 text-foreground shadow-sm">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Total Indicações</p>
                      <p className="text-2xl font-bold mt-1">{allReferrals.length}</p>
                    </div>
                    <div className="p-2 bg-primary/10 text-primary rounded-xl">
                      <Users className="h-5 w-5" />
                    </div>
                  </div>
                </div>
                <div className="bg-white border border-primary/15 rounded-2xl p-4 text-foreground shadow-sm">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Total Pontos</p>
                      <p className="text-2xl font-bold mt-1">
                        {allReferrals.reduce((sum, r) => sum + r.points, 0)}
                      </p>
                    </div>
                    <div className="p-2 bg-primary/10 text-primary rounded-xl">
                      <Star className="h-5 w-5" />
                    </div>
                  </div>
                </div>
                <div className="bg-white border border-primary/15 rounded-2xl p-4 text-foreground shadow-sm">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Agentes Ativos</p>
                      <p className="text-2xl font-bold mt-1">
                        {new Set(allReferrals.map((r) => r.agent_id)).size}
                      </p>
                    </div>
                    <div className="p-2 bg-primary/10 text-primary rounded-xl">
                      <BadgeCheck className="h-5 w-5" />
                    </div>
                  </div>
                </div>
                <div className="bg-white border border-primary/15 rounded-2xl p-4 text-foreground shadow-sm">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">
                        Média Pts/Indicação
                      </p>
                      <p className="text-2xl font-bold mt-1">
                        {allReferrals.length > 0
                          ? Math.round(
                              allReferrals.reduce((sum, r) => sum + r.points, 0) /
                                allReferrals.length
                            )
                          : 0}
                      </p>
                    </div>
                    <div className="p-2 bg-primary/10 text-primary rounded-xl">
                      <TrendingUp className="h-5 w-5" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Top 3 Agents Leaderboard */}
              <Card className="border border-border shadow-soft bg-card">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm sm:text-base font-semibold flex items-center gap-2">
                    <Crown className="h-5 w-5 text-amber-500" />
                    Ranking de Agentes - Dados em Tempo Real
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {topAgents.length === 0 ? (
                    <p className="text-center text-muted-foreground py-4 text-sm">
                      Nenhuma indicação registrada no banco de dados
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                      {topAgents.map((agent, index) => (
                        <div
                          key={agent.agent_id}
                          className={`relative p-3 sm:p-4 rounded-xl border transition-all hover:scale-[1.02] ${
                            index === 0
                              ? 'bg-gradient-to-br from-amber-50 to-amber-100 border-amber-200 dark:from-amber-900/20 dark:to-amber-800/20 dark:border-amber-700'
                              : index === 1
                                ? 'bg-gradient-to-br from-slate-50 to-slate-100 border-slate-200 dark:from-slate-800/50 dark:to-slate-700/50 dark:border-slate-600'
                                : 'bg-gradient-to-br from-orange-50 to-orange-100 border-orange-200 dark:from-orange-900/20 dark:to-orange-800/20 dark:border-orange-700'
                          }`}
                        >
                          <div
                            className={`absolute -top-2 -left-2 w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs sm:text-sm font-bold ${
                              index === 0
                                ? 'bg-amber-500 text-white'
                                : index === 1
                                  ? 'bg-slate-400 text-white'
                                  : 'bg-orange-400 text-white'
                            }`}
                          >
                            {index + 1}º
                          </div>
                          <div className="flex items-center gap-2 sm:gap-3 mt-2">
                            <Avatar className="h-10 w-10 sm:h-12 sm:w-12 ring-2 ring-primary/20">
                              <AvatarImage src={agent.agent_avatar || ''} />
                              <AvatarFallback className="bg-primary text-primary-foreground text-xs sm:text-sm font-bold">
                                {agent.agent_name?.charAt(0) || 'A'}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-xs sm:text-sm truncate">
                                {agent.agent_name}
                              </p>
                              <div className="flex items-center gap-2 sm:gap-3 mt-1">
                                <div className="flex items-center gap-1">
                                  <Users className="h-3 w-3 text-primary" />
                                  <span className="text-xs font-medium">
                                    {agent.total_referrals} indicações
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <Star className="h-3 w-3 text-amber-500" />
                                  <span className="text-xs font-medium">
                                    {agent.total_points} pts
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Complete Referrals Table */}
              <Card className="border border-border shadow-soft bg-card">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm sm:text-base font-semibold flex items-center gap-2">
                    <FileText className="h-5 w-5 text-primary" />
                    Histórico Completo de Indicações ({allReferrals.length} registros)
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {allReferrals.length === 0 ? (
                    <div className="text-center py-8">
                      <Users className="h-12 w-12 mx-auto text-muted-foreground/50 mb-2" />
                      <p className="text-muted-foreground">
                        Nenhuma indicação registrada no banco de dados
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        As indicações aparecerão aqui quando os agentes indicarem novos usuários
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-xs">#</TableHead>
                            <TableHead className="text-xs">Agente</TableHead>
                            <TableHead className="text-xs">Código</TableHead>
                            <TableHead className="text-xs">Usuário Indicado</TableHead>
                            <TableHead className="text-xs">Pontos</TableHead>
                            <TableHead className="text-xs">Data</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {allReferrals.map((referral, idx) => (
                            <TableRow key={referral.id} className="hover:bg-muted/50">
                              <TableCell className="text-xs font-mono text-muted-foreground">
                                {idx + 1}
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <Avatar className="h-7 w-7">
                                    <AvatarImage src={referral.agent_avatar || ''} />
                                    <AvatarFallback className="bg-primary text-primary-foreground text-xs">
                                      {referral.agent_name?.charAt(0) || 'A'}
                                    </AvatarFallback>
                                  </Avatar>
                                  <span className="text-xs font-medium truncate max-w-[120px]">
                                    {referral.agent_name}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className="font-mono text-xs">
                                  {referral.agent_code}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs">
                                {referral.referred_user_name}
                              </TableCell>
                              <TableCell>
                                <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 text-xs">
                                  <Star className="h-3 w-3 mr-1" />
                                  {referral.points}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {new Date(referral.created_at).toLocaleDateString('pt-BR', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Stats by Agent */}
              <Card className="border border-border shadow-soft bg-card">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm sm:text-base font-semibold flex items-center gap-2">
                    <Activity className="h-5 w-5 text-primary" />
                    Estatísticas por Agente
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {allReferrals.length === 0 ? (
                    <p className="text-center text-muted-foreground py-4 text-sm">
                      Sem dados para exibir
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {Array.from(
                        allReferrals.reduce((acc, r) => {
                          if (!acc.has(r.agent_id)) {
                            acc.set(r.agent_id, {
                              agent_id: r.agent_id,
                              agent_name: r.agent_name,
                              agent_avatar: r.agent_avatar,
                              agent_code: r.agent_code,
                              total_referrals: 0,
                              total_points: 0,
                              referred_users: [] as string[],
                            });
                          }
                          const agent = acc.get(r.agent_id)!;
                          agent.total_referrals += 1;
                          agent.total_points += r.points;
                          agent.referred_users.push(r.referred_user_name);
                          return acc;
                        }, new Map<string, any>())
                      ).map(([agentId, stats]) => (
                        <div key={agentId} className="p-3 border rounded-xl bg-muted/20">
                          <div className="flex items-center gap-3 mb-2">
                            <Avatar className="h-10 w-10">
                              <AvatarImage src={stats.agent_avatar || ''} />
                              <AvatarFallback className="bg-primary text-primary-foreground">
                                {stats.agent_name?.charAt(0) || 'A'}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <p className="font-semibold text-sm truncate">{stats.agent_name}</p>
                              <Badge variant="outline" className="font-mono text-xs">
                                {stats.agent_code}
                              </Badge>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-center">
                            <div className="bg-background p-2 rounded-lg">
                              <p className="text-lg font-bold text-primary">
                                {stats.total_referrals}
                              </p>
                              <p className="text-xs text-muted-foreground">Indicações</p>
                            </div>
                            <div className="bg-background p-2 rounded-lg">
                              <p className="text-lg font-bold text-amber-500">
                                {stats.total_points}
                              </p>
                              <p className="text-xs text-muted-foreground">Pontos</p>
                            </div>
                          </div>
                          <div className="mt-2 pt-2 border-t">
                            <p className="text-xs text-muted-foreground mb-1">
                              Usuários indicados:
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {stats.referred_users.slice(0, 3).map((name: string, i: number) => (
                                <Badge key={i} variant="secondary" className="text-xs">
                                  {name}
                                </Badge>
                              ))}
                              {stats.referred_users.length > 3 && (
                                <Badge variant="secondary" className="text-xs">
                                  +{stats.referred_users.length - 3}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* DELIVERIES TAB */}
          {activeTab === 'deliveries' && currentUserId && <AdminFreightOperations />}
        </main>
      </div>

      <Dialog open={!!selectedFicha} onOpenChange={(open) => !open && setSelectedFicha(null)}>
        <DialogContent className="w-[calc(100%-1rem)] max-w-2xl overflow-hidden rounded-2xl border-[#DCE8DE] p-0">
          {selectedFicha &&
            (() => {
              const fichaUser = users.find((u) => u.id === selectedFicha.user_id);
              const places = Array.isArray(selectedFicha.locais_entrega)
                ? selectedFicha.locais_entrega
                    .map((x: any) =>
                      typeof x === 'string'
                        ? x
                        : [x?.label, x?.name, x?.location].filter(Boolean).join(' — ')
                    )
                    .filter(Boolean)
                : [];
              return (
                <>
                  <div className="border-b border-[#DCE8DE] bg-[#F4FAF5] px-5 py-5">
                    <div className="flex items-start gap-3">
                      <img
                        src={agrilinkLogo}
                        alt="AgriLink"
                        className="h-8 w-auto object-contain"
                      />
                      <div className="min-w-0">
                        <div className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#2c863b]">
                          Ficha de recebimento
                        </div>
                        <h2 className="mt-1 break-words text-xl font-extrabold text-[#111714]">
                          {selectedFicha.nome_ficha}
                        </h2>
                        <p className="mt-1 text-sm text-[#758A79]">{selectedFicha.produto}</p>
                      </div>
                    </div>
                  </div>
                  <div className="max-h-[70vh] space-y-5 overflow-y-auto px-5 py-5">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Detail label="Cliente" value={fichaUser?.full_name || 'Não identificado'} />
                      <Detail label="ID do cliente" value={selectedFicha.user_id} />
                      <Detail
                        label="Telefone"
                        value={selectedFicha.telefone || fichaUser?.phone || 'Não indicado'}
                      />
                      <Detail label="Email" value={fichaUser?.email || 'Não indicado'} />
                      <Detail
                        label="Tipo de negócio"
                        value={selectedFicha.tipo_negocio || 'Não indicado'}
                      />
                      <Detail label="Qualidade" value={selectedFicha.qualidade || 'Não indicada'} />
                      <Detail label="Embalagem" value={selectedFicha.embalagem || 'Não indicada'} />
                      <Detail
                        label="Transporte"
                        value={selectedFicha.transporte || 'Não indicado'}
                      />
                      <Detail label="ID da ficha" value={selectedFicha.id} />
                      <Detail
                        label="Criada em"
                        value={
                          selectedFicha.created_at
                            ? new Date(selectedFicha.created_at).toLocaleString('pt-AO')
                            : '—'
                        }
                      />
                      <Detail
                        label="Atualizada em"
                        value={
                          selectedFicha.updated_at
                            ? new Date(selectedFicha.updated_at).toLocaleString('pt-AO')
                            : '—'
                        }
                      />
                    </div>
                    <Detail
                      label="Locais de entrega"
                      value={places.length ? places.join(', ') : 'Não indicados'}
                      multiline
                    />
                    <Detail
                      label="Descrição final"
                      value={selectedFicha.descricao_final || 'Não indicada'}
                      multiline
                    />
                    <Detail
                      label="Observações"
                      value={selectedFicha.observacoes || 'Não há observações.'}
                      multiline
                    />
                  </div>
                  <DialogFooter className="border-t border-[#E5EDE6] px-5 py-4">
                    <Button variant="ghost" onClick={() => setSelectedFicha(null)}>
                      Fechar
                    </Button>
                    <Button
                      onClick={() =>
                        void downloadFichaRecebimentoPdf({
                          ...selectedFicha,
                          user_name: fichaUser?.full_name,
                          user_phone: fichaUser?.phone,
                          user_email: fichaUser?.email,
                        })
                      }
                      className="gap-2 rounded-full bg-[#2c863b] text-white hover:bg-[#246f32]"
                    >
                      <Download className="h-4 w-4" /> Baixar PDF
                    </Button>
                  </DialogFooter>
                </>
              );
            })()}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!adminDeleteTarget}
        onOpenChange={(open) => !open && !adminDeleteLoading && setAdminDeleteTarget(null)}
      >
        <DialogContent className="w-[calc(100%-1rem)] max-w-md rounded-2xl border-[#DCE8DE]">
          <DialogHeader>
            <div className="mb-3 flex items-center gap-3">
              <img src={agrilinkLogo} alt="AgriLink" className="h-7 w-auto object-contain" />
              <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#2c863b]">
                Acção administrativa
              </span>
            </div>
            <DialogTitle>Confirmar remoção</DialogTitle>
          </DialogHeader>
          <div className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm leading-6 text-red-900">
            Esta remoção será executada no servidor.{' '}
            {adminDeleteTarget?.ids.length === 1
              ? 'O registo selecionado será removido.'
              : `${adminDeleteTarget?.ids.length} registos serão removidos.`}{' '}
            Não será usado o diálogo do navegador.
          </div>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={adminDeleteLoading}
              onClick={() => setAdminDeleteTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={adminDeleteLoading}
              onClick={() => void confirmAdminDelete()}
            >
              {adminDeleteLoading ? 'A remover…' : 'Confirmar remoção'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!p2pNominationTarget}
        onOpenChange={(open) => !open && !p2pNominationBusy && setP2PNominationTarget(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Iniciar candidatura de beneficiário P2P</DialogTitle>
            <DialogDescription>
              {p2pNominationTarget?.full_name} será registado como candidato pendente com os dados
              actuais do perfil.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
            Isto não altera o tipo do utilizador nem cria um beneficiário activo. A pessoa terá de
            confirmar os dados na área P2P; a aprovação financeira, a validação independente dos
            documentos e da conta e o gate operacional continuam obrigatórios.
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setP2PNominationTarget(null)}
              disabled={p2pNominationBusy}
            >
              Cancelar
            </Button>
            <Button onClick={() => void createP2PNomination()} disabled={p2pNominationBusy}>
              {p2pNominationBusy ? 'A criar candidatura…' : 'Criar candidatura pendente'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Notificação */}
      <Dialog
        open={!!sourcingNoteTarget}
        onOpenChange={(open) => {
          if (!open) setSourcingNoteTarget(null);
        }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] max-w-lg overflow-hidden rounded-2xl border-[#DCE8DE] p-0">
          <div className="h-1.5 bg-primary" />
          <div className="p-6">
            <DialogHeader>
              <div className="mb-3 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-primary/15 bg-primary/[0.05] p-2">
                  <img src={agrilinkLogo} alt="AgriLink" className="h-full w-full object-contain" />
                </div>
                <div>
                  <DialogTitle className="text-lg">
                    {sourcingNoteTarget?.status === 'completed'
                      ? 'Confirmar conclusão do pedido'
                      : sourcingNoteTarget?.status === 'rejected'
                        ? 'Rejeitar pedido de sourcing'
                        : 'Notas do pedido de sourcing'}
                  </DialogTitle>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {sourcingNoteTarget?.product_name || 'Pedido de sourcing'}
                  </p>
                </div>
              </div>
            </DialogHeader>
            <div className="mt-4 space-y-2">
              <label
                htmlFor="admin-sourcing-note"
                className="text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground"
              >
                {sourcingNoteTarget?.status === 'completed'
                  ? 'Evidência da conclusão *'
                  : sourcingNoteTarget?.status === 'rejected'
                    ? 'Motivo da rejeição *'
                    : 'Nota administrativa'}
              </label>
              <Textarea
                id="admin-sourcing-note"
                value={sourcingNote}
                onChange={(e) => setSourcingNote(e.target.value)}
                placeholder={
                  sourcingNoteTarget?.status === 'completed'
                    ? 'Indique a evidência que confirma a conclusão do pedido.'
                    : sourcingNoteTarget?.status === 'rejected'
                      ? 'Registe o motivo objetivo da rejeição do pedido.'
                      : 'Registe aqui o acompanhamento, decisão ou observação operacional.'
                }
                required={['completed', 'rejected'].includes(sourcingNoteTarget?.status || '')}
                minLength={
                  ['completed', 'rejected'].includes(sourcingNoteTarget?.status || '')
                    ? 4
                    : undefined
                }
                maxLength={2000}
                rows={6}
                className="resize-none rounded-xl"
                autoFocus
              />
            </div>
            <DialogFooter className="mt-5 gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setSourcingNoteTarget(null);
                  setSourcingNote('');
                }}
              >
                Cancelar
              </Button>
              <Button
                disabled={
                  ['completed', 'rejected'].includes(sourcingNoteTarget?.status || '') &&
                  sourcingNote.trim().length < 4
                }
                onClick={async () => {
                  if (!sourcingNoteTarget) return;
                  const saved = await updateSourcingStatus(
                    sourcingNoteTarget.id,
                    sourcingNoteTarget.status,
                    sourcingNote.trim()
                  );
                  if (saved) {
                    setSourcingNoteTarget(null);
                    setSourcingNote('');
                  }
                }}
                className="bg-primary text-white hover:bg-primary/90"
              >
                {sourcingNoteTarget?.status === 'completed'
                  ? 'Confirmar conclusão'
                  : sourcingNoteTarget?.status === 'rejected'
                    ? 'Confirmar rejeição'
                    : 'Guardar nota'}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={notificationModalOpen} onOpenChange={setNotificationModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Enviar Notificação</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-gray-700">Usuário</label>
              <select
                value={targetUser || ''}
                onChange={(e) => setTargetUser(e.target.value)}
                className="w-full mt-1 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary"
              >
                <option value="">Selecione um usuário</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} ({u.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700">Tipo</label>
              <select
                value={notificationType}
                onChange={(e) => setNotificationType(e.target.value)}
                className="w-full mt-1 px-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary"
              >
                <option value="info">Informação</option>
                <option value="alert">Alerta</option>
                <option value="success">Sucesso</option>
              </select>
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700">Título</label>
              <Input
                placeholder="Título"
                value={notificationTitle}
                onChange={(e) => setNotificationTitle(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700">Mensagem</label>
              <Textarea
                placeholder="Digite a mensagem"
                value={notificationMessage}
                onChange={(e) => setNotificationMessage(e.target.value)}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNotificationModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={sendNotification}>
              <Send className="h-4 w-4 mr-1" /> Enviar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminDashboard;
