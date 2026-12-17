import type { jsPDF } from 'jspdf'
import agrilinkLogo from '../assets/LogoAgriLinkOfficiallNoBackground.png'

/**
 * Applies the official AgriLink identity to every generated receipt.
 * The asset is the exact logo used by src/components/ui/Loader.tsx.
 */
export async function addOfficialAgriLinkLogo(
  doc: jsPDF,
  x: number,
  y: number,
  width = 25,
  height = 17,
): Promise<void> {
  const pageWidth = doc.internal.pageSize.getWidth()
  doc.setFillColor(8, 128, 60)
  doc.rect(0, 0, pageWidth, 2.2, 'F')
  doc.setFillColor(242, 160, 48)
  doc.rect(0, 2.2, pageWidth, 0.8, 'F')

  const response = await fetch(agrilinkLogo)
  if (!response.ok) {
    throw new Error('Não foi possível carregar o logótipo oficial da AgriLink.')
  }

  const blob = await response.blob()
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Não foi possível preparar o logótipo oficial para o PDF.'))
    }
    reader.onerror = () => reject(new Error('Não foi possível ler o logótipo oficial da AgriLink.'))
    reader.readAsDataURL(blob)
  })

  const image = doc.getImageProperties(dataUrl)
  const scale = Math.min(width / image.width, height / image.height)
  const renderedWidth = image.width * scale
  const renderedHeight = image.height * scale
  doc.addImage(
    dataUrl,
    'PNG',
    x + (width - renderedWidth) / 2,
    y + (height - renderedHeight) / 2,
    renderedWidth,
    renderedHeight,
  )
}

/** Adds a consistent AgriLink footer and starts a browser PDF download. */
export function downloadPdf(doc: jsPDF, filename: string): void {
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const pageCount = doc.getNumberOfPages()

  doc.setProperties({
    title: filename.replace(/\.pdf$/i, ''),
    subject: 'Comprovativo emitido pela AgriLink',
    author: 'AgriLink - Comércio e Prestação de Serviços',
    creator: 'AgriLink',
  })

  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page)
    doc.setDrawColor(215, 224, 215)
    doc.setLineWidth(0.25)
    doc.line(16, pageHeight - 12, pageWidth - 16, pageHeight - 12)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(8, 128, 60)
    doc.text('AgriLink · Conexão de mercado', 16, pageHeight - 7)
    doc.setTextColor(100, 110, 104)
    doc.text(`Página ${page} de ${pageCount}`, pageWidth - 16, pageHeight - 7, { align: 'right' })
  }

  doc.save(filename)
}
