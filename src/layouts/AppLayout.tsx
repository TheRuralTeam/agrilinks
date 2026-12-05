import React from 'react'
import { useLocation } from 'react-router-dom'
import BottomNavigation from '../components/BottomNavigation'

interface AppLayoutProps {
  children: React.ReactNode
}

const AppLayout = ({ children }: AppLayoutProps) => {
  const location = useLocation()
  const shouldShowNav = location.pathname.replace(/\/+$/, '') === '/app'

  return (
    <div className="min-h-screen bg-background">
      {children}
      {shouldShowNav && <BottomNavigation />}
    </div>
  )
}

export default AppLayout