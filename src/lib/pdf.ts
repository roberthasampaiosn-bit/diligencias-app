import jsPDF from 'jspdf'
import { Diligencia, Advogado, EmpresaCliente, TipoDiligencia } from '@/types'
import { formatCurrency } from '@/lib/utils'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function formatarDataExtenso(iso: string): string {
  const [y, m, d] = iso.split('-')
  const meses = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
  ]
  const mes = meses[parseInt(m, 10) - 1]
  return `${d} de ${mes} de ${y}`
}

function hoje(): string {
  return new Date().toISOString().split('T')[0]
}

function toProperCase(s: string): string {
  return s.split(' ').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ')
}

function setupDoc(doc: jsPDF) {
  doc.setFont('helvetica')
}

function formatarCPF(cpf: string): string {
  const d = cpf.replace(/\D/g, '')
  if (d.length !== 11) return cpf
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}

function rodape(doc: jsPDF, pageWidth: number, pageHeight: number, page: number) {
  doc.setFontSize(8)
  doc.setTextColor(150)
  doc.text(
    `Escritório Ana Rodrigues Advocacia — Documento gerado em ${formatarDataExtenso(hoje())} — Página ${page}`,
    pageWidth / 2,
    pageHeight - 12,
    { align: 'center' },
  )
  doc.setTextColor(0)
}

function cabecalho(doc: jsPDF, pageWidth: number) {
  doc.setDrawColor(30, 64, 175)
  doc.setLineWidth(1.2)
  doc.line(15, 18, pageWidth - 15, 18)

  doc.setFontSize(15)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(30, 64, 175)
  doc.text('ANA RODRIGUES ADVOCACIA', pageWidth / 2, 13, { align: 'center' })

  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(100)
  doc.text('Gestão de Diligências Jurídicas', pageWidth / 2, 23, { align: 'center' })
  doc.setTextColor(0)
}

// ─── Builders internos ────────────────────────────────────────────────────────

