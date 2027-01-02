import React, { FormEvent, useEffect, useRef, useState } from 'react';
import { Bot, Loader2, Send, Sparkles } from 'lucide-react';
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

type ChatMessage = { role: 'user' | 'assistant'; content: string };

const suggestionsByRole: Record<string, string[]> = {
  comprador: ['Como faço uma encomenda?', 'Como acompanho uma entrega?', 'Como funciona o pagamento?'],
  agricultor: ['Como publico um produto?', 'Como acompanho as minhas encomendas?', 'Como recebo o pagamento?'],
  produtor: ['Como publico um produto?', 'Como acompanho as minhas encomendas?', 'Como recebo o pagamento?'],
  motorista: ['Como aceito um serviço de transporte?', 'Como actualizo uma entrega?', 'Como vejo os meus serviços?'],
  agente: ['Como funciona a AgriLink?', 'Como acompanho uma operação?', 'Onde encontro ajuda?'],
  admin: ['Como funciona a gestão de operações?', 'Como consulto as ferramentas administrativas?', 'Quais são os controlos de segurança?'],
};

const welcome = 'Olá! Sou o Copilot da AgriLink. Posso ajudar-te a utilizar a plataforma e a compreender os próximos passos das tuas operações.';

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
      if (invokeError) throw invokeError;
      if (typeof data?.reply !== 'string' || !data.reply.trim()) {
        throw new Error('O assistente não conseguiu preparar uma resposta.');
      }
      setMessages((current) => [...current, { role: 'assistant', content: data.reply }]);
    } catch (err) {
      console.error('Falha no AgriLink Copilot:', err);
      setError('Não foi possível obter resposta agora. Verifica a ligação e tenta novamente.');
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
        className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-4 z-40 h-12 rounded-full px-4 shadow-md sm:bottom-6"
      >
        <Sparkles className="h-4 w-4" />
        Copilot
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b px-5 py-4 pr-14 text-left">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Bot className="h-5 w-5" />
              </span>
              <div>
                <SheetTitle>AgriLink Copilot</SheetTitle>
                <SheetDescription>Assistente da plataforma</SheetDescription>
              </div>
            </div>
          </SheetHeader>
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
            {messages.map((message, index) => (
              <div key={index} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-3 text-sm leading-6 ${message.role === 'user' ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md bg-muted text-foreground'}`}>
                  {message.content}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> A preparar resposta…
              </div>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            {messages.length === 1 && (
              <div className="flex flex-wrap gap-2 pt-2">
                {suggestions.map((suggestion) => (
                  <button key={suggestion} type="button" onClick={() => void send(suggestion)} className="rounded-full border border-border px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-muted">
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
          </div>
          <form onSubmit={submit} className="border-t bg-background p-4">
            <div className="flex items-end gap-2">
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
                className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-input bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button type="submit" size="icon" disabled={sending || !input.trim()} aria-label="Enviar mensagem">
                <Send className="h-4 w-4" />
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">As respostas podem conter erros. Confirma sempre informações financeiras e decisões importantes.</p>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
};

export default AgriLinkCopilot;
