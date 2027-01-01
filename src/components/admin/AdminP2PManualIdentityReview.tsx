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
};

const initialDraft = (): ReviewDraft => ({
  documentType: 'national_id',
  documentValid: false,
  faceMatch: false,
  livenessConfirmed: false,
  bankAccountMatch: false,
  evidenceReference: '',
});

const checkItems: Array<{
  key: keyof Pick<ReviewDraft, 'documentValid' | 'faceMatch' | 'livenessConfirmed' | 'bankAccountMatch'>;
  label: string;
}> = [
  { key: 'documentValid', label: 'Documento válido e legível' },
  { key: 'faceMatch', label: 'Rosto corresponde à fotografia' },
  { key: 'livenessConfirmed', label: 'Prova de vida confirmada' },
  { key: 'bankAccountMatch', label: 'Conta pertence ao beneficiário' },
];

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
      toast.error('Indique a referência do documento ou da evidência consultada.');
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
          ? 'Identidade verificada. Pode agora aprovar a conta bancária.'
          : 'KYC rejeitado. Pelo menos um critério não foi confirmado.',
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

  return (
    <section style={{ background: '#fff', borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#173D2A' }}>Verificação de identidade</h2>
        <p style={{ margin: '3px 0 0', color: '#64748B', fontSize: 12 }}>
          Confirme os quatro critérios. Todos confirmados = aprovado; qualquer falha = rejeitado.
        </p>
      </div>

      {remainingCandidates.map((candidate) => {
        const draft = drafts[candidate.user_id] ?? initialDraft();
        const busy = busyId === candidate.user_id;
        const approved = checkItems.every((item) => draft[item.key]);

        return (
          <article key={candidate.user_id} style={{ border: '1px solid #E2E8F0', borderRadius: 11, padding: 13, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div>
              <strong style={{ color: '#173D2A', fontSize: 14 }}>{candidate.legal_name}</strong>
              <div style={{ marginTop: 3, color: '#475569', fontSize: 12 }}>
                Titular: {candidate.account_holder} · Conta: <span style={{ overflowWrap: 'anywhere' }}>{candidate.account_identifier}</span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 0.7fr) minmax(220px, 1.3fr)', gap: 9 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, color: '#475569', fontSize: 12, fontWeight: 700 }}>
                Documento
                <select
                  value={draft.documentType}
                  onChange={(event) => update(candidate.user_id, { documentType: event.target.value as ReviewDraft['documentType'] })}
                  disabled={busy}
                  style={{ minHeight: 40, borderRadius: 8, border: '1px solid #CBD5E1', padding: '0 9px', background: '#fff', color: '#0F172A' }}
                >
                  <option value="national_id">Bilhete de Identidade</option>
                  <option value="passport">Passaporte</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, color: '#475569', fontSize: 12, fontWeight: 700 }}>
                Referência do documento/evidência *
                <input
                  value={draft.evidenceReference}
                  onChange={(event) => update(candidate.user_id, { evidenceReference: event.target.value })}
                  disabled={busy}
                  maxLength={255}
                  placeholder="Referência do registo/documento consultado"
                  style={{ minHeight: 40, boxSizing: 'border-box', width: '100%', borderRadius: 8, border: '1px solid #CBD5E1', padding: '0 10px', background: '#fff', color: '#0F172A' }}
                />
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 7 }}>
              {checkItems.map((item) => (
                <label key={item.key} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, padding: '6px 9px', borderRadius: 8, background: '#F5F8F6', color: '#334155', fontSize: 12, fontWeight: 600 }}>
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

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ color: approved ? '#16834A' : '#64748B', fontSize: 12, fontWeight: 700 }}>
                Resultado: {approved ? 'Aprovação' : 'Rejeição'}
              </span>
              <button
                type="button"
                disabled={busy || !draft.evidenceReference.trim()}
                onClick={() => void submit(candidate)}
                style={{ minHeight: 40, border: 0, borderRadius: 8, padding: '0 14px', background: '#16834A', color: '#fff', fontWeight: 800, cursor: busy ? 'wait' : 'pointer', opacity: busy || !draft.evidenceReference.trim() ? 0.55 : 1 }}
              >
                {busy ? 'A registar…' : 'Confirmar verificação'}
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
