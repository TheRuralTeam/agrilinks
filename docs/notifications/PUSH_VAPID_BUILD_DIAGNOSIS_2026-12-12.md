# Diagnóstico e correção — Web Push / VAPID (12-12-2026)

## Estado e âmbito

Este documento regista a investigação do erro de activação de notificações Web Push em `https://www.agrilink.ao/notificacoes`, a correcção proposta no build frontend e os critérios de validação.

A intervenção é limitada ao frontend, configuração Vite, CI e documentação. Não altera secrets do Supabase, não gera um novo par VAPID, não modifica subscrições existentes, não envia notificações e não altera dados financeiros ou de produção.

## Sintoma

Ao tentar activar notificações, a interface apresentava `Chave VAPID não configurada`. No código-fonte, a mensagem é emitida quando `import.meta.env.VITE_VAPID_PUBLIC_KEY` é falsy.

O projecto já utiliza:
- `VITE_VAPID_PUBLIC_KEY`: chave pública consumida pelo frontend durante o build Vite.
- `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY`: secrets do lado servidor/Supabase usados para assinar envios Web Push.

A chave pública do frontend tem de corresponder à chave pública derivada da chave privada usada pelo servidor. A chave privada nunca deve ser colocada em variáveis `VITE_*`, no browser, em commits ou em logs.

## Evidências recolhidas no browser

Página analisada: `www.agrilink.ao/notificacoes`.

1. O HTML referenciou o bundle principal `/assets/index-BhUXwEY-.js`, carregado com 288.424 caracteres.
2. O bundle principal não continha os identificadores Push pesquisados. Esta observação, isoladamente, não significava que a funcionalidade estivesse ausente: o Vite/Rollup dividiu o código em chunks.
3. A análise de recursos de performance encontrou o chunk `/assets/Notifications-CJI62hNa.js`, com 18.089 caracteres.
4. Esse chunk continha `pushManager`, `applicationServerKey`, `subscribe`, `VAPID` e a mensagem de configuração ausente. Isto confirmou que a implementação Push estava publicada num chunk separado.
5. O teste de busca por sequências base64url de 80–90 caracteres não encontrou candidatos no chunk. É um indicador limitado, não uma prova definitiva de ausência de chave: o comprimento, codificação ou forma de incorporação pode variar.
6. O nome literal `VITE_VAPID_PUBLIC_KEY` continuava no chunk porque também aparece numa mensagem de erro do código-fonte (`Verifique se VITE_VAPID_PUBLIC_KEY corresponde...`). Portanto, a mera presença desse nome no bundle não demonstra que o Vite deixou a expressão `import.meta.env` por substituir.
7. `import.meta.env` não aparecer no chunk é compatível com a substituição feita pelo Vite durante a compilação.
8. O bundle e os chunks foram servidos com sucesso. Isso não prova, por si só, que o valor de produção foi incorporado correctamente.

## Causa técnica a prevenir

O hook lê a variável no browser em tempo de execução, mas o Vite resolve variáveis `import.meta.env.VITE_*` durante o build. Se a variável não estiver disponível no ambiente de compilação do deployment, o código publicado pode conter um valor vazio/indefinido e a interface apresenta o erro.

A investigação não permite afirmar retrospectivamente qual foi a causa operacional exacta no deployment observado (por exemplo, contexto/environment, deployment/alias, build anterior ou valor vazio). A correcção introduz uma barreira verificável: um build de produção não pode terminar com a variável ausente ou fora do formato esperado.

## Correcção implementada nesta alteração

### 1. Validador partilhado no processo de build

Ficheiro: `scripts/vapid-public-key.mjs`.

Valida sem imprimir nem devolver a chave:
- valor presente e não vazio;
- alfabeto base64url;
- codificação base64url canónica;
- descodificação para exactamente 65 bytes;
- primeiro byte `0x04`, correspondente ao formato de ponto P-256 não comprimido esperado por Web Push.