function _buildContratoDoc(diligencia: Diligencia, advogado: Advogado): { doc: jsPDF; filename: string } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  setupDoc(doc)

  const lh95  = 5.5
  const M     = 20
  const BLUE: [number, number, number] = [30, 64, 175]
  const TW    = pw - M - M
  const BOTTOM = ph - 20   // margem inferior de 20 mm

  let y = 20

  // Adiciona nova página e reseta y quando o bloco não cabe
  function checkPage(need: number) {
    if (y + need > BOTTOM) {
      doc.addPage()
      y = 20
    }
  }

  // Quebra texto com recuo na 1ª linha (para blocos "RÓTULO: texto"):
  // a primeira linha usa firstWidth (espaço restante após o rótulo) e as
  // demais usam restWidth (largura total). Não altera o conteúdo, só os cortes.
  function wrapHanging(text: string, firstWidth: number, restWidth: number): string[] {
    const words = text.split(/\s+/).filter(Boolean)
    const lines: string[] = []
    let cur = ''
    let width = firstWidth
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w
      if (cur && doc.getTextWidth(test) > width) {
        lines.push(cur)
        cur = w
        width = restWidth
      } else {
        cur = test
      }
    }
    if (cur) lines.push(cur)
    return lines
  }

  // Desenha uma linha justificada distribuindo o espaço entre as palavras até
  // preencher targetWidth. A última linha de um parágrafo (isLast) e linhas com
  // uma só palavra ficam alinhadas à esquerda, como manda a tipografia.
  function drawJustifiedLine(line: string, x: number, yy: number, targetWidth: number, isLast: boolean) {
    const words = line.split(/\s+/).filter(Boolean)
    if (isLast || words.length < 2) {
      doc.text(line, x, yy)
      return
    }
    const wordsWidth = words.reduce((s, w) => s + doc.getTextWidth(w), 0)
    const gap = (targetWidth - wordsWidth) / (words.length - 1)
    let cx = x
    for (let i = 0; i < words.length; i++) {
      doc.text(words[i], cx, yy)
      cx += doc.getTextWidth(words[i]) + gap
    }
  }

  // ── Título ────────────────────────────────────────────────────────────────
  doc.setFontSize(14)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(...BLUE)
  doc.text('CONTRATO DE PRESTAÇÃO DE SERVIÇOS AUTÔNOMOS', pw / 2, y, { align: 'center' })
  y += 14

  // ── Frase inicial ─────────────────────────────────────────────────────────
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(20)
  const introLines = doc.splitTextToSize(
    'Pelo presente instrumento particular, as partes abaixo identificadas:',
    TW,
  )
  doc.text(introLines, M, y)
  y += introLines.length * lh95 + 7

  // ── Helper: bloco LABEL: texto ────────────────────────────────────────────
  function blocoLabel(label: string, texto: string) {
    doc.setFontSize(9.5)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(20)
    const labelFull = `${label}: `
    const labelW = doc.getTextWidth(labelFull)
    doc.setFont('helvetica', 'normal')
    const wrapped = wrapHanging(texto, TW - labelW, TW)
    checkPage(wrapped.length * lh95 + 9)
    doc.setFont('helvetica', 'bold')
    doc.text(labelFull, M, y)
    doc.setFont('helvetica', 'normal')
    const ultima = wrapped.length - 1
    // 1ª linha: começa após o rótulo, justifica no espaço restante
    drawJustifiedLine(wrapped[0], M + labelW, y, TW - labelW, ultima === 0)
    for (let i = 1; i < wrapped.length; i++) {
      y += lh95
      drawJustifiedLine(wrapped[i], M, y, TW, i === ultima)
    }
    y += lh95 + 8
  }

  // ── Helper: cláusula ──────────────────────────────────────────────────────
  function clausula(titulo: string, corpo: string) {
    doc.setFontSize(9.5)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(20)
    const wrapped = doc.splitTextToSize(corpo, TW)
    checkPage(lh95 + 3 + wrapped.length * lh95 + 8)
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(...BLUE)
    doc.text(titulo, M, y)
    y += lh95 + 3
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(20)
    doc.text(wrapped, M, y, { align: 'justify', maxWidth: TW })
    y += wrapped.length * lh95 + 8
  }

  // ── CONTRATANTE ───────────────────────────────────────────────────────────
  blocoLabel(
    'CONTRATANTE',
    'ADRIANA RODRIGUES SOCIEDADE INDIVIDUAL ADVOCACIA LTDA, pessoa jurídica de direito privado, inscrita no CNPJ sob nº 32.536.156/0001-88 com sede na Avenida José Luiz Ferraz, 355/1602 – Recreio dos Bandeirantes – Rio de Janeiro/RJ.',
  )

  // ── CONTRATADO ────────────────────────────────────────────────────────────
  const oab = advogado.oab ? advogado.oab.toUpperCase() : ''
  const oabStr = oab ? `, OAB nº ${oab}` : ''
  const enderecoStr = advogado.endereco ? `, com endereço em ${toProperCase(advogado.endereco)}` : ''
  blocoLabel(
    'CONTRATADO',
    `${advogado.nomeCompleto?.toUpperCase() || '___________________________'}, pessoa física, inscrito(a) no CPF sob nº ${advogado.cpf || '___________________'}${oabStr}${enderecoStr}.`,
  )

  // ── Resolvem firmar ───────────────────────────────────────────────────────
  checkPage(18)
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(20)
  const resolveLines = doc.splitTextToSize(
    'Resolvem firmar o presente CONTRATO DE PRESTAÇÃO DE SERVIÇOS AUTÔNOMOS, que se regerá pelas cláusulas e condições seguintes:',
    TW,
  )
  doc.text(resolveLines, M, y, { align: 'justify', maxWidth: TW })
  y += resolveLines.length * lh95 + 9

  // ── Cláusulas 1ª a 3ª ────────────────────────────────────────────────────
  clausula(
    'CLÁUSULA 1ª – DO OBJETO',
    'O presente contrato tem como objeto a prestação de serviços de natureza técnica e profissional pelo CONTRATADO, de forma autônoma e independente, sem qualquer vínculo empregatício.',
  )
  clausula(
    'CLÁUSULA 2ª – DA AUTONOMIA',
    'O CONTRATADO exercerá suas atividades com total autonomia técnica, sem subordinação hierárquica, sem controle de jornada, sem exclusividade e sem cumprimento de horário fixo.',
  )
  clausula(
    'CLÁUSULA 3ª – DA INEXISTÊNCIA DE VÍNCULO EMPREGATÍCIO',
    'As partes reconhecem que o presente contrato não gera vínculo empregatício, não se aplicando as disposições da CLT, inexistindo habitualidade, subordinação, pessoalidade ou onerosidade típica da relação de emprego.',
  )

  // ── Cláusula 4ª – itens a) e (opcionalmente) b) ─────────────────────────
  const isVtal = diligencia.empresaCliente === EmpresaCliente.VTAL
  const textoA = `a) Pelos serviços prestados, o CONTRATADO receberá o valor de ${formatCurrency(diligencia.valorDiligencia)} (${valorPorExtenso(diligencia.valorDiligencia)}), mediante pagamento via PIX ou transferência bancária, após apresentação de recibo de prestação de serviços.`
  const wrappedA = doc.splitTextToSize(textoA, TW)
  const textoB = 'b) Para os casos em que comprovadamente a diligência tiver duração de mais de 6 horas (360 minutos) ou finalizar após as 20 horas, o valor dos honorários fixados no item a, será dobrado.'
  const wrappedB = isVtal ? [] : doc.splitTextToSize(textoB, TW)
  const extraB = isVtal ? 0 : wrappedB.length * lh95 + 5
  checkPage(lh95 + 3 + wrappedA.length * lh95 + 5 + extraB + 3)

  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(...BLUE)
  doc.text('CLÁUSULA 4ª – DA REMUNERAÇÃO', M, y)
  y += lh95 + 3

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(20)
  doc.text(wrappedA, M, y, { align: 'justify', maxWidth: TW })
  y += wrappedA.length * lh95 + (isVtal ? 8 : 5)

  if (!isVtal) {
    doc.text(wrappedB, M, y, { align: 'justify', maxWidth: TW })
    y += wrappedB.length * lh95 + 8
  }

  // ── Cláusulas 5ª a 8ª ────────────────────────────────────────────────────
  clausula(
    'CLÁUSULA 5ª – DAS OBRIGAÇÕES FISCAIS',
    'O CONTRATADO é o único responsável pelo recolhimento de seus tributos, contribuições previdenciárias e declaração de rendimentos junto à Receita Federal, não cabendo ao CONTRATANTE qualquer responsabilidade solidária.',
  )
  clausula(
    'CLÁUSULA 6ª – DA VIGÊNCIA',
    'O presente contrato tem vigência por prazo indeterminado, vigorando até o cumprimento do serviço contratado.',
  )
  clausula(
    'CLÁUSULA 7ª – DA CONFIDENCIALIDADE',
    'O CONTRATADO compromete-se a manter sigilo absoluto sobre quaisquer informações às quais tiver acesso em razão da prestação dos serviços.',
  )
  clausula(
    'CLÁUSULA 8ª – DO FORO',
    'Fica eleito o foro da comarca do Rio de Janeiro, para dirimir quaisquer dúvidas oriundas deste contrato.',
  )

  // ── Fecho ─────────────────────────────────────────────────────────────────
  checkPage(20)
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(20)
  const fechoLines = doc.splitTextToSize(
    'E, por estarem justas e contratadas, as partes assinam o presente instrumento em duas vias de igual teor.',
    TW,
  )
  doc.text(fechoLines, M, y, { align: 'justify', maxWidth: TW })
  y += fechoLines.length * lh95 + 16

  // ── Assinaturas — bloco separado visualmente, não pode ficar colado ────────
  checkPage(46)
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(20)
  doc.text(`São Paulo, ${formatarDataExtenso(hoje())}.`, M, y)
  y += 14

  doc.setFont('helvetica', 'bold')
  doc.text('ADRIANA RODRIGUES AGUIDA – OAB/RJ nº 175.466: ________________________________', M, y)
  y += 12

  doc.text('CONTRATADO: ________________________________', M, y)

  // (sem rodapé — modelo Word não possui)

  const nomeAdv = advogado.nomeCompleto.split(' ')[0].toLowerCase()
  const filename = `contrato_${nomeAdv}_${diligencia.ccc.replace(/\//g, '-')}_${hoje()}.pdf`
  return { doc, filename }
}

