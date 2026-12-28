import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '../integrations/supabase/client';
import { User as UserProfile, RegisterData } from '../types/database';
import { toast } from '../hooks/use-toast';
import {
  buildAuthRedirectUrl,
  sendConfirmationEmail,
  sendPasswordResetEmail,
} from '../features/auth/email';
import { AdminPermission, isAdminPermission } from '../features/auth/authorization';

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null;
  loading: boolean;
  profileLoading: boolean;
  profileLoadError: string | null;
  authorizationLoading: boolean;
  authorizationLoadError: string | null;
  isAdmin: boolean;
  isRootAdmin: boolean;
  isSuperRoot: boolean;
  isSupportAgent: boolean;
  permissions: AdminPermission[];
  hasPermission: (permission: AdminPermission) => boolean;
  hasAnyPermission: (permissions: AdminPermission[]) => boolean;
  hasAllPermissions: (permissions: AdminPermission[]) => boolean;
  login: (email: string, password: string) => Promise<{ error: any }>;
  register: (userData: RegisterData) => Promise<{ error: any; data?: any }>;
  registerSimple: (data: {
    email: string;
    phone: string;
    password: string;
    user_type: 'agricultor' | 'agente' | 'comprador' | 'motorista';
  }) => Promise<{ error: any; data?: any }>;
  registerWithOtp: (data: {
    full_name: string;
    email: string;
    phone: string;
  }) => Promise<{ error: any; data?: any }>;
  signInWithGoogle: (next?: string) => Promise<{ error: any }>;
  logout: () => Promise<void>;
  verifyEmail: (token: string) => Promise<{ error: any }>;
  resendVerification: () => Promise<{ error: any }>;
  resendSignupConfirmation: (email: string) => Promise<{ error: any; accepted?: boolean }>;
  resetPassword: (email: string) => Promise<{ error: any }>;
  refreshProfile: () => Promise<void>;
  refreshAuthorization: () => Promise<void>;
}


const cacheUserProfile = (profile: UserProfile | null) => {
  try {
    if (profile) localStorage.setItem('userProfile', JSON.stringify(profile));
    else localStorage.removeItem('userProfile');
  } catch (error) {
    // O cache é uma optimização; indisponibilidade do storage não invalida dados do servidor.
    console.warn('Não foi possível actualizar o cache local do perfil:', error);
  }
};

