import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileImage, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../integrations/supabase/client';
import { downloadFreightEvidenceReceipt } from '../features/freight/freightEvidenceReceipt';
import { toast } from 'sonner';

type Evidence = {
  recipient_name: string;
  product_quantity_kg: number;
  condition_notes: string | null;
  photo_path: string;
  supplier_signature_path: string;
  created_at: string;
};

export default function SupplierHandoverEvidenceViewer({
  freightLoadId,
  onConfirm,
  confirming = false,
}: {
  freightLoadId: string;
  onConfirm?: () => void;
  confirming?: boolean;
}) {
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadEvidence = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: queryError } = await (supabase as any)
        .from('freight_handover_evidence')
        .select('recipient_name,product_quantity_kg,condition_notes,photo_path,supplier_signature_path,created_at')
        .eq('freight_load_id', freightLoadId)
        .maybeSingle();
      if (queryError) throw queryError;
      if (!data) {
        setEvidence(null);
        setPhotoUrl(null);
        setSignatureUrl(null);
        return;
      }
      setEvidence(data as Evidence);
      const bucket = (supabase.storage as any).from('freight-handover-evidence');
      const [photo, signature] = await Promise.all([
        bucket.createSignedUrl(data.photo_path, 300),
        bucket.createSignedUrl(data.supplier_signature_path, 300),
      ]);
      if (photo.error || signature.error) throw photo.error || signature.error;
      setPhotoUrl(photo.data?.signedUrl ?? null);
      setSignatureUrl(signature.data?.signedUrl ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível consultar a nota de entrega.');
    } finally {
      setLoading(false);
    }
  }, [freightLoadId]);

  useEffect(() => { void loadEvidence(); }, [loadEvidence]);

  return (
    <section className="mt-3 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 dark:border-emerald-900 dark:bg-emerald-950/10">
      <div className="flex items-center justify-between gap-2">
        <div><p className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">Prova de custódia</p><h4 className="mt-1 font-semibold">Nota de entrega do fornecedor</h4></div>
        <button type="button" onClick={() => void loadEvidence()} disabled={loading} className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50"><RefreshCw size={13} /> Actualizar</button>
      </div>
      {loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={15} className="animate-spin" />A consultar comprovativo…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!loading && !error && !evidence && <p className="text-sm text-muted-foreground">O fornecedor ainda não submeteu a nota de entrega.</p>}
      {evidence && (
        <>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <div className="rounded-lg bg-background/80 p-3"><p className="text-xs text-muted-foreground">Recebido por</p><p className="mt-1 font-semibold">{evidence.recipient_name}</p></div>
            <div className="rounded-lg bg-background/80 p-3"><p className="text-xs text-muted-foreground">Quantidade declarada</p><p className="mt-1 font-semibold">{Number(evidence.product_quantity_kg).toLocaleString('pt-AO')} kg</p></div>
          </div>
          {evidence.condition_notes && <p className="rounded-lg bg-background/80 p-3 text-sm">{evidence.condition_notes}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {photoUrl && <figure className="space-y-1"><img src={photoUrl} alt="Fotografia da carga no momento da entrega" className="max-h-56 w-full rounded-lg border bg-white object-contain" /><figcaption className="flex items-center gap-1 text-xs text-muted-foreground"><FileImage size={12} /> Fotografia da carga</figcaption></figure>}
            {signatureUrl && <figure className="space-y-1"><img src={signatureUrl} alt="Assinatura do fornecedor" className="max-h-56 w-full rounded-lg border bg-white object-contain" /><figcaption className="text-xs text-muted-foreground">Assinatura do fornecedor</figcaption></figure>}
          </div>
          <p className="text-[11px] text-muted-foreground">Registada em {new Date(evidence.created_at).toLocaleString('pt-AO')}. Confirma a recepção apenas depois de verificares a mercadoria e a documentação.</p>
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={async () => {
              setDownloadingPdf(true);
              try {
                await downloadFreightEvidenceReceipt(freightLoadId, 'handover');
              } catch (cause) {
                toast.error(cause instanceof Error ? cause.message : 'Não foi possível gerar a nota de entrega em PDF.');
              } finally {
                setDownloadingPdf(false);
              }
            }}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border bg-background px-4 text-sm font-semibold disabled:opacity-60"
          >
            {downloadingPdf ? <Loader2 size={16} className="animate-spin" /> : <FileImage size={16} />}
            {downloadingPdf ? 'A gerar PDF…' : 'Descarregar nota de entrega em PDF'}
          </button>
          {onConfirm && (
            <button type="button" onClick={onConfirm} disabled={confirming} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-60">
              {confirming ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
              {confirming ? 'A confirmar recepção…' : 'Confirmar recepção e iniciar transporte'}
            </button>
          )}
        </>
      )}
    </section>
  );
}
