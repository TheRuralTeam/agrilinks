import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import {
  Activity, ArrowLeft, Bell, CreditCard, FileText, KeyRound, Landmark,
  Menu, Package, Route as RouteIcon, Settings2, ShieldCheck, ShoppingCart,
  Star, Truck, Users, WalletCards, X, Megaphone,
} from "lucide-react";
import { Button } from "../ui/button";
import { supabase } from "../../integrations/supabase/client";
import agrilinkLogo from "../../assets/agrilink-logo.png";

type AdminPermission = "manage_users" | "manage_products" | "manage_orders" | "manage_support" | "manage_sourcing" | "view_analytics" | "manage_admins" | "manage_payments";

const AdminRouteNavigation = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  const { user, isRootAdmin, isSuperRoot, isSupportAgent, hasPermission } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [canViewFinance, setCanViewFinance] = useState(false);
  const showNavigation = location.pathname.startsWith("/admindashboard/") || location.pathname === "/admin-password-resets";
  React.useEffect(() => {
    let active = true;
    if (!showNavigation || !user) {
      setCanViewFinance(false);
      return;
    }
    void (async () => {
      const { data, error } = await (supabase as any).rpc("get_admin_finance_access");
      if (!active) return;
      if (error) {
        setCanViewFinance(false);
        return;
      }
      const access = Array.isArray(data) ? data[0] : data;
      setCanViewFinance(Boolean(access?.can_view));
    })();
    return () => { active = false; };
  }, [user?.id, showNavigation]);
  if (!showNavigation) return <>{children}</>;
  const allowed = (permission: AdminPermission) => hasPermission(permission) || isRootAdmin || isSuperRoot;
  const active = (path: string) => location.pathname === path;
  const groups = [
    {
      title: "Visão geral",
      links: [
        { label: "Dashboard", path: "/admindashboard", icon: Activity, show: true },
        { label: "Histórico de aprovações", path: "/admindashboard?tab=approvalHistory", icon: ShieldCheck, show: allowed("manage_products") || allowed("manage_users") || allowed("manage_payments") },
      ],
    },
    {
      title: "Operação",
      links: [
        { label: "Pedidos", path: "/admindashboard?tab=orders", icon: ShoppingCart, show: allowed("manage_orders") },
        { label: "Produtos", path: "/admindashboard?tab=products", icon: Package, show: allowed("manage_products") },
        { label: "Utilizadores", path: "/admindashboard?tab=users", icon: Users, show: allowed("manage_users") },
        { label: "Verificação de veículos", path: "/admindashboard/motoristas/veiculos", icon: Truck, show: allowed("manage_users") },
        { label: "Cartas de condução", path: "/admindashboard/motoristas/cartas", icon: ShieldCheck, show: allowed("manage_users") },
        { label: "Redefinir senhas", path: "/admin-password-resets", icon: KeyRound, show: allowed("manage_users") },
        { label: "Sourcing", path: "/admindashboard?tab=sourcing", icon: Activity, show: allowed("manage_sourcing") },
        { label: "Entregas", path: "/admindashboard?tab=deliveries", icon: Truck, show: isSupportAgent || allowed("manage_orders") },
        { label: "Configuração do frete", path: "/admindashboard?tab=freight", icon: Settings2, show: allowed("manage_orders") },
      ],
    },
    {
      title: "Financeiro",
      links: [
        { label: "Financeiro", path: "/admindashboard?tab=finance", icon: Landmark, show: canViewFinance || allowed("manage_payments") },
        { label: "Operações financeiras", path: "/admindashboard/financas", icon: WalletCards, show: allowed("manage_payments") },
        { label: "Contas AgriLink", path: "/admindashboard/contas-agrilink", icon: Landmark, show: allowed("manage_payments") },
        { label: "Reconciliação de pagamentos", path: "/admindashboard/reconciliacao-pagamentos", icon: CreditCard, show: allowed("manage_payments") },
        { label: "Pagamentos", path: "/admindashboard/pagamentos", icon: CreditCard, show: allowed("manage_payments") },
        { label: "Transacções", path: "/admindashboard?tab=transactions", icon: CreditCard, show: true },
      ],
    },
    {
      title: "Plataforma",
      links: [
        { label: "Notificações", path: "/admindashboard?tab=notifications", icon: Bell, show: true },
        { label: "Fichas de recebimento", path: "/admindashboard?tab=fichas", icon: FileText, show: true },
        { label: "Rotas da aplicação", path: "/admindashboard?tab=routes", icon: RouteIcon, show: allowed("view_analytics") },
        { label: "Mercado", path: "/admindashboard?tab=market", icon: Activity, show: allowed("view_analytics") },
        { label: "Preços de mercado", path: "/admindashboard?tab=prices", icon: CreditCard, show: true },
        { label: "Administradores", path: "/admindashboard?tab=admins", icon: Users, show: allowed("manage_admins") },
        { label: "Indicações", path: "/admindashboard?tab=referrals", icon: Star, show: allowed("view_analytics") },
        { label: "Publicidade", path: "/admindashboard/publicidade", icon: Megaphone, show: allowed("manage_admins") },
        { label: "Lixeira de pedidos", path: "/admindashboard/pedidos/lixeira", icon: ShoppingCart, show: allowed("manage_orders") || isSupportAgent },
      ],
    },
  ];

  return (
    <>
      <aside aria-label="Navegação administrativa" className={`admin-route-navigation fixed inset-y-0 left-0 z-[60] flex w-64 flex-col border-r border-[#D7E0D7] bg-[#FAF8F3] shadow-xl transition-transform duration-200 ${menuOpen ? "translate-x-0" : "-translate-x-full"} md:translate-x-0`}>
        <div className="flex h-[76px] shrink-0 items-center gap-3 border-b border-[#D7E0D7] px-5">
          <img src={agrilinkLogo} alt="AgriLink" className="h-8 w-auto object-contain" />
          <div className="min-w-0"><p className="truncate text-sm font-bold text-[#1E2A24]">Painel Admin</p><p className="text-[11px] text-gray-500">AgriLink</p></div>
          <button type="button" aria-label="Fechar navegação" className="ml-auto rounded-lg p-1.5 hover:bg-black/5 md:hidden" onClick={() => setMenuOpen(false)}><X className="h-4 w-4" /></button>
        </div>
        <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {groups.map((group) => {
            const visible = group.links.filter((item) => item.show);
            if (!visible.length) return null;
            return <section key={group.title}>
              <p className="mb-2 px-3 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#758A79]">{group.title}</p>
              <div className="space-y-1">
                {visible.map((item) => {
                  const Icon = item.icon;
                  const [path, search] = item.path.split("?");
                  const isTransactionsRoute = item.label === "Transacções" && location.pathname === "/admindashboard/transacoes";
                  const isActive = isTransactionsRoute || (active(path) && (search ? location.search === `?${search}` : path === "/admindashboard" ? location.search === "" : true));
                  return <Link key={item.path} to={item.path} onClick={() => setMenuOpen(false)} aria-current={isActive ? "page" : undefined}
                    className={`flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#477A4B] ${isActive ? "bg-[#E7EFE5] text-[#245B35]" : "text-[#526157] hover:bg-[#EEF2EA] hover:text-[#1E2A24]"}`}>
                    <Icon className="h-4 w-4 shrink-0" /><span>{item.label}</span>
                  </Link>;
                })}
              </div>
            </section>;
          })}
        </nav>
        <div className="border-t border-[#D7E0D7] p-3">
          <Link to="/" className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-gray-600 hover:bg-black/5"><ArrowLeft className="h-4 w-4" /> Voltar ao site</Link>
        </div>
      </aside>
      {menuOpen && <button type="button" aria-label="Fechar menu" className="fixed inset-0 z-50 bg-black/30 md:hidden" onClick={() => setMenuOpen(false)} />}
      <div className="fixed left-3 top-3 z-[70] md:hidden">
        <Button type="button" size="icon" variant="outline" aria-label="Abrir navegação administrativa" onClick={() => setMenuOpen(true)}><Menu className="h-4 w-4" /></Button>
      </div>
      <div className="md:pl-64">{children}</div>
    </>
  );
};

export default AdminRouteNavigation;
