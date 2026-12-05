import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../components/ui/command';
import { ArrowLeft, Check, ChevronsUpDown, Package, Calendar, DollarSign, Hash, MapPin, Navigation, User, Upload, X } from 'lucide-react';
import { angolaProvinces } from '../data/angola-locations';
import { useAuth } from '../contexts/AuthContext';
import { useGuestGate } from '../contexts/GuestGateContext';
import { pushGuestItem } from '../lib/guestSession';
import { supabase } from '../integrations/supabase/client';
import { toast } from '../hooks/use-toast';
import agrilinkLogo from '../assets/agrilink-logo.png'
import { PRODUCT_CATEGORIES } from '../lib/productCategories'
import { AGRICULTURAL_PRODUCT_GROUPS } from '../lib/agriculturalProducts'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import SimpleLeafletMap from '../components/SimpleLeafletMap';
import { validateProductSubmission } from '../features/products/businessRules'
import IdentityActionDialog from '../components/IdentityActionDialog'

const MAX_PRODUCT_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;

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
    logistics_access: 'sim'
  });
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [openProductPicker, setOpenProductPicker] = useState(false);
  const [locationStatus, setLocationStatus] = useState<'idle' | 'loading' | 'found' | 'error'>('idle');
  const [locationMessage, setLocationMessage] = useState('Pode usar a sua localização actual ou ajustar o marcador no mapa.');
  const [identityDialogOpen, setIdentityDialogOpen] = useState(false);

  const imagePreviewUrlsRef = useRef<string[]>([]);

  const detectCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus('error');
      setLocationMessage('Este navegador não disponibiliza geolocalização. Ajuste o marcador no mapa.');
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
        setLocationMessage(error.code === error.PERMISSION_DENIED
          ? 'Permissão de localização negada. Permita a localização nas definições do navegador ou ajuste o mapa.'
          : 'Não foi possível obter a localização actual. Ajuste o marcador no mapa.');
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
              Confirme o seu e-mail para poder publicar produtos. Sem confirmação, o seu acesso é apenas de visualização.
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
              A publicação de produtos está disponível apenas para agricultores e agentes. O seu perfil actual ({userType}) não tem esta permissão.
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
        toast({ title: "Ficheiro inválido", description: `${file.name} não é uma imagem. Escolha JPG, PNG ou WEBP.`, variant: "destructive" });
        return false;
      }
      if (file.size <= 0 || file.size > MAX_PRODUCT_IMAGE_SIZE_BYTES) {
        toast({
          title: "Tamanho de imagem inválido",
          description: `${file.name} excede o limite de 10 MB ou está vazio. Escolha uma imagem menor.`,
          variant: "destructive",
        });
        return false;
      }
      return true;
    });
    const current = selectedImages;
    const additions = validFiles.filter((file) =>
      !current.some((existing) => existing.name === file.name && existing.size === file.size && existing.lastModified === file.lastModified)
    );
    const nextFiles = [...current, ...additions];
    if (nextFiles.length > 10) {
      toast({ title: "Limite de imagens", description: "Pode adicionar até 10 imagens no total. Remova alguma imagem antes de continuar.", variant: "destructive" });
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
    setSelectedImages(prev => prev.filter((_, i) => i !== index));
    setImagePreviews(prev => prev.filter((_, i) => i !== index));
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
        title: "Rascunho local guardado",
        description: "Cria a tua conta para publicar este produto de verdade no AgriLink.",
      });
      requireAuth('Para publicares este produto de verdade e chegares a compradores reais, precisas de uma conta AgriLink.');
      return;
    }

    if (!userProfile?.identity_document?.trim()) {
      setIdentityDialogOpen(true);
      return;
    }

    if (selectedImages.length < 3) {
      toast({ title: "Imagens obrigatórias", description: "Você precisa adicionar pelo menos 3 imagens do produto", variant: "destructive" });
      return;
    }

    if (!formData.category) {
      toast({ title: "Categoria obrigatória", description: "Selecione uma categoria para o produto", variant: "destructive" });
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
        title: "Localização obrigatória",
        description: "Marque no mapa a localização de origem do produto antes de publicar.",
        variant: "destructive",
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
      })
    } catch (validationError: any) {
      toast({ title: "Erro de validação", description: validationError?.message || "Dados do produto inválidos.", variant: "destructive" });
      return;
    }

    setLoading(true);
    const uploadedPaths: string[] = [];

    try {
      const uploadedUrls: string[] = [];
      for (let i = 0; i < selectedImages.length; i++) {
        const file = selectedImages[i];
        const fileExt = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
        const fileName = user.id + '/' + crypto.randomUUID() + '.' + fileExt;
        const { error: uploadError } = await supabase.storage.from('product-photos').upload(fileName, file, {
          contentType: file.type,
          cacheControl: '3600',
          upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedPaths.push(fileName);
        const { data: { publicUrl } } = supabase.storage.from('product-photos').getPublicUrl(fileName);
        uploadedUrls.push(publicUrl);
      }

     const { data: inserted, error } = await supabase.from('products').insert({
  user_id: user.id,
  product_type: formData.product_type,
  category: formData.category,
  sale_unit: formData.sale_unit,
  min_order_quantity: parseFloat(formData.min_order_quantity),
  package_weight_kg: formData.package_weight_kg ? parseFloat(formData.package_weight_kg) : null,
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
  location_lng: location?.lng || null
}).select('id').single();


      if (error) throw error;

      // Trigger AI verification against fichas técnicas (fire-and-forget)
      if (inserted?.id) {
        supabase.functions.invoke('verify-product-ficha', {
          body: { product_id: inserted.id },
        }).catch((e) => console.error('verify error', e));
      }

      toast({ title: "Produto enviado para aprovação", description: "O seu produto foi recebido e ficará visível no feed após aprovação dos administradores." });
      navigate('/perfil');
    } catch (error: any) {
      if (uploadedPaths.length > 0) {
        const { error: cleanupError } = await supabase.storage.from('product-photos').remove(uploadedPaths);
        if (cleanupError) {
          console.error('Falha ao limpar imagens após publicação incompleta:', cleanupError);
        }
      }
      console.error('Erro ao publicar produto:', error);
      toast({ title: "Erro ao publicar produto", description: error.message || "Ocorreu um erro ao publicar o produto. Verifique os campos e tente novamente.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const availableMunicipalities = angolaProvinces.find(p => p.id === formData.province_id)?.municipalities || [];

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
      <div className="min-h-screen bg-[#F7F9F7] p-4">
      <div className="max-w-2xl mx-auto">
       <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between border-b border-[#C8E6CA] bg-white/95 px-3 py-2 backdrop-blur-md shadow-sm sm:px-4">
        <button type="button" aria-label="Voltar" title="Voltar" onClick={() => navigate('/app')} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C8E6CA] text-[#2c863b] hover:bg-[#F1F7F2]">
          <ArrowLeft size={18} />
        </button>
        <div className="flex min-w-0 items-center gap-2">
          <img src={agrilinkLogo} alt="AgriLink" className="h-8 w-auto object-contain" />
          <h1 className="truncate text-sm font-bold text-[#111714] sm:text-base">Publicar Produto</h1>
        </div>
        <div className="w-9" aria-hidden="true" />
      </div>

<Card className="shadow-md border border-[#E5EDE6] mt-20 bg-white rounded-2xl">
          <CardHeader className="bg-white border-b border-[#E5EDE6]">
            <CardTitle className="text-xl text-[#111714] flex items-center gap-3">
              <Package className="h-6 w-6 text-[#2c863b]" />
              Informações do Produto
            </CardTitle>
          </CardHeader>

        <CardContent className="p-6">
  <form
    onSubmit={(e) => {
      e.preventDefault(); // impede reload no mobile
      handleSubmit(e);
    }}
    noValidate
    autoComplete="off"
    className="space-y-6"
  >
    {/* Produto agrícola: catálogo agrupado, sem sugerir produtos não agrícolas */}
    <div className="space-y-2">
      <Label>Produto agrícola *</Label>
      <Popover open={openProductPicker} onOpenChange={setOpenProductPicker}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" role="combobox" aria-expanded={openProductPicker} className="h-12 w-full justify-between text-left font-normal">
            <span className="truncate">{formData.product_type || 'Pesquisar ou selecionar produto agrícola'}</span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0" style={{ zIndex: 1200 }}>
          <Command>
            <CommandInput placeholder="Digite o nome do produto..." aria-label="Pesquisar produto agrícola" />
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
                        const category = /ovo|codorniz|galinha.*ovo|pata.*ovo/.test(normalized)
                          ? 'ovos'
                          : /frango|galinha|pato|peru|carne/.test(normalized)
                            ? 'carnes'
                            : /leite|queijo|iogurte|manteiga|nata|requeij|coalhada|lácteo|lacteo/.test(normalized)
                              ? 'lacteos'
                              : '';
                        setFormData((prev) => ({
                          ...prev,
                          product_type: product,
                          ...(category ? { category } : {}),
                          ...(normalized.includes('ovo') ? { sale_unit: 'caixa' as const } : {}),
                        }));
                        setOpenProductPicker(false);
                      }}
                    >
                      <Check className={`mr-2 h-4 w-4 ${formData.product_type === product ? 'opacity-100' : 'opacity-0'}`} />
                      {product}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>

    {/* Categoria do produto (filtro do feed) */}
    <div className="space-y-2">
      <Label>Categoria *</Label>
      <p className="text-xs text-muted-foreground">
        Esta categoria define em que filtro o produto aparecerá no feed.
      </p>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {PRODUCT_CATEGORIES.map((c) => {
          const active = formData.category === c.id;
          return (
            <button
              type="button"
              key={c.id}
              onClick={() => setFormData((prev) => ({ ...prev, category: c.id }))}
              className="flex flex-col items-center justify-center gap-1 rounded-xl py-3 px-2 border transition-all"
              style={{
                background: active ? c.color : '#fff',
                color: active ? '#fff' : '#111714',
                borderColor: active ? c.color : '#E5EDE6',
                boxShadow: active ? `0 4px 12px ${c.color}40` : 'none',
              }}
            >
              <FontAwesomeIcon icon={c.icon} style={{ fontSize: 18, color: active ? '#fff' : c.color }} />
              <span className="text-[11px] font-semibold">{c.label}</span>
            </button>
          );
        })}
      </div>
    </div>

    {/* Quantidade, unidade comercial e preço */}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2">
        <Label htmlFor="sale_unit">Unidade de venda *</Label>
        <Select value={formData.sale_unit} onValueChange={(value) => setFormData((prev) => ({ ...prev, sale_unit: value as typeof formData.sale_unit }))}>
          <SelectTrigger id="sale_unit"><SelectValue placeholder="Escolher unidade" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="kg">Quilograma (kg)</SelectItem>
            <SelectItem value="tonelada">Tonelada</SelectItem>
            <SelectItem value="unidade">Unidade</SelectItem>
            <SelectItem value="caixa">Caixa</SelectItem>
            <SelectItem value="saco">Saco</SelectItem>
            <SelectItem value="litro">Litro</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="quantity">Quantidade disponível ({formData.sale_unit}) *</Label>
        <div className="relative">
          <Hash className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            id="quantity"
            type="number"
            min="1"
            value={formData.quantity}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, quantity: e.target.value }))
            }
            placeholder="1000"
            className="pl-10"
            required
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="price">Preço por {formData.sale_unit} (Kz) *</Label>
        <div className="relative">
          <DollarSign className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            id="price"
            type="number"
            min="0.01"
            step="0.01"
            value={formData.price}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, price: e.target.value }))
            }
            placeholder="150.00"
            className="pl-10"
            required
          />
        </div>
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2">
        <Label htmlFor="min_order_quantity">Quantidade mínima por encomenda ({formData.sale_unit}) *</Label>
        <Input id="min_order_quantity" type="number" min="1" step="1" value={formData.min_order_quantity} onChange={(e) => setFormData((prev) => ({ ...prev, min_order_quantity: e.target.value }))} required />
      </div>
      {(formData.sale_unit === 'caixa' || formData.sale_unit === 'saco') && (
        <div className="space-y-2">
          <Label htmlFor="package_weight_kg">Peso por {formData.sale_unit} (kg), se conhecido</Label>
          <Input id="package_weight_kg" type="number" min="0.001" step="any" value={formData.package_weight_kg} onChange={(e) => setFormData((prev) => ({ ...prev, package_weight_kg: e.target.value }))} placeholder="Ex.: 20" />
        </div>
      )}
    </div>

    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div className="space-y-2">
        <Label htmlFor="product_variety">Variedade (opcional)</Label>
        <Input id="product_variety" value={formData.product_variety} onChange={(e) => setFormData((prev) => ({ ...prev, product_variety: e.target.value }))} placeholder="Variedade, se conhecida" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="product_condition">Estado do produto</Label>
        <Select value={formData.product_condition || 'nao_especificado'} onValueChange={(value) => setFormData((prev) => ({ ...prev, product_condition: value === 'nao_especificado' ? '' : value }))}>
          <SelectTrigger id="product_condition"><SelectValue placeholder="Selecionar estado" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="nao_especificado">Não especificado</SelectItem>
            <SelectItem value="fresco">Fresco</SelectItem>
            <SelectItem value="seco">Seco</SelectItem>
            <SelectItem value="maduro">Maduro</SelectItem>
            <SelectItem value="verde">Verde</SelectItem>
            <SelectItem value="transformado">Transformado</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="packaging_type">Acondicionamento (opcional)</Label>
        <Input id="packaging_type" value={formData.packaging_type} onChange={(e) => setFormData((prev) => ({ ...prev, packaging_type: e.target.value }))} placeholder="Ex.: caixa ventilada" />
      </div>
    </div>

    {/* Data de colheita */}
    <div className="space-y-2">
      <Label htmlFor="harvest_date">Data de Colheita Prevista</Label>
      <div className="relative">
        <Calendar className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          id="harvest_date"
          type="date"
          min={new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)}
          value={formData.harvest_date}
          onChange={(e) =>
            setFormData((prev) => ({ ...prev, harvest_date: e.target.value }))
          }
          className="pl-10"
          required
        />
      </div>
      <p className="text-xs text-muted-foreground">
        * A colheita deve ser prevista para pelo menos 30 dias a partir de hoje
      </p>
    </div>

    {/* Descrição */}
    <div className="space-y-2">
      <Label htmlFor="description">Descrição do Produto</Label>
      <Textarea
        id="description"
        value={formData.description}
        onChange={(e) =>
          setFormData((prev) => ({ ...prev, description: e.target.value }))
        }
        placeholder="Descreva seu produto: qualidade, variedade, métodos de cultivo, certificações..."
        className="min-h-[100px]"
      />
    </div>

    {/* Localização */}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2">
        <Label>Província</Label>
        <div className="relative">
          <MapPin className="absolute left-3 top-3 h-4 w-4 text-muted-foreground z-10" />
          <Select
            value={formData.province_id}
            onValueChange={(value) => {
              setFormData((prev) => ({
                ...prev,
                province_id: value,
                municipality_id: "",
              }));
            }}
            required
          >
            <SelectTrigger className="pl-10">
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
        </div>
      </div>

      <div className="space-y-2">
        <Label>Município</Label>
        <Select
          value={formData.municipality_id}
          onValueChange={(value) =>
            setFormData((prev) => ({ ...prev, municipality_id: value }))
          }
          required
          disabled={!formData.province_id}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={
                formData.province_id
                  ? "Selecione o município"
                  : "Primeiro selecione a província"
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
      </div>
    </div>

    {/* Localização no mapa */}
    <div className="space-y-2 mt-4">
      <Label>Localização no Mapa</Label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">{locationMessage}</p>
        <Button type="button" variant="outline" size="sm" onClick={detectCurrentLocation} disabled={locationStatus === 'loading'}>
          <Navigation className="mr-2 h-4 w-4" />
          {locationStatus === 'loading' ? 'Localizando…' : 'Usar localização actual'}
        </Button>
      </div>
      <div className="w-full rounded-lg overflow-hidden border border-border" style={{ height: 256 }}>
        <SimpleLeafletMap
          center={location || { lat: -8.839, lng: 13.234 }}
          zoom={location ? 15 : 6}
          height={256}
          onClick={(c) => setLocation(c)}
          markers={location ? [{ lat: location.lat, lng: location.lng, color: '#DC2626' }] : []}
          clickMarkerColor="#DC2626"
        />
      </div>
      {location && (
        <p className="text-xs font-mono text-[#2c863b]">
          Coordenadas: {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
        </p>
      )}
    </div>

    {/* Nome e contato (auto preenchido) */}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-2">
        <Label htmlFor="farmer_name">Nome do Produtor</Label>
        <div className="relative">
          <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            id="farmer_name"
            value={formData.farmer_name || userProfile?.full_name || ""}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, farmer_name: e.target.value }))
            }
            className="pl-10"
            required
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="contact">Contato</Label>
        <Input
          id="contact"
          value={formData.contact || userProfile?.phone || userProfile?.email || ""}
          onChange={(e) =>
            setFormData((prev) => ({ ...prev, contact: e.target.value }))
          }
          placeholder="Telefone ou email"
          required
        />
      </div>
    </div>

    {/* Logística */}
    <div className="space-y-2">
      <Label>Acesso à Logística</Label>
      <Select
        value={formData.logistics_access}
        onValueChange={(value) =>
          setFormData((prev) => ({ ...prev, logistics_access: value }))
        }
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="sim">Sim - Tenho transporte</SelectItem>
          <SelectItem value="parcial">Parcial - Preciso de apoio</SelectItem>
          <SelectItem value="nao">Não - Preciso de transporte</SelectItem>
        </SelectContent>
      </Select>
    </div>

    {/* Upload de fotos */}
    <div className="space-y-2">
      <Label htmlFor="photos">Fotos do Produto (mínimo 3, máximo 10) *</Label>
      <p className="text-xs text-muted-foreground">Pode escolher as fotos em várias etapas. As imagens ficam selecionadas até serem removidas; são necessárias pelo menos 3 para enviar o anúncio.</p>
      <div className="border-2 border-dashed border-border rounded-lg p-6 text-center">
        <input
          id="photos"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={handleImageChange}
          className="hidden"
        />
        <label htmlFor="photos" className="cursor-pointer">
          <div className="flex flex-col items-center gap-2">
            <Upload className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Clique para selecionar imagens</p>
            <p className="text-xs text-muted-foreground">Formatos aceitos: JPG, PNG, WEBP</p>
          </div>
        </label>
      </div>

      {imagePreviews.length > 0 && (
        <div className="grid grid-cols-3 gap-4 mt-4">
          {imagePreviews.map((preview, index) => (
            <div key={index} className="relative group">
              <img
                src={preview}
                alt={`Preview ${index + 1}`}
                className="w-full h-32 object-cover rounded-lg border border-border"
              />
              <button
                type="button"
                onClick={() => removeImage(index)}
                className="absolute top-2 right-2 bg-destructive text-destructive-foreground rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {selectedImages.length > 0 && (
        <p className={`text-sm ${selectedImages.length >= 3 ? "text-emerald-700" : "text-amber-700"}`} aria-live="polite">
          {selectedImages.length} de 3–10 imagens selecionadas {selectedImages.length >= 3 ? "— requisito cumprido" : `— faltam ${3 - selectedImages.length}`}
        </p>
      )}
    </div>

    {/* Botão de envio */}
    <Button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        handleSubmit(e);
      }}
      variant="business"
      className="w-full font-bold"
      size="lg"
      disabled={loading}
    >
      {loading ? "Publicando..." : "Publicar Produto"}
    </Button>
  </form>
</CardContent>

        </Card>
      </div>
      </div>
    </>
  );
};

export default PublishProduct;
