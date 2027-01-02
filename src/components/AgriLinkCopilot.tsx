import React, { FormEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Loader2, Send } from 'lucide-react';
import agrilinkLogoMark from '../assets/LogoAgriLinkOfficiallNoBackground.png';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { Button } from './ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from './ui/sheet';

type ChatMessage = { role: 'user' | 'assistant'; content: string; sources?: string[] };

const sourceLabels: Record<string, string> = {
  get_my_orders: 'Encomendas',
  get_my_deliveries: 'Entregas',
  get_my_payments: 'Pagamentos',
  get_my_wallet: 'Carteira',
  get_my_notifications: 'Notificações',
};

const suggestionsByRole: Record<string, string[]> = {
  comprador: ['Como faço uma encomenda?', 'Como acompanho uma entrega?', 'Como funciona o pagamento?'],
  agricultor: ['Como publico um produto?', 'Como acompanho as minhas encomendas?', 'Como recebo o pagamento?'],
  produtor: ['Como publico um produto?', 'Como acompanho as minhas encomendas?', 'Como recebo o pagamento?'],
  motorista: ['Como aceito um serviço de transporte?', 'Como actualizo uma entrega?', 'Como vejo os meus serviços?'],
  agente: ['Como funciona a AgriLink?', 'Como acompanho uma operação?', 'Onde encontro ajuda?'],
  admin: ['Como funciona a gestão de operações?', 'Como consulto as ferramentas administrativas?', 'Quais são os controlos de segurança?'],
};

const welcome = 'Olá. Sou o assistente AgriLink. Posso orientar-te na plataforma, explicar cada etapa e indicar directamente a página certa para continuares. Em que posso ajudar?';

const AgriLinkLeafMark = ({ className = '' }: { className?: string }) => (
  <span className={`relative block h-7 w-6 shrink-0 overflow-hidden ${className}`} aria-hidden="true">
    <img src={agrilinkLogoMark} alt="" className="absolute left-[-33px] top-[-20px] h-auto w-[92px] max-w-none brightness-0 invert" />
  </span>
);

const getCopilotErrorMessage = async (error: unknown): Promise<string> => {
  const candidate = error as { name?: string; context?: unknown };
  if (candidate?.context instanceof Response) {
    const response = candidate.context;
    const payload = await response.clone().json().catch(() => null) as { error?: string } | null;
    if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error;
    if (response.status === 401) return 'A tua sessão expirou. Termina a sessão e entra novamente.';
    if (response.status === 429) return 'Atingiste o limite temporário de pedidos. Tenta novamente dentro de alguns minutos.';
    if (response.status >= 500) return 'O serviço do Copilot está temporariamente indisponível. Tenta novamente dentro de instantes.';
  }
  if (candidate?.name === 'FunctionsFetchError') return 'Não foi possível contactar o serviço do Copilot. Verifica a ligação e tenta novamente.';
  if (candidate?.name === 'FunctionsRelayError') return 'O serviço de execução do Copilot não conseguiu concluir o pedido. Tenta novamente.';
  return 'Não foi possível concluir o pedido. Tenta novamente.';
};

/** Remove presentation markers that should never be shown literally in chat bubbles. */
const normalizeAssistantText = (value: string) => {
  const text = value
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/^\s*["“”']([\s\S]*)["“”']\s*$/, '$1')
    .trim();
  return text;
};

/** Only render first-party AgriLink routes as navigable links. */
const renderAssistantContent = (raw: string) => {
  const content = normalizeAssistantText(raw);
  const linkPattern = /\[([^\]]+)\]\((\/[^)\s]*)\)/g;
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = linkPattern.exec(content)) !== null) {
    if (match.index > cursor) nodes.push(content.slice(cursor, match.index));
    const label = match[1].replace(/\*\*/g, '').trim();
    const destination = match[2];
    if (destination.startsWith('/') && !destination.startsWith('//')) {
      nodes.push(
        <Link
          key={key++}
          to={destination}
          className="inline-flex items-center gap-1 rounded-md font-semibold text-primary underline decoration-primary/40 underline-offset-4 transition-colors hover:text-primary/80 hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {label}
          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
        </Link>,
      );
    } else {
      nodes.push(match[0]);
    }
    cursor = match.index + match[0].length;
  }

  if (cursor < content.length) nodes.push(content.slice(cursor));
  return nodes.map((node, index) => (
    <React.Fragment key={index}>{node}</React.Fragment>
  ));
};

