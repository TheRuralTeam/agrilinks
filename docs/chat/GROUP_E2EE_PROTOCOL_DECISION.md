# Decisão técnica — E2EE para grupos AgriLink

**Estado:** não aprovado para produção; avaliação documentada em 12-12-2026.

## Requisito

Os grupos têm de manter E2EE integral. O servidor pode transportar ciphertext, KeyPackages, Welcome e commits MLS, mas não pode possuir chaves de grupo nem plaintext. A remoção de um membro deve impedir que esse membro descifre épocas posteriores. Novos membros não devem obter automaticamente o histórico anterior, salvo uma operação explícita e autorizada.

## Protocolo de referência

Usar Messaging Layer Security (MLS), padronizado no RFC 9420, em vez de criar uma criptografia de grupo proprietária.

Referências:
- RFC 9420: https://www.rfc-editor.org/rfc/rfc9420
- Registo IANA de MLS e cipher suites: https://www.iana.org/assignments/mls

## Avaliação inicial de implementações

### OpenMLS (Rust, possível WebAssembly)
- Projeto mantido por Phoenix R&D e Cryspen; biblioteca Rust para MLS.
- O projeto declara suporte a compilação para WebAssembly, mas a documentação de plataformas distingue targets WASM construídos em CI de targets suportados/testados.
- A integração no browser exigiria wrapper WASM próprio, persistência de estado local, gestão de KeyPackages/credenciais e testes de interoperabilidade.
- Referências: https://openmls.tech/ e https://github.com/openmls/openmls

### ts-mls (TypeScript)
- Tem implementação TypeScript para browser e Node e API de alto nível.
- **Não aprovado para produção nesta avaliação.** A própria política declara ausência de auditoria profissional e recomenda revisão independente.
- A página Security do projeto apresenta vários advisories publicados em novembro de 2026, incluindo um High relativo a retenção de segredos de ratchet e outros problemas de validação/gestão de epochs.
- Não adicionar a dependência nem basear a segurança dos grupos nesta implementação até que os advisories relevantes estejam corrigidos, exista revisão independente e os testes MLS/interoperabilidade sejam aprovados.
- Referências: https://github.com/LukaJCB/ts-mls e https://github.com/LukaJCB/ts-mls/security

## Decisão

1. Não introduzir uma implementação MLS experimental como feature de produção nesta PR.
2. Não reutilizar o ECDH pairwise atual como criptografia de grupo.
3. Manter grupos E2EE bloqueados até existir implementação com estado de segurança aceitável, revisão independente e testes de conformidade/interoperabilidade.
4. Antes de ativar grupos, definir:
   - identidade e credenciais autenticadas por dispositivo;
   - ciclo de vida e expiração de KeyPackages;
   - criação do grupo e entrega de Welcome;
   - serialização e transporte de MLS proposals/commits/application messages;
   - persistência cifrada do estado MLS local, com rollback/fork protection;
   - rotação de época e remoção efetiva de membros;
   - política de histórico para novos membros;
   - recuperação de estado e comportamento multi-dispositivo;
   - limites de tamanho, rate limits e proteção contra replay/DoS;
   - testes de vectors, interop, remoção de membros e forward secrecy.

## Critérios de aprovação

- Não existe chave de grupo ou plaintext no servidor.
- Membro removido não consegue descifrar mensagens posteriores à remoção.
- Novos membros não descifram épocas anteriores sem concessão explícita.
- Testes de conformidade MLS e interoperabilidade com pelo menos outra implementação.
- Persistência local resistente a perda/rollback de estado.
- Auditoria/revisão independente dos fluxos críticos e de gestão de chaves.
- CI, migration replay e testes E2E com contas de teste passam.

**Conclusão:** a arquitetura-alvo é MLS, mas a disponibilidade de uma biblioteca não equivale a segurança de produção. A decisão de não ativar grupos nesta fase protege a prioridade E2EE do AgriLink.