// Renderiza um parágrafo justificado permitindo trechos em negrito no meio do
// texto. Mantém o mesmo espaçamento vertical do jsPDF (lineHeight) e deixa a
// última linha sem esticar — igual ao align:'justify' nativo. Retorna o número
// de linhas desenhadas (para o avanço de y continuar idêntico ao anterior).
// Requer que doc.setFontSize() já tenha sido chamado antes.
type RichSeg = { text: string; bold: boolean }
function drawParagrafoJustificadoRich(
  doc: jsPDF,
  segs: RichSeg[],
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  fontFamily: string,
): number {
  const setW = (b: boolean) => doc.setFont(fontFamily, b ? 'bold' : 'normal')
  const widthOf = (t: string, b: boolean) => { setW(b); return doc.getTextWidth(t) }

  // 1) Tokeniza em palavras; cada palavra pode conter sub-trechos com pesos
  //    diferentes (ex.: "reais)," = "reais)" em negrito + "," normal).
  type Sub = { text: string; bold: boolean }
  type Word = { subs: Sub[]; w: number }
  const words: Word[] = []
  let curSubs: Sub[] = []
  const flush = () => {
    if (curSubs.length) {
      const w = curSubs.reduce((s, sub) => s + widthOf(sub.text, sub.bold), 0)
      words.push({ subs: curSubs, w })
      curSubs = []
    }
  }
  for (const seg of segs) {
    for (const p of seg.text.split(/(\s+)/)) {
      if (p === '') continue
      if (/^\s+$/.test(p)) flush()                 // espaço encerra a palavra
      else curSubs.push({ text: p, bold: seg.bold })
    }
  }
  flush()

  const spaceW = widthOf(' ', false)

  // 2) Quebra de linha gulosa (mesma lógica do splitTextToSize)
  const lines: Word[][] = []
  let line: Word[] = []
  let lineW = 0
  for (const word of words) {
    const add = line.length === 0 ? word.w : lineW + spaceW + word.w
    if (line.length > 0 && add > maxWidth) {
      lines.push(line); line = [word]; lineW = word.w
    } else {
      line.push(word); lineW = add
    }
  }
  if (line.length) lines.push(line)

  // 3) Desenha justificando todas as linhas, exceto a última
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]
    const isLast = i === lines.length - 1
    const wordsW = ln.reduce((s, w) => s + w.w, 0)
    const gaps = ln.length - 1
    const gap = (!isLast && gaps > 0) ? (maxWidth - wordsW) / gaps : spaceW
    let cx = x
    for (let j = 0; j < ln.length; j++) {
      for (const sub of ln[j].subs) {
        setW(sub.bold)
        doc.text(sub.text, cx, y)
        cx += doc.getTextWidth(sub.text)
      }
      if (j < ln.length - 1) cx += gap
    }
    y += lineHeight
  }

  setW(false)                                       // restaura peso normal
  return lines.length
}

