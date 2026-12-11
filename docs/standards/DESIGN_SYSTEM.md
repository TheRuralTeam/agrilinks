# AgriLink — Design System oficial

**Fonte canónica:** design-system/tokens.json (v1.0.0).  
**Adapters:** design-system/tokens.css, tailwind.config.ts e src/index.css.  
**Contrato:** design-system/components.md.

## 1. Decisão de identidade

O manifesto existente no repositório é a referência oficial inicial. A paleta proposta anteriormente na conversa (#176B45, Inter, etc.) era apenas uma sugestão e não substitui a implementação real. Não alterar a identidade sem aprovação e migração completa.

## 2. Tokens efetivamente observados

| Token | Valor |
|---|---|
| Brand primary | #08803C |
| Brand field | #06582C |
| Brand sprout | #6CC24A |
| Brand amber | #F2A030 |
| Brand tomato | #E5482F |
| On primary | #FFFFFF |
| Text primary | #1E2A24 |
| Text secondary | #515A53 |
| Text disabled | #69736C |
| Canvas/card/raised/subtle | #FAF8F3 |
| Border default | #D7E0D7 |
| Border strong | #768476 |
| Success | #06582C |
| Warning | #F2A030 |
| Danger | #A1241B |
| Info | #06582C |
| Font | Plus Jakarta Sans |
| Spacing | base 4 px; escala 0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px |
| Radius | control/card/panel 12 px; pill 999 px |
| Controls | altura mínima 44 px; alvo de toque 44 px |
| Icons | outline, stroke 1.8, tamanho padrão 20 px |
| Breakpoints | compact 360, medium 640, expanded 1024, wide 1280 px |

Tipografia: pesos 400, 500, 600, 700, 800; line-height 1.2, 1.5 e 1.7; escala display 48, h1 40, h2 32, h3 24, body 16, bodySmall 14 e caption 12 px.

## 3. Semântica

- Primary: ações prioritárias e identidade.
- Field: variante escura para contraste.
- Sprout: acento de marca, não substitui automaticamente sucesso.
- Amber: aviso; usar foreground escuro.
- Tomato: acento visual; não equivale automaticamente a erro.
- Success/warning/danger/info: texto e ícone acompanham a cor.
- Canvas: linho claro #FAF8F3; não assumir branco como fundo universal.

## 4. Componentes e estados

O contrato existente define Button, TextField/SearchField, Select/Quantity/Date/Location, ProductCard, UserIdentity, StatusLabel, Tabs/Filter/Sort, ListRow/DataSummary, Dialog/Sheet/Confirmation, Empty/Loading/Error/Offline e NavigationItem.

Todo controlo deve ter nome acessível, foco visível na web, estado pressed nativo, alvo mínimo 44 px, estado disabled/loading anunciado, prevenção de duplo submit e erro textual associado ao campo. Não duplicar componentes antes de pesquisar src/components/ui, src/components, src/features e o cliente móvel.

## 5. Ícones, imagens e motion

O package contém lucide-react e Font Awesome. Norma para novos componentes: preferir Lucide; manter componentes existentes até migração planeada. Ícones funcionais precisam de nome acessível. Imagens de produtos devem representar dados reais, não inventar stock ou disponibilidade. Respeitar prefers-reduced-motion.

## 6. Acessibilidade

Objetivo WCAG 2.2 AA; não declarar certificação sem auditoria. Testar contraste, teclado, foco, labels, erros, semântica, leitores de ecrã, zoom 200%, texto ampliado, toque e movimento reduzido.

## 7. Inconsistências observadas a resolver

1. tokens.json declara tema light, mas Tailwind ativa classe dark e src/index.css define .dark com os mesmos valores claros. Decidir se dark mode existe; não anunciar suporte antes de tokens reais e testes.
2. Canvas/card/raised/subtle são todos #FAF8F3. Confirmar se a falta de hierarquia de superfície é intencional.
3. tokens.css contém adapter literal e src/index.css contém HSL paralelos. design:check existe; torná-lo gate obrigatório e verificar consumidores/aliases.
4. Tailwind mapeia vários raios para o mesmo radius card; validar intenção.
5. Breakpoints customizados coexistem com breakpoints padrão Tailwind. Documentar mapeamento e evitar mistura acidental.
6. Lucide e Font Awesome coexistem; padronizar novos componentes e migrar incrementalmente.
7. components.md é contrato, não catálogo exaustivo. Criar inventário com caminho, uso, props, estados e owner.

## 8. Alteração de tokens

Atualizar manifesto, adapters e consumidores; executar npm run design:check, lint, type-check, testes e build; validar capturas e acessibilidade; atualizar documentação e justificar migração. Não editar apenas CSS de um módulo para redefinir marca.

## 9. Estado

A fundação está versionada. design-system/implementation-status.md declara expressamente que não é migração visual completa nem certificação de acessibilidade. Manter essa distinção até haver evidência.
