import React from 'react';
import { useLocation } from 'react-router-dom';
import BottomNavigation from '../components/BottomNavigation';
import AgrilinkAdToast from '../components/AgrilinkAdToast';

interface AppLayoutProps {
  children: React.ReactNode;
}

const AppLayout = ({ children }: AppLayoutProps) => {
  const location = useLocation();
  const shouldShowNav = location.pathname.replace(/\/+$/, '') === '/app';

  return (
    <div className="ag-app-shell min-h-screen bg-background text-foreground">
      {children}
      <AgrilinkAdToast />
      {shouldShowNav && <BottomNavigation />}
    </div>
  );
};

export default AppLayout;
