# AgriLink — Design System & Brand Guidelines

**Version:** 1.0.0  
**Status:** Canonical design foundation; incremental screen migration in progress  
**Source of truth:** `design-system/tokens.json`

## 1. Design direction

AgriLink uses a **custom, token-driven design system** for an agricultural marketplace and logistics platform. Its visual language is best described as:

- **Organic minimalism:** warm linen surfaces, restrained agricultural greens, clear typography and generous spacing.
- **Trust-led commerce:** prices, units, availability, identity and transaction status are explicit and easy to scan.
- **Operational clarity:** dashboards and logistics screens prioritize status, ownership, evidence and next action.
- **Responsive, cross-platform consistency:** Web and Mobile share semantic tokens and component behavior while retaining native navigation and interaction conventions.

This is not a direct implementation of Material Design, Bootstrap, Ant Design or Fluent UI. The codebase uses Tailwind CSS, shadcn/ui-style components and Radix primitives on Web, with NativeWind / React Native adaptations on Mobile. The design system is an AgriLink-specific layer above those implementation tools.

## 2. Source-of-truth files

| File | Responsibility |
| --- | --- |
| `design-system/tokens.json` | Canonical brand, semantic, typography, spacing, radius, elevation, controls, icon and breakpoint tokens |
| `design-system/tokens.css` | CSS custom-property adapter generated/maintained from canonical tokens |
| `design-system/components.md` | Cross-platform component contract, states and accessibility behavior |
| `design-system/implementation-status.md` | Screen inventory, implemented foundations and remaining migration work |
| `src/lib/brand.ts` | Web brand-token adapter |
| `src/constants/theme.ts` | Mobile token adapter |
| `tailwind.config.ts` | Web Tailwind theme generated from canonical tokens |
| `src/index.css` | Global CSS, semantic aliases, shell, typography and interaction foundations |

Do not add a second brand palette or redefine shared semantic colors in individual screens. Add or change a canonical token first, then update the adapters and tests.

## 3. Color system

### Brand palette

| Token | Hex | Role |
| --- | --- | --- |
| Brand Primary | `#08803C` | Primary actions, links, focus and brand emphasis |
| Field Green | `#06582C` | Deep agricultural green; strong emphasis and success |
| Sprout | `#6CC24A` | Secondary agricultural accent; use sparingly |
| Amber | `#F2A030` | Warm highlight and warning family |
| Tomato | `#E5482F` | Brand accent for high-attention moments; not a general error token |
| On Primary | `#FFFFFF` | Foreground on primary brand surfaces |

### Text and surfaces

| Token | Hex | Role |
| --- | --- | --- |
| Text Primary | `#1E2A24` | Main text and headings |
| Text Secondary | `#515A53` | Supporting text, metadata and hints |
| Text Disabled | `#69736C` | Disabled or low-emphasis content |
| Canvas | `#FAF8F3` | Warm linen application background |
| Card / Raised / Subtle | `#FAF8F3` | Current canonical surface values; Web shell may apply white card treatment |
| Border Default | `#D7E0D7` | Subtle separators and control borders |
| Border Strong | `#768476` | Stronger boundaries where needed |
| Border Focus | `#08803C` | Focus indication |

### Semantic status colors

| State | Foreground / color | Surface | Text |
| --- | --- | --- | --- |
| Success | `#06582C` on `#FFFFFF` | `#E8F5EC` | `#06582C` |
| Warning | `#F2A030` on `#1E2A24` | `#FFF4D6` | `#1E2A24` |
| Danger | `#A1241B` on `#FFFFFF` | `#FDE8E7` | `#A1241B` |
| Info | `#06582C` on `#FFFFFF` | `#E8F5EC` | `#06582C` |

Rules:
- Never communicate status through color alone; pair it with a label, icon or explanatory text.
- Do not use the Tomato brand accent as a substitute for the semantic Danger token.
- Keep payment states distinct: pending, awaiting bank confirmation, reconciled, blocked, available, paid, rejected and reversed must not collapse into a generic green success badge.
- Preserve contrast; run the repository design-token check when changing color values.

## 4. Typography

**Primary family:** Plus Jakarta Sans  
**Fallback:** system-ui, sans-serif

| Role | Size |
| --- | ---: |
| Display | 48 px |
| H1 | 40 px |
| H2 | 32 px |
| H3 | 24 px |
| Body | 16 px |
| Body Small | 14 px |
| Caption | 12 px |

Weights: 400 regular, 500 medium, 600 semibold, 700 bold, 800 extrabold.

Line heights: tight 1.2, normal 1.5, relaxed 1.7. Tracking: tight -0.02em, normal 0, wide 0.08em.

Usage:
- Use 700–800 for page titles and primary section headings, 600–700 for labels and important values, 400–500 for body copy.
- Use tabular numerals for money, quantities, reference numbers and timestamps where possible.
- Keep labels concise and use sentence case. Avoid all-caps UI labels except compact technical identifiers.

## 5. Spacing and layout

The system is based on a **4 px spacing unit**.

Canonical scale: 0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px.

Guidance:
- 4–8 px: icon/label and dense control spacing.
- 12–16 px: field groups and compact card content.
- 20–24 px: standard card and section padding.
- 32–48 px: major section separation.
- 64 px: spacious page-level separation.

Use a consistent content grid and align page headings, filters, tables and content sections to the same container. Avoid nested cards without a clear hierarchy. Use whitespace and typography before adding borders or decorative effects.

## 6. Shape, elevation and controls