const clearCachedUserProfile = () => {
  try {
    localStorage.removeItem('userProfile');
  } catch (error) {
    console.warn('Não foi possível limpar o cache local do perfil:', error);
  }
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => {
    // Load userProfile from localStorage on initialization
    try {
      const saved = localStorage.getItem('userProfile');
      return saved ? JSON.parse(saved) : null;
    } catch (error) {
      console.error('Error loading userProfile from localStorage:', error);
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [authorizationLoading, setAuthorizationLoading] = useState(false);
  const [authorizationLoadError, setAuthorizationLoadError] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isRootAdmin, setIsRootAdmin] = useState(false);
  const [isSuperRoot, setIsSuperRoot] = useState(false);
  const [isSupportAgent, setIsSupportAgent] = useState(false);
  const [permissions, setPermissions] = useState<AdminPermission[]>([]);
  const appliedSessionRef = useRef<string | null>(null);
  const activeSessionUserIdRef = useRef<string | null>(null);
  const profileRequestRef = useRef(0);
  const authorizationRequestRef = useRef(0);

  // Presença global da conta: o participante continua Online mesmo quando navega
  // para fora da página de mensagens. O timestamp persistido alimenta o estado Offline.
  useEffect(() => {
    if (!user?.id) return;

    let active = true;
    const channel = supabase.channel(`user-presence:${user.id}`, {
      config: { presence: { key: user.id }, private: true },
    });

    channel.subscribe(async (status) => {
      if (!active || status !== 'SUBSCRIBED') return;
      try {
        const { error } = await supabase.rpc('touch_chat_presence');
        if (error) throw error;
        await channel.track({
          user_id: user.id,
          online_at: new Date().toISOString(),
        });
      } catch (error) {
        console.error('Não foi possível iniciar a presença global:', error);
      }
    });

    const heartbeat = window.setInterval(() => {
      void supabase.rpc('touch_chat_presence').then(({ error }) => {
        if (error) console.error('Falha no heartbeat de presença:', error);
      });
    }, 20_000);

    const onPageHide = () => {
      void supabase.rpc('touch_chat_presence');
    };
    window.addEventListener('pagehide', onPageHide);

    return () => {
      active = false;
      window.clearInterval(heartbeat);
      window.removeEventListener('pagehide', onPageHide);
      void supabase.rpc('touch_chat_presence');
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  const checkAdminRole = async (userId: string) => {
    const requestId = ++authorizationRequestRef.current;
    setAuthorizationLoading(true);
    setAuthorizationLoadError(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12_000);

    try {
      const [admin, root, superRoot, support, permissionRows] = await Promise.all([
        supabase.rpc('has_role', { _user_id: userId, _role: 'admin' }).abortSignal(controller.signal),
        supabase.rpc('is_root_admin', { _user_id: userId }).abortSignal(controller.signal),
        supabase.rpc('is_super_root', { _user_id: userId }).abortSignal(controller.signal),
        supabase.rpc('is_support_agent', { _user_id: userId }).abortSignal(controller.signal),
        supabase.from('admin_permissions').select('permission').eq('user_id', userId).abortSignal(controller.signal),
      ]);

      if (activeSessionUserIdRef.current !== userId || authorizationRequestRef.current !== requestId) return;

      const errors = [admin.error, root.error, superRoot.error, support.error, permissionRows.error].filter(Boolean);
      if (errors.length > 0) {
        setIsAdmin(false);
        setIsRootAdmin(false);
        setIsSuperRoot(false);
        setIsSupportAgent(false);
        setPermissions([]);
        setAuthorizationLoadError('Não foi possível validar as permissões desta conta. Verifica a ligação ao serviço e tenta novamente.');
        return;
      }

      const nextPermissions = (permissionRows.data ?? [])
        .map((row) => row.permission)
        .filter((permission): permission is AdminPermission =>
          typeof permission === 'string' && isAdminPermission(permission),
        );

      setIsAdmin(admin.data === true || root.data === true);
      setIsRootAdmin(root.data === true);
      setIsSuperRoot(superRoot.data === true);
      setIsSupportAgent(support.data === true);
      setPermissions(nextPermissions);
    } catch (error) {
      console.error('Error checking admin role:', error);
      if (activeSessionUserIdRef.current !== userId || authorizationRequestRef.current !== requestId) return;
      setIsAdmin(false);
      setIsRootAdmin(false);
      setIsSuperRoot(false);
      setIsSupportAgent(false);
      setPermissions([]);
      setAuthorizationLoadError('A validação de permissões não recebeu resposta do serviço. Tenta novamente.');
    } finally {
      window.clearTimeout(timeoutId);
      if (activeSessionUserIdRef.current === userId && authorizationRequestRef.current === requestId) setAuthorizationLoading(false);
    }
  };

  const fetchUserProfile = async (userId: string) => {
    const requestId = ++profileRequestRef.current;
    setProfileLoading(true);
    setProfileLoadError(null);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12_000);

    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', userId)
        .abortSignal(controller.signal)
        .maybeSingle();

      if (error) throw error;
      if (activeSessionUserIdRef.current !== userId || profileRequestRef.current !== requestId) return;

      setUserProfile(data);
      cacheUserProfile(data);
    } catch (error) {
      console.error('Error fetching user profile:', error);
      if (activeSessionUserIdRef.current === userId && profileRequestRef.current === requestId) {
        setProfileLoadError('Não foi possível carregar o perfil. Verifica a ligação ao serviço e tenta novamente.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (activeSessionUserIdRef.current === userId && profileRequestRef.current === requestId) setProfileLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;

    const applySession = async (nextSession: Session | null) => {
      if (!mounted) return;
      const sessionKey = nextSession
        ? `${nextSession.user.id}:${nextSession.expires_at ?? ''}`
        : 'signed-out';

      if (appliedSessionRef.current === sessionKey) return;
      appliedSessionRef.current = sessionKey;
      const nextUserId = nextSession?.user.id ?? null;
      const previousUserId = activeSessionUserIdRef.current;
      activeSessionUserIdRef.current = nextUserId;

      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      // Limpa imediatamente os dados do utilizador anterior antes de carregar os novos.
      if (previousUserId !== nextUserId) {
        profileRequestRef.current += 1;
        authorizationRequestRef.current += 1;
        setUserProfile(null);
        setProfileLoading(false);
        setProfileLoadError(null);
        setAuthorizationLoading(false);
        setAuthorizationLoadError(null);
        setIsAdmin(false);
        setIsRootAdmin(false);
        setIsSuperRoot(false);
        setIsSupportAgent(false);
        setPermissions([]);
        clearCachedUserProfile();
      }

      if (nextSession?.user) {
        // O estado de sessão, perfil e autorização é acompanhado separadamente.
        // As consultas de leitura têm timeout próprio e o loader acompanha os pedidos
        // reais ao Supabase até obter resposta ou abortar com erro recuperável.
        void checkAdminRole(nextSession.user.id);
        await fetchUserProfile(nextSession.user.id);
      } else {
        setUserProfile(null);
        setIsAdmin(false);
        setIsRootAdmin(false);
        setIsSuperRoot(false);
        setIsSupportAgent(false);
        setPermissions([]);
        clearCachedUserProfile();
      }

      if (mounted) setLoading(false);
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      void applySession(session);
    });

    // getSession lê a sessão persistida localmente. Capturamos falhas para que
    // um erro de storage/runtime não deixe ProtectedRoute bloqueada no loader.
    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        void applySession(session);
      })
      .catch((error) => {
        console.error('Não foi possível recuperar a sessão inicial:', error);
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
      activeSessionUserIdRef.current = null;
      appliedSessionRef.current = null;
      profileRequestRef.current += 1;
      authorizationRequestRef.current += 1;
      subscription.unsubscribe();
    };
  }, []);

  const login = async (email: string, password: string) => {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        let message = 'Erro ao fazer login';
        const status = Number(error.status);
        const isServiceUnavailable =
          status >= 500 ||
          /gateway timeout|timed out|timeout|failed to fetch|network error/i.test(error.message);
        if (error.message === 'Invalid login credentials') {
          message = 'Email ou senha incorretos';
        } else if (status === 429) {
          message = 'Demasiadas tentativas. Aguarda alguns minutos e tenta novamente.';
        } else if (isServiceUnavailable) {
          message =
            'O serviço de autenticação está temporariamente indisponível. Tenta novamente em instantes.';
        } else if (error.message.includes('User not found')) {
          message = 'Usuário não encontrado';
        } else if (
          error.message.includes('Email not confirmed') ||
          error.message.includes('email not confirmed')
        ) {
          // Tentar confirmar automaticamente se o usuário existir
          message = 'Email não confirmado. Por favor, verifique sua caixa de entrada.';
        } else {
          message = error.message;
        }

        toast({
          title: 'Erro no Login',
          description: message,
          variant: 'destructive',
        });

        return { error };
      }

      // Defesa adicional: nenhuma sessão deve permanecer activa sem email confirmado.
      if (data?.user && !data.user.email_confirmed_at) {
        await supabase.auth.signOut({ scope: 'local' });
        return {
          error: {
            message:
              'Email ainda não confirmado. Abra o link enviado para a sua caixa de entrada antes de iniciar sessão.',
          },
        };
      }

      // Se login bem-sucedido, sincronizar email_verified na tabela public.users
      if (data?.user) {
        try {
          await supabase.rpc('sync_user_email_verified', { p_user_id: data.user.id });
        } catch (syncError) {
          console.log('Sync email verified:', syncError);
        }
      }

      return { error: null };
    } catch (err: any) {
      console.error('Erro no login:', err);
      toast({
        title: 'Erro no Login',
        description: 'Ocorreu um erro inesperado. Tente novamente.',
        variant: 'destructive',
      });
      return { error: err };
    }
  };

  const createAccountWithAgriLinkEmail = async (payload: Record<string, unknown>) => {
    try {
      const { data, error } = await supabase.functions.invoke('register-user', { body: payload });
      if (error) {
        const details = error?.context ? await error.context.json().catch(() => null) : null;
        return {
          error: { message: details?.error || error.message || 'Não foi possível criar a conta.' },
          data: null,
        };
      }
      if (!data?.success || !data?.user?.id) {
        return { error: { message: data?.error || 'Não foi possível criar a conta.' }, data: null };
      }
      return {
        error: null,
        data: {
          user: data.user,
          session: null,
          confirmation_sent: data.confirmation_sent === true,
          confirmation_queued: data.confirmation_queued === true,
          message: data.message,
        },
      };
    } catch (error: any) {
      return {
        error: { message: error?.message || 'Não foi possível contactar o serviço de registo.' },
        data: null,
      };
    }
  };

  const register = async (userData: RegisterData) => {
    const email = userData.email.trim().toLowerCase();
    const password = userData.password;
    if (!email) return { error: { message: 'Email é obrigatório.' }, data: null };
    if (!password || password.length < 8) {
      return {
        error: { message: 'A palavra-passe deve ter pelo menos 8 caracteres.' },
        data: null,
      };
    }

    return createAccountWithAgriLinkEmail({
      email,
      password,
      full_name: userData.full_name.trim(),
      phone: userData.phone?.trim() || '',
      user_type: userData.user_type,
      identity_document: userData.identity_document?.trim() || null,
      province_id: userData.province_id || null,
      municipality_id: userData.municipality_id || null,
      load_capacity_kg: userData.load_capacity_kg ?? null,
      referred_by_agent_code: userData.referred_by_agent_id?.trim().toUpperCase() || null,
    });
  };

  const registerSimple = async ({
    email,
    phone,
    password,
    user_type,
  }: {
    email: string;
    phone: string;
    password: string;
    user_type: 'agricultor' | 'agente' | 'comprador' | 'motorista';
  }) => {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = phone.trim();
    if (!normalizedEmail || !normalizedPhone || !password || !user_type) {
      return {
        error: { message: 'Email, telefone, palavra-passe e tipo de utilizador são obrigatórios.' },
        data: null,
      };
    }
    if (!['agricultor', 'agente', 'comprador', 'motorista'].includes(user_type)) {
      return { error: { message: 'Seleccione um tipo de utilizador válido.' }, data: null };
    }
    if (password.length < 8) {
      return {
        error: { message: 'A palavra-passe deve ter pelo menos 8 caracteres.' },
        data: null,
      };
    }

    const emailName = normalizedEmail.split('@')[0] || '';
    const fullName = emailName.length >= 2 ? emailName : 'Utilizador AgriLink';
    return createAccountWithAgriLinkEmail({
      email: normalizedEmail,
      phone: normalizedPhone,
      password,
      full_name: fullName,
      user_type,
    });
  };

  const registerWithOtp = async ({
    full_name,
    email,
    phone,
  }: {
    full_name: string;
    email: string;
    phone: string;
  }) => {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = full_name.trim();
    const normalizedPhone = phone.trim();
    if (!normalizedEmail || normalizedName.length < 2 || !normalizedPhone) {
      return { error: { message: 'Nome, email e telefone são obrigatórios.' }, data: null };
    }

    return createAccountWithAgriLinkEmail({
      email: normalizedEmail,
      full_name: normalizedName,
      phone: normalizedPhone,
    });
  };

  const signInWithGoogle = async (next = '/app') => {
    try {
      // O Supabase trata o callback OAuth internamente e depois devolve o utilizador
      // para este URL da aplicação. Não devemos apontar redirectTo para o endpoint
      // /auth/v1/callback do Supabase, nem enviar parâmetros extra para o Google
      // (isso provoca erro 400 "invalid_request" no ecrã de consentimento).
      const appRedirectUrl = buildAuthRedirectUrl(next);

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: appRedirectUrl,
        },
      });
      if (error) {
        toast({ title: 'Erro Google', description: error.message, variant: 'destructive' });
      }
      return { error };
    } catch (err: any) {
      return { error: err };
    }
  };

  const logout = async () => {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } finally {
      activeSessionUserIdRef.current = null;
      profileRequestRef.current += 1;
      authorizationRequestRef.current += 1;
      appliedSessionRef.current = 'signed-out';
      setSession(null);
      setUser(null);
      setUserProfile(null);
      setProfileLoading(false);
      setProfileLoadError(null);
      setAuthorizationLoading(false);
      setAuthorizationLoadError(null);
      setIsAdmin(false);
      setIsRootAdmin(false);
      setIsSuperRoot(false);
      setIsSupportAgent(false);
      setPermissions([]);
      localStorage.removeItem('userProfile');
    }
  };

  const verifyEmail = async (_token: string) => {
    // Não reportar sucesso sem verificar o token. A validação real é feita em
    // /auth/callback através de supabase.auth.verifyOtp().
    return {
      error: {
        message:
          'Este token não pode ser validado por esta função. Abra o link de confirmação da AgriLink para concluir a verificação.',
      },
    };
  };

  const resendSignupConfirmation = async (email: string) => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return { error: { message: 'Introduza um endereço de email válido.' } };
    }

    try {
      const result = await sendConfirmationEmail({ email: normalizedEmail, next: '/app' });
      if (result?.accepted !== true) {
        return {
          error: { message: 'O serviço de autenticação não confirmou a aceitação do pedido.' },
          accepted: false,
        };
      }
      return { error: null, accepted: true };
    } catch (error: any) {
      return { error };
    }
  };

  const resendVerification = async () => {
    const email = user?.email;
    if (!email)
      return { error: { message: 'Email do utilizador não está disponível no momento.' } };
    return resendSignupConfirmation(email);
  };

  const resetPassword = async (email: string) => {
    try {
      await sendPasswordResetEmail({ email, next: '/reset-password' });
      return { error: null };
    } catch (error: any) {
      return { error };
    }
  };

  const value = {
    user,
    userProfile,
    loading,
    profileLoading,
    profileLoadError,
    authorizationLoading,
    authorizationLoadError,
    isAdmin,
    isRootAdmin,
    isSuperRoot,
    isSupportAgent,
    permissions,
    hasPermission: (permission) => isRootAdmin || isSuperRoot || permissions.includes(permission),
    hasAnyPermission: (required) =>
      isRootAdmin || isSuperRoot || required.some((permission) => permissions.includes(permission)),
    hasAllPermissions: (required) =>
      isRootAdmin ||
      isSuperRoot ||
      required.every((permission) => permissions.includes(permission)),
    login,
    register,
    registerSimple,
    registerWithOtp,
    signInWithGoogle,
    logout,
    verifyEmail,
    resendVerification,
    resendSignupConfirmation,
    resetPassword,
    refreshProfile: async () => {
      const userId = activeSessionUserIdRef.current;
      if (userId) await fetchUserProfile(userId);
    },
    refreshAuthorization: async () => {
      const userId = activeSessionUserIdRef.current;
      if (userId) await checkAdminRole(userId);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
