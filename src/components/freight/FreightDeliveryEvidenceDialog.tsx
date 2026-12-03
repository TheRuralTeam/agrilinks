import { useState, type FormEvent } from 'react'
import { supabase } from '../../integrations/supabase/client'
import { T, FONT } from '../../lib/brand'
import { submitFreightDeliveryEvidence } from '../../features/freight/freightDeliveryService'

interface FreightDeliveryEvidenceDialogProps {
  freightLoadId: string
  driverId: string
  onClose: () => void
  onSuccess: () => void
}

const MAX_FILE_SIZE = 8 * 1024 * 1024
const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function validateEvidenceFile(file: File | null, label: string): asserts file is File {
  if (!file) throw new Error(`Selecciona ${label.toLowerCase()}.`)
  if (!(file.type in MIME_EXTENSIONS)) {
    throw new Error('Utiliza uma imagem JPEG, PNG ou WebP.')
  }
  if (file.size > MAX_FILE_SIZE) {
    throw new Error('Cada imagem deve ter no máximo 8 MB.')
  }
}

function captureCurrentPosition() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Este dispositivo não disponibiliza localização GPS.'))
      return
    }

    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0,
    })
  })
}

export function FreightDeliveryEvidenceDialog({
  freightLoadId,
  driverId,
  onClose,
  onSuccess,
}: FreightDeliveryEvidenceDialogProps) {
  const [recipientName, setRecipientName] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [signature, setSignature] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const uploadEvidenceFile = async (file: File, kind: 'delivery-photo' | 'recipient-signature') => {
    const extension = MIME_EXTENSIONS[file.type]
    const path = `${freightLoadId}/${driverId}/${crypto.randomUUID()}-${kind}.${extension}`
    const { error } = await supabase.storage
      .from('freight-delivery-evidence')
      .upload(path, file, { contentType: file.type, upsert: false })

    if (error) throw error
    return path
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    setErrorMessage(null)

    const uploadedPaths: string[] = []
    let evidenceRecorded = false
    setSubmitting(true)

    try {
      if (recipientName.trim().length < 2 || recipientName.trim().length > 160) {
        throw new Error('Indica o nome do destinatário (entre 2 e 160 caracteres).')
      }
      validateEvidenceFile(photo, 'a fotografia da entrega')
      validateEvidenceFile(signature, 'a assinatura do destinatário')

      const position = await captureCurrentPosition()
      const photoPath = await uploadEvidenceFile(photo, 'delivery-photo')
      uploadedPaths.push(photoPath)
      const signaturePath = await uploadEvidenceFile(signature, 'recipient-signature')
      uploadedPaths.push(signaturePath)

      await submitFreightDeliveryEvidence({
        freightLoadId,
        recipientName,
        photoPath,
        signaturePath,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
      })

      evidenceRecorded = true
      onSuccess()
    } catch (error) {
      if (!evidenceRecorded && uploadedPaths.length > 0) {
        await supabase.storage.from('freight-delivery-evidence').remove(uploadedPaths)
      }
      const message = error instanceof Error ? error.message : 'Não foi possível registar a prova de entrega.'
      setErrorMessage(message)
    } finally {
      setSubmitting(false)
    }
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    minHeight: 44,
    boxSizing: 'border-box',
    border: `1px solid ${T.rule}`,
    borderRadius: 10,
    padding: '10px 12px',
    background: T.white,
    color: T.ink,
    fontFamily: FONT,
    fontSize: 13,
  }

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose()
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        display: 'grid',
        placeItems: 'center',
        padding: 16,
        background: 'rgba(15, 23, 42, .62)',
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="freight-delivery-evidence-title"
        aria-describedby="freight-delivery-evidence-description"
        style={{
          width: 'min(100%, 560px)',
          maxHeight: '92vh',
          overflowY: 'auto',
          display: 'grid',
          gap: 14,
          padding: 20,
          borderRadius: 18,
          background: T.white,
          boxShadow: '0 24px 80px rgba(0,0,0,.28)',
          fontFamily: FONT,
        }}
      >
        <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <p style={{ margin: 0, color: T.g600, fontSize: 11, fontWeight: 800, letterSpacing: '.08em', textTransform: 'uppercase' }}>Confirmação de entrega</p>
            <h2 id="freight-delivery-evidence-title" style={{ margin: '5px 0 0', color: T.ink, fontSize: 19, fontWeight: 900 }}>Registar prova de entrega</h2>
          </div>
          <button type="button" aria-label="Fechar" disabled={submitting} onClick={onClose} style={{ border: 0, background: 'transparent', color: T.muted, fontSize: 24, cursor: submitting ? 'not-allowed' : 'pointer' }}>×</button>
        </header>

        <p id="freight-delivery-evidence-description" style={{ margin: 0, color: T.muted, fontSize: 12, lineHeight: 1.6 }}>
          A entrega só será registada depois de guardar o nome de quem recebeu, a fotografia dos produtos e a imagem da assinatura. A localização GPS será capturada automaticamente.
        </p>

        <form onSubmit={(event) => void handleSubmit(event)} style={{ display: 'grid', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6, color: T.ink, fontSize: 12, fontWeight: 800 }}>
            Nome do destinatário *
            <input
              required
              minLength={2}
              maxLength={160}
              value={recipientName}
              onChange={(event) => setRecipientName(event.target.value)}
              placeholder="Nome de quem recebeu os produtos"
              style={inputStyle}
            />
          </label>

          <label style={{ display: 'grid', gap: 6, color: T.ink, fontSize: 12, fontWeight: 800 }}>
            Fotografia dos produtos entregues *
            <input
              required
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              onChange={(event) => setPhoto(event.target.files?.[0] ?? null)}
              style={{ ...inputStyle, height: 'auto', padding: 9 }}
            />
            <span style={{ color: T.muted, fontSize: 10, fontWeight: 400 }}>JPEG, PNG ou WebP · máximo 8 MB</span>
          </label>

          <label style={{ display: 'grid', gap: 6, color: T.ink, fontSize: 12, fontWeight: 800 }}>
            Imagem da assinatura do destinatário *
            <input
              required
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setSignature(event.target.files?.[0] ?? null)}
              style={{ ...inputStyle, height: 'auto', padding: 9 }}
            />
            <span style={{ color: T.muted, fontSize: 10, fontWeight: 400 }}>Fotografa ou selecciona a assinatura no documento de recepção · máximo 8 MB</span>
          </label>

          <div style={{ padding: 11, borderRadius: 10, border: `1px solid ${T.rule}`, background: T.canvas, color: T.mid, fontSize: 11, lineHeight: 1.5 }}>
            <strong style={{ color: T.ink }}>GPS obrigatório.</strong> Autoriza a localização precisa do dispositivo no momento da entrega. Sem coordenadas válidas, a operação não será concluída.
          </div>

          {errorMessage && (
            <p role="alert" style={{ margin: 0, padding: 10, borderRadius: 9, border: '1px solid #FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 12 }}>
              {errorMessage}
            </p>
          )}

          <footer style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button type="button" disabled={submitting} onClick={onClose} style={{ minHeight: 42, padding: '10px 14px', borderRadius: 10, border: `1px solid ${T.rule}`, background: T.white, color: T.mid, fontWeight: 800, cursor: submitting ? 'not-allowed' : 'pointer' }}>
              Cancelar
            </button>
            <button type="submit" disabled={submitting} style={{ minHeight: 42, padding: '10px 16px', borderRadius: 10, border: 0, background: T.green, color: T.white, fontWeight: 800, cursor: submitting ? 'not-allowed' : 'pointer', opacity: submitting ? .65 : 1 }}>
              {submitting ? 'A guardar prova…' : 'Guardar prova e concluir entrega'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}