function _buildReciboDoc(diligencia: Diligencia, advogado: Advogado, dataRecibo?: string): { doc: jsPDF; filename: string } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pw = doc.internal.pageSize.getWidth()   // 210 mm
  setupDoc(doc)

  const M    = 30            // margem lateral
  const TW   = pw - M - M    // 150mm de largura de texto
  const LH   = 5.8           // line-height corpo
  const SEC  = 10            // espaço entre seções
  const BLH  = 11.5 * 25.4 / 72 * 1.15   // altura REAL da linha nos parágrafos (≈4.67mm)
  const PARA = 6             // espaço entre parágrafos do corpo (proporcional à linha)
  const BLUE: [number, number, number] = [54, 95, 145]   // #365F91
  const DARK: [number, number, number] = [20, 20, 20]

  // ── Título ────────────────────────────────────────────────────────────────
  doc.setFontSize(13)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(...BLUE)
  doc.text('RECIBO DE PRESTAÇÃO DE SERVIÇOS – ADVOGADO - PESSOA FÍSICA', M, 49)

  let y = 67   // 18mm de gap após título

  // ── Dados dinâmicos ───────────────────────────────────────────────────────
  const dataServico = diligencia.dataAtendimento
    ? formatDate(diligencia.dataAtendimento)
    : '____/____/________'
  const tipo = diligencia.tipoDiligencia === 'Outro' && diligencia.tipoDiligenciaDescricao
    ? diligencia.tipoDiligenciaDescricao
    : diligencia.tipoDiligencia || '___________________________'
  const cpf  = formatarCPF(advogado.cpf || '')

  doc.setFontSize(11.5)
  doc.setFont('times', 'normal')
  doc.setTextColor(...DARK)

  // ── Parágrafo 1 ───────────────────────────────────────────────────────────
  // Valor em negrito (único destaque do recibo); o resto em peso normal.
  const valorRecibo = `${formatCurrency(diligencia.valorDiligencia)} (${valorPorExtenso(diligencia.valorDiligencia)})`
  const para1Segs: RichSeg[] = [
    {
      text:
        `Eu, ${advogado.nomeCompleto?.toUpperCase() || '_______________________________'}, inscrito(a) no CPF nº ${cpf}, ` +
        `declaro que recebi de ADRIANA RODRIGUES SOCIEDADE INDIVIDUAL DE ADVOCACIA LTDA, pessoa jurídica inscrita no CNPJ nº 32.536.156/0001-88, ` +
        `a importância de `,
      bold: false,
    },
    { text: valorRecibo, bold: true },
    {
      text:
        `, referente à prestação de serviços profissionais realizados de forma AUTÔNOMA, ` +
        `sem vínculo empregatício, no dia ${dataServico} para ${tipo}.`,
      bold: false,
    },
  ]
  const nLines1 = drawParagrafoJustificadoRich(doc, para1Segs, M, y, TW, BLH, 'times')
  y += nLines1 * BLH + PARA

  // ── Parágrafo 2 ───────────────────────────────────────────────────────────
  const para2 =
    'Declaro ainda que sou o(a) único(a) responsável pelo recolhimento de tributos, ' +
    'contribuições previdenciárias e declaração deste valor junto à Receita Federal do Brasil, ' +
    'não cabendo à contratante qualquer responsabilidade trabalhista, previdenciária ou fiscal.'
  const lines2 = doc.splitTextToSize(para2, TW)
  doc.text(lines2, M, y, { align: 'justify', maxWidth: TW })
  y += lines2.length * BLH + PARA

  // ── Forma de pagamento ────────────────────────────────────────────────────
  doc.text('Forma de pagamento: PIX / Transferência Bancária', M, y)
  y += LH
  if (advogado.chavePix) {
    doc.text(`Chave PIX: ${advogado.chavePix}`, M, y)
  } else {
    const labelPix = 'Chave PIX: '
    doc.text(labelPix, M, y)
    const lw = doc.getTextWidth(labelPix)
    doc.setDrawColor(...DARK)
    doc.setLineWidth(0.3)
    doc.line(M + lw, y, M + TW * 0.55, y)
  }
  y += SEC

  // ── Local e data ──────────────────────────────────────────────────────────
  doc.text(`Local e data: São Paulo, ${formatarDataExtenso(dataRecibo || hoje())}.`, M, y)
  y += SEC * 2    // ~20mm antes da assinatura

  // ── Assinatura ────────────────────────────────────────────────────────────
  const labelAssin = 'Assinatura do prestador de serviço: '
  doc.text(labelAssin, M, y)
  const labelW = doc.getTextWidth(labelAssin)
  doc.setDrawColor(...DARK)
  doc.setLineWidth(0.3)
  doc.line(M + labelW, y, M + labelW + 55, y)
  y += LH * 2    // ~12mm antes de Nome/CPF

  // ── Identificação final ───────────────────────────────────────────────────
  doc.text(`Nome completo: ${advogado.nomeCompleto?.toUpperCase() || '_______________________________'}`, M, y)
  y += LH + 2
  doc.text(`CPF: ${cpf}`, M, y)

  const nomeAdv = advogado.nomeCompleto.split(' ')[0].toLowerCase()
  const ref     = diligencia.ccc ? diligencia.ccc.replace(/\//g, '-') : hoje()
  const filename = `recibo_${nomeAdv}_${ref}_${hoje()}.pdf`
  return { doc, filename }
}

