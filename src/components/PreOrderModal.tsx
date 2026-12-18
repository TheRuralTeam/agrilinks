import type { FocusEvent } from 'react';
import {
  Bell,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Minus,
  Package,
  Plus,
  ShoppingCart,
} from 'lucide-react';
import type { Product } from './ProductCard';
import LocationAutocomplete from './LocationAutocomplete';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { isAvailableForImmediatePurchase } from '../features/products/purchaseTiming';
import { FONT, R, T } from '../lib/brand';

/* Mesmo âmbar do ProductCard */
const AMBER = '#F2A030';
const AMBER_SOFT = '#FDF0DC';
const AMBER_TEXT = '#7A4A06';

type DeliveryCoordinates = { latitude: number; longitude: number } | null;

interface PreOrderModalProps {
  variant: 'home' | 'search';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: Product | null;
  quantity: number;
  onQuantityChange: (quantity: number) => void;
  location: string;
  onLocationChange: (location: string) => void;
  onDeliveryCoordinatesChange: (coordinates: DeliveryCoordinates) => void;
  quantityError?: string | null;
  canSubmit?: boolean;
  isSubmitting?: boolean;
  onSubmit: () => void | Promise<unknown>;
}

const money = (value: number) =>
  `${Number(value).toLocaleString('pt-AO', { maximumFractionDigits: 2 })} Kz`;

