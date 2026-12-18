import { useParams } from 'react-router-dom';
import { MessageSquare } from 'lucide-react';
import ConversationsList from './ConversationsList';
import Messages from './Messages';
import { FONT, T } from '../lib/brand';

/**
 * Ecrã de mensagens responsivo.
 *  - Telas largas (lg+): grelha de 10 colunas → lista (4) + conversa selecionada (6).
 *  - Telemóvel/tablet: uma coluna de cada vez (lista em /listamensagens, conversa em /messages/:id).
 * Ligar as duas rotas a este componente: /listamensagens e /messages/:id.
 */
const MessagesShell = () => {
  const { id } = useParams<{ id: string }>();

  return (
    <div
      className="flex h-[100dvh] min-w-0 flex-col overflow-hidden lg:grid lg:grid-cols-10"
      style={{ background: T.canvas, fontFamily: FONT }}
    >
      <aside
        aria-label="Conversas"
        className={`min-h-0 min-w-0 flex-1 overflow-hidden lg:col-span-4 lg:flex lg:flex-none ${id ? 'hidden lg:flex' : 'flex'}`}
        style={{ background: T.white }}
      >
        <div className="h-full min-h-0 w-full">
          <ConversationsList embedded selectedId={id} />
        </div>
      </aside>

      <section
        aria-label="Conversa selecionada"
        className={`min-h-0 min-w-0 flex-1 overflow-hidden lg:col-span-6 lg:flex-none ${id ? 'flex flex-col' : 'hidden lg:flex lg:flex-col'}`}
        style={{ background: T.canvas }}
      >
        {id ? (
          <Messages key={id} embedded />
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-8 text-center">
            <span
              className="inline-flex h-16 w-16 items-center justify-center rounded-full"
              style={{ background: T.g50, color: T.g600 }}
            >
              <MessageSquare size={28} aria-hidden="true" />
            </span>
            <p style={{ fontSize: 18, fontWeight: 800, color: T.ink, margin: '16px 0 6px' }}>
              Seleciona uma conversa
            </p>
            <p style={{ fontSize: 14, color: T.muted, maxWidth: 280, margin: 0 }}>
              Escolhe uma conversa na lista para ver as mensagens, ou inicia uma nova com o botão +.
            </p>
          </div>
        )}
      </section>
    </div>
  );
};

export default MessagesShell;
