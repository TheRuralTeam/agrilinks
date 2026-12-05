import { describe, expect, it } from 'vitest';
import { isKnownTestProduct } from './productPresentation';

describe('isKnownTestProduct', () => {
  it('hides the known test listing regardless of casing and whitespace', () => {
    expect(isKnownTestProduct({ product_type: ' Milho ', farmer_name: 'Inforcamba Site' })).toBe(
      true
    );
  });

  it('keeps real listings of the same product and products from other sellers', () => {
    expect(isKnownTestProduct({ product_type: 'Milho', farmer_name: 'Produtor local' })).toBe(
      false
    );
    expect(isKnownTestProduct({ product_type: 'Feijão', farmer_name: 'Inforcamba Site' })).toBe(
      false
    );
  });
});