function _selectReciboBuilder(_diligencia: Diligencia) {
  return _buildReciboDoc
}

// ─── Contrato V.TAL ──────────────────────────────────────────────────────────

function _buildContratoVTALDoc(diligencia: Diligencia, advogado: Advogado): { doc: jsPDF; filename: string } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pw = doc.internal.pageSize.getWidth()
  const ph = doc.internal.pageSize.getHeight()
  setupDoc(doc)

  // Cabeçalho V.TAL — cor roxa/violeta
  doc.setDrawColor(109, 40, 217)
  doc.setLineWidth(1.2)
  doc.line(15, 18, pw - 15, 18)

  doc.setFontSize(15)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(109, 40, 217)
  doc.text('ANA RODRIGUES ADVOCACIA', pw / 2, 13, { align: 'center' })

  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(100)
  doc.text('Prestação de Serviços — V.TAL', pw / 2, 23, { align: 'center' })
  doc.setTextColor(0)

  // Título
  doc.setFontSize(13)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(20)
  doc.text('CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE DILIGÊNCIA', pw / 2, 34, { align: 'center' })
  doc.setFontSize(9)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(109, 40, 217)
  doc.text('[ Modelo V.TAL ]', pw / 2, 40, { align: 'center' })

  doc.setFontSize(8.5)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(100)
  doc.text(`Ref.: ${diligencia.ccc}`, pw / 2, 46, { align: 'center' })
  doc.setTextColor(0)

  let y = 56

  // CONTRATANTE
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'bold')
  doc.text('CONTRATANTE', 15, y)
  y += 5
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(
    'Ana Rodrigues Advocacia, escritório de advocacia, contratada pela empresa V.TAL para coordenação de diligências jurídicas, doravante denominada CONTRATANTE.',
    15, y, { maxWidth: pw - 30 },
  )
  y += 12

  // CONTRATADO
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'bold')
  doc.text('CONTRATADO', 15, y)
  y += 5
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const oabClausula = advogado.oab ? `inscrito(a) na OAB sob o nº ${advogado.oab}, ` : ''
  const contratadoLinhas = doc.splitTextToSize(
    `${advogado.nomeCompleto}, ${oabClausula}CPF ${advogado.cpf || ''}, residente e domiciliado(a) em ${advogado.cidadePrincipal}/${advogado.uf}, doravante denominado(a) CONTRATADO(A).`,
    pw - 30,
  )
  doc.text(contratadoLinhas, 15, y)
  y += contratadoLinhas.length * 5 + 5

  doc.setDrawColor(220)
  doc.setLineWidth(0.3)
  doc.line(15, y, pw - 15, y)
  y += 8

  // Objeto
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'bold')
  doc.text('CLÁUSULA 1ª — DO OBJETO', 15, y)
  y += 6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const objetoText = doc.splitTextToSize(
    `O presente contrato tem por objeto a prestação de serviços de diligência jurídica pelo CONTRATADO ao CONTRATANTE, no âmbito do contrato firmado entre Ana Rodrigues Advocacia e V.TAL, na modalidade ${diligencia.modoDiligencia} (${diligencia.tipoDiligencia}), referente ao caso CCC ${diligencia.ccc}, envolvendo a vítima ${diligencia.vitima}, ocorrido em ${diligencia.cidade}/${diligencia.uf}. Tipo de evento: ${diligencia.tipoEvento}.`,
    pw - 30,
  )
  doc.text(objetoText, 15, y)
  y += objetoText.length * 5 + 6

  // Valor
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'bold')
  doc.text('CLÁUSULA 2ª — DO VALOR E PAGAMENTO', 15, y)
  y += 6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const valorText = doc.splitTextToSize(
    `Pela prestação dos serviços ora contratados, o CONTRATANTE pagará ao CONTRATADO o valor de ${formatCurrency(diligencia.valorDiligencia)} (${valorPorExtenso(diligencia.valorDiligencia)}), a ser quitado conforme acordado entre as partes, em conformidade com os termos contratuais vigentes entre Ana Rodrigues Advocacia e V.TAL.`,
    pw - 30,
  )
  doc.text(valorText, 15, y)
  y += valorText.length * 5 + 6

  // Obrigações
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'bold')
  doc.text('CLÁUSULA 3ª — DAS OBRIGAÇÕES DO CONTRATADO', 15, y)
  y += 6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const obrigacoesItems = [
    'Realizar a diligência no prazo e condições acordados com Ana Rodrigues Advocacia;',
    'Manter absoluto sigilo sobre todas as informações obtidas, especialmente dados relativos à V.TAL;',
    'Apresentar relatório detalhado ao término da diligência;',
    'Comunicar imediatamente qualquer impedimento ou intercorrência;',
    'Respeitar os procedimentos internos estabelecidos para atendimento da V.TAL.',
  ]
  for (const item of obrigacoesItems) {
    doc.text(`• ${item}`, 18, y, { maxWidth: pw - 33 })
    y += 6
  }
  y += 3

  // Vigência
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'bold')
  doc.text('CLÁUSULA 4ª — DA VIGÊNCIA E CONFIDENCIALIDADE', 15, y)
  y += 6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const vigenciaText = doc.splitTextToSize(
    `O presente contrato produz efeitos a partir da data de sua assinatura, permanecendo vigente até a conclusão dos serviços e liquidação das obrigações financeiras. As informações relacionadas à V.TAL são de caráter estritamente confidencial e não poderão ser divulgadas a terceiros, sob pena de responsabilização civil e criminal.`,
    pw - 30,
  )
  doc.text(vigenciaText, 15, y)
  y += vigenciaText.length * 5 + 6

  // Foro
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'bold')
  doc.text('CLÁUSULA 5ª — DO FORO', 15, y)
  y += 6
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.text(
    `Fica eleito o foro da comarca de ${advogado.cidadePrincipal}/${advogado.uf} para dirimir quaisquer dúvidas oriundas do presente instrumento.`,
    15, y, { maxWidth: pw - 30 },
  )
  y += 12

  // Data e assinaturas
  const dataStr = `São Paulo, ${formatarDataExtenso(hoje())}.`
  doc.setFontSize(9)
  doc.text(dataStr, pw / 2, y, { align: 'center' })
  y += 16

  const col1 = 35
  const col2 = pw - 35
  doc.setLineWidth(0.5)
  doc.setDrawColor(80)
  doc.line(col1 - 30, y, col1 + 30, y)
  doc.line(col2 - 30, y, col2 + 30, y)
  y += 4
  doc.setFontSize(8)
  doc.setFont('helvetica', 'bold')
  doc.text('CONTRATANTE', col1, y, { align: 'center' })
  doc.text('CONTRATADO(A)', col2, y, { align: 'center' })
  y += 4
  doc.setFont('helvetica', 'normal')
  doc.text('Ana Rodrigues Advocacia', col1, y, { align: 'center' })
  doc.text(advogado.nomeCompleto, col2, y, { align: 'center' })
  y += 4
  if (advogado.oab) doc.text(`OAB: ${advogado.oab}`, col2, y, { align: 'center' })

  // Rodapé V.TAL
  doc.setFontSize(8)
  doc.setTextColor(150)
  doc.text(
    `Escritório Ana Rodrigues Advocacia — Contrato V.TAL — Gerado em ${formatarDataExtenso(hoje())} — Página 1`,
    pw / 2,
    ph - 12,
    { align: 'center' },
  )
  doc.setTextColor(0)

  const nomeAdv = advogado.nomeCompleto.split(' ')[0].toLowerCase()
  const filename = `contrato_vtal_${nomeAdv}_${diligencia.ccc.replace(/\//g, '-')}_${hoje()}.pdf`
  return { doc, filename }
}

