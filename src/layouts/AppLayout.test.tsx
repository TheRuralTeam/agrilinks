import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AppLayout from './AppLayout';

const mockLocation = { pathname: '/app' };

vi.mock('react-router-dom', () => ({
  useLocation: () => mockLocation,
  useNavigate: () => vi.fn(),
}));

vi.mock('../components/BottomNavigation', () => ({
  default: () => <nav aria-label="Navegação inferior de teste" />,
}));

vi.mock('../components/AgrilinkAdToast', () => ({
  default: () => null,
}));

vi.mock('../components/AgriLinkCopilot', () => ({
  default: () => null,
}));

vi.mock('../contexts/GuestGateContext', () => ({
  useGuestGate: () => ({ isGuest: false, minutesLeft: 0 }),
}));

describe('AppLayout navigation visibility', () => {
  beforeEach(() => {
    mockLocation.pathname = '/app';
  });

  it.each([
    '/app',
    '/app/',
    '/notificacoes',
    '/mapa',
    '/mapa-app',
    '/messages/thread-1',
    '/listamensagens',
    '/search',
    '/mercado',
    '/minhas-compras',
    '/pedidos-fornecedor',
    '/cargas',
    '/perfil',
  ])('keeps the bottom navigation available on %s', (pathname) => {
    mockLocation.pathname = pathname;
    render(
      <AppLayout>
        <div>Conteúdo</div>
      </AppLayout>
    );

    expect(screen.getByRole('navigation', { name: 'Navegação inferior de teste' })).toBeVisible();
    expect(screen.getByText('Conteúdo')).toBeVisible();
  });

  it('applies the shared AgriLink page shell', () => {
    mockLocation.pathname = '/perfil';
    render(
      <AppLayout>
        <div>Perfil</div>
      </AppLayout>
    );

    expect(screen.getByText('Perfil').parentElement).toHaveClass('ag-app-shell');
  });

  it.each([
    '/login',
    '/confirmar-email',
    '/reset-password',
    '/change-password',
    '/completar-perfil',
    '/admindashboard',
    '/admindashboard/financas',
    '/pagamento/purchase-1',
  ])('hides the bottom navigation on %s', (pathname) => {
    mockLocation.pathname = pathname;
    const { unmount } = render(
      <AppLayout>
        <div>Conteúdo</div>
      </AppLayout>
    );
    expect(
      screen.queryByRole('navigation', { name: 'Navegação inferior de teste' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Conteúdo')).toBeVisible();
    unmount();
  });
});
