export interface MarketplaceProductIdentity {
  product_type: string;
  farmer_name: string;
}

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLocaleLowerCase('pt-AO');

export function isKnownTestProduct(product: MarketplaceProductIdentity): boolean {
  return (
    normalize(product.product_type) === 'milho' &&
    normalize(product.farmer_name) === 'inforcamba site'
  );
}