function _selectContratoBuilder(_diligencia: Diligencia) {
  return _buildContratoDoc
}

// ─── Contrato ────────────────────────────────────────────────────────────────

export function gerarContratoPDF(diligencia: Diligencia, advogado: Advogado): string {
  const builder = _selectContratoBuilder(diligencia)
  const { doc, filename } = builder(diligencia, advogado)
  doc.save(filename)
  return filename
}

// Gera o PDF, dispara o download e retorna o base64 para envio ao ZapSign.
export function gerarContratoParaZapSign(
  diligencia: Diligencia,
  advogado: Advogado,
): { filename: string; base64: string } {
  const builder = _selectContratoBuilder(diligencia)
  const { doc, filename } = builder(diligencia, advogado)
  doc.save(filename)
  const base64 = doc.output('datauristring').split(',')[1]
  return { filename, base64 }
}

// Gera o PDF e retorna apenas o base64 (sem disparar download).
export function gerarContratoBase64Only(
  diligencia: Diligencia,
  advogado: Advogado,
): { filename: string; base64: string } {
  const builder = _selectContratoBuilder(diligencia)
  const { doc, filename } = builder(diligencia, advogado)
  const base64 = doc.output('datauristring').split(',')[1]
  return { filename, base64 }
}

// ─── Recibo ──────────────────────────────────────────────────────────────────

