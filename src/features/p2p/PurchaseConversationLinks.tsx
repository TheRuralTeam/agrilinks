import { useEffect, useState } from 'react'
import { MessageSquare, Users, Truck, Headset, Sprout, Loader2 } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { toast } from '../../hooks/use-toast'
import { useAuth } from '../../contexts/AuthContext'
import { supabase } from '../../integrations/supabase/client'
import { useNavigate } from 'react-router-dom'

interface ConversationLink {
  role: 'fornecedor' | 'motorista' | 'suporte'
  conversationId: string
  participantId: string
}

export default function PurchaseConversationLinks({ preOrderId }: { preOrderId: string }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [links, setLinks] = useState<ConversationLink[]>([])
  const [loading, setLoading] = useState(true)
  const [accepted, setAccepted] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    let active = true
    const load = async () => {
      setLoading(true)
      try {
        const { data: order, error: orderError } = await supabase
          .from('pre_orders')
          .select('id,product_id,user_id,status')
          .eq('id', preOrderId)
          .maybeSingle()
        if (orderError) throw orderError
        if (!order || order.user_id !== user.id) throw new Error('Compra não disponível para esta conta.')
        const isAccepted = order.status === 'accepted'
        if (!active) return
        setAccepted(isAccepted)
        if (!isAccepted) { setLinks([]); return }

        const [productResult, freightResult, p2pResult] = await Promise.all([
          supabase.from('products').select('user_id').eq('id', order.product_id).maybeSingle(),
          supabase.from('freight_loads').select('driver_id').eq('pre_order_id', preOrderId).order('created_at', { ascending: false }).limit(1),
          (supabase as any).from('p2p_orders').select('id,status').eq('pre_order_id', preOrderId).order('created_at', { ascending: false }).limit(1),
        ])
        if (productResult.error) throw productResult.error
        if (freightResult.error) throw freightResult.error
        if (p2pResult.error) throw p2pResult.error

        const supplierId = productResult.data?.user_id
        const driverId = freightResult.data?.[0]?.driver_id
        const p2pOrder = p2pResult.data?.[0]
        let supportAgentId: string | null = null
        if (p2pOrder?.status === 'disputed') {
          const { data: dispute, error } = await (supabase as any)
            .from('p2p_disputes')
            .select('assigned_to')
            .eq('p2p_order_id', p2pOrder.id)
            .maybeSingle()
          if (error) throw error
          supportAgentId = dispute?.assigned_to ?? null
        }

        const candidates: { role: ConversationLink['role']; participantId: string | null }[] = [
          { role: 'fornecedor', participantId: supplierId ?? null },
          { role: 'motorista', participantId: driverId ?? null },
          { role: 'suporte', participantId: supportAgentId },
        ]
        const unique = candidates.filter((item, index, all) =>
          item.participantId && item.participantId !== user.id &&
          all.findIndex((other) => other.participantId === item.participantId) === index,
        )
        const created = await Promise.all(unique.map(async (item) => {
          const { data, error } = await supabase.rpc('get_or_create_conversation', {
            p_user_id: user.id,
            p_other_user_id: item.participantId!,
          })
          if (error) throw error
          return { role: item.role, conversationId: data as string, participantId: item.participantId! }
        }))
        if (active) setLinks(created)
      } catch (error: any) {
        if (active) toast({ title: 'Conversas da compra', description: error?.message ?? 'Não foi possível carregar os canais de comunicação.', variant: 'destructive' })
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [preOrderId, user?.id])

  const labels = {
    fornecedor: { label: 'Fornecedor', description: 'Negociação e preparação', icon: Sprout },
    motorista: { label: 'Motorista', description: 'Recolha, percurso e entrega', icon: Truck },
    suporte: { label: 'Suporte AgriLink', description: 'Acompanhamento do caso escalado', icon: Headset },
  } as const

  return (
    <section className="space-y-3 rounded-xl border p-4">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-primary" />
        <h3 className="font-semibold">Comunicação da compra</h3>
      </div>
      {!accepted ? <p className="text-sm text-muted-foreground">A conversa com o fornecedor fica disponível automaticamente depois de a pré-compra ser aceite.</p>
        : loading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />A preparar os canais de comunicação…</p>
        : links.length === 0 ? <p className="text-sm text-muted-foreground">Os canais de comunicação estarão disponíveis quando os intervenientes forem atribuídos.</p>
        : <div className="space-y-2">
          {links.map((item) => {
            const config = labels[item.role]
            const Icon = config.icon
            return (
              <div key={item.conversationId} className="flex min-w-0 items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{config.label}</p>
                    <p className="truncate text-xs text-muted-foreground">{config.description}</p>
                  </div>
                </div>
                <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => navigate(`/messages/${item.conversationId}`)}>
                  <MessageSquare className="mr-1.5 h-3.5 w-3.5" /> Abrir chat
                </Button>
              </div>
            )
          })}
        </div>}
      <p className="text-xs text-muted-foreground">Cada canal é uma conversa directa cifrada. A conversa de grupo com todos os intervenientes será disponibilizada quando a integração MLS estiver concluída; não é simulada com chats directos.</p>
    </section>
  )
}
