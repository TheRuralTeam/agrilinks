import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import SimpleLeafletMap from '../components/SimpleLeafletMap';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { supabase } from '../integrations/supabase/client';
import { AGRICULTURAL_PRODUCT_GROUPS, AGRICULTURAL_PRODUCTS } from '../lib/agriculturalProducts';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../components/ui/command';
import { toast } from 'sonner';
import { useCanAct } from '../hooks/useCanAct';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  MapPin,
  Phone,
  FileText,
  Package,
  Building2,
  Truck,
  X,
  Plus,
  CheckCircle2,
  ChevronsUpDown,
} from 'lucide-react';
import { FONT, R, T } from '../lib/brand';

/* Regra de marca: sem bordas e sem sombras nos cartões, campos e botões.
   Separação por fundo (branco sobre Linho, Linho sobre branco); foco por contorno de 2px. */
const TOMATO_SOFT = '#FBE9E5';
const TOMATO_TEXT = '#B8341E';

/* Classes dos componentes shadcn: sem borda, sem sombra, fundo Linho, anel de foco verde. */
const FIELD =
  'h-12 w-full border-0 bg-[#FAF8F3] text-base shadow-none focus-visible:ring-2 focus-visible:ring-[#08803C] focus-visible:ring-offset-0 focus:ring-2 focus:ring-[#08803C] focus:ring-offset-0';
const AREA =
  'border-0 bg-[#FAF8F3] text-base shadow-none focus-visible:ring-2 focus-visible:ring-[#08803C] focus-visible:ring-offset-0';
const FLOAT = 'border-0 bg-[#FAF8F3] shadow-none';

const STEPS = [
  { id: 0, label: 'Negócio', icon: Building2 },
  { id: 1, label: 'Produto', icon: Package },
  { id: 2, label: 'Entrega', icon: Truck },
  { id: 3, label: 'Contacto', icon: Phone },
  { id: 4, label: 'Resumo', icon: FileText },
];

const BUSINESS_TYPES = [
  'Restaurante',
  'Bar',
  'Supermercado',
  'Minimercado',
  'Armazém',
  'Mercado informal',
  'Hotel',
  'Fábrica',
  'Exportação',
  'Distribuição',
];

const UNITS = [
  { v: 'kg', l: 'Quilogramas (kg)' },
  { v: 't', l: 'Toneladas (t)' },
  { v: 'sacos', l: 'Sacos' },
  { v: 'caixas', l: 'Caixas' },
  { v: 'unidades', l: 'Unidades' },
  { v: 'litros', l: 'Litros' },
  { v: 'cestos', l: 'Cestos' },
  { v: 'molhos', l: 'Molhos' },
];

const PACKAGING = [
  { v: 'saco10', l: 'Saco 10 kg' },
  { v: 'saco25', l: 'Saco 25 kg' },
  { v: 'saco30', l: 'Saco 30 kg' },
  { v: 'saco50', l: 'Saco 50 kg' },
  { v: 'saco1t', l: 'Saco de 1 tonelada' },
  { v: 'cesta10', l: 'Cesta 10 kg' },
  { v: 'caixa5', l: 'Caixa 5 kg' },
  { v: 'caixa10', l: 'Caixa 10 kg' },
  { v: 'caixa20', l: 'Caixa 20 kg' },
  { v: 'vacuo', l: 'Embalagem a vácuo' },
  { v: 'rede', l: 'Rede' },
  { v: 'garrafa', l: 'Garrafa' },
  { v: 'bidon', l: 'Bidão' },
  { v: 'granel', l: 'A granel' },
  { v: 'outro', l: 'Outra (indica nas observações)' },
];

const TRANSPORT = [
  { v: 'proprio', l: 'Transporte próprio' },
  { v: 'terceiros', l: 'Transportadora / terceiros' },
  { v: 'agrilink', l: 'Via AgriLink' },
  { v: 'combinar', l: 'A combinar' },
];