const harvestShort = (value?: string | null) => {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}` : 'por confirmar';
};

const stepBtn = (disabled: boolean): React.CSSProperties => ({
  width: 48,
  height: 48,
  borderRadius: R.button,
  border: 0,
  background: T.g50,
  color: T.g900,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: disabled ? 'not-allowed' : 'pointer',
  opacity: disabled ? 0.45 : 1,
  flexShrink: 0,
});

const chipBtn: React.CSSProperties = {
  minHeight: 34,
  padding: '0 12px',
  borderRadius: 999,
  border: 0,
  background: T.g50,
  color: T.g900,
  fontFamily: 'inherit',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
};

const PreOrderModal = ({
  variant,
  open,
  onOpenChange,
  product,
  quantity,
  onQuantityChange,
  location,
  onLocationChange,
  onDeliveryCoordinatesChange,
  quantityError,
  canSubmit = true,
  isSubmitting = false,
  onSubmit,
}: PreOrderModalProps) => {
  const isHome = variant === 'home';
  const unit = product?.sale_unit || 'kg';
  const price = product?.price ?? 0;
  const available = Number(product?.quantity ?? 0);
  const minQty = product?.min_order_quantity ?? 1;
  const subtotal = (quantity || 0) * price;
  const availableNow = product ? isAvailableForImmediatePurchase(product.harvest_date) : true;
  const photo = product?.photos?.find(Boolean);
  const submitDisabled = !canSubmit || isSubmitting;

  const setFocusBorder = (event: FocusEvent<HTMLInputElement>, focused: boolean) => {
    event.currentTarget.style.borderColor = focused ? T.g600 : 'transparent';
  };

  const clamp = (value: number) => Math.min(Math.max(value, minQty), available || value);

  const ctaBg = availableNow ? T.g600 : AMBER;
  const ctaFg = availableNow ? T.white : T.ink;
  const ctaLabel = isSubmitting ? 'A enviar…' : isHome ? 'Enviar pedido' : 'Enviar pré-compra';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="[&>button]:top-3 [&>button]:right-3 [&>button]:z-10 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:bg-[#F4F1EA] [&>button]:text-[inherit] [&>button]:opacity-100"
        style={{
          width: 'min(520px, calc(100vw - 24px))',
          maxWidth: 520,
          maxHeight: 'calc(100dvh - 24px)',
          padding: 0,
          gap: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          borderRadius: R.md,
          border: 0,
          boxShadow: 'none',
          background: T.white,
          fontFamily: FONT,
        }}
      >
        <DialogDescription className="sr-only">
          {`Indique a quantidade e o local de entrega de ${product?.product_type ?? 'produto'}.`}
        </DialogDescription>

        {/* Cabeçalho: miniatura, produto, produtor e preço (como o card) */}
        <div style={{ padding: '20px 64px 16px 20px', background: T.white }}>
          <DialogTitle
            style={{
              margin: 0,
              color: T.g600,
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: '.08em',
              textTransform: 'uppercase',
            }}
          >
            {isHome ? 'Confirmar pedido' : 'Pré-compra'}
          </DialogTitle>

          <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 12 }}>
            <div
              style={{
                width: 72,
                height: 72,
                borderRadius: R.md,
                overflow: 'hidden',
                background: T.g50,
                color: T.g600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {photo ? (
                <img
                  src={photo}
                  alt={product?.product_type ?? ''}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                <Package size={26} aria-hidden="true" />
              )}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: 18,
                  fontWeight: 800,
                  color: T.ink,
                  letterSpacing: '-0.02em',
                  lineHeight: 1.25,
                  overflowWrap: 'anywhere',
                }}
              >
                {product?.product_type}
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: T.mid, fontWeight: 600 }}>
                {product?.farmer_name}
              </p>
              <div style={{ marginTop: 4 }}>
                <span
                  style={{ fontSize: 17, fontWeight: 800, color: T.ink, letterSpacing: '-0.02em' }}
                >
                  {money(price)}
                </span>
                <span style={{ fontSize: 13, color: T.mid }}> / {unit}</span>
              </div>
            </div>
          </div>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              marginTop: 12,
              padding: '4px 10px',
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
              background: availableNow ? T.g50 : AMBER_SOFT,
              color: availableNow ? T.g900 : AMBER_TEXT,
            }}
          >
            {availableNow ? (
              <CheckCircle2 size={13} aria-hidden="true" />
            ) : (
              <CalendarDays size={13} aria-hidden="true" />
            )}
            {availableNow ? 'Disponível agora' : `Colheita ${harvestShort(product?.harvest_date)}`}
          </span>
        </div>

        {/* Corpo */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            padding: '4px 20px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            background: T.white,
          }}
        >
          <div
            style={{
              display: 'flex',
              gap: 10,
              padding: '12px 14px',
              borderRadius: R.md,
              background: T.g50,
            }}
          >
            <Bell
              size={16}
              color={T.g600}
              aria-hidden="true"
              style={{ flexShrink: 0, marginTop: 2 }}
            />
            <p style={{ margin: 0, fontSize: 13.5, color: T.muted, lineHeight: 1.55 }}>
              {isHome
                ? 'Este pedido inclui só este produto. Reservamos o stock por 15 minutos. Depois de o fornecedor confirmar, calculamos o frete e mostramos como pagar.'
                : 'Preencha os dados para solicitar a pré-compra deste produto.'}
            </p>
          </div>

          {/* Quantidade */}
          <div style={{ display: 'grid', gap: 8 }}>
            <label htmlFor="preorder-qty" style={{ fontSize: 14, fontWeight: 800, color: T.ink }}>
              Quantidade ({unit})
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button
                type="button"
                aria-label="Diminuir quantidade"
                disabled={(quantity || 0) <= minQty}
                onClick={() => onQuantityChange(clamp((quantity || 0) - 1))}
                style={stepBtn((quantity || 0) <= minQty)}
              >
                <Minus size={18} aria-hidden="true" />
              </button>
              <input
                id="preorder-qty"
                type="number"
                inputMode="decimal"
                value={quantity || ''}
                onChange={(event) => onQuantityChange(Number(event.target.value))}
                min={minQty}
                max={product?.quantity}
                step={1}
                placeholder="Ex.: 500"
                aria-invalid={Boolean(quantityError)}
                aria-describedby="preorder-qty-help"
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 48,
                  borderRadius: R.button,
                  border: '2px solid transparent',
                  padding: '0 14px',
                  fontFamily: 'inherit',
                  fontSize: 18,
                  fontWeight: 800,
                  textAlign: 'center',
                  outline: 'none',
                  background: quantityError ? T.dangerBg : T.g50,
                  color: T.ink,
                  fontVariantNumeric: 'tabular-nums',
                }}
                onFocus={(event) => setFocusBorder(event, true)}
                onBlur={(event) => setFocusBorder(event, false)}
              />
              <button
                type="button"
                aria-label="Aumentar quantidade"
                disabled={available > 0 && (quantity || 0) >= available}
                onClick={() => onQuantityChange(clamp((quantity || 0) + 1))}
                style={stepBtn(available > 0 && (quantity || 0) >= available)}
              >
                <Plus size={18} aria-hidden="true" />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" style={chipBtn} onClick={() => onQuantityChange(minQty)}>
                Mínimo ({minQty})
              </button>
              {available > 0 && (
                <button type="button" style={chipBtn} onClick={() => onQuantityChange(available)}>
                  Tudo ({available.toLocaleString('pt-AO')})
                </button>
              )}
            </div>

            <p
              id="preorder-qty-help"
              role={quantityError ? 'alert' : undefined}
              style={{
                margin: 0,
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                color: quantityError ? T.danger : T.mid,
                fontWeight: quantityError ? 700 : 500,
              }}
            >
              {quantityError ?? (
                <>
                  <CheckCircle2 size={15} color={T.g600} aria-hidden="true" />
                  Disponível:{' '}
                  <strong style={{ color: T.g600 }}>
                    {available.toLocaleString('pt-AO')} {unit}
                  </strong>
                  {product?.min_order_quantity != null && (
                    <span style={{ marginLeft: 6 }}>· Mínimo: {product.min_order_quantity}</span>
                  )}
                </>
              )}
            </p>
          </div>

          {/* Entrega */}
          <div style={{ display: 'grid', gap: 8 }}>
            <label
              style={{
                fontSize: 14,
                fontWeight: 800,
                color: T.ink,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <MapPin size={15} color={T.g600} aria-hidden="true" /> Local de entrega
            </label>
            <LocationAutocomplete
              value={location}
              onChange={onLocationChange}
              onSelectLocation={(point) =>
                onDeliveryCoordinatesChange(
                  point ? { latitude: point.latitude, longitude: point.longitude } : null
                )
              }
              placeholder="Ex.: Viana, Luanda ou bairro/zona"
              inputStyle={{
                height: 48,
                borderRadius: R.button,
                border: 0,
                padding: '0 12px 0 38px',
                fontSize: 15,
                outline: 'none',
                background: T.g50,
                color: T.ink,
                width: '100%',
              }}
            />
          </div>

          {/* Resumo */}
          <div style={{ padding: '14px 16px', borderRadius: R.md, background: T.g50 }}>
            <p style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 800, color: T.ink }}>
              Resumo
            </p>
            {[
              {
                label: `${(quantity || 0).toLocaleString('pt-AO')} ${unit} × ${money(price)}`,
                value: money(subtotal),
              },
              ...(isHome ? [{ label: 'Frete', value: 'Calculado após confirmação' }] : []),
            ].map((row) => (
              <div
                key={row.label}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  fontSize: 14,
                  color: T.muted,
                  marginBottom: 8,
                }}
              >
                <span>{row.label}</span>
                <span style={{ fontWeight: 700, color: T.ink, textAlign: 'right' }}>
                  {row.value}
                </span>
              </div>
            ))}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                marginTop: 4,
              }}
            >
              <span style={{ fontSize: 14, fontWeight: 800, color: T.ink }}>
                {isHome ? 'Total' : 'Valor do produto'}
              </span>
              <span
                style={{ fontSize: 20, fontWeight: 800, color: T.g600, letterSpacing: '-0.02em' }}
              >
                {isHome ? 'A confirmar' : money(subtotal)}
              </span>
            </div>
          </div>
        </div>

        {/* Rodapé fixo */}
        <div
          style={{
            flex: '0 0 auto',
            display: 'flex',
            gap: 10,
            padding: '12px 20px calc(12px + env(safe-area-inset-bottom, 0px))',
            background: T.canvas,
          }}
        >
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            style={{
              flex: 1,
              minHeight: 48,
              borderRadius: R.button,
              border: 0,
              background: T.white,
              color: T.g900,
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 14,
              fontWeight: 700,
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void onSubmit()}
            disabled={submitDisabled}
            aria-busy={isSubmitting || undefined}
            style={{
              flex: 2,
              minHeight: 48,
              borderRadius: R.button,
              border: 0,
              background: ctaBg,
              color: ctaFg,
              cursor: submitDisabled ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit',
              fontSize: 14,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              opacity: submitDisabled ? 0.5 : 1,
            }}
          >
            <ShoppingCart size={16} aria-hidden="true" />
            {ctaLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PreOrderModal;
