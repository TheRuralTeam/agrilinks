# Decisão técnica — E2EE para grupos AgriLink

**Estado:** protocolo escolhido para protótipo isolado; ainda não aprovado para produção.
**Última revisão:** 13-12-2026.

## Requisito inegociável

Os grupos têm de manter E2EE integral. O servidor pode transportar ciphertext MLS, KeyPackages, Welcome e commits, mas nunca deve possuir chaves privadas, segredos de grupo ou plaintext. A identidade criptográfica é por **dispositivo**, não apenas por conta.

## Protocolo

Adotar **Messaging Layer Security (MLS), RFC 9420**, e a arquitetura complementar RFC 9750. Não criar criptografia de grupo proprietária e não reutilizar ECDH pairwise como se fosse criptografia de grupo.

MLS fornece evolução assíncrona de grupos, forward secrecy e post-compromise security. A aplicação continua responsável por autenticação/credenciais, entrega, persistência de estado, política de histórico e gestão de dispositivos. Referências: [RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html), [RFC 9750](https://www.rfc-editor.org/rfc/rfc9750.html).

## Avaliação de implementações (13-12-2026)

### Candidata principal: OpenMLS 0.10.0

- Projeto Rust mantido por Phoenix R&D e Cryspen; implementação MLS com suporte de compilação WASM.
- O guia WASM requer runtime com APIs JavaScript para aleatoriedade segura e tempo (web_sys).
- O release 0.10.0 foi publicado em 23-11-2026 e introduz modo async de storage. A release notes mais recente também contém correções ainda não publicadas relacionadas com limpeza de chaves privadas de epochs anteriores e update leaf nodes.
- A equipa publicou resultados de auditoria independente SRLabs em 27-05-2026: oito findings, um High; sete correções foram publicadas e o finding Low restante estava em tratamento nessa data.
- **Decisão:** OpenMLS é a candidata prioritária para um spike WASM isolado, mas não está aprovada para produção nesta data. É necessário confirmar o estado do finding Low, analisar o relatório completo, confirmar que os fixes relevantes estão numa release estável e não depender de código unreleased. O target WASM ser compilável não prova que o bundle browser foi testado funcionalmente.
- A escolha do crypto provider é gate separado: não usar provider marcado experimental para produção. Confirmar compatibilidade do provider escolhido com WASM e browsers suportados.

Fontes:
- [OpenMLS releases/changelog](https://github.com/openmls/openmls/blob/main/CHANGELOG.md)
- [OpenMLS WASM guide](https://book.openmls.tech/user_manual/wasm.html)
- [OpenMLS independent audit update — SRLabs, 27-05-2026](https://blog.phoenixrd.com/openmls-independent-security-audit/)
- [OpenMLS repository](https://github.com/openmls/openmls)

### Alternativa: mls-rs

- Implementa RFC 9420 e anuncia suporte WASM, armazenamento configurável e testes de interoperabilidade.
- A documentação declara que ainda não recebeu auditoria de segurança completa por terceiro.
- Não é a primeira escolha para produção sem auditoria independente e validação browser equivalente.
- Fonte: [AWS Labs mls-rs](https://github.com/awslabs/mls-rs).

### ts-mls

- Não aprovado para produção nesta avaliação. Não adicionar como dependência do cliente sem rever advisories, maturidade e auditoria independente.
- A decisão anterior de bloquear a dependência mantém-se até revisão técnica atualizada.

## Plano de protótipo — sem ativar grupos no produto

1. Criar pacote Rust/WASM isolado, sem ligação ao Supabase de produção e sem tocar no E2EE atual de conversas diretas.
2. Fixar versões estáveis e hashes de dependências; gerar SBOM e executar auditoria de advisories.
3. Definir uma suite mínima e explícita de cipher suites interoperáveis, começando por uma suite RFC 9420 recomendada e suportada pelo provider estável escolhido.
4. Implementar identidade e credenciais assinadas por dispositivo; cada browser/dispositivo tem o seu próprio leaf MLS e material privado local.
5. Definir KeyPackage lifecycle, expiração, consumo único e prevenção de replay.
6. Persistir estado MLS local cifrado, com escrita atómica, controlo de epoch, proteção contra rollback/fork e recuperação de falhas.
7. Definir transporte opaco para KeyPackages, Welcome, Proposal, Commit e PrivateMessage. O servidor valida apenas envelope, autorização e limites; nunca descifra conteúdo.
8. Testar Add, Remove, Update, SelfUpdate, Welcome, Commit, rejoin, dispositivo perdido, revogação e concorrência de commits.
9. Quando um dispositivo é removido, todos os membros restantes devem processar o Commit de remoção e avançar de epoch. O dispositivo removido não pode descifrar mensagens posteriores.
10. Novos membros só recebem o estado/Welcome da epoch autorizada; não recebem epochs anteriores nem histórico antigo por defeito.
11. Validar vectors RFC, interop real com pelo menos uma implementação MLS independente e E2E entre browsers/dispositivos.
12. Obter revisão criptográfica independente do wrapper, do armazenamento e do protocolo de identidade/credenciais antes de qualquer ativação.

## Gestão de dispositivos e revogação

- Conta AgriLink e dispositivo criptográfico são entidades distintas.
- Um novo dispositivo não herda automaticamente a chave privada de outro dispositivo.
- Aprovação de novo dispositivo tem de ser autenticada por um dispositivo já confiável ou por recuperação explicitamente desenhada; não confiar apenas na sessão Supabase.
- Revogar um dispositivo implica remover o leaf correspondente por Commit MLS, rodar a epoch e invalidar o acesso futuro.
- O histórico já recebido por um dispositivo comprometido não pode ser apagado retroativamente. A garantia é sobre epochs futuras, não sobre dados previamente copiados.
- Perda de estado local não pode ser resolvida inventando ou regenerando silenciosamente segredos.

## Gates para aprovação de produção

- Auditoria externa e findings resolvidos/documentados.
- Nenhuma chave privada, plaintext ou estado secreto no servidor, logs, analytics ou push.
- Interoperabilidade RFC 9420 verificada.
- Remoção de membros/dispositivos e forward secrecy comprovadas por testes.
- Persistência segura contra corrupção, rollback e commits concorrentes.
- Multi-device, recuperação e expiração de KeyPackages testadas.
- CI, browser matrix, E2E com pelo menos três identidades e revisão humana de segurança aprovados.

**Conclusão:** OpenMLS 0.10.0 é a candidata para spike técnico, não uma aprovação automática. Grupos permanecem desativados até todos os gates acima passarem. Nenhuma dependência MLS foi adicionada ao runtime de produção.
