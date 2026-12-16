import { supabase } from '../integrations/supabase/client';

const VISITOR_TOKEN_KEY = 'agrilink:share-visitor:v1';

function getVisitorToken(): string | null {
  try {
    const existing = window.localStorage.getItem(VISITOR_TOKEN_KEY);
    if (existing && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)) {
      return existing;
    }
    const token = window.crypto?.randomUUID?.();
    if (!token) return null;
    window.localStorage.setItem(VISITOR_TOKEN_KEY, token);
    return token;
  } catch {
    return null;
  }
}

/** Records coarse product-share analytics without collecting IP addresses or device fingerprints. */
export async function trackProductShareEvent(
  productId: string,
  eventType: 'visit' | 'click' | 'conversion',
  preOrderId?: string,
): Promise<void> {
  if (!productId) return;
  const visitorToken = getVisitorToken();
  const { error } = await supabase.rpc('record_product_share_event', {
    p_product_id: productId,
    p_event_type: eventType,
    p_visitor_token: visitorToken ?? undefined,
    p_pre_order_id: eventType === 'conversion' ? preOrderId : undefined,
  });
  if (error) {
    // Analytics must never block product discovery, sharing or checkout.
    console.warn('[AgriLink] Product analytics unavailable:', error.message);
  }
}
