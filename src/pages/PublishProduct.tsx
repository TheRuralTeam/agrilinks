import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../components/ui/command';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronsUpDown,
  Package,
  Calendar,
  MapPin,
  Navigation,
  User,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react';
import { angolaProvinces } from '../data/angola-locations';
import { useAuth } from '../contexts/AuthContext';
import { useGuestGate } from '../contexts/GuestGateContext';
import { pushGuestItem } from '../lib/guestSession';
import { supabase } from '../integrations/supabase/client';
import { toast } from '../hooks/use-toast';
import agrilinkLogo from '../assets/agrilink-logo.png';
import { PRODUCT_CATEGORIES } from '../lib/productCategories';
import { AGRICULTURAL_PRODUCT_GROUPS } from '../lib/agriculturalProducts';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import SimpleLeafletMap from '../components/SimpleLeafletMap';
import { validateProductSubmission } from '../features/products/businessRules';
import IdentityActionDialog from '../components/IdentityActionDialog';
import { FONT, R, T } from '../lib/brand';

const MAX_PRODUCT_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;

const STEPS = [
  { id: 0, title: 'Produto', hint: 'O que vai vender' },
  { id: 1, title: 'Oferta', hint: 'Quantidade, preço e colheita' },
  { id: 2, title: 'Local e fotos', hint: 'Onde está e como se vê' },
] as const;

/* Mesmo estilo dos campos da página inicial: fundo branco, sem bordo, foco em verde */
const fieldStyle: React.CSSProperties = {
  height: 48,
  borderRadius: R.button,
  border: '2px solid transparent',
  padding: '0 14px',
  fontFamily: 'inherit',
  fontSize: 15,
  outline: 'none',
  background: T.white,
  color: T.ink,
  width: '100%',
};
const focusOn = (e: React.FocusEvent<HTMLElement>) => {
  e.currentTarget.style.borderColor = T.g600;
};
const focusOff = (e: React.FocusEvent<HTMLElement>) => {
  e.currentTarget.style.borderColor = 'transparent';
};

const Block = ({
  title,
  hint,
  children,
}: {
  title?: string;
  hint?: string;
  children: React.ReactNode;
}) => (
  <section
    style={{
      background: T.white,
      borderRadius: R.md,
      padding: 20,
      display: 'flex',
      flexDirection: 'column',
      gap: 16,
    }}
  >
    {title && (
      <div>
        <h2
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 800,
            color: T.ink,
            letterSpacing: '-0.01em',
          }}
        >
          {title}
        </h2>
        {hint && (
          <p style={{ margin: '4px 0 0', fontSize: 13.5, color: T.mid, lineHeight: 1.5 }}>{hint}</p>
        )}
      </div>
    )}
    {children}
  </section>
);

const Field = ({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
}) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <label htmlFor={htmlFor} style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>
      {label}
    </label>
    {children}
    {hint && <p style={{ margin: 0, fontSize: 12.5, color: T.mid }}>{hint}</p>}
  </div>
);