const labelOf = (list: { v: string; l: string }[], value: string) =>
  list.find((o) => o.v === value)?.l ?? value;

const norm = (value: string) => value.trim().toLocaleLowerCase('pt-AO');

interface ProductItem {
  key: string;
  produto: string;
  quantidade: string;
  unidade: string;
  qualidade: string;
  embalagem: string;
  transporte: string;
  detalhes: string;
}

interface DeliveryPlace {
  id: string;
  descricao: string;
  coordenadas: { lat: number; lng: number } | null;
}

const newProduct = (): ProductItem => ({
  key: crypto.randomUUID(),
  produto: '',
  quantidade: '',
  unidade: 'kg',
  qualidade: '',
  embalagem: '',
  transporte: '',
  detalhes: '',
});

const quantityInvalid = (value: string) => value.trim() !== '' && !(Number(value) > 0);

const phoneDigits = (value: string) => value.replace(/\D/g, '');
const phoneInvalid = (value: string) => {
  if (!value.trim()) return false;
  const n = phoneDigits(value).length;
  return n < 9 || n > 15;
};

/* Rótulo com associação ao campo */
const FieldLabel = ({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) => (
  <label
    htmlFor={htmlFor}
    className="mb-2 block"
    style={{ fontSize: 14, fontWeight: 700, color: T.ink }}
  >
    {children}
  </label>
);

const Hint = ({ children, error }: { children: React.ReactNode; error?: boolean }) => (
  <p
    role={error ? 'alert' : undefined}
    className="mt-1.5"
    style={{ fontSize: 12, lineHeight: 1.45, color: error ? TOMATO_TEXT : T.muted }}
  >
    {children}
  </p>
);

const FichaRecebimento = () => {
  const navigate = useNavigate();
  const { requireAct } = useCanAct();
  const [step, setStep] = useState(0);
  const [formData, setFormData] = useState({
    nomeFicha: '',
    tipoNegocio: '',
    produtos: [newProduct()],
    locaisEntrega: [] as DeliveryPlace[],
    telefone: '',
    descricaoFinal: '',
    observacoes: '',
  });
  const [localTemp, setLocalTemp] = useState<Omit<DeliveryPlace, 'id'>>({
    descricao: '',
    coordenadas: null,
  });
  const [loading, setLoading] = useState(false);
  const [openProductPicker, setOpenProductPicker] = useState<string | null>(null);

  /* Cada passo começa no topo */
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  const handleAddLocal = () => {
    const descricao = localTemp.descricao.trim();
    if (!descricao || !localTemp.coordenadas) {
      toast.error('Escreve a descrição e toca no mapa para marcar o local.');
      return;
    }
    setFormData((prev) => ({
      ...prev,
      locaisEntrega: [
        ...prev.locaisEntrega,
        { id: crypto.randomUUID(), descricao, coordenadas: localTemp.coordenadas },
      ],
    }));
    setLocalTemp({ descricao: '', coordenadas: null });
    toast.success('Local adicionado.');
  };

  const removeLocal = (id: string) =>
    setFormData((prev) => ({
      ...prev,
      locaisEntrega: prev.locaisEntrega.filter((l) => l.id !== id),
    }));

  const productsValid = useMemo(() => {
    const names = formData.produtos.map((p) => norm(p.produto));
    return (
      formData.produtos.length > 0 &&
      formData.produtos.every(
        (p) =>
          AGRICULTURAL_PRODUCTS.includes(p.produto as (typeof AGRICULTURAL_PRODUCTS)[number]) &&
          !quantityInvalid(p.quantidade)
      ) &&
      new Set(names).size === names.length
    );
  }, [formData.produtos]);

  const canAdvance = () => {
    switch (step) {
      case 0:
        return Boolean(formData.nomeFicha.trim() && formData.tipoNegocio);
      case 1:
        return productsValid;
      case 3:
        return !phoneInvalid(formData.telefone);
      default:
        return true; // entrega é opcional
    }
  };

  const handleSubmit = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError || !user) {
        toast.error('Inicia sessão para criar uma ficha de recebimento.');
        return;
      }
      if (!requireAct('criar uma ficha de recebimento')) return;

      const locais = formData.locaisEntrega.map(({ descricao, coordenadas }) => ({
        descricao,
        coordenadas,
      }));
      const payload = formData.produtos.map((item) => ({
        user_id: user.id,
        nome_ficha: formData.nomeFicha.trim(),
        tipo_negocio: formData.tipoNegocio,
        produto: item.produto.trim(),
        qualidade: item.qualidade.trim(),
        embalagem: item.embalagem,
        transporte: item.transporte,
        locais_entrega: locais,
        telefone: formData.telefone.trim(),
        descricao_final: [
          item.quantidade.trim()
            ? `Quantidade pretendida: ${item.quantidade.trim()} ${item.unidade}`
            : '',
          item.detalhes.trim()
            ? `Especificações adicionais para ${item.produto.trim()}: ${item.detalhes.trim()}`
            : '',
          formData.descricaoFinal.trim()
            ? `Requisitos gerais do pedido: ${formData.descricaoFinal.trim()}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
        observacoes: formData.observacoes.trim(),
      }));

      const { data: insertedFichas, error } = await supabase
        .from('fichas_recebimento')
        .insert(payload)
        .select('id');
      if (error) throw error;

      // Cada produto tem a sua ficha; a verificação corre à parte, sem bloquear a submissão.
      for (const ficha of insertedFichas || []) {
        void supabase.functions
          .invoke('verify-product-ficha', { body: { ficha_id: ficha.id } })
          .catch((e) => console.error('Erro ao verificar ficha:', e));
      }

      toast.success(
        `${payload.length} ficha(s) criada(s) no grupo “${formData.nomeFicha.trim()}”.`
      );
      navigate(-1);
    } catch (err) {
      console.error(err);
      toast.error('Não foi possível guardar a ficha. Tenta novamente.');
    } finally {
      setLoading(false);
    }
  };

  const updateProduct = (key: string, field: keyof Omit<ProductItem, 'key'>, value: string) =>
    setFormData((prev) => ({
      ...prev,
      produtos: prev.produtos.map((p) => (p.key === key ? { ...p, [field]: value } : p)),
    }));

  const renderStepContent = () => {
    switch (step) {
      case 0:
        return (
          <div className="space-y-5">
            <div>
              <FieldLabel htmlFor="ficha-nome">Nome da ficha *</FieldLabel>
              <Input
                id="ficha-nome"
                placeholder="Ex.: Milho premium Luanda"
                value={formData.nomeFicha}
                maxLength={80}
                onChange={(e) => setFormData({ ...formData, nomeFicha: e.target.value })}
                className={FIELD}
              />
              <Hint>Dá um nome que te ajude a reconhecer esta ficha.</Hint>
            </div>
            <div>
              <FieldLabel htmlFor="ficha-tipo">Tipo de negócio *</FieldLabel>
              <Select
                value={formData.tipoNegocio}
                onValueChange={(v) => setFormData((previous) => ({ ...previous, tipoNegocio: v }))}
              >
                <SelectTrigger id="ficha-tipo" className={FIELD}>
                  <SelectValue placeholder="Seleciona o tipo de negócio" />
                </SelectTrigger>
                <SelectContent className={FLOAT}>
                  {BUSINESS_TYPES.map((t) => (
                    <SelectItem key={t} value={t.toLowerCase()}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        );

      case 1:
        return (
          <div className="space-y-5">
            <div
              className="p-4"
              style={{
                background: T.g50,
                color: T.g900,
                borderRadius: R.md,
                fontSize: 14,
                lineHeight: 1.5,
              }}
            >
              Adiciona todos os produtos que queres comprar. Cada produto tem a sua ficha,
              qualidade, embalagem e transporte, e ficam juntos no mesmo grupo para a equipa
              AgriLink.
            </div>

            {formData.produtos.map((item, index) => {
              const selectedNames = formData.produtos
                .filter((p) => p.key !== item.key)
                .map((p) => norm(p.produto));
              const duplicated =
                Boolean(item.produto.trim()) && selectedNames.includes(norm(item.produto));
              return (
                <div
                  key={item.key}
                  className="space-y-4 p-4"
                  style={{ background: T.canvas, borderRadius: R.md }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>
                        Produto {index + 1}
                      </p>
                      <p style={{ margin: 0, fontSize: 12, color: T.muted }}>
                        Especificações independentes
                      </p>
                    </div>
                    {formData.produtos.length > 1 && (
                      <button
                        type="button"
                        className="fr-soft"
                        aria-label={`Remover produto ${index + 1}`}
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            produtos: prev.produtos.filter((p) => p.key !== item.key),
                          }))
                        }
                      >
                        <X size={16} aria-hidden="true" /> Remover
                      </button>
                    )}
                  </div>

                  <div>
                    <FieldLabel>Produto *</FieldLabel>
                    <Popover
                      open={openProductPicker === item.key}
                      onOpenChange={(open) => setOpenProductPicker(open ? item.key : null)}
                    >
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          role="combobox"
                          aria-expanded={openProductPicker === item.key}
                          aria-label={`Selecionar produto ${index + 1}`}
                          className="fr-pick"
                          style={{ color: item.produto ? T.ink : T.muted }}
                        >
                          <span className="truncate">{item.produto || 'Seleciona um produto'}</span>
                          <ChevronsUpDown
                            size={16}
                            aria-hidden="true"
                            style={{ flexShrink: 0, opacity: 0.6 }}
                          />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="start"
                        className={`${FLOAT} w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0`}
                        style={{ zIndex: 1200 }}
                      >
                        <Command className="bg-transparent">
                          <CommandInput
                            placeholder="Pesquisar produto…"
                            aria-label="Pesquisar no catálogo de produtos"
                          />
                          <CommandList>
                            <CommandEmpty>
                              Nenhum produto encontrado no catálogo agrícola.
                            </CommandEmpty>
                            {AGRICULTURAL_PRODUCT_GROUPS.map((group) => {
                              const available = group.products.filter(
                                (name) =>
                                  !formData.produtos.some(
                                    (o) => o.key !== item.key && o.produto === name
                                  )
                              );
                              if (available.length === 0) return null;
                              return (
                                <CommandGroup key={group.label} heading={group.label}>
                                  {available.map((name) => (
                                    <CommandItem
                                      key={name}
                                      value={name}
                                      onSelect={() => {
                                        updateProduct(item.key, 'produto', name);
                                        setOpenProductPicker(null);
                                      }}
                                    >
                                      <Check
                                        className={`mr-2 h-4 w-4 ${item.produto === name ? 'opacity-100' : 'opacity-0'}`}
                                        aria-hidden="true"
                                      />
                                      {name}
                                    </CommandItem>
                                  ))}
                                </CommandGroup>
                              );
                            })}
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                    {duplicated ? (
                      <Hint error>Este produto já foi selecionado. Escolhe outro.</Hint>
                    ) : (
                      <Hint>Só aparecem produtos do catálogo agrícola da AgriLink.</Hint>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <FieldLabel htmlFor={`qtd-${item.key}`}>Quantidade pretendida</FieldLabel>
                      <Input
                        id={`qtd-${item.key}`}
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="Ex.: 500"
                        value={item.quantidade}
                        onChange={(e) => updateProduct(item.key, 'quantidade', e.target.value)}
                        className={`${FIELD} bg-white`}
                        aria-invalid={quantityInvalid(item.quantidade)}
                      />
                      {quantityInvalid(item.quantidade) && (
                        <Hint error>Indica uma quantidade maior que zero.</Hint>
                      )}
                    </div>
                    <div>
                      <FieldLabel htmlFor={`uni-${item.key}`}>Unidade</FieldLabel>
                      <Select
                        value={item.unidade}
                        onValueChange={(v) => updateProduct(item.key, 'unidade', v)}
                      >
                        <SelectTrigger id={`uni-${item.key}`} className={`${FIELD} bg-white`}>
                          <SelectValue placeholder="Unidade de medida" />
                        </SelectTrigger>
                        <SelectContent className={FLOAT}>
                          {UNITS.map((o) => (
                            <SelectItem key={o.v} value={o.v}>
                              {o.l}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <FieldLabel htmlFor={`qual-${item.key}`}>Padrões de qualidade</FieldLabel>
                      <Input
                        id={`qual-${item.key}`}
                        placeholder="Ex.: calibre, maturação, frescura…"
                        value={item.qualidade}
                        onChange={(e) => updateProduct(item.key, 'qualidade', e.target.value)}
                        className={`${FIELD} bg-white`}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor={`emb-${item.key}`}>Embalagem</FieldLabel>
                      <Select
                        value={item.embalagem}
                        onValueChange={(v) => updateProduct(item.key, 'embalagem', v)}
                      >
                        <SelectTrigger id={`emb-${item.key}`} className={`${FIELD} bg-white`}>
                          <SelectValue placeholder="Tipo de embalagem" />
                        </SelectTrigger>
                        <SelectContent className={FLOAT}>
                          {PACKAGING.map((o) => (
                            <SelectItem key={o.v} value={o.v}>
                              {o.l}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div>
                    <FieldLabel htmlFor={`det-${item.key}`}>
                      Especificações adicionais deste produto
                    </FieldLabel>
                    <Textarea
                      id={`det-${item.key}`}
                      rows={3}
                      placeholder="Ex.: milho seco, humidade máxima, origem ou certificação…"
                      value={item.detalhes}
                      onChange={(e) => updateProduct(item.key, 'detalhes', e.target.value)}
                      className={`${AREA} bg-white`}
                    />
                  </div>

                  <div>
                    <FieldLabel htmlFor={`trp-${item.key}`}>Transporte preferido</FieldLabel>
                    <Select
                      value={item.transporte}
                      onValueChange={(v) => updateProduct(item.key, 'transporte', v)}
                    >
                      <SelectTrigger id={`trp-${item.key}`} className={`${FIELD} bg-white`}>
                        <SelectValue placeholder="Seleciona o transporte" />
                      </SelectTrigger>
                      <SelectContent className={FLOAT}>
                        {TRANSPORT.map((o) => (
                          <SelectItem key={o.v} value={o.v}>
                            {o.l}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              className="fr-soft fr-wide"
              onClick={() =>
                setFormData((prev) => ({ ...prev, produtos: [...prev.produtos, newProduct()] }))
              }
            >
              <Plus size={16} aria-hidden="true" /> Adicionar outro produto
            </button>
            <Hint>
              Cada ficha é guardada em separado e todas ficam agrupadas pelo nome desta solicitação.
            </Hint>
          </div>
        );

      case 2:
        return (
          <div className="space-y-4">
            <div>
              <FieldLabel htmlFor="local-desc">Descrição do local</FieldLabel>
              <Input
                id="local-desc"
                placeholder="Ex.: Armazém Viana, Luanda Sul"
                value={localTemp.descricao}
                onChange={(e) => setLocalTemp({ ...localTemp, descricao: e.target.value })}
                className={FIELD}
              />
            </div>

            <Hint>Toca no mapa para marcar a localização exata. A entrega é opcional.</Hint>

            <div
              className="w-full overflow-hidden"
              style={{ height: 280, borderRadius: R.md, background: T.g50 }}
            >
              <SimpleLeafletMap
                center={{ lat: -8.838, lng: 13.235 }}
                zoom={10}
                height={280}
                onClick={(c) => setLocalTemp((prev) => ({ ...prev, coordenadas: c }))}
                markers={
                  localTemp.coordenadas
                    ? [
                        {
                          lat: localTemp.coordenadas.lat,
                          lng: localTemp.coordenadas.lng,
                          color: '#08803C',
                        },
                      ]
                    : []
                }
                clickMarkerColor="#08803C"
              />
            </div>

            {localTemp.coordenadas && (
              <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: T.g600 }}>
                Local marcado: {localTemp.coordenadas.lat.toFixed(5)},{' '}
                {localTemp.coordenadas.lng.toFixed(5)}
              </p>
            )}

            <button type="button" className="fr-primary fr-wide" onClick={handleAddLocal}>
              <Plus size={16} aria-hidden="true" /> Adicionar local de entrega
            </button>

            {formData.locaisEntrega.length > 0 && (
              <div className="mt-2 space-y-2">
                <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: T.ink }}>
                  Locais adicionados ({formData.locaisEntrega.length})
                </p>
                {formData.locaisEntrega.map((local) => (
                  <div
                    key={local.id}
                    className="flex items-center gap-3 p-3"
                    style={{ background: T.g50, borderRadius: R.md }}
                  >
                    <MapPin size={18} aria-hidden="true" style={{ color: T.g600, flexShrink: 0 }} />
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate"
                        style={{ margin: 0, fontSize: 14, fontWeight: 700, color: T.ink }}
                      >
                        {local.descricao}
                      </p>
                      <p style={{ margin: 0, fontSize: 12, color: T.muted }}>
                        {local.coordenadas?.lat.toFixed(4)}, {local.coordenadas?.lng.toFixed(4)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="fr-icon"
                      aria-label={`Remover local ${local.descricao}`}
                      onClick={() => removeLocal(local.id)}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 3:
        return (
          <div className="space-y-5">
            <div>
              <FieldLabel htmlFor="ficha-tel">Telefone para contacto</FieldLabel>
              <Input
                id="ficha-tel"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+244 9XX XXX XXX"
                value={formData.telefone}
                onChange={(e) => setFormData({ ...formData, telefone: e.target.value })}
                className={FIELD}
                aria-invalid={phoneInvalid(formData.telefone)}
              />
              {phoneInvalid(formData.telefone) && (
                <Hint error>Confere o número: deve ter entre 9 e 15 dígitos.</Hint>
              )}
            </div>
            <div>
              <FieldLabel htmlFor="ficha-desc">Descrição final</FieldLabel>
              <Textarea
                id="ficha-desc"
                placeholder="Descreve requisitos adicionais para o fornecedor…"
                value={formData.descricaoFinal}
                onChange={(e) => setFormData({ ...formData, descricaoFinal: e.target.value })}
                rows={4}
                className={AREA}
              />
            </div>
            <div>
              <FieldLabel htmlFor="ficha-obs">Observações</FieldLabel>
              <Textarea
                id="ficha-obs"
                placeholder="Informações complementares, links úteis…"
                value={formData.observacoes}
                onChange={(e) => setFormData({ ...formData, observacoes: e.target.value })}
                rows={3}
                className={AREA}
              />
            </div>
          </div>
        );

      default:
        return (
          <div className="space-y-4">
            <p style={{ margin: 0, fontSize: 14, color: T.muted }}>
              Revê os dados antes de submeter.
            </p>

            <div className="space-y-1.5">
              {[
                { label: 'Nome da ficha', value: formData.nomeFicha },
                {
                  label: 'Tipo de negócio',
                  value:
                    BUSINESS_TYPES.find((b) => b.toLowerCase() === formData.tipoNegocio) ??
                    formData.tipoNegocio,
                },
                { label: 'Produtos', value: String(formData.produtos.length) },
                { label: 'Telefone', value: formData.telefone || '—' },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-4 px-3 py-3"
                  style={{ background: T.canvas, borderRadius: R.md }}
                >
                  <span style={{ fontSize: 14, color: T.muted }}>{row.label}</span>
                  <span
                    className="text-right"
                    style={{
                      fontSize: 14,
                      fontWeight: 700,
                      color: T.ink,
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>
                Produtos e especificações
              </p>
              {formData.produtos.map((item, index) => (
                <div
                  key={item.key}
                  className="p-3"
                  style={{ background: T.g50, borderRadius: R.md }}
                >
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: T.g900 }}>
                    {index + 1}. {item.produto || 'Produto por definir'}
                  </p>
                  <p style={{ margin: '4px 0 0', fontSize: 13, lineHeight: 1.5, color: T.mid }}>
                    Quantidade:{' '}
                    {item.quantidade ? `${item.quantidade} ${item.unidade}` : 'A combinar'} ·
                    Qualidade: {item.qualidade || 'A combinar'} · Embalagem:{' '}
                    {item.embalagem ? labelOf(PACKAGING, item.embalagem) : 'A combinar'} ·
                    Transporte:{' '}
                    {item.transporte ? labelOf(TRANSPORT, item.transporte) : 'A combinar'}
                  </p>
                  {item.detalhes && (
                    <p
                      className="whitespace-pre-wrap"
                      style={{ margin: '4px 0 0', fontSize: 13, color: T.mid }}
                    >
                      {item.detalhes}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {formData.locaisEntrega.length > 0 && (
              <div className="space-y-1.5">
                <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: T.ink }}>
                  Locais de entrega ({formData.locaisEntrega.length})
                </p>
                {formData.locaisEntrega.map((local) => (
                  <div
                    key={local.id}
                    className="flex items-center gap-2 p-3"
                    style={{ background: T.canvas, borderRadius: R.md }}
                  >
                    <MapPin size={16} aria-hidden="true" style={{ color: T.g600, flexShrink: 0 }} />
                    <span style={{ fontSize: 14, color: T.ink }}>{local.descricao}</span>
                  </div>
                ))}
              </div>
            )}

            {formData.descricaoFinal && (
              <div>
                <p style={{ margin: '0 0 4px', fontSize: 15, fontWeight: 800, color: T.ink }}>
                  Descrição final
                </p>
                <p
                  className="whitespace-pre-wrap"
                  style={{ margin: 0, fontSize: 14, color: T.muted }}
                >
                  {formData.descricaoFinal}
                </p>
              </div>
            )}
          </div>
        );
    }
  };

  const isLast = step === STEPS.length - 1;

  return (
    <div className="min-h-screen" style={{ background: T.canvas, color: T.ink, fontFamily: FONT }}>
      {/* Cabeçalho */}
      <header
        className="sticky top-0 z-40 flex items-center gap-2 px-2 py-2 md:px-4"
        style={{ background: T.white }}
      >
        <button
          type="button"
          className="fr-icon"
          aria-label="Voltar"
          onClick={() => navigate('/app')}
        >
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <div className="flex-1">
          <h1 style={{ margin: 0, fontSize: 17, fontWeight: 800, letterSpacing: '-0.01em' }}>
            Nova ficha de recebimento
          </h1>
          <p style={{ margin: 0, fontSize: 13, color: T.muted }}>
            Passo {step + 1} de {STEPS.length} · {STEPS[step].label}
          </p>
        </div>
      </header>

      {/* Passos */}
      <nav aria-label="Passos da ficha" className="px-4 pb-4 pt-2" style={{ background: T.white }}>
        <ol className="m-0 mx-auto flex max-w-xl list-none items-center justify-between p-0">
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            const active = i === step;
            const done = i < step;
            return (
              <React.Fragment key={s.id}>
                <li>
                  <button
                    type="button"
                    className="fr-step"
                    aria-current={active ? 'step' : undefined}
                    disabled={i > step}
                    onClick={() => i <= step && setStep(i)}
                    aria-label={`${s.label}${done ? ', concluído' : ''}`}
                  >
                    <span
                      className="fr-dot"
                      style={{
                        background: done ? T.g600 : active ? T.g50 : T.canvas,
                        outline: active ? `2px solid ${T.g600}` : 'none',
                      }}
                    >
                      {done ? (
                        <Check size={16} color="#fff" aria-hidden="true" />
                      ) : (
                        <Icon size={16} color={active ? T.g600 : T.muted} aria-hidden="true" />
                      )}
                    </span>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: active ? T.g600 : done ? T.ink : T.muted,
                      }}
                    >
                      {s.label}
                    </span>
                  </button>
                </li>
                {i < STEPS.length - 1 && (
                  <li
                    aria-hidden="true"
                    className="mx-1 mb-5 h-0.5 flex-1"
                    style={{ background: i < step ? T.g600 : T.g50 }}
                  />
                )}
              </React.Fragment>
            );
          })}
        </ol>
      </nav>

      {/* Conteúdo */}
      <main
        className="mx-auto max-w-2xl px-4 py-5 md:py-8"
        style={{ paddingBottom: 'calc(112px + env(safe-area-inset-bottom))' }}
      >
        <section
          className="p-5 md:p-7"
          style={{ background: T.white, borderRadius: R.md }}
          aria-live="polite"
        >
          {renderStepContent()}
        </section>
      </main>

      {/* Navegação */}
      <div
        className="fixed bottom-0 left-0 right-0 z-40 px-4 pt-3"
        style={{ background: T.white, paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto flex max-w-2xl gap-3">
          {step > 0 && (
            <button
              type="button"
              className="fr-soft fr-tall flex-1"
              onClick={() => setStep(step - 1)}
              disabled={loading}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Anterior
            </button>
          )}
          {!isLast ? (
            <button
              type="button"
              className="fr-primary fr-tall flex-1"
              onClick={() => setStep(step + 1)}
              disabled={!canAdvance()}
            >
              Próximo <ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className="fr-primary fr-tall flex-1"
              onClick={handleSubmit}
              disabled={loading}
            >
              {loading ? (
                'A guardar…'
              ) : (
                <>
                  <CheckCircle2 size={16} aria-hidden="true" /> Submeter ficha
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <style>{`
        .fr-primary, .fr-soft { display:inline-flex; align-items:center; justify-content:center; gap:8px; min-height:44px; padding:0 18px; border:0; border-radius:${R.md}px; font-family:inherit; font-size:14px; font-weight:700; cursor:pointer; }
        .fr-primary { background:${T.g600}; color:#fff; }
        .fr-primary:hover:not(:disabled) { background:${T.g900}; }
        .fr-primary:disabled { background:${T.g50}; color:${T.faint}; cursor:not-allowed; }
        .fr-soft { background:${T.g50}; color:${T.g900}; }
        .fr-soft:hover:not(:disabled) { background:#DCEFE1; }
        .fr-soft:disabled { opacity:.6; cursor:not-allowed; }
        .fr-tall { min-height:48px; font-size:15px; }
        .fr-wide { width:100%; min-height:48px; }
        .fr-icon { display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; flex-shrink:0; border:0; border-radius:${R.md}px; background:transparent; color:${T.muted}; cursor:pointer; }
        .fr-icon:hover { background:${T.canvas}; }
        .fr-pick { display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; min-height:48px; padding:0 12px; border:0; border-radius:${R.sm ?? 8}px; background:#fff; font-family:inherit; font-size:16px; text-align:left; cursor:pointer; }
        .fr-step { display:flex; flex-direction:column; align-items:center; gap:4px; min-width:48px; min-height:44px; border:0; background:transparent; font-family:inherit; cursor:pointer; }
        .fr-step:disabled { cursor:default; }
        .fr-dot { display:inline-flex; align-items:center; justify-content:center; width:36px; height:36px; border-radius:50%; transition:background .2s; }
        .fr-primary:focus-visible, .fr-soft:focus-visible, .fr-icon:focus-visible, .fr-pick:focus-visible, .fr-step:focus-visible { outline:2px solid ${T.g600}; outline-offset:2px; }
        @media (prefers-reduced-motion: reduce) { .fr-dot { transition:none; } }
      `}</style>
    </div>
  );
};

export default FichaRecebimento;
