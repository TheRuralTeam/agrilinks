import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CheckCircle2, Clock3, ShieldCheck } from 'lucide-react'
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
import { FONT, T } from '../lib/brand'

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
    <main className="flex min-h-[calc(100dvh-5rem)] items-center justify-center px-3 py-3" style={{ background: T.canvas, fontFamily: FONT }}>
      <div className="w-full max-w-lg">
        <Button variant="ghost" size="sm" onClick={() => navigate('/app')} className="mb-2">
          <ArrowLeft className="mr-2 h-4 w-4" /> Voltar
        </Button>
        <Card className="overflow-hidden border-0 shadow-sm">
          <div className="bg-emerald-800 px-5 py-4 text-white">
            <div className="flex items-center gap-2 text-sm font-medium text-emerald-100">
              <ShieldCheck className="h-4 w-4" /> AgriLink · Beneficiário P2P
            </div>
            <h1 className="mt-1 text-xl font-bold">Concluir verificação</h1>
            <p className="mt-1 text-sm text-emerald-100">Falta apenas confirmar os dados bancários.</p>
          </div>
          <CardContent className="space-y-4 p-4 sm:p-5">
            {loading ? (
              <p className="text-sm text-muted-foreground">A carregar…</p>
            ) : !beneficiary || !application ? (
              <p className="text-sm text-muted-foreground">Não foi encontrada uma candidatura P2P associada a esta conta.</p>
            ) : (
              <>
                <div className="rounded-lg bg-muted/50 px-3 py-2">
                  <p className="text-xs text-muted-foreground">Beneficiário</p>
                  <p className="font-semibold">{application.legal_name}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border p-3">
                    <CheckCircle2 className="mb-1 h-4 w-4 text-emerald-600" />
                    <p className="text-xs font-semibold">Candidatura</p>
                    <p className="text-xs text-muted-foreground">Aprovada</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    {bankAccount?.verified_at ? <CheckCircle2 className="mb-1 h-4 w-4 text-emerald-600" /> : <Clock3 className="mb-1 h-4 w-4 text-amber-600" />}
                    <p className="text-xs font-semibold">Conta e identidade</p>
                    <p className="text-xs text-muted-foreground">{bankAccount?.verified_at ? 'Verificadas' : bankAccount ? 'Em análise' : 'Pendente'}</p>
                  </div>
                </div>

                {bankAccount ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                    <p className="text-sm font-semibold text-emerald-900">{bankAccount.verified_at ? 'Verificação concluída' : 'Dados recebidos'}</p>
                    <p className="mt-1 text-xs text-emerald-800">
                      {bankAccount.verified_at ? 'A conta foi validada pela AgriLink.' : 'A equipa AgriLink está a validar a identidade e a titularidade da conta.'}
                    </p>
                  </div>
                ) : canSubmit ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="p2p-account">Número da conta bancária</Label>
                      <Input id="p2p-account" value={accountIdentifier} onChange={(event) => setAccountIdentifier(event.target.value)} placeholder="IBAN ou número da conta" maxLength={100} />
                    </div>
                    <div className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                      Titular: <strong className="text-foreground">{application.legal_name}</strong>. O nome deve corresponder exactamente ao titular bancário.
                    </div>
                    <Button className="w-full" onClick={() => void submit()} disabled={busy || !accountIdentifier.trim()}>
                      {busy ? 'A enviar…' : 'Enviar dados para verificação'}
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">A candidatura precisa de estar aprovada e confirmada antes do envio dos dados bancários.</p>
                )}
                <p className="text-center text-[11px] text-muted-foreground">A submissão não activa pagamentos. A activação depende da validação independente da identidade e da conta.</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
