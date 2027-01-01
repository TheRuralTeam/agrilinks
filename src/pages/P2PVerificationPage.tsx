import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, Clock3 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { Card, CardContent } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { toast } from '../hooks/use-toast'
import { useAuth } from '../contexts/AuthContext'
import {
  fetchMyP2PAccounts,
  fetchMyP2PApplication,
  fetchMyP2PBeneficiary,
  submitP2PBankAccount,
  type P2PAccount,
  type P2PApplication,
  type P2PBeneficiary,
} from '../features/p2p/p2pService'
import { FONT, R, T } from '../lib/brand'

export default function P2PVerificationPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [application, setApplication] = useState<P2PApplication | null>(null)
  const [beneficiary, setBeneficiary] = useState<P2PBeneficiary | null>(null)
  const [accounts, setAccounts] = useState<P2PAccount[]>([])
  const [accountIdentifier, setAccountIdentifier] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    if (!user?.id) return
    setLoading(true)
    try {
      const [app, ben] = await Promise.all([fetchMyP2PApplication(), fetchMyP2PBeneficiary()])
      setApplication(app)
      setBeneficiary(ben)
      if (ben) setAccounts(await fetchMyP2PAccounts(ben.id))
      else setAccounts([])
    } catch (error) {
      toast({ title: 'Verificação P2P', description: error instanceof Error ? error.message : 'Não foi possível carregar os dados.', variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }, [user?.id])

  useEffect(() => { void refresh() }, [refresh])

  const bankAccount = accounts.find((account) => account.channel === 'bank_transfer')
  const submit = async () => {
    if (!beneficiary || !application || !accountIdentifier.trim()) return
    setBusy(true)
    try {
      await submitP2PBankAccount({
        accountIdentifier: accountIdentifier.trim(),
        accountHolder: application.legal_name,
        maxAmount: 0,
      })
      toast({ title: 'Dados enviados', description: 'A AgriLink irá concluir a verificação da identidade e da conta.' })
      setAccountIdentifier('')
      await refresh()
    } catch (error) {
      toast({ title: 'Não foi possível enviar', description: error instanceof Error ? error.message : 'Verifique o número da conta.', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const approvedApplication = application?.status === 'approved' && Boolean(application.user_consent_at)
  const canSubmit = Boolean(beneficiary && approvedApplication && !bankAccount)

  return (
    <main
      className="flex min-h-[calc(100dvh-5rem)] items-center justify-center px-4 py-3"
      style={{ background: T.canvas, color: T.ink, fontFamily: FONT }}
    >
      <div className="w-full max-w-md">
        <Button variant="ghost" size="sm" onClick={() => navigate('/app')} className="mb-2 -ml-2">
          <ArrowLeft aria-hidden="true" /> Voltar
        </Button>

        <Card className="overflow-hidden" style={{ border: `1px solid ${T.rule}`, borderRadius: R.md, background: T.white }}>
          <CardContent className="space-y-4 p-4 sm:p-5">
            <header className="border-b pb-3" style={{ borderColor: T.rule }}>
              <p className="text-sm font-bold" style={{ color: T.g700 }}>AgriLink</p>
              <h1 className="mt-1 text-xl font-bold tracking-tight">Verificação P2P</h1>
              <p className="mt-1 text-sm" style={{ color: T.mid }}>Confirme os dados da sua conta bancária.</p>
            </header>

            {loading ? (
              <p className="text-sm" style={{ color: T.mid }}>A carregar dados…</p>
            ) : !beneficiary || !application ? (
              <p className="text-sm" style={{ color: T.mid }}>Não foi encontrada uma candidatura P2P nesta conta.</p>
            ) : (
              <>
                <div>
                  <p className="text-xs" style={{ color: T.mid }}>Nome do beneficiário</p>
                  <p className="text-sm font-semibold">{application.legal_name}</p>
                </div>

                <div className="divide-y" style={{ borderColor: T.rule }}>
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span style={{ color: T.mid }}>Candidatura</span>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      {approvedApplication
                        ? <><CheckCircle2 size={16} style={{ color: T.g700 }} /> Aprovada</>
                        : <><Clock3 size={16} style={{ color: T.gold }} /> {application.status === 'rejected' ? 'Rejeitada' : 'Em análise'}</>}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span style={{ color: T.mid }}>Conta bancária</span>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      {bankAccount?.verified_at
                        ? <><CheckCircle2 size={16} style={{ color: T.g700 }} /> Validada</>
                        : <><Clock3 size={16} style={{ color: T.gold }} /> {bankAccount ? 'Em análise' : 'Pendente'}</>}
                    </span>
                  </div>
                </div>

                {bankAccount ? (
                  <div className="rounded-md px-3 py-2.5 text-sm" style={{ background: T.g50, color: T.g900 }}>
                    <p className="font-semibold">{bankAccount.verified_at ? 'Conta bancária validada' : 'Dados recebidos'}</p>
                    <p className="mt-1 text-xs">
                      {bankAccount.verified_at
                        ? 'A titularidade da sua conta foi validada pela AgriLink.'
                        : 'A AgriLink está a validar a titularidade da conta.'}
                    </p>
                  </div>
                ) : canSubmit ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="p2p-account">Número da conta bancária</Label>
                      <Input
                        id="p2p-account"
                        value={accountIdentifier}
                        onChange={(event) => setAccountIdentifier(event.target.value)}
                        placeholder="IBAN ou número da conta"
                        maxLength={100}
                      />
                    </div>
                    <p className="text-xs" style={{ color: T.mid }}>
                      Titular: <strong style={{ color: T.ink }}>{application.legal_name}</strong>. Deve corresponder ao titular bancário.
                    </p>
                    <Button
                      className="w-full"
                      onClick={() => void submit()}
                      disabled={busy || !accountIdentifier.trim()}
                    >
                      {busy ? 'A enviar…' : 'Submeter conta bancária'}
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm" style={{ color: T.mid }}>
                    A candidatura precisa de estar aprovada e confirmada para continuar.
                  </p>
                )}
                <p className="text-center text-xs" style={{ color: T.mid }}>
                  A activação depende da validação independente da identidade e da conta.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