A validação estrutural não comprova que a chave pública corresponde à chave privada no Supabase. Essa correspondência só pode ser confirmada por uma subscrição/envio controlado depois de todos os gates de segurança.

### 2. Bloqueio fail-closed no Vite

Ficheiro: `vite.config.ts`.

Para `command === "build"` e `mode === "production"`, o Vite valida `VITE_VAPID_PUBLIC_KEY` nos builds locais e nos deployments Vercel de produção. Deployments Vercel Preview ficam isentos desta exigência, porque a chave foi configurada pelo projecto apenas para Production e previews podem não disponibilizar Push. Se a chave estiver ausente ou inválida num build que deva suportar Push, o build termina com erro claro. O valor nunca é impresso.

Não foi adicionado `define` manual para substituir `import.meta.env`: o mecanismo nativo do Vite continua responsável por incorporar a variável.

### 3. Testes automatizados

Ficheiros:
- `scripts/vapid-public-key.test.mjs`
- script npm `test:vapid-config`

Cobrem chave estruturalmente válida, valor ausente, caracteres inválidos, comprimento errado, prefixo errado e codificação não canónica.

### 4. CI

O workflow executa os testes do validador e fornece ao build uma chave pública P-256 fixa de teste. Essa fixture serve exclusivamente para compilar/testar CI; não é a chave AgriLink, não corresponde ao secret privado de produção e nunca deve ser configurada no Vercel ou Supabase.

O workflow não precisa de acesso aos secrets de produção para validar a lógica de build.

## Configuração operacional esperada no Vercel

No projecto Vercel que serve o domínio de produção:
- Nome: `VITE_VAPID_PUBLIC_KEY`
- Ambiente: Production. Configurar Preview apenas se também for necessário testar Push em deployments Preview; o build Preview não é bloqueado quando essa variável não existe.
- Valor: a chave pública já existente e correspondente à chave privada do servidor.
- O valor tem de estar disponível no momento de executar `vite build`; adicionar/editar a variável depois de um build não altera o bundle já criado.
- Criar um novo deployment de produção depois de qualquer alteração da variável.

Não copiar `VAPID_PRIVATE_KEY` para Vercel como variável `VITE_*`. Não colocar a chave privada no frontend.

## Plano de validação pós-merge/deployment

1. Confirmar que CI passa: teste do validador, lint, type-check, testes existentes e build.
2. Confirmar nos logs do Vercel que o build de produção terminou sem o erro de validação.
3. Confirmar o deployment e o alias/domínio efectivamente servidos.
4. Fazer hard refresh e confirmar que o chunk Notifications tem hash novo.
5. Confirmar no browser que a activação já não retorna `Chave VAPID não configurada`.
6. Antes de qualquer subscrição, verificar que a chave pública incorporada é a chave pública que corresponde ao secret privado do servidor, sem expor nenhum dos valores.
7. Só depois de aprovação explícita, executar um único teste controlado de subscrição/entrega. Não repetir notificações enquanto existir o erro HTTP 403 já observado; esse 403 é uma falha posterior e separada da configuração ausente no frontend.

## Riscos e limites conhecidos

- A validação de build verifica presença e formato; não valida a correspondência criptográfica com o secret privado remoto.
- Um HTTP 403 do endpoint push/FCM é independente do erro de variável ausente e requer diagnóstico próprio no provider/subscrição.
- Service worker, permissão do browser, endpoint, chave de autenticação e credenciais do provider continuam a ser camadas distintas.
- A alteração não declara o fluxo de notificações E2E certificado.

## Resultado esperado

A falha deixa de poder passar silenciosamente pelo build de produção: se a chave pública estiver ausente ou malformada no ambiente Vercel usado para compilar, o deployment falha antes de publicar uma aplicação com Push mal configurado. Se o build passar, fica demonstrado que o processo recebeu uma chave com o formato estrutural esperado — não que a entrega ao provider esteja automaticamente validada.
