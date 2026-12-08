# Política de segurança

A segurança da AgriLink protege compradores, fornecedores, motoristas, administradores e parceiros. Agradecemos a divulgação responsável de vulnerabilidades.

## Como reportar

**Não abra uma issue pública para divulgar uma vulnerabilidade.** Utilize os canais privados de contacto de segurança disponibilizados pela organização proprietária do repositório. Se não existir um canal publicado, contacte um administrador do repositório em privado e solicite um meio seguro de comunicação.

Inclua, quando possível:

- Descrição do impacto e dos componentes afectados.
- Passos mínimos para reproduzir o problema, usando apenas contas e dados de teste autorizados.
- Evidência redigida, sem tokens, passwords, dados pessoais ou informação bancária.
- Uma sugestão de mitigação, se conhecida.

Não teste sistemas, contas ou dados de terceiros sem autorização explícita.

## Âmbito de especial cuidado

- Autenticação, sessões e controlo de acesso.
- Row Level Security (RLS), grants, RPCs e Edge Functions do Supabase.
- Fluxos de pagamento, reconciliação e liquidação.
- Comprovativos, documentos e ficheiros privados.
- Localização GPS, entregas e dados de contacto.
- Segredos, webhooks e integrações externas.

## Práticas proibidas durante a investigação

- Exfiltrar, alterar ou eliminar dados.
- Aceder a contas de outros utilizadores.
- Criar transacções ou pagamentos reais.
- Interromper serviços ou executar testes de carga sem autorização.
- Publicar provas de conceito que exponham dados ou permitam exploração antes da correcção.

## Tratamento

A equipa deverá confirmar a recepção, avaliar a severidade, coordenar a correcção e decidir quando a divulgação pública é segura. Não existe um prazo de resposta garantido publicado neste momento.

Esta política não constitui autorização para testar ambientes de produção.