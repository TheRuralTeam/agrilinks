# AgriLink — Mobile Design Guidelines

## 1. Objetivo

Manter identidade e semântica comercial iguais à web, respeitando padrões Android/iOS. Consumir design-system/tokens.json ou pacote partilhado gerado; não criar paleta paralela.

## 2. Estado de auditoria

design-system/implementation-status.md no repositório web regista contrato de componentes e inventário de rotas web/mobile. Esta passagem não inspecionou TheRuralTeam/mobileagri. Portanto não certifica tokens, navegação, versão Expo, bibliotecas, paridade funcional ou build móvel. Revalidar rotas e contratos no código mobile atual.

## 3. Regras visuais

- Plus Jakarta Sans e tokens de marca do manifesto.
- Alvos de toque mínimos 44 px; 48 dp quando ergonomicamente adequado.
- Safe area, teclado, notch, orientação e gesto de voltar.
- Texto escalável, labels persistentes, erros junto aos campos.
- Tabelas convertidas em listas/linhas; não comprimir layout desktop.
- Bottom navigation limitada aos destinos principais por perfil.
- Respeitar status bar, navegação nativa, contraste e reduced motion.
- Estados offline/loading/error/success explícitos; dados em cache não devem parecer atuais.
- Pedir permissões de localização, câmara, ficheiros e notificações no contexto de uso.

## 4. Paridade

Manter matriz Web/Mobile para autenticação, marketplace, pesquisa, detalhe, publicação, carrinho, cotações, encomendas, pagamentos, comprovativos, cargas, tracking, prova de entrega, mensagens, notificações, perfil e suporte.

Paridade significa mesmas regras, dados, permissões, estados e resultados; não telas idênticas. Se uma ação não existe numa plataforma, informar claramente e nunca simular sucesso.

## 5. Testes

Testar Android físico/emulador e iOS em simulador/dispositivo quando disponível. Validar ecrãs pequenos, densidades, teclado, rotação, offline, retomada, permissões negadas, notificações, uploads e deep links. Comparar capturas com dados e estado equivalentes.

## 6. Build e release

Registar versões Expo/React Native, SDK, runtime, plugins, permissões, signing, canais e variáveis. Separar builds dev/preview/production. Não declarar iOS validado sem execução em simulador ou dispositivo iOS suportado.

## 7. Próxima auditoria mobile

Abrir repositório, identificar branch/commit, conferir manifesto e adapters, inventariar componentes/rotas, comparar chamadas Supabase/Edge Functions e produzir matriz de paridade. Só depois fechar arquitetura multiplataforma.