| Token | Value |
| --- | ---: |
| Control radius | 12 px |
| Card radius | 12 px |
| Panel radius | 12 px |
| Pill radius | 999 px |
| Minimum control height | 44 px |
| Minimum touch target | 44 px |
| Default icon size | 20 px |

Elevation:
- None: flat surfaces by default.
- Raised: `0 2px 8px rgba(0,0,0,.08)`.
- Floating: `0 12px 32px rgba(0,0,0,.14)`.

Use elevation to explain layering (menus, sheets, floating actions), not as decoration. Avoid heavy neumorphism, excessive glass effects, large gradients and repeated shadows. The current brand direction is primarily flat, clean and warm.

## 7. Iconography

- Outline icon style.
- Default stroke width: 1.8.
- Default size: 20 px; compact inline icons may use 16 px.
- Use one icon family consistently within a screen.
- Pair unfamiliar icons with visible text.
- Never rely on an icon alone for high-impact actions such as releasing funds, rejecting a beneficiary or cancelling an order.

## 8. Responsive behavior

| Breakpoint token | Width |
| --- | ---: |
| Compact | 360 px |
| Medium | 640 px |
| Expanded | 1024 px |
| Wide | 1280 px |

Web uses responsive layouts, keyboard navigation and visible focus. Mobile uses native navigation, native pickers/sheets where appropriate and safe-area insets. Keep action semantics and content hierarchy consistent; do not force Web hover patterns onto touch devices.

## 9. Component system

The cross-platform component contract is documented in `components.md`. Core concepts:

- Button: primary, secondary, quiet and destructive; idle, pressed/focused, loading and disabled states.
- TextField / SearchField: label, value, hint, validation error and leading icon.
- Select / Quantity / Date / Location: explicit label, unit, bounds and validation.
- ProductCard / ProductMedia: product, price, unit, producer, availability, media and action.
- UserIdentity / Avatar / Verification: identity and explicit verification status.
- StatusLabel / InlineNotice: success, warning, danger and info.
- Tabs / Filter / Sort: selected state and result count.
- ListRow / DataSummary: compact information grouping.
- Dialog / Sheet / Confirmation: clear consequence, confirm/cancel, submitting and error states.
- Empty / Loading / Error / Offline: distinct states with retry or next action.
- NavigationItem / ContextualAction: selected, focus/pressed and disabled states.

All controls require accessible names, visible Web focus, minimum 44 px touch targets, disabled/loading semantics and protection against duplicate submission.

## 10. Product and operational patterns

### Marketplace
- Product imagery is prominent but does not displace product name, quantity, unit, price, location and producer.
- Display currency explicitly as AOA/Kz according to the agreed formatting layer; do not infer units.
- Availability and minimum order quantity must be visible before checkout.

### Orders and delivery
- Show commercial, financial and logistics states as separate dimensions.
- Present a timeline with actor, timestamp, event and evidence.
- Distinguish supplier handover, driver departure, delivery evidence and buyer receipt.

### Payments and finance
- Separate payment intent, buyer proof, independently confirmed bank credit, reconciliation, allocation and payout.
- Never style buyer-uploaded proof as confirmed bank credit.
- Use explicit status, operation reference, amount, beneficiary and timestamp.
- High-risk admin actions require a confirmation step and a clear audit trail.

### Administration
- Prioritize data tables, filters, status, owner, last update and next action.
- Keep sensitive account identifiers masked in general lists; expose full bank details only in authorized secure flows.
- Make creator, reviewer and activator separation visible where relevant.

## 11. Motion and interaction

Token timings: fast 150 ms, normal 250 ms, slow 400 ms. Use motion to communicate state changes and hierarchy, not as ornament. Respect reduced-motion preferences. Provide immediate feedback for actions and preserve user-entered data after recoverable errors.

## 12. Accessibility and quality gates

- Target WCAG 2.2 AA for Web interfaces.
- Normal text contrast target: at least 4.5:1; large text and meaningful UI boundaries must meet applicable contrast requirements.
- Keyboard-operable controls and logical focus order.
- Visible focus state, labels, accessible errors and status announcements.
- Text zoom/scaling without clipped critical content.
- 44 px minimum touch target.
- Reduced motion, safe areas, offline and loading/error states.
- Test at compact, medium, expanded and wide sizes.

The token checker verifies token/adapter consistency and configured contrast. It does not certify every screen or replace manual assistive-technology testing.

## 13. Implementation status and known debt

The token foundation is implemented and consumed by Web and Mobile adapters. Tailwind reads the canonical JSON manifest. The Web shell uses a linen background and a white-card treatment in selected application surfaces. The Mobile app loads Plus Jakarta Sans and uses NativeWind adaptations.

The system is **not yet fully migrated or certified**:
- Some legacy screens still contain inline colors, radii, spacing and typography.
- The global CSS contains compatibility aliases and legacy surface declarations that require controlled consolidation.
- The current `.dark` CSS block retains light-theme values; a complete dark theme is not established by the current token manifest.
- The route inventory in `implementation-status.md` records capability gaps; Web and Mobile do not yet have full feature parity.
- Visual regression, device-level accessibility and responsive acceptance remain necessary.

## 14. Governance

1. Change `tokens.json` first.
2. Update CSS, Tailwind, Web and Mobile adapters.
3. Add/update automated contrast and adapter tests.
4. Update this guide and component contract.
5. Migrate screens by domain; avoid one-off local palette definitions.
6. Review screenshots and interaction states at each supported breakpoint.
7. Do not claim full cross-platform parity or accessibility certification until acceptance checks pass.
