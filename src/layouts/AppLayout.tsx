import React from 'react';
import { useLocation } from 'react-router-dom';
import BottomNavigation from '../components/BottomNavigation';
import AgrilinkAdToast from '../components/AgrilinkAdToast';
import AgriLinkCopilot from '../components/AgriLinkCopilot';
import { useAuth } from '../contexts/AuthContext';

interface AppLayoutProps {
  children: React.ReactNode;
}

const AppLayout = ({ children }: AppLayoutProps) => {
  const location = useLocation();
  const { user } = useAuth();
  const currentPath = location.pathname.replace(/\/+$/, '');
  const hideNav = [
    '/login',
    '/confirmar-email',
    '/reset-password',
    '/change-password',
    '/completar-perfil',
  ].includes(currentPath) ||
    currentPath.startsWith('/admindashboard') ||
    currentPath.startsWith('/pagamento/');
  const shouldShowNav = !hideNav;

  return (
    <div className="ag-app-shell min-h-screen bg-background text-foreground">
      {children}
      <AgrilinkAdToast />
      {user && <AgriLinkCopilot />}
      {shouldShowNav && <BottomNavigation />}
    </div>
  );
};

export default AppLayout;
