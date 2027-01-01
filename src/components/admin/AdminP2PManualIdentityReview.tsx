import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '../../integrations/supabase/client';

type Candidate = { user_id: string; legal_name: string; account_holder: string; account_identifier: string };

type ReviewDraft = {
  documentType: 'national_id' | 'passport';
  documentValid: boolean;
  faceMatch: boolean;
  livenessConfirmed: boolean;
  bankAccountMatch: boolean;
  evidenceReference: string;
  note: string;
};

const initialDraft = (): ReviewDraft => ({
  documentType: 'national_id',
  documentValid: false,
  faceMatch: false,
  livenessConfirmed: false,
  bankAccountMatch: false,
  evidenceReference: '',
  note: '',
});

export default function AdminP2PManualIdentityReview({
  candidates,
  onCompleted,
}: {
  candidates: Candidate[];
  onCompleted: () => void | Promise<void>;
}) {
  const [drafts, setDrafts] = useState<Record<string, ReviewDraft>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [verifiedIds, setVerifiedIds] = useState<string[]>([]);

  const update = (userId: string, patch: Partial<ReviewDraft>) => {
    setDrafts((current) => ({
      ...current,
      [userId]: { ...(current[userId] ?? initialDraft()), ...patch },
    }));
  };

  const submit = async (candidate: Candidate) => {
    const draft = drafts[candidate.user_id] ?? initialDraft();
    if (!draft.evidenceReference.trim()) {
      toast.error('Indique a referência da evidência documental.');
      return;
    }

    setBusyId(candidate.user_id);
    try {
      const { data, error } = await (supabase as any).rpc(
        'admin_record_manual_identity_verification',
        {
          p_user_id: candidate.user_id,
          p_document_type: draft.documentType,
          p_document_valid: draft.documentValid,
          p_face_match: draft.faceMatch,
          p_liveness_confirmed: draft.livenessConfirmed,
          p_bank_account_match: draft.bankAccountMatch,
          p_evidence_reference: draft.evidenceReference.trim(),
          p_note: draft.note.trim() || null,
        },
      );
      if (error) throw error;
      if (!data) throw new Error('O servidor não confirmou o registo KYC.');

      const approved =
        draft.documentValid &&
        draft.faceMatch &&
        draft.livenessConfirmed &&
        draft.bankAccountMatch;
      toast.success(
        approved
          ? 'Identidade verificada. Já pode avançar para a aprovação da conta bancária.'
          : 'KYC rejeitado. Pelo menos um dos critérios não foi confirmado.',
      );
      if (approved) setVerifiedIds((current) => [...current, candidate.user_id]);
      setDrafts((current) => {
        const next = { ...current };
        delete next[candidate.user_id];
        return next;
      });
      await onCompleted();
    } catch (error) {
      toast.error('Não foi possível registar a verificação KYC', {
        description: error instanceof Error ? error.message : 'Verifique as permissões e os dados.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const remainingCandidates = candidates.filter((candidate) => !verifiedIds.includes(candidate.user_id));
  if (remainingCandidates.length === 0) return null;

  const checkItems: Array<{ key: keyof Pick<ReviewDraft, 'documentValid' | 'faceMatch' | 'livenessConfirmed' | 'bankAccountMatch'>; label: string }> = [
    { key: 'documentValid', label: 'Documento válido e legível' },
    { key: 'faceMatch', label: 'Fotografia/rosto corresponde ao titular' },
    { key: 'livenessConfirmed', label: 'Prova de vida confirmada' },
    { key: 'bankAccountMatch', label: 'Titular bancário corresponde ao beneficiário' },
  ];

  return (
    <section style={{ background: '#fff', borderRadius: 16, padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#173D2A' }}>
          Verificação manual de identidade (KYC)
        </h2>
        <p style={{ margin: '5px 0 0', color: '#64748B', fontSize: 13.5, lineHeight: 1.5 }}>
          Registe apenas verificações efectivamente realizadas. Se algum critério não for confirmado, o KYC ficará rejeitado.
        </p>
      </div>

      {remainingCandidates.map((candidate) => {
        const draft = drafts[candidate.user_id] ?? initialDraft();
        const busy = busyId === candidate.user_id;
        return (
          <article key={candidate.user_id} style={{ background: '#F5F8F6', borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 13 }}>
            <div>
              <strong style={{ color: '#173D2A', fontSize: 15 }}>{candidate.legal_name}</strong>
              <p style={{ margin: '3px 0 0', color: '#64748B', fontSize: 12 }}>Utilizador {candidate.user_id.slice(0, 8)}</p>
              <p style={{ margin: '5px 0 0', color: '#334155', fontSize: 13 }}>Titular bancário declarado: <strong>{candidate.account_holder}</strong></p>
              <p style={{ margin: '2px 0 0', color: '#334155', fontSize: 12, overflowWrap: 'anywhere' }}>Conta: {candidate.account_identifier}</p>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, color: '#334155', fontSize: 13, fontWeight: 700 }}>
              Tipo de documento
              <select
                value={draft.documentType}
                onChange={(event) => update(candidate.user_id, { documentType: event.target.value as ReviewDraft['documentType'] })}
                disabled={busy}
                style={{ minHeight: 44, borderRadius: 9, border: '1px solid #CBD5E1', padding: '0 10px', background: '#fff', color: '#0F172A' }}
              >
                <option value="national_id">Bilhete de Identidade</option>
                <option value="passport">Passaporte</option>
              </select>
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              {checkItems.map((item) => (
                <label key={item.key} style={{ display: 'flex', alignItems: 'center', gap: 9, minHeight: 42, padding: '8px 10px', borderRadius: 9, background: '#fff', color: '#334155', fontSize: 13, fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={draft[item.key]}
                    disabled={busy}
                    onChange={(event) => update(candidate.user_id, { [item.key]: event.target.checked })}
                  />
                  {item.label}
                </label>
              ))}
            </div>

            <input
              value={draft.evidenceReference}
              onChange={(event) => update(candidate.user_id, { evidenceReference: event.target.value })}
              disabled={busy}
              maxLength={255}
              placeholder="Referência da evidência (obrigatória)"
              aria-label="Referência da evidência KYC"
              style={{ minHeight: 44, borderRadius: 9, border: '1px solid #CBD5E1', padding: '0 12px', background: '#fff', color: '#0F172A' }}
            />
            <textarea
              value={draft.note}
              onChange={(event) => update(candidate.user_id, { note: event.target.value })}
              disabled={busy}
              maxLength={500}
              rows={2}
              placeholder="Nota interna do revisor (opcional)"
              aria-label="Nota interna KYC"
              style={{ borderRadius: 9, border: '1px solid #CBD5E1', padding: 12, resize: 'vertical', background: '#fff', color: '#0F172A' }}
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ color: '#64748B', fontSize: 12 }}>
                {draft.documentValid && draft.faceMatch && draft.livenessConfirmed && draft.bankAccountMatch
                  ? 'Resultado previsto: verificado'
                  : 'Resultado previsto: rejeitado'}
              </span>
              <button
                type="button"
                disabled={busy || !draft.evidenceReference.trim()}
                onClick={() => void submit(candidate)}
                style={{ minHeight: 44, border: 0, borderRadius: 9, padding: '0 16px', background: '#16834A', color: '#fff', fontWeight: 800, cursor: busy ? 'wait' : 'pointer', opacity: busy || !draft.evidenceReference.trim() ? 0.55 : 1 }}
              >
                {busy ? 'A registar…' : 'Registar decisão KYC'}
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
