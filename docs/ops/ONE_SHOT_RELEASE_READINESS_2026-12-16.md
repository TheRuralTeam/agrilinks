# AgriLink — prontidão para publicação única

**Data da verificação:** 16-12-2026  
**Branch de integração em preparação:** `fix/p2p-bank-account-submission-ui-20261216`  
**Base:** `main` em `6e2a4619b45a3991a32d41cb3296f861eadee4ec`

## Estado do código-base

A `main` está estável nos checks consultados neste commit:

- `CI`: sucesso.
- Reconstrução da base de dados desde zero: sucesso.
- Testes SQL isolados do marketplace: sucesso.
- Build e análise TypeScript/JavaScript: sucesso.
- Análise das GitHub Actions: sucesso.

Isto valida o commit-base, não valida automaticamente os commits desta branch de integração.

## Alterações desta branch

- Liga a interface P2P à RPC já existente `submit_p2p_beneficiary_bank_account`.
- Mostra separadamente conta pendente de revisão e conta bancária verificada; a interface não apresenta dados completos da conta.
- Exige candidatura aprovada, consentimento registado e titular igual ao nome legal aprovado.
- Valida o limite por operação como inteiro AOA e impede nova submissão enquanto existir conta pendente.
- Restaura o ficheiro-fonte da migration `20261216133744_allow_p2p_bank_submission_and_review_before_operator_activation.sql`, cujo registo já existe no ledger de produção. Não voltar a aplicá-la em produção.
- Acrescenta teste SQL de contrato para submissão, revisão independente, permissões e gates de KYC.

O teste SQL foi executado contra o Supabase de produção em transacção de leitura/rollback e passou. A migration não foi reaplicada. A compilação e os testes de frontend desta branch ainda carecem de CI completo.

## Funcionalidades confirmadas na main — não duplicar

A revisão de código confirmou que a `main` já contém as funcionalidades relevantes que aparecem nas branches antigas de chat e marketplace:

- Chat directo com respostas, apagar para mim/todos, pré-visualização de áudio e gravações até quatro minutos.
- Migration de eliminação de anexos, Edge Functions de limpeza e worker agendado.
- Propostas de frete e aprovação pelo fornecedor no fluxo do marketplace.
- Revisão de custódia institucional no módulo de contas bancárias.
- Snapshot de unidade comercial nas pré-compras.

As PRs #129, #130, #131, #133, #135 e #136 não devem ser fundidas integralmente por rotina: várias têm base antiga, alterações já presentes na main ou diferenças que exigem cherry-pick selectivo. A PR #131 tem os dois ficheiros alterados idênticos aos da main. A PR #135/#136 contém versões antigas de ficheiros que já evoluíram na main.

## Estado operacional observado no Supabase

- Onboarding P2P e método de banco manual estão activos.
- Existem candidaturas P2P pendentes; ainda não há operadores activos.
- Existem beneficiários de payout pendentes de validação.
- Não havia operações P2P, alocações de pagamento ou settlements de frete disponíveis para um ensaio E2E financeiro real.
- O worker de limpeza de anexos e o cron estão activos; os pedidos recentes ao worker responderam HTTP 200.
- A fila de push conserva falhas históricas; o último registo falhado observado é de 12-12-2026. Há diagnósticos HTTP 403 e respostas de provider não esperadas. Os registos não devem ser reenviados em massa, para evitar notificações duplicadas.
- A outbox de email conserva falhas históricas: sete por domínio `agrilink.ao` não verificado no Resend e duas por destinatário não encontrado. A verificação DNS do domínio é uma dependência operacional externa.
- O E2EE de grupos continua bloqueado até spike MLS, auditoria independente e gates de segurança. Não activar grupos experimentais.

## Gates ainda obrigatórios antes da publicação única

1. Executar CI completo nesta branch: npm audit, type-check, testes unitários, build, Deno checks e clean replay.
2. Fazer revisão de código da migration restaurada e confirmar que o seu conteúdo corresponde ao estado remoto; não executar `migration repair` nem reset em produção.
3. Fazer backup lógico actual, verificar checksum e executar restore drill numa base descartável. O último `pg_dump` read-only conhecido foi de 05-12-2026 e não substitui um backup actual com ensaio de restauro.
4. Fechar a reconciliação do ledger remoto com as migrations versionadas e nomes históricos, preservando a ordem e sem inventar migrations vazias.
5. Fazer E2E com contas de teste distintas para candidatura P2P, consentimento, submissão bancária, revisão independente, KYC mais recente e activação. Não contornar KYC nem aprovar contas reais sem evidência.
6. Fazer E2E financeiro com pagamento confirmado independentemente, alocações idempotentes, prova de entrega, reconciliação e payout. A prova enviada pelo comprador, isoladamente, nunca liberta fundos.
7. Validar envio real de push e email com destinatários de teste, sem reutilizar ou reenviar a fila histórica. Corrigir a verificação do domínio Resend e confirmar a configuração pública VAPID da Vercel com o par privado mantido apenas no Supabase.
8. Revalidar estado e limite de publicação da Vercel antes da janela de release.

## Regra de publicação

Nenhum deploy de produção ou aplicação adicional de migrations está autorizado nesta fase. Depois de todos os gates passarem, consolidar o código numa única PR/release, executar a validação final e pedir confirmação explícita antes de publicar uma única vez.