const AgriLinkCopilot = () => {
  const { user, userProfile } = useAuth();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([{ role: 'assistant', content: welcome }]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const role = String(userProfile?.user_type ?? '').toLowerCase();
  const suggestions = suggestionsByRole[role] ?? suggestionsByRole.agente;

  useEffect(() => {
    if (open && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, sending, open]);

  if (!user) return null;

  const send = async (value = input) => {
    const content = value.trim();
    if (!content || sending) return;
    const next = [...messages, { role: 'user' as const, content }];
    setMessages(next);
    setInput('');
    setError('');
    setSending(true);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('agrilink-copilot', {
        body: { messages: next.slice(-10).map(({ role: messageRole, content: messageContent }) => ({ role: messageRole, content: messageContent })) },
      });
      if (invokeError) {
        setError(await getCopilotErrorMessage(invokeError));
        return;
      }
      if (typeof data?.reply !== 'string' || !data.reply.trim()) {
        throw new Error('O assistente não conseguiu preparar uma resposta.');
      }
      const sources = Array.isArray(data?.tools_used_names)
        ? [...new Set(data.tools_used_names.filter((name: unknown): name is string => typeof name === 'string' && Boolean(sourceLabels[name])).map((name: string) => sourceLabels[name]))]
        : [];
      setMessages((current) => [...current, { role: 'assistant', content: data.reply, ...(sources.length ? { sources } : {}) }]);
    } catch (err) {
      console.error('Falha no AgriLink Copilot:', err);
      setError(await getCopilotErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send();
  };

  return (
    <>
      <Button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Abrir AgriLink Copilot"
        className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-4 z-40 h-12 rounded-full border border-white/20 bg-primary px-4 text-primary-foreground shadow-[0_10px_30px_-10px_hsl(var(--primary)/0.65)] transition-all hover:-translate-y-0.5 hover:bg-primary/90 sm:bottom-6"
      >
        <AgriLinkLeafMark className="h-7 w-6" />
        AgriLink Copilot
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="flex w-full flex-col gap-0 overflow-hidden border-l border-primary/20 bg-[hsl(var(--background)/0.56)] p-0 text-foreground shadow-2xl backdrop-blur-2xl sm:max-w-md"
        >
          <SheetHeader className="border-b border-white/15 bg-primary/95 px-5 py-5 pr-14 text-left text-primary-foreground shadow-sm">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/20 bg-white/15 text-white shadow-inner backdrop-blur-md">
                <AgriLinkLeafMark className="h-7 w-6" />
              </span>
              <div className="min-w-0">
                <SheetTitle className="text-base font-semibold tracking-tight text-white">AgriLink Copilot</SheetTitle>
                <SheetDescription className="mt-0.5 text-xs text-white/80">Assistência inteligente, em qualquer idioma</SheetDescription>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-[11px] font-medium text-white/85">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_8px_rgba(110,231,183,0.9)]" />
              Assistente disponível
            </div>
          </SheetHeader>

          <div
            ref={scrollRef}
            className="flex-1 space-y-4 overflow-y-auto bg-[hsl(var(--background)/0.18)] px-4 py-5"
            aria-live="polite"
          >
            {messages.map((message, index) => (
              <div key={index} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {message.role === 'assistant' && (
                  <span className="mr-2 mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <AgriLinkLeafMark className="h-7 w-6" />
                  </span>
                )}
                <div
                  className={`max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-[13px] leading-6 shadow-sm backdrop-blur-xl ${message.role === 'user'
                    ? 'rounded-br-md border border-primary/20 bg-primary text-primary-foreground'
                    : 'rounded-bl-md border border-primary/10 bg-[hsl(var(--background)/0.72)] text-foreground'
                  }`}
                >
                  {message.role === 'assistant' ? renderAssistantContent(message.content) : message.content}
                </div>
                {message.role === 'assistant' && message.sources && message.sources.length > 0 && (
                  <div className="ml-9 mt-1 flex max-w-[88%] flex-wrap items-center gap-1.5" aria-label="Fontes de dados consultadas">
                    <span className="text-[10px] text-muted-foreground">Consultou:</span>
                    {message.sources.map((source) => (
                      <span key={source} className="rounded-full border border-primary/15 bg-primary/5 px-2 py-0.5 text-[10px] text-muted-foreground">{source}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="flex items-center gap-2 pl-9 text-xs font-medium text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                A preparar uma resposta…
              </div>
            )}
            {error && <p role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
            {messages.length === 1 && (
              <div className="space-y-2 pl-9 pt-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Sugestões para começar</p>
                <div className="flex flex-wrap gap-2">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void send(suggestion)}
                      className="rounded-xl border border-primary/15 bg-[hsl(var(--background)/0.62)] px-3 py-2 text-left text-xs leading-5 text-foreground shadow-sm backdrop-blur-md transition-all hover:border-primary/35 hover:bg-primary/5"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <form onSubmit={submit} className="border-t border-primary/15 bg-[hsl(var(--background)/0.58)] p-4 backdrop-blur-2xl">
            <div className="flex items-end gap-2 rounded-2xl border border-primary/15 bg-[hsl(var(--background)/0.78)] p-2 shadow-inner backdrop-blur-xl focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                rows={2}
                maxLength={2000}
                placeholder="Escreve a tua pergunta…"
                aria-label="Mensagem para o Copilot"
                className="max-h-32 min-h-11 flex-1 resize-y border-0 bg-transparent px-2 py-2 text-sm outline-none ring-0 placeholder:text-muted-foreground focus-visible:ring-0"
              />
              <Button
                type="submit"
                size="icon"
                disabled={sending || !input.trim()}
                aria-label="Enviar mensagem"
                className="mb-0.5 h-10 w-10 shrink-0 rounded-xl shadow-sm"
              >
                <Send className="h-4 w-4" />
              </Button>
            </div>
            <p className="mt-2 px-1 text-[10px] leading-4 text-muted-foreground">
              Para operações financeiras e decisões sensíveis, a confirmação é feita nos controlos oficiais da AgriLink.
            </p>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
};

export default AgriLinkCopilot;
