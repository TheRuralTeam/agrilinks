import { useEffect, useState } from 'react'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { Badge } from '../../components/ui/badge'
import { Card, CardContent } from '../../components/ui/card'
import { toast } from '../../hooks/use-toast'
import { fetchP2PDisputeForPurchase, type P2PDispute } from './p2pService'
import P2PDisputeEvidencePanel from './P2PDisputeEvidencePanel'

export default function PurchaseP2PDisputePanel({ preOrderId }: { preOrderId: string }) {
  const [dispute, setDispute] = useState<P2PDispute | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    void fetchP2PDisputeForPurchase(preOrderId)
      .then((result) => { if (active) setDispute(result) })
      .catch((error: any) => {
        if (active) toast({ title: 'Acompanhamento da disputa', description: error?.message ?? 'Não foi possível consultar o processo P2P.', variant: 'destructive' })
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [preOrderId])

  if (loading) return <p className="text-xs text-muted-foreground">A verificar se existe um processo P2P associado…</p>
  if (!dispute) return null

  return (
    <Card className="border-amber-300">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">Disputa de pagamento P2P</p>
              <Badge variant="outline">{dispute.status === 'under_review' ? 'Em revisão' : 'Aberta'}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">O caso está associado a esta compra. A AgriLink irá analisar os documentos e validar o crédito bancário por um canal independente.</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" />{dispute.assigned_to ? 'Caso atribuído à equipa de suporte.' : 'A aguardar atribuição a um agente de suporte.'}</p>
          </div>
        </div>
        <P2PDisputeEvidencePanel
          disputeId={dispute.id}
          evidenceType="buyer_reaffirmation"
          title="Reafirmar pagamento ou anexar extracto"
          description="Se o beneficiário não reconhecer o recebimento, envie o comprovativo novamente ou um extracto da sua conta de origem. Nunca envie PIN, palavra-passe ou códigos de autenticação."
        />
      </CardContent>
    </Card>
  )
}
