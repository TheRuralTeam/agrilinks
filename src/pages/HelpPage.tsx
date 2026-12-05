import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { FONT, T } from '../lib/brand';

const questions = [
  {
    question: 'Como posso criar uma conta na AgriLink?',
    answer: 'Escolhe Começar, indica o teu perfil e completa o cadastro com os dados solicitados.',
  },
  {
    question: 'Posso usar a plataforma como visitante?',
    answer:
      'Sim. Visitantes podem explorar publicações, pesquisar produtos e consultar perfis públicos. Compras, mensagens e publicação exigem uma conta.',
  },
  {
    question: 'Como funciona o pagamento em garantia?',
    answer:
      'O valor fica retido até a entrega ser confirmada. Só depois a plataforma liberta o pagamento ao fornecedor.',
  },
  {
    question: 'Como acompanho uma entrega?',
    answer:
      'Podes consultar a localização, o estado da rota e a previsão de entrega na área de rastreio.',
  },
  {
    question: 'Posso comprar produtos para entrega imediata?',
    answer:
      'Quando um produto está disponível e qualifica para compra imediata, podes iniciar o pedido depois de criar uma conta.',
  },
  {
    question: 'Como funciona uma compra futura?',
    answer:
      'Podes reservar uma colheita prevista. A quantidade, a data e as condições são confirmadas com o fornecedor.',
  },
  {
    question: 'Quem pode publicar produtos?',
    answer:
      'Contas de fornecedor podem publicar produtos com preço, quantidade, unidade, origem e data de colheita.',
  },
  {
    question: 'Como é calculado o frete?',
    answer:
      'O frete considera a origem, o destino, o peso ou a quantidade e a rota disponível. O valor é confirmado pela equipa logística.',
  },
  {
    question: 'A minha informação está protegida?',
    answer:
      'Os dados públicos são separados dos dados privados da conta, dos pagamentos e dos contactos administrativos.',
  },
];

export default function HelpPage() {
  return (
    <main
      style={{
        minHeight: '100vh',
        padding: '32px 20px 64px',
        background: T.canvas,
        color: T.ink,
        fontFamily: FONT,
      }}
    >
      <div style={{ width: 'min(760px, 100%)', margin: '0 auto' }}>
        <Link
          to="/app"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            minHeight: 44,
            color: T.g600,
            fontWeight: 700,
            textDecoration: 'none',
          }}
        >
          <ArrowLeft size={18} aria-hidden="true" />
          Voltar à AgriLink
        </Link>
        <h1 style={{ margin: '28px 0 8px', fontSize: 'clamp(32px, 6vw, 48px)', lineHeight: 1.1 }}>
          Ajuda
        </h1>
        <p style={{ margin: '0 0 28px', color: T.mid, lineHeight: 1.6 }}>
          Respostas rápidas sobre contas, negociação, pagamentos e entregas. Se precisares de mais
          ajuda, escreve para{' '}
          <a href="mailto:contacto@agrilink.ao" style={{ color: T.g600, fontWeight: 700 }}>
            contacto@agrilink.ao
          </a>
          .
        </p>
        <div style={{ display: 'grid', gap: 10 }}>
          {questions.map(({ question, answer }) => (
            <details
              key={question}
              style={{
                padding: '0 18px',
                border: `1px solid ${T.rule}`,
                borderRadius: 12,
                background: T.white,
              }}
            >
              <summary
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  minHeight: 58,
                  cursor: 'pointer',
                  fontWeight: 700,
                  lineHeight: 1.4,
                }}
              >
                {question}
              </summary>
              <p style={{ margin: '0 0 18px', color: T.mid, lineHeight: 1.65 }}>{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </main>
  );
}
