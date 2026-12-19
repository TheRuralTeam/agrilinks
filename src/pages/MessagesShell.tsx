import { useParams } from 'react-router-dom';
import { MessageSquare } from 'lucide-react';
import ConversationsList from './ConversationsList';
import Messages from './Messages';
import { FONT, T } from '../lib/brand';

const MessagesShell = () => {
  const { id } = useParams<{ id: string }>();

  return (
    <div
      className="flex h-[100dvh] w-full flex-col overflow-hidden lg:grid lg:grid-cols-[minmax(320px,30%)_minmax(0,1fr)]"
      style={{ background: T.canvas, fontFamily: FONT }}
    >
      <aside
        aria-label="Conversas"
        className={`min-h-0 min-w-0 flex-1 overflow-hidden lg:flex lg:flex-none ${id ? 'hidden' : 'flex'}`}
        style={{ background: T.white }}
      >
        <div className="h-full min-h-0 w-full min-w-0">
          <ConversationsList embedded selectedId={id} />
        </div>
      </aside>

      <section
        aria-label="Conversa selecionada"
        className={`min-h-0 min-w-0 flex-1 overflow-hidden lg:flex lg:flex-col lg:flex-none ${id ? 'flex flex-col' : 'hidden'}`}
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