const InputIcon = ({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) => (
  <div style={{ position: 'relative' }}>
    <span
      style={{
        position: 'absolute',
        left: 14,
        top: 0,
        bottom: 0,
        display: 'flex',
        alignItems: 'center',
        pointerEvents: 'none',
        zIndex: 1,
      }}
    >
      <Icon size={16} color={T.g600} />
    </span>
    {children}
  </div>
);

const selectTriggerStyle: React.CSSProperties = {
  height: 48,
  borderRadius: R.button,
  border: '2px solid transparent',
  background: T.white,
  fontSize: 15,
  fontFamily: 'inherit',
};

const PublishProduct = () => {
  const navigate = useNavigate();
  const { user, userProfile, refreshProfile } = useAuth();
  const { requireAuth } = useGuestGate();
  const [loading, setLoading] = useState(false);
  const [selectedImages, setSelectedImages] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [formData, setFormData] = useState({
    product_type: '',
    category: '',
    sale_unit: 'kg' as 'kg' | 'tonelada' | 'unidade' | 'caixa' | 'saco' | 'litro',
    min_order_quantity: '1',
    package_weight_kg: '',
    product_variety: '',
    product_condition: '',
    packaging_type: '',
    quantity: '',
    harvest_date: '',
    price: '',
    province_id: userProfile?.province_id || '',
    municipality_id: userProfile?.municipality_id || '',
    farmer_name: userProfile?.full_name || '',
    contact: userProfile?.phone || userProfile?.email || '',
    description: '',
    logistics_access: 'sim',
  });
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [openProductPicker, setOpenProductPicker] = useState(false);
  const [locationStatus, setLocationStatus] = useState<'idle' | 'loading' | 'found' | 'error'>(
    'idle'
  );
  const [locationMessage, setLocationMessage] = useState(
    'Pode usar a sua localização actual ou ajustar o marcador no mapa.'
  );
  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);
  const [step, setStep] = useState(0);

  const imagePreviewUrlsRef = useRef<string[]>([]);

  const detectCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('error');
      setLocationMessage(
        'Este navegador não disponibiliza geolocalização. Ajuste o marcador no mapa.'
      );
      return;
    }
    setLocationStatus('loading');
    setLocationMessage('A localizar a posição actual…');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = { lat: position.coords.latitude, lng: position.coords.longitude };
        setLocation(next);
        setLocationStatus('found');
        setLocationMessage('Localização actual encontrada. Pode ajustar o marcador se necessário.');
      },
      (error) => {
        setLocationStatus('error');
        setLocationMessage(
          error.code === error.PERMISSION_DENIED
            ? 'Permissão de localização negada. Permita a localização nas definições do navegador ou ajuste o mapa.'
            : 'Não foi possível obter a localização actual. Ajuste o marcador no mapa.'
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  };

  useEffect(() => {
    detectCurrentLocation();
  }, []);

  useEffect(() => {
    return () => {
      imagePreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      imagePreviewUrlsRef.current = [];
    };
  }, []);

  const emailConfirmed = !!(user as any)?.email_confirmed_at || !!userProfile?.email_verified;
  if (user && !emailConfirmed) {
    return (
      <div className="min-h-screen bg-background p-4 flex items-center justify-center">
        <Card className="max-w-md">
          <CardContent className="p-6 text-center">
            <Package className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold mb-2">E-mail não confirmado</h2>
            <p className="text-muted-foreground mb-4">
              Confirme o seu e-mail para poder publicar produtos. Sem confirmação, o seu acesso é
              apenas de visualização.
            </p>
            <Button onClick={() => navigate('/confirmar-email')} className="w-full">
              Confirmar E-mail
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const userType = String(userProfile?.user_type ?? '').toLowerCase();
  const canPublishProducts = ['agricultor', 'agente'].includes(userType);

  if (user && userProfile?.user_type && !canPublishProducts) {
    return (
      <div className="min-h-screen bg-background p-4 flex items-center justify-center">
        <Card className="max-w-md">
          <CardContent className="p-6 text-center">
            <Package className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <h2 className="text-xl font-semibold mb-2">Publicação não disponível</h2>
            <p className="text-muted-foreground mb-4">
              A publicação de produtos está disponível apenas para agricultores e agentes. O seu
              perfil actual ({userType}) não tem esta permissão.
            </p>
            <Button onClick={() => navigate('/app')} className="w-full">
              Voltar ao Feed
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const files = Array.from(input.files || []);
    // Permite selecionar imagens em várias etapas sem perder as já escolhidas.
    input.value = '';
    if (files.length === 0) return;

    const validFiles = files.filter((file) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        toast({
          title: 'Ficheiro inválido',
          description: `${file.name} não é uma imagem. Escolha JPG, PNG ou WEBP.`,
          variant: 'destructive',
        });
        return false;
      }
      if (file.size <= 0 || file.size > MAX_PRODUCT_IMAGE_SIZE_BYTES) {
        toast({
          title: 'Tamanho de imagem inválido',
          description: `${file.name} excede o limite de 10 MB ou está vazio. Escolha uma imagem menor.`,
          variant: 'destructive',
        });
        return false;
      }
      return true;
    });
    const current = selectedImages;
    const additions = validFiles.filter(
      (file) =>
        !current.some(
          (existing) =>
            existing.name === file.name &&
            existing.size === file.size &&
            existing.lastModified === file.lastModified
        )
    );
    const nextFiles = [...current, ...additions];
    if (nextFiles.length > 10) {
      toast({
        title: 'Limite de imagens',
        description:
          'Pode adicionar até 10 imagens no total. Remova alguma imagem antes de continuar.',
        variant: 'destructive',
      });
      return;
    }
    if (additions.length === 0) return;

    const nextPreviews = additions.map((file) => URL.createObjectURL(file));
    imagePreviewUrlsRef.current = [...imagePreviewUrlsRef.current, ...nextPreviews];
    setSelectedImages(nextFiles);
    setImagePreviews((previous) => [...previous, ...nextPreviews]);
  };

  const removeImage = (index: number) => {
    const removedUrl = imagePreviewUrlsRef.current[index];
    if (removedUrl) URL.revokeObjectURL(removedUrl);
    imagePreviewUrlsRef.current = imagePreviewUrlsRef.current.filter((_, i) => i !== index);
    setSelectedImages((prev) => prev.filter((_, i) => i !== index));
    setImagePreviews((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      // Modo convidado: guarda o rascunho localmente e convida ao cadastro
      pushGuestItem('products', {
        id: `guest-${Date.now()}`,
        ...formData,
        photos: imagePreviews,
        status: 'rascunho_local',
        created_at: new Date().toISOString(),
      });
      toast({
        title: 'Rascunho local guardado',
        description: 'Cria a tua conta para publicar este produto de verdade no AgriLink.',
      });
      requireAuth(
        'Para publicares este produto de verdade e chegares a compradores reais, precisas de uma conta AgriLink.'
      );
      return;
    }

    if (!userProfile?.identity_document?.trim()) {
      setIdentityDialogOpen(true);
      return;
    }

    if (selectedImages.length < 3) {
      toast({
        title: 'Imagens obrigatórias',
        description: 'Você precisa adicionar pelo menos 3 imagens do produto',
        variant: 'destructive',
      });
      return;
    }

    if (!formData.category) {
      toast({
        title: 'Categoria obrigatória',
        description: 'Selecione uma categoria para o produto',
        variant: 'destructive',
      });
      return;
    }

    if (
      !location ||
      !Number.isFinite(location.lat) ||
      !Number.isFinite(location.lng) ||
      location.lat < -90 ||
      location.lat > 90 ||
      location.lng < -180 ||
      location.lng > 180
    ) {
      toast({
        title: 'Localização obrigatória',
        description: 'Marque no mapa a localização de origem do produto antes de publicar.',
        variant: 'destructive',
      });
      return;
    }

    try {
      validateProductSubmission({
        product_type: formData.product_type,
        quantity: Number(formData.quantity),
        harvest_date: formData.harvest_date,
        price: Number(formData.price),
        province_id: formData.province_id,
        municipality_id: formData.municipality_id,
        logistics_access: formData.logistics_access as 'sim' | 'nao' | 'parcial',
        photos: selectedImages.map((file) => file.name),
        category: formData.category,
        sale_unit: formData.sale_unit,
        min_order_quantity: Number(formData.min_order_quantity),
        package_weight_kg: formData.package_weight_kg ? Number(formData.package_weight_kg) : null,
      });
    } catch (validationError: any) {
      toast({
        title: 'Erro de validação',
        description: validationError?.message || 'Dados do produto inválidos.',
        variant: 'destructive',
      });
      return;
    }

    setLoading(true);
    const uploadedPaths: string[] = [];

    try {
      const uploadedUrls: string[] = [];
      for (let i = 0; i < selectedImages.length; i++) {
        const file = selectedImages[i];
        const fileExt =
          file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
        const fileName = user.id + '/' + crypto.randomUUID() + '.' + fileExt;
        const { error: uploadError } = await supabase.storage
          .from('product-photos')
          .upload(fileName, file, {
            contentType: file.type,
            cacheControl: '3600',
            upsert: false,
          });
        if (uploadError) throw uploadError;
        uploadedPaths.push(fileName);
        const {
          data: { publicUrl },
        } = supabase.storage.from('product-photos').getPublicUrl(fileName);
        uploadedUrls.push(publicUrl);
      }

      const { data: imagePreflight, error: imagePreflightError } = await supabase.functions.invoke(
        'product-image-preflight',
        { body: { paths: uploadedPaths } },
      );
      if (imagePreflightError) {
        throw new Error('Não foi possível validar a integridade das imagens. Tente novamente.');
      }
      if (imagePreflight?.integrity_status !== 'passed') {
        throw new Error('Uma ou mais imagens não passaram na validação. Confirme os ficheiros e tente novamente.');
      }

      const { data: inserted, error } = await supabase
        .from('products')
        .insert({
          user_id: user.id,
          product_type: formData.product_type,
          category: formData.category,
          sale_unit: formData.sale_unit,
          min_order_quantity: parseFloat(formData.min_order_quantity),
          package_weight_kg: formData.package_weight_kg
            ? parseFloat(formData.package_weight_kg)
            : null,
          product_variety: formData.product_variety.trim() || null,
          product_condition: formData.product_condition || null,
          packaging_type: formData.packaging_type.trim() || null,
          quantity: parseFloat(formData.quantity),
          harvest_date: formData.harvest_date,
          price: parseFloat(formData.price),
          province_id: formData.province_id,
          municipality_id: formData.municipality_id,
          farmer_name: formData.farmer_name,
          contact: formData.contact,
          description: formData.description,
          logistics_access: formData.logistics_access as 'sim' | 'nao' | 'parcial',
          status: 'pending_approval',
          photos: uploadedUrls,
          location_lat: location?.lat || null,
          location_lng: location?.lng || null,
        })
        .select('id')
        .single();

      if (error) throw error;

      // Trigger AI verification against fichas técnicas (fire-and-forget)
      if (inserted?.id) {
        supabase.functions
          .invoke('verify-product-ficha', {
            body: { product_id: inserted.id },
          })
          .catch((e) => console.error('verify error', e));
      }

      toast({
        title: 'Produto enviado para aprovação',
        description:
          'O seu produto foi recebido e ficará visível no feed após aprovação dos administradores.',
      });
      navigate('/perfil');
    } catch (error: any) {
      if (uploadedPaths.length > 0) {
        const { error: cleanupError } = await supabase.storage
          .from('product-photos')
          .remove(uploadedPaths);
        if (cleanupError) {
          console.error('Falha ao limpar imagens após publicação incompleta:', cleanupError);
        }
      }
      console.error('Erro ao publicar produto:', error);
      toast({
        title: 'Erro ao publicar produto',
        description:
          error.message ||
          'Ocorreu um erro ao publicar o produto. Verifique os campos e tente novamente.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const minHarvestDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  /* Valida só o que pertence ao passo atual, com mensagens claras */
  const validateStep = (current: number): string | null => {
    if (current === 0) {
      if (!formData.product_type) return 'Escolha o produto agrícola que vai vender.';
      if (!formData.category)
        return 'Escolha a categoria: define em que filtro o produto aparece no feed.';
    }
    if (current === 1) {
      if (!(Number(formData.quantity) > 0)) return 'Indique a quantidade disponível.';
      if (!(Number(formData.price) > 0)) return 'Indique o preço por unidade de venda.';
      if (!(Number(formData.min_order_quantity) > 0))
        return 'Indique a quantidade mínima por encomenda.';
      if (!formData.harvest_date) return 'Indique a data de colheita prevista.';
      if (formData.harvest_date < minHarvestDate)
        return 'A colheita deve ser prevista para pelo menos 30 dias a partir de hoje.';
    }
    if (current === 2) {
      if (!formData.province_id || !formData.municipality_id)
        return 'Selecione a província e o município.';
      if (!location) return 'Marque no mapa a localização de origem do produto.';
      if (!formData.farmer_name.trim() || !(formData.contact || '').trim())
        return 'Confirme o nome do produtor e o contacto.';
      if (selectedImages.length < 3)
        return `Adicione pelo menos 3 fotos (faltam ${3 - selectedImages.length}).`;
    }
    return null;
  };

  const goToStep = (next: number) => {
    setStep(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNext = () => {
    const problem = validateStep(step);
    if (problem) {
      toast({ title: 'Falta um detalhe', description: problem, variant: 'destructive' });
      return;
    }
    goToStep(Math.min(step + 1, STEPS.length - 1));
  };

  const availableMunicipalities =
    angolaProvinces.find((p) => p.id === formData.province_id)?.municipalities || [];

  const selectedCategory = PRODUCT_CATEGORIES.find((c) => c.id === formData.category);

  return (
    <>
      <IdentityActionDialog
        open={identityDialogOpen}
        actionLabel="a publicação do produto"
        onOpenChange={setIdentityDialogOpen}
        onCompleted={async () => {
          await refreshProfile();
        }}
      />

      <div
        style={{ minHeight: '100vh', background: T.canvas, fontFamily: FONT, paddingBottom: 'calc(110px + env(safe-area-inset-bottom))' }}
      >
        {/* ═══ CABEÇALHO + PASSOS ═══ */}
        <header style={{ position: 'sticky', top: 0, zIndex: 30, background: T.canvas }}>
          <div style={{ maxWidth: 720, margin: '0 auto', padding: '10px 16px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48 }}>
              <button
                type="button"
                aria-label="Voltar"
                onClick={() => (step === 0 ? navigate('/app') : goToStep(step - 1))}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: R.button,
                  border: 0,
                  background: T.g50,
                  color: T.g900,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <ArrowLeft size={19} aria-hidden="true" />
              </button>
              <div style={{ minWidth: 0, flex: 1 }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: 18,
                    fontWeight: 800,
                    color: T.ink,
                    letterSpacing: '-0.02em',
                  }}
                >
                  Publicar produto
                </h1>
                <p style={{ margin: '2px 0 0', fontSize: 13, color: T.mid, fontWeight: 500 }}>
                  Passo {step + 1} de {STEPS.length} · {STEPS[step].hint}
                </p>
              </div>
              <img
                src={agrilinkLogo}
                alt="AgriLink"
                style={{ height: 24, width: 'auto', objectFit: 'contain' }}
              />
            </div>

            <ol
              aria-label="Passos da publicação"
              style={{
                listStyle: 'none',
                margin: '12px 0 0',
                padding: 0,
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              {STEPS.map((item) => {
                const done = item.id < step;
                const active = item.id === step;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={active ? 'step' : undefined}
                      disabled={item.id > step}
                      onClick={() => item.id < step && goToStep(item.id)}
                      style={{
                        width: '100%',
                        minHeight: 52,
                        padding: '8px 10px',
                        border: 0,
                        borderRadius: R.button,
                        fontFamily: 'inherit',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        cursor: item.id < step ? 'pointer' : 'default',
                        background: active ? T.g600 : done ? T.g50 : T.white,
                        color: active ? T.white : T.ink,
                      }}
                    >
                      <span
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: '50%',
                          flexShrink: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 13,
                          fontWeight: 800,
                          background: active ? 'rgba(255,255,255,0.22)' : done ? T.g600 : T.g50,
                          color: active || done ? T.white : T.mid,
                        }}
                      >
                        {done ? <Check size={14} aria-hidden="true" /> : item.id + 1}
                      </span>
                      <span style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.2 }}>
                        {item.title}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </header>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (step < STEPS.length - 1) handleNext();
            else handleSubmit(e);
          }}
          noValidate
          autoComplete="off"
          key={step}
          style={{
            maxWidth: 720,
            margin: '0 auto',
            padding: '16px 16px 0',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            animation: 'stepIn 0.25s ease-out',
          }}
        >
          {/* ═══ PASSO 1 — PRODUTO ═══ */}
          {step === 0 && (
            <>
              <Block
                title="Que produto vai publicar?"
                hint="Escolha no catálogo agrícola. Pode pesquisar pelo nome."
              >
                <Popover open={openProductPicker} onOpenChange={setOpenProductPicker}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      role="combobox"
                      aria-expanded={openProductPicker}
                      style={{
                        ...fieldStyle,
                        background: T.g50,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                        textAlign: 'left',
                        color: formData.product_type ? T.ink : T.mid,
                        fontWeight: formData.product_type ? 700 : 500,
                      }}
                    >
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {formData.product_type || 'Pesquisar ou selecionar produto'}
                      </span>
                      <ChevronsUpDown
                        size={16}
                        aria-hidden="true"
                        style={{ opacity: 0.6, flexShrink: 0 }}
                      />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0"
                    style={{ zIndex: 1200 }}
                  >
                    <Command>
                      <CommandInput
                        placeholder="Digite o nome do produto..."
                        aria-label="Pesquisar produto agrícola"
                      />
                      <CommandList>
                        <CommandEmpty>Nenhum produto encontrado no catálogo.</CommandEmpty>
                        {AGRICULTURAL_PRODUCT_GROUPS.map((group) => (
                          <CommandGroup key={group.label} heading={group.label}>
                            {group.products.map((product) => (
                              <CommandItem
                                key={product}
                                value={product}
                                onSelect={() => {
                                  const normalized = product.toLocaleLowerCase('pt');
                                  const category = /ovo|codorniz|galinha.*ovo|pata.*ovo/.test(
                                    normalized
                                  )
                                    ? 'ovos'
                                    : /frango|galinha|pato|peru|carne/.test(normalized)
                                      ? 'carnes'
                                      : /leite|queijo|iogurte|manteiga|nata|requeij|coalhada|lácteo|lacteo/.test(
                                            normalized
                                          )
                                        ? 'lacteos'
                                        : '';
                                  setFormData((prev) => ({
                                    ...prev,
                                    product_type: product,
                                    ...(category ? { category } : {}),
                                    ...(normalized.includes('ovo')
                                      ? { sale_unit: 'caixa' as const }
                                      : {}),
                                  }));
                                  setOpenProductPicker(false);
                                }}
                              >
                                <Check
                                  className={`mr-2 h-4 w-4 ${formData.product_type === product ? 'opacity-100' : 'opacity-0'}`}
                                />
                                {product}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        ))}
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </Block>

              <Block
                title="Em que categoria aparece?"
                hint="Define em que filtro do feed o seu produto será encontrado."
              >
                <div
                  role="group"
                  aria-label="Categoria"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
                    gap: 8,
                  }}
                >
                  {PRODUCT_CATEGORIES.map((c) => {
                    const active = formData.category === c.id;
                    return (
                      <button
                        type="button"
                        key={c.id}
                        aria-pressed={active}
                        onClick={() => setFormData((prev) => ({ ...prev, category: c.id }))}
                        style={{
                          minHeight: 72,
                          border: 0,
                          borderRadius: R.button,
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          padding: '10px 6px',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                          background: active ? c.color : T.g50,
                          color: active ? '#fff' : T.ink,
                        }}
                      >
                        <FontAwesomeIcon
                          icon={c.icon}
                          style={{ fontSize: 18, color: active ? '#fff' : c.color }}
                        />
                        <span style={{ fontSize: 12, fontWeight: 700 }}>{c.label}</span>
                      </button>
                    );
                  })}
                </div>
              </Block>

              <Block
                title="Detalhes do produto"
                hint="Opcional, mas ajuda os compradores a decidir."
              >
                <div className="publish-grid">
                  <Field label="Variedade" htmlFor="product_variety">
                    <input
                      id="product_variety"
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={formData.product_variety}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, product_variety: e.target.value }))
                      }
                      placeholder="Se for conhecida"
                    />
                  </Field>
                  <Field label="Estado do produto" htmlFor="product_condition">
                    <Select
                      value={formData.product_condition || 'nao_especificado'}
                      onValueChange={(value) =>
                        setFormData((prev) => ({
                          ...prev,
                          product_condition: value === 'nao_especificado' ? '' : value,
                        }))
                      }
                    >
                      <SelectTrigger id="product_condition" style={selectTriggerStyle}>
                        <SelectValue placeholder="Selecionar estado" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="nao_especificado">Não especificado</SelectItem>
                        <SelectItem value="fresco">Fresco</SelectItem>
                        <SelectItem value="seco">Seco</SelectItem>
                        <SelectItem value="maduro">Maduro</SelectItem>
                        <SelectItem value="verde">Verde</SelectItem>
                        <SelectItem value="transformado">Transformado</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Acondicionamento" htmlFor="packaging_type">
                    <input
                      id="packaging_type"
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={formData.packaging_type}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, packaging_type: e.target.value }))
                      }
                      placeholder="Ex.: caixa ventilada"
                    />
                  </Field>
                </div>
              </Block>
            </>
          )}

          {/* ═══ PASSO 2 — OFERTA ═══ */}
          {step === 1 && (
            <>
              <Block
                title="Quanto tem e a que preço?"
                hint={formData.product_type ? `Para: ${formData.product_type}` : undefined}
              >
                <div className="publish-grid">
                  <Field label="Unidade de venda" htmlFor="sale_unit">
                    <Select
                      value={formData.sale_unit}
                      onValueChange={(value) =>
                        setFormData((prev) => ({
                          ...prev,
                          sale_unit: value as typeof formData.sale_unit,
                        }))
                      }
                    >
                      <SelectTrigger id="sale_unit" style={selectTriggerStyle}>
                        <SelectValue placeholder="Escolher unidade" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="kg">Quilograma (kg)</SelectItem>
                        <SelectItem value="tonelada">Tonelada</SelectItem>
                        <SelectItem value="unidade">Unidade</SelectItem>
                        <SelectItem value="caixa">Caixa</SelectItem>
                        <SelectItem value="saco">Saco</SelectItem>
                        <SelectItem value="litro">Litro</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label={`Quantidade disponível (${formData.sale_unit})`} htmlFor="quantity">
                    <input
                      id="quantity"
                      type="number"
                      inputMode="decimal"
                      min="1"
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={formData.quantity}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, quantity: e.target.value }))
                      }
                      placeholder="Ex.: 1000"
                    />
                  </Field>
                  <Field label={`Preço por ${formData.sale_unit} (Kz)`} htmlFor="price">
                    <input
                      id="price"
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="0.01"
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={formData.price}
                      onChange={(e) => setFormData((prev) => ({ ...prev, price: e.target.value }))}
                      placeholder="Ex.: 150"
                    />
                  </Field>
                  <Field
                    label={`Mínimo por encomenda (${formData.sale_unit})`}
                    htmlFor="min_order_quantity"
                  >
                    <input
                      id="min_order_quantity"
                      type="number"
                      inputMode="decimal"
                      min="1"
                      step="1"
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={formData.min_order_quantity}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, min_order_quantity: e.target.value }))
                      }
                    />
                  </Field>
                  {(formData.sale_unit === 'caixa' || formData.sale_unit === 'saco') && (
                    <Field
                      label={`Peso por ${formData.sale_unit} (kg)`}
                      htmlFor="package_weight_kg"
                      hint="Se souber"
                    >
                      <input
                        id="package_weight_kg"
                        type="number"
                        inputMode="decimal"
                        min="0.001"
                        step="any"
                        style={fieldStyle}
                        onFocus={focusOn}
                        onBlur={focusOff}
                        value={formData.package_weight_kg}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, package_weight_kg: e.target.value }))
                        }
                        placeholder="Ex.: 20"
                      />
                    </Field>
                  )}
                </div>
                {Number(formData.quantity) > 0 && Number(formData.price) > 0 && (
                  <p
                    style={{
                      margin: 0,
                      padding: '10px 14px',
                      borderRadius: R.md,
                      background: T.g50,
                      color: T.g900,
                      fontSize: 14,
                      fontWeight: 600,
                    }}
                  >
                    Valor total do stock:{' '}
                    <strong>
                      {(Number(formData.quantity) * Number(formData.price)).toLocaleString('pt-AO')}{' '}
                      Kz
                    </strong>
                  </p>
                )}
              </Block>

              <Block title="Quando fica pronto?">
                <Field
                  label="Data de colheita prevista"
                  htmlFor="harvest_date"
                  hint="A colheita deve ser prevista para pelo menos 30 dias a partir de hoje."
                >
                  <InputIcon icon={Calendar}>
                    <input
                      id="harvest_date"
                      type="date"
                      min={minHarvestDate}
                      style={{ ...fieldStyle, paddingLeft: 40 }}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={formData.harvest_date}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, harvest_date: e.target.value }))
                      }
                    />
                  </InputIcon>
                </Field>
                <Field label="Acesso à logística" htmlFor="logistics_access">
                  <Select
                    value={formData.logistics_access}
                    onValueChange={(value) =>
                      setFormData((prev) => ({ ...prev, logistics_access: value }))
                    }
                  >
                    <SelectTrigger id="logistics_access" style={selectTriggerStyle}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sim">Sim - Tenho transporte</SelectItem>
                      <SelectItem value="parcial">Parcial - Preciso de apoio</SelectItem>
                      <SelectItem value="nao">Não - Preciso de transporte</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </Block>

              <Block
                title="Descrição"
                hint="Qualidade, variedade, métodos de cultivo, certificações… (opcional)"
              >
                <textarea
                  id="description"
                  value={formData.description}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Descreva o seu produto"
                  onFocus={focusOn}
                  onBlur={focusOff}
                  style={{
                    ...fieldStyle,
                    height: 'auto',
                    minHeight: 110,
                    padding: 14,
                    resize: 'vertical',
                    background: T.g50,
                  }}
                />
              </Block>
            </>
          )}

          {/* ═══ PASSO 3 — LOCAL E FOTOS ═══ */}
          {step === 2 && (
            <>
              <Block title="Onde está o produto?">
                <div className="publish-grid">
                  <Field label="Província">
                    <Select
                      value={formData.province_id}
                      onValueChange={(value) =>
                        setFormData((prev) => ({
                          ...prev,
                          province_id: value,
                          municipality_id: '',
                        }))
                      }
                    >
                      <SelectTrigger style={selectTriggerStyle}>
                        <SelectValue placeholder="Selecione a província" />
                      </SelectTrigger>
                      <SelectContent>
                        {angolaProvinces.map((province) => (
                          <SelectItem key={province.id} value={province.id}>
                            {province.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Município">
                    <Select
                      value={formData.municipality_id}
                      onValueChange={(value) =>
                        setFormData((prev) => ({ ...prev, municipality_id: value }))
                      }
                      disabled={!formData.province_id}
                    >
                      <SelectTrigger style={selectTriggerStyle}>
                        <SelectValue
                          placeholder={
                            formData.province_id
                              ? 'Selecione o município'
                              : 'Escolha primeiro a província'
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {availableMunicipalities.map((municipality) => (
                          <SelectItem key={municipality.id} value={municipality.id}>
                            {municipality.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <p
                      style={{
                        margin: 0,
                        fontSize: 13.5,
                        color: locationStatus === 'error' ? '#B8341E' : T.mid,
                        flex: '1 1 220px',
                      }}
                      aria-live="polite"
                    >
                      {locationMessage}
                    </p>
                    <button
                      type="button"
                      onClick={detectCurrentLocation}
                      disabled={locationStatus === 'loading'}
                      style={{
                        minHeight: 44,
                        padding: '0 16px',
                        border: 0,
                        borderRadius: R.button,
                        background: T.g50,
                        color: T.g900,
                        fontFamily: 'inherit',
                        fontSize: 14,
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        cursor: 'pointer',
                      }}
                    >
                      <Navigation size={16} aria-hidden="true" />
                      {locationStatus === 'loading' ? 'A localizar…' : 'Usar a minha localização'}
                    </button>
                  </div>
                  <div
                    style={{ width: '100%', borderRadius: R.md, overflow: 'hidden', height: 280 }}
                  >
                    <SimpleLeafletMap
                      center={location || { lat: -8.839, lng: 13.234 }}
                      zoom={location ? 15 : 6}
                      height={280}
                      onClick={(c) => setLocation(c)}
                      markers={
                        location ? [{ lat: location.lat, lng: location.lng, color: '#DC2626' }] : []
                      }
                      clickMarkerColor="#DC2626"
                    />
                  </div>
                  <p
                    style={{
                      margin: 0,
                      fontSize: 13,
                      color: location ? T.g600 : T.mid,
                      fontWeight: 600,
                    }}
                  >
                    {location
                      ? `Local marcado: ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
                      : 'Toque no mapa para marcar o local de origem.'}
                  </p>
                </div>
              </Block>

              <Block
                title="Fotos do produto"
                hint="Mínimo 3, máximo 10 (JPG, PNG ou WEBP). Pode escolher em várias etapas."
              >
                <input
                  id="photos"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleImageChange}
                  style={{ display: 'none' }}
                />
                <label
                  htmlFor="photos"
                  style={{
                    cursor: 'pointer',
                    borderRadius: R.md,
                    background: T.g50,
                    padding: '22px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                    textAlign: 'center',
                  }}
                >
                  <Upload size={24} color={T.g600} aria-hidden="true" />
                  <span style={{ fontSize: 14.5, fontWeight: 700, color: T.ink }}>
                    Adicionar fotos
                  </span>
                  <span style={{ fontSize: 12.5, color: T.mid }}>Toque para escolher imagens</span>
                </label>

                {imagePreviews.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
                      gap: 10,
                    }}
                  >
                    {imagePreviews.map((preview, index) => (
                      <div key={preview} style={{ position: 'relative' }}>
                        <img
                          src={preview}
                          alt={`Foto ${index + 1}`}
                          style={{
                            width: '100%',
                            height: 104,
                            objectFit: 'cover',
                            borderRadius: R.md,
                            display: 'block',
                          }}
                        />
                        <button
                          type="button"
                          aria-label={`Remover foto ${index + 1}`}
                          onClick={() => removeImage(index)}
                          style={{
                            position: 'absolute',
                            top: 6,
                            right: 6,
                            width: 30,
                            height: 30,
                            borderRadius: '50%',
                            border: 0,
                            background: 'rgba(22,35,28,0.78)',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <X size={15} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <p
                  aria-live="polite"
                  style={{
                    margin: 0,
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: selectedImages.length >= 3 ? T.g600 : '#7A4A06',
                  }}
                >
                  {selectedImages.length >= 3
                    ? `${selectedImages.length} fotos selecionadas — requisito cumprido`
                    : `${selectedImages.length} de 3 fotos mínimas`}
                </p>
              </Block>

              <Block
                title="Produtor e contacto"
                hint="Preenchido com os dados do seu perfil. Pode corrigir."
              >
                <div className="publish-grid">
                  <Field label="Nome do produtor" htmlFor="farmer_name">
                    <InputIcon icon={User}>
                      <input
                        id="farmer_name"
                        style={{ ...fieldStyle, paddingLeft: 40 }}
                        onFocus={focusOn}
                        onBlur={focusOff}
                        value={formData.farmer_name || userProfile?.full_name || ''}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, farmer_name: e.target.value }))
                        }
                      />
                    </InputIcon>
                  </Field>
                  <Field label="Contacto" htmlFor="contact">
                    <input
                      id="contact"
                      style={fieldStyle}
                      onFocus={focusOn}
                      onBlur={focusOff}
                      value={formData.contact || userProfile?.phone || userProfile?.email || ''}
                      onChange={(e) =>
                        setFormData((prev) => ({ ...prev, contact: e.target.value }))
                      }
                      placeholder="Telefone ou email"
                    />
                  </Field>
                </div>
              </Block>

              {/* Resumo final */}
              <Block title="Resumo da publicação">
                <dl
                  style={{
                    margin: 0,
                    display: 'grid',
                    gridTemplateColumns: 'auto 1fr',
                    gap: '8px 16px',
                    fontSize: 14,
                  }}
                >
                  {[
                    ['Produto', formData.product_type || '—'],
                    ['Categoria', selectedCategory?.label || '—'],
                    [
                      'Quantidade',
                      formData.quantity
                        ? `${Number(formData.quantity).toLocaleString('pt-AO')} ${formData.sale_unit}`
                        : '—',
                    ],
                    [
                      'Preço',
                      formData.price
                        ? `${Number(formData.price).toLocaleString('pt-AO')} Kz/${formData.sale_unit}`
                        : '—',
                    ],
                    [
                      'Colheita',
                      formData.harvest_date
                        ? new Date(formData.harvest_date).toLocaleDateString('pt-AO')
                        : '—',
                    ],
                  ].map(([label, value]) => (
                    <div key={label} style={{ display: 'contents' }}>
                      <dt style={{ color: T.mid, fontWeight: 600 }}>{label}</dt>
                      <dd style={{ margin: 0, color: T.ink, fontWeight: 700, textAlign: 'right' }}>
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p style={{ margin: 0, fontSize: 13, color: T.mid, lineHeight: 1.55 }}>
                  Depois de publicar, o produto é verificado pelos administradores e fica visível no
                  feed após aprovação.
                </p>
              </Block>
            </>
          )}

          {/* ═══ BARRA DE AÇÕES ═══ */}
          <div
            style={{
              position: 'fixed',
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 30,
              background: T.white,
              padding: '12px 16px calc(12px + env(safe-area-inset-bottom))',
            }}
          >
            <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', gap: 10 }}>
              {step > 0 && (
                <button
                  type="button"
                  onClick={() => goToStep(step - 1)}
                  disabled={loading}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    border: 0,
                    borderRadius: R.button,
                    background: T.g50,
                    color: T.g900,
                    fontFamily: 'inherit',
                    fontSize: 14.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Voltar
                </button>
              )}
              {step < STEPS.length - 1 ? (
                <button
                  type="submit"
                  style={{
                    flex: 2,
                    minHeight: 48,
                    border: 0,
                    borderRadius: R.button,
                    background: T.g600,
                    color: T.white,
                    fontFamily: 'inherit',
                    fontSize: 14.5,
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: 'pointer',
                  }}
                >
                  Continuar <ArrowRight size={17} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    flex: 2,
                    minHeight: 48,
                    border: 0,
                    borderRadius: R.button,
                    background: T.g600,
                    color: T.white,
                    fontFamily: 'inherit',
                    fontSize: 14.5,
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    cursor: loading ? 'wait' : 'pointer',
                    opacity: loading ? 0.7 : 1,
                  }}
                >
                  <Package size={17} aria-hidden="true" />{' '}
                  {loading ? 'A publicar…' : 'Publicar produto'}
                </button>
              )}
            </div>
          </div>
        </form>

        <style>{`
          * { box-sizing: border-box; }
          @keyframes stepIn { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: translateY(0) } }
          .publish-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
          input:focus-visible, textarea:focus-visible, button:focus-visible { outline: 2px solid ${T.g600}; outline-offset: 2px; box-shadow: none; }
          @media (max-width: 560px) { .publish-grid { grid-template-columns: minmax(0, 1fr); } }
          @media (prefers-reduced-motion: reduce) { * { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
        `}</style>
      </div>
    </>
  );
};

export default PublishProduct;
