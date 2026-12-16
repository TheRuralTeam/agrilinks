import { useEffect, useState } from 'react'
import { MessageSquare, Truck, Headset, Sprout, Loader2 } from 'lucide-react'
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

        const { data: product, error: productError } = await supabase
          .from('products')
          .select('user_id')
          .eq('id', order.product_id)
          .maybeSingle()
        if (productError) throw productError
        const supplierId = product?.user_id
        if (!supplierId || supplierId === user.id) {
          if (active) setLinks([])
          return
        }
        const { data: conversationId, error: conversationError } = await supabase.rpc('get_or_create_conversation', {
          p_user_id: user.id,
          p_other_user_id: supplierId,
        })
        if (conversationError) throw conversationError
        const created: ConversationLink[] = [{
          role: 'fornecedor',
          conversationId: conversationId as string,
          participantId: supplierId,
        }]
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
      <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />A conversa directa com o fornecedor é criada após a aceitação. Motorista e suporte serão ligados quando a revogação de acesso a intervenientes reatribuídos estiver garantida; a conversa de grupo depende da integração MLS.</p>
    </section>
  )
}