export function gerarReciboPDF(diligencia: Diligencia, advogado: Advogado, dataRecibo?: string): string {
  const builder = _selectReciboBuilder(diligencia)
  const { doc, filename } = builder(diligencia, advogado, dataRecibo)
  doc.save(filename)
  return filename
}

// Gera o PDF, dispara o download e retorna o base64 para envio ao ZapSign.
export function gerarReciboParaZapSign(
  diligencia: Diligencia,
  advogado: Advogado,
): { filename: string; base64: string } {
  const builder = _selectReciboBuilder(diligencia)
  const { doc, filename } = builder(diligencia, advogado)
  doc.save(filename)
  const base64 = doc.output('datauristring').split(',')[1]
  return { filename, base64 }
}

// Gera o PDF e retorna apenas o base64 (sem disparar download).
export function gerarReciboBase64Only(
  diligencia: Diligencia,
  advogado: Advogado,
  dataRecibo?: string,
): { filename: string; base64: string } {
  const builder = _selectReciboBuilder(diligencia)
  const { doc, filename } = builder(diligencia, advogado, dataRecibo)
  const base64 = doc.output('datauristring').split(',')[1]
  return { filename, base64 }
}

// ─── Documento Avulso ────────────────────────────────────────────────────────

export interface DadosAvulso {
  valor: number
  dataAtendimento?: string
  tipoServico?: string
}

