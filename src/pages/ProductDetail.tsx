import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Package } from 'lucide-react';
import { Button } from '../components/ui/button';
import Loader from '../components/ui/Loader';
import { ProductCard } from '../components/ProductCard';
import type { Product } from '../components/ProductCard';
import { fetchProductById } from '../features/products/productsService';
import { useAuth } from '../contexts/AuthContext';
import { T } from '../lib/brand';
import { trackProductShareEvent } from '../lib/productShareAnalytics';
import { Share2 } from 'lucide-react';
import ProductShareAnalyticsCard from '../features/products/ProductShareAnalyticsCard';

const ProductDetail = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestSequence = useRef(0);

  const loadProduct = useCallback(async () => {
    if (!id) {
      setProduct(null);
      setLoadError('O endereço do produto é inválido.');
      setLoading(false);
      return;
    }

    const requestId = ++requestSequence.current;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await fetchProductById(id, user?.id);
      if (requestId !== requestSequence.current) return;
      setProduct(result as Product | null);
    } catch (error) {
      if (requestId !== requestSequence.current) return;
      console.error('[AgriLink] Não foi possível consultar o produto partilhado:', error);
      setProduct(null);
      setLoadError('Não foi possível consultar este produto. Verifique a ligação e tente novamente.');
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [id, user?.id]);

  useEffect(() => {
    void loadProduct();
    return () => { requestSequence.current += 1; };
  }, [loadProduct]);

  useEffect(() => {
    if (product?.id) void trackProductShareEvent(product.id, 'visit');
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const previousTitle = document.title;
    const title = `${product.product_type} | AgriLink`;
    const description = [
      product.description || `Produto agrícola disponível no AgriLink.`,
      `Preço: ${Number(product.price).toLocaleString('pt-AO')} Kz.`,
      product.harvest_date ? `Colheita: ${product.harvest_date}.` : '',
    ].filter(Boolean).join(' ').slice(0, 300);
    document.title = title;
    const values: Record<string, string> = {
      'og:title': title,
      'og:description': description,
      'og:url': window.location.href,
      'og:type': 'product',
      'twitter:card': 'summary_large_image',
      'twitter:title': title,
      'twitter:description': description,
    };
    const image = product.photos?.find((value) => /^https:\/\//i.test(value));
    if (image) {
      values['og:image'] = image;
      values['twitter:image'] = image;
    }
    const previous = new Map<string, string | null>();
    Object.entries(values).forEach(([key, value]) => {
      const isTwitter = key.startsWith('twitter:');
      const selector = isTwitter ? `meta[name="${key}"]` : `meta[property="${key}"]`;
      let meta = document.head.querySelector<HTMLMetaElement>(selector);
      if (!meta) {
        meta = document.createElement('meta');
        if (isTwitter) meta.name = key; else meta.setAttribute('property', key);
        document.head.appendChild(meta);
      }
      previous.set(key, meta.content || null);
      meta.content = value;
    });
    return () => {
      document.title = previousTitle;
      previous.forEach((value, key) => {
        const isTwitter = key.startsWith('twitter:');
        const selector = isTwitter ? `meta[name="${key}"]` : `meta[property="${key}"]`;
        const meta = document.head.querySelector<HTMLMetaElement>(selector);
        if (meta && value !== null) meta.content = value;
        else meta?.remove();
      });
    };
  }, [product]);

  const shareProduct = async () => {
    if (!product?.id) return;
    void trackProductShareEvent(product.id, 'click');
    const shareUrl = window.location.href;
    const title = String(product.product_type || 'Produto AgriLink');
    try {
      if (navigator.share) {
        await navigator.share({ title, text: 'Veja este produto no AgriLink.', url: shareUrl });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        window.prompt('Copie o link do produto:', shareUrl);
      }
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') {
        console.warn('[AgriLink] Product share was not completed:', error);
      }
    }
  };

  return (
    <main className="ag-product-detail min-h-screen w-full min-w-0 overflow-x-clip pb-20" style={{ background: T.canvas }}>
      <header className="sticky top-0 z-30 border-b" style={{ background: 'rgba(247,249,247,0.94)', borderColor: T.rule, backdropFilter: 'blur(16px)' }}>
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
          <button type="button" aria-label="Voltar" onClick={() => navigate('/app')} className="flex h-9 w-9 items-center justify-center rounded-full" style={{ background: T.g50, color: T.g600 }}>
            <ArrowLeft size={17} />
          </button>
          <h1 className="text-sm font-bold" style={{ color: T.ink }}>Produto</h1>
          <div className="ml-auto"><Button size="sm" variant="outline" onClick={() => void shareProduct()} disabled={!product}><Share2 size={15} className="mr-2"/>Partilhar</Button></div>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 py-6">
        {loading ? (
          <div className="flex min-h-64 items-center justify-center"><Loader compact /></div>
        ) : loadError ? (
          <div role="alert" className="rounded-2xl border bg-white p-8 text-center" style={{ borderColor: T.rule }}>
            <p className="font-semibold" style={{ color: T.ink }}>Não foi possível carregar o produto</p>
            <p className="mt-2 text-sm" style={{ color: T.muted }}>{loadError}</p>
            <Button className="mt-4" onClick={() => void loadProduct()}>Tentar novamente</Button>
          </div>
        ) : !product ? (
          <div className="rounded-2xl border bg-white p-8 text-center" style={{ borderColor: T.rule }}>
            <Package size={32} className="mx-auto mb-3" color={T.faint} />
            <p className="font-semibold" style={{ color: T.ink }}>Este produto já não está disponível.</p>
            <p className="mt-2 text-sm" style={{ color: T.muted }}>Pode procurar outras publicações no Marketplace.</p>
            <Button className="mt-4" onClick={() => navigate('/app')}>Ir para o Feed</Button>
          </div>
        ) : (
          <>
            <ProductCard
              product={product}
              onProductUpdate={setProduct}
              openCommentsOnMount={searchParams.get('comments') === '1'}
            />
            {user?.id === product.user_id && <ProductShareAnalyticsCard productId={product.id} />}
          </>
        )}
      </div>
    </main>
  );
};

export default ProductDetail;
