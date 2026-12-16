import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FileCheck2, UploadCloud } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../integrations/supabase/client';
import { toast } from '../hooks/use-toast';
import { Button } from './ui/button';

type LicenseForm = {
  license_number: string;
  license_categories: string;
  issued_at: string;
  expires_at: string;
  issuing_authority: string;
  verification_status: string;
  review_notes: string;
};
type Side = 'front' | 'back';
const emptyForm: LicenseForm = {
  license_number: '', license_categories: '', issued_at: '', expires_at: '',
  issuing_authority: '', verification_status: 'pending_review', review_notes: '',
};
const acceptedTypes: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
};
const MAX_BYTES = 10 * 1024 * 1024;
async function hasValidSignature(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (file.type === 'application/pdf') return new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-';
  if (file.type === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (file.type === 'image/png') return bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10';
  if (file.type === 'image/webp') return new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' && new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP';
  return false;
}

export default function DriverLicenseSettingsSection() {
  const { user, userProfile } = useAuth();
  const isDriver = String(userProfile?.user_type ?? '').toLowerCase() === 'motorista';
  const [form, setForm] = useState<LicenseForm>(emptyForm);
  const [paths, setPaths] = useState<Record<Side, string | null>>({ front: null, back: null });
  const [urls, setUrls] = useState<Record<Side, string | null>>({ front: null, back: null });
  const [files, setFiles] = useState<Record<Side, File | null>>({ front: null, back: null });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id || !isDriver) { setLoading(false); return; }
    setLoading(true);
    const { data, error } = await supabase.from('driver_licenses')
      .select('license_number,license_categories,issued_at,expires_at,issuing_authority,verification_status,front_document_path,back_document_path,review_notes')
      .eq('driver_id', user.id).maybeSingle();
    if (error) {
      toast({ title: 'Não foi possível carregar a carta de condução', description: error.message, variant: 'destructive' });
      setLoading(false);
      return;
    }
    if (data) {
      setForm({
        license_number: data.license_number ?? '',
        license_categories: (data.license_categories ?? []).join(', '),
        issued_at: data.issued_at ?? '',
        expires_at: data.expires_at ?? '',
        issuing_authority: data.issuing_authority ?? '',
        verification_status: data.verification_status ?? 'pending_review',
        review_notes: data.review_notes ?? '',
      });
      const nextPaths = { front: data.front_document_path ?? null, back: data.back_document_path ?? null };
      setPaths(nextPaths);
      const storage = supabase.storage.from('driver-vehicle-documents');
      const [front, back] = await Promise.all([
        nextPaths.front ? storage.createSignedUrl(nextPaths.front, 600) : Promise.resolve({ data: null, error: null }),
        nextPaths.back ? storage.createSignedUrl(nextPaths.back, 600) : Promise.resolve({ data: null, error: null }),
      ]);
      setUrls({ front: front.data?.signedUrl ?? null, back: back.data?.signedUrl ?? null });
    } else {
      setForm(emptyForm);
      setPaths({ front: null, back: null });
      setUrls({ front: null, back: null });
    }
    setFiles({ front: null, back: null });
    setLoading(false);
  }, [user?.id, isDriver]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!user?.id || !isDriver) return;
    const categories = [...new Set(form.license_categories.split(',').map(value => value.trim().toUpperCase()).filter(Boolean))];
    if (!form.license_number.trim() || !categories.length || !form.issued_at || !form.expires_at || !form.issuing_authority.trim()) {
      toast({ title: 'Preencha todos os dados da carta de condução.', variant: 'destructive' }); return;
    }
    if (form.expires_at <= form.issued_at) {
      toast({ title: 'A validade deve ser posterior à data de emissão.', variant: 'destructive' }); return;
    }
    if ((!paths.front && !files.front) || (!paths.back && !files.back)) {
      toast({ title: 'Carregue a frente e o verso da carta.', description: 'Os dois lados são obrigatórios para a verificação.', variant: 'destructive' }); return;
    }

    setSaving(true);
    const storage = supabase.storage.from('driver-vehicle-documents');
    const uploaded: string[] = [];
    try {
      const uploadSide = async (side: Side): Promise<string> => {
        const file = files[side];
        if (!file) return paths[side]!;
        const extension = acceptedTypes[file.type];
        if (!extension || file.size <= 0 || file.size > MAX_BYTES) throw new Error('Documento inválido: use PDF, JPG, PNG ou WEBP até 10 MB.');
        const path = `${user.id}/license/${side}-${crypto.randomUUID()}.${extension}`;
        const { error } = await storage.upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw error;
        uploaded.push(path);
        return path;
      };
      const frontPath = await uploadSide('front');
      const backPath = await uploadSide('back');
      const { error } = await supabase.from('driver_licenses').upsert({
        driver_id: user.id, license_number: form.license_number.trim(),
        license_categories: categories, issued_at: form.issued_at, expires_at: form.expires_at,
        issuing_authority: form.issuing_authority.trim(), front_document_path: frontPath, back_document_path: backPath,
      }, { onConflict: 'driver_id' });
      if (error) throw error;
      const oldPaths = ([files.front ? paths.front : null, files.back ? paths.back : null]).filter((value): value is string => Boolean(value));
      if (oldPaths.length) {
        const { error: cleanupError } = await storage.remove(oldPaths);
        if (cleanupError) toast({ title: 'Carta guardada; um documento anterior não foi removido.', description: cleanupError.message, variant: 'destructive' });
      }
      setPaths({ front: frontPath, back: backPath });
      setFiles({ front: null, back: null });
      toast({ title: 'Carta submetida para verificação.' });
      await load();
    } catch (error) {
      if (uploaded.length) await storage.remove(uploaded);
      toast({ title: 'Não foi possível guardar a carta', description: error instanceof Error ? error.message : 'Erro inesperado.', variant: 'destructive' });
    } finally { setSaving(false); }
  };

  if (!isDriver) return null;
  const update = (key: keyof LicenseForm, value: string) => setForm(current => ({ ...current, [key]: value }));
  return (
    <section className="space-y-4">
      <div className="flex items-start gap-3">
        <FileCheck2 size={20} className="mt-0.5 text-primary"/>
        <div><h3 className="font-semibold">Carta de condução</h3><p className="text-sm text-muted-foreground">Dados e documentos privados, submetidos à revisão da equipa de conformidade.</p></div>
      </div>
      {loading ? <p className="text-sm text-muted-foreground">A carregar dados da carta…</p> : <>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">Número da carta<input className="w-full rounded-lg border bg-background px-3 py-2" maxLength={100} value={form.license_number} onChange={e => update('license_number', e.target.value)}/></label>
          <label className="space-y-1 text-sm">Categorias<input className="w-full rounded-lg border bg-background px-3 py-2" placeholder="A, B, C" value={form.license_categories} onChange={e => update('license_categories', e.target.value)}/></label>
          <label className="space-y-1 text-sm">Data de emissão<input type="date" className="w-full rounded-lg border bg-background px-3 py-2" value={form.issued_at} onChange={e => update('issued_at', e.target.value)}/></label>
          <label className="space-y-1 text-sm">Data de validade<input type="date" className="w-full rounded-lg border bg-background px-3 py-2" value={form.expires_at} onChange={e => update('expires_at', e.target.value)}/></label>
          <label className="space-y-1 text-sm sm:col-span-2">Entidade emissora<input className="w-full rounded-lg border bg-background px-3 py-2" maxLength={160} value={form.issuing_authority} onChange={e => update('issuing_authority', e.target.value)}/></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['front','back'] as Side[]).map(side => (
            <label key={side} className="space-y-2 rounded-xl border p-3 text-sm">
              <span className="flex items-center gap-2 font-semibold"><UploadCloud size={16}/>{side === 'front' ? 'Frente da carta' : 'Verso da carta'}</span>
              <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={saving} onChange={async e => {
                const input = e.currentTarget;
                const file = input.files?.[0] ?? null;
                if (!file) return;
                if (!acceptedTypes[file.type] || file.size <= 0 || file.size > MAX_BYTES || !(await hasValidSignature(file))) {
                  toast({ title: 'Ficheiro inválido', description: 'O conteúdo deve corresponder a PDF, JPG, PNG ou WEBP até 10 MB.', variant: 'destructive' }); input.value = ''; return;
                }
                setFiles(current => ({ ...current, [side]: file }));
              }}/>
              <span className="block text-xs text-muted-foreground">{files[side]?.name ?? (paths[side] ? 'Documento submetido' : 'Documento obrigatório')}</span>
              {urls[side] && <a className="inline-flex items-center gap-1 text-xs text-primary underline" href={urls[side]!} target="_blank" rel="noreferrer"><ExternalLink size={12}/>Abrir documento privado</a>}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Máximo 10 MB por documento. A substituição de ficheiros só ocorre depois de a nova submissão ser guardada. Os documentos antigos são removidos após sucesso.</p>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/50 p-3">
          <div><p className="text-xs text-muted-foreground">Estado de verificação</p><p className="font-semibold">{form.verification_status === 'approved' ? 'Verificada' : form.verification_status === 'rejected' ? 'Requer correcção' : 'Pendente de verificação'}</p>{form.review_notes && <p className="mt-1 text-xs text-muted-foreground">Nota: {form.review_notes}</p>}</div>
          <Button onClick={() => void save()} disabled={saving || loading}>{saving ? 'A guardar…' : 'Guardar e submeter'}</Button>
        </div>
      </>}
    </section>
  );
}