export function gerarContratoAvulsoParaZapSign(
  dados: DadosAvulso,
  advogado: Advogado,
  empresaCliente: EmpresaCliente = EmpresaCliente.BatBrasil,
): { filename: string; base64: string; dataUri: string } {
  const stub = {
    valorDiligencia: dados.valor,
    ccc: 'AVULSO',
    empresaCliente,
  } as Diligencia
  const { doc } = _buildContratoDoc(stub, advogado)
  const nomeAdv = advogado.nomeCompleto.split(' ')[0]
  const data = hoje().replace(/-/g, '')
  const filename = `contrato-AVULSO-${nomeAdv}-${data}.pdf`
  // NÃO chamar doc.save() aqui — em iOS/PWA interrompe o fluxo antes do ZapSign
  const dataUri = doc.output('datauristring')
  const base64 = dataUri.split(',')[1]
  return { filename, base64, dataUri }
}

export function gerarReciboAvulsoParaZapSign(
  dados: DadosAvulso,
  advogado: Advogado,
  empresaCliente: EmpresaCliente = EmpresaCliente.BatBrasil,
): { filename: string; base64: string; dataUri: string } {
  const stub = {
    valorDiligencia: dados.valor,
    ccc: '',
    dataAtendimento: dados.dataAtendimento,
    tipoDiligencia: TipoDiligencia.Outro,
    tipoDiligenciaDescricao: dados.tipoServico || 'Prestação de serviços',
    empresaCliente,
  } as Diligencia
  const { doc } = _buildReciboDoc(stub, advogado)
  const nomeAdv = advogado.nomeCompleto.split(' ')[0]
  const data = hoje().replace(/-/g, '')
  const filename = `recibo-AVULSO-${nomeAdv}-${data}.pdf`
  // NÃO chamar doc.save() aqui — em iOS/PWA interrompe o fluxo antes do ZapSign
  const dataUri = doc.output('datauristring')
  const base64 = dataUri.split(',')[1]
  return { filename, base64, dataUri }
}

// ─── Valor por extenso (reais) ────────────────────────────────────────────────

function valorPorExtenso(valor: number): string {
  const inteiro = Math.floor(valor)
  const centavos = Math.round((valor - inteiro) * 100)

  const unidades = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
    'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove']
  const dezenas = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa']
  // 'cento' para 101-199; o caso exato 100 é tratado com early return abaixo
  const centenas = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos',
    'seiscentos', 'setecentos', 'oitocentos', 'novecentos']

  function partes(n: number): string {
    if (n === 0) return ''
    if (n === 100) return 'cem'
    const c = Math.floor(n / 100)
    const d = Math.floor((n % 100) / 10)
    const u = n % 10
    const resto = n % 100
    const parteC = c > 0 ? centenas[c] : ''
    const parteResto = resto < 20 ? unidades[resto] : `${dezenas[d]}${u > 0 ? ` e ${unidades[u]}` : ''}`
    if (parteC && parteResto) return `${parteC} e ${parteResto}`
    return parteC || parteResto
  }

  function milhar(n: number): string {
    const mil = Math.floor(n / 1000)
    const resto = n % 1000
    const parteMil = mil > 0 ? (mil === 1 ? 'mil' : `${partes(mil)} mil`) : ''
    const parteResto = partes(resto)
    if (parteMil && parteResto) return `${parteMil} e ${parteResto}`
    return parteMil || parteResto
  }

  const reaisStr = milhar(inteiro)
  const label = inteiro === 1 ? 'real' : 'reais'

  if (centavos === 0) return `${reaisStr} ${label}`

  const centStr = partes(centavos)
  const labelCent = centavos === 1 ? 'centavo' : 'centavos'
  return `${reaisStr} ${label} e ${centStr} ${labelCent}`
}
