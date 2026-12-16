import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Textarea } from '../../components/ui/textarea';
import { supabase } from '../../integrations/supabase/client';
import { toast } from '../../hooks/use-toast';

type ExistingReview = { supplier_rating: number; driver_rating: number | null; comment: string | null };

function RatingInput({ label, value, onChange }: { label: string; value: number | null; onChange: (value: number) => void }) {
  return <fieldset className="space-y-2">
    <legend className="text-sm font-medium">{label}</legend>
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {[0,1,2,3,4,5].map(score => <Button key={score} type="button" size="sm" variant={value === score ? 'default' : 'outline'} aria-pressed={value === score} onClick={() => onChange(score)} className="min-w-10">
        <Star size={13} className="mr-1"/> {score}
      </Button>)}
    </div>
  </fieldset>;
}

export default function PurchaseReviewPanel({ preOrderId, driverId }: { preOrderId: string; driverId: string | null }) {
  const [supplierRating, setSupplierRating] = useState<number | null>(null);
  const [driverRating, setDriverRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const { data, error } = await (supabase as any).from('marketplace_purchase_reviews')
        .select('supplier_rating,driver_rating,comment').eq('pre_order_id', preOrderId).maybeSingle();
      if (!active) return;
      if (error) {
        toast({ title: 'Não foi possível consultar a avaliação', description: error.message, variant: 'destructive' });
      } else if (data) {
        setSupplierRating(Number(data.supplier_rating));
        setDriverRating(data.driver_rating == null ? null : Number(data.driver_rating));
        setComment(data.comment ?? '');
      }
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [preOrderId]);

  const submit = async () => {
    if (supplierRating == null || (driverId && driverRating == null)) {
      toast({ title: 'Avalie o fornecedor e o motorista antes de submeter.' , variant: 'destructive' }); return;
    }
    setSaving(true);
    const { error } = await (supabase as any).rpc('submit_marketplace_purchase_review', {
      p_pre_order_id: preOrderId,
      p_supplier_rating: supplierRating,
      p_driver_rating: driverId ? driverRating : null,
      p_comment: comment.trim() || null,
    });
    setSaving(false);
    if (error) {
      toast({ title: 'Não foi possível guardar a avaliação', description: error.message, variant: 'destructive' }); return;
    }
    toast({ title: 'Avaliação registada. Obrigado pelo feedback.' });
  };

  return <section className="space-y-4 rounded-xl border p-4">
    <div><h3 className="font-semibold">Avaliar esta compra</h3><p className="text-sm text-muted-foreground">A avaliação só fica disponível depois da confirmação de recebimento. Ajuda a melhorar as recomendações AgriLink.</p></div>
    {loading ? <p className="text-sm text-muted-foreground">A carregar avaliação…</p> : <>
      <RatingInput label="Fornecedor" value={supplierRating} onChange={setSupplierRating}/>
      {driverId && <RatingInput label="Motorista" value={driverRating} onChange={setDriverRating}/>}
      <label className="block space-y-1 text-sm font-medium">Comentário (opcional)<Textarea value={comment} onChange={event => setComment(event.target.value)} maxLength={1200} placeholder="Descreva a sua experiência…" rows={3}/></label>
      <div className="flex justify-end"><Button onClick={() => void submit()} disabled={saving || supplierRating == null || (Boolean(driverId) && driverRating == null)}>{saving ? 'A guardar…' : 'Guardar avaliação'}</Button></div>
    </>}
  </section>;
}
