'use client'

import { use, useMemo, useState, useRef, useCallback, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Phone, MessageCircle, Edit, CheckCircle2,
  DollarSign, FileText, User, MapPin, Building, AlertCircle,
  ExternalLink, Plus, Upload, Download, Star, Package, Send, Trash2, Copy, MinusCircle,
  ArrowUp, ArrowDown, X, CloudUpload, MoreHorizontal, Paperclip,
} from 'lucide-react'
import { PassoAPasso, LinhaContato, Dica, type EtapaPasso } from '@/components/diligencias/PassoAPasso'
import { useDiligencias } from '@/context/DiligenciasContext'
import { useAdvogados } from '@/context/AdvogadosContext'
import { useEventos } from '@/context/EventosContext'
import { gerarPDFFinal, salvarDiligenciaNoDrive } from '@/lib/pdfFinal'
import { juntarEmPdf, ehPdf, ehImagem } from '@/lib/juntarArquivos'
import { gerarContratoPDF, gerarReciboPDF, gerarContratoBase64Only, gerarReciboBase64Only } from '@/lib/pdf'
import { useToast } from '@/context/ToastContext'
import { CCCHistorico } from '@/components/diligencias/CCCHistorico'
import { AvaliacaoAdvogadoCampos, NOTA_LABELS } from '@/components/diligencias/AvaliacaoAdvogadoCampos'
import { Card, CardHeader, CardTitle, CardBody } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { BotaoVoltar } from '@/components/layout/BotaoVoltar'
import { Badge } from '@/components/ui/Badge'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { StatusDiligenciaBadge, StatusPagamentoBadge, StatusPesquisaBadge, EmpresaBadge } from '@/components/shared/StatusBadge'
import { formatCurrency, formatDate, formatDataHora, formatPhone, formatCPF, buildWhatsAppUrl, buildPesquisaMessage, tituloDiligencia, nomeDoTelefone, nomeArquivoPDFFinal, comValorDoDobro, dobroDe, fadelSemCusto } from '@/lib/utils'
import { StatusDiligencia, StatusPagamento, AvaliacaoAdvogado, Anexos, Diligencia, EmpresaCliente } from '@/types'
import { buildWhatsAppZapSign, buildWhatsAppLembreteZapSign, buildWhatsAppAdriana } from '@/services/zapsignService'
import type { EnviarZapSignResult } from '@/app/api/zapsign/enviar/route'
import { linkWhatsAppFinanceiro, telefoneAdvogado } from '@/lib/mensagemFinanceiro'

interface Params { id: string }


// ── Progresso da diligência ───────────────────────────────────────────────────

const ETAPAS_PROGRESSO = [
  { label: 'Triagem' },
  { label: 'Em andamento' },
  { label: 'Diligência realizada', sub: 'Atendimento executado' },
  { label: 'Diligência concluída', sub: 'Processo interno finalizado' },
]

function etapaAtual(d: Diligencia): number {
  if (d.cicloFinalizado) return 3                          // Diligência concluída
  if (d.status === StatusDiligencia.Realizada) return 2    // Diligência realizada
  return 1                                                  // Em andamento
}

export default function DiligenciaDetailPage({ params }: { params: Promise<Params> }) {
  const { id } = use(params)
  const { diligencias, marcarRealizada, marcarPago, finalizarCiclo, uploadAnexo, removerAnexo, updateDiligencia, atualizarAnexo, deleteDiligencia } = useDiligencias()
  const { advogadoMap } = useAdvogados()
  const { eventos } = useEventos()
  const { addToast } = useToast()
  const router = useRouter()

  const [, setGerandoContrato] = useState(false)
  const [, setGerandoRecibo] = useState(false)
  const [modalRealizada, setModalRealizada] = useState(false)
  const [dataRealizacao, setDataRealizacao] = useState(() => new Date().toISOString().split('T')[0])
  const [modalPago, setModalPago] = useState(false)
  const [modalFinalizar, setModalFinalizar] = useState(false)
  const [modalRecibo, setModalRecibo] = useState(false)
  const [dataRecibo, setDataRecibo] = useState('')
  const [modalFinalizarAnne, setModalFinalizarAnne] = useState(false)
  const [modalPendencia, setModalPendencia] = useState(false)
  const [modalExcluir, setModalExcluir] = useState(false)
  const [excluindo, setExcluindo] = useState(false)
  const [showDownloads, setShowDownloads] = useState(false)
  const [pdfLoading, setPdfLoading] = useState(false)
  const [pdfErro, setPdfErro] = useState<string | null>(null)
  const [driveLoading, setDriveLoading] = useState(false)
  const [driveSalvo, setDriveSalvo] = useState<{ url: string; pasta: string } | null>(null)

  // Reaproveitar contrato já assinado deste advogado (item C)
  const [modalReusarContrato, setModalReusarContrato] = useState(false)
  const [reusando, setReusando] = useState(false)

  // Observação interna
  const [editandoObs, setEditandoObs] = useState(false)
  const [obsInterna, setObsInterna] = useState('')
  const [salvandoObs, setSalvandoObs] = useState(false)

  // Avaliação do advogado
  const [notaAdv, setNotaAdv] = useState<1 | 2 | 3 | 4 | 5 | null>(null)
  const [obsAdv, setObsAdv] = useState('')
  const [contratarNovamente, setContratarNovamente] = useState<boolean | undefined>(undefined)

  // Estado de upload por campo: 'idle' | 'uploading' | 'error'
  const [uploadState, setUploadState] = useState<Record<string, 'idle' | 'uploading' | 'error'>>({})

  // Refs para inputs de arquivo ocultos
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({})

  // Comprovante de serviço com várias fotos: páginas escolhidas, na ordem do PDF
  const [paginasJuntar, setPaginasJuntar] = useState<{ file: File; preview: string | null }[] | null>(null)
  const [juntando, setJuntando] = useState(false)

  // ZapSign — loading states (links são derivados do DB via d.linkAssinatura*)
  const [enviandoContratoZap, setEnviandoContratoZap] = useState(false)
  const [enviandoReciboZap, setEnviandoReciboZap] = useState(false)

  // Passo a passo: menu "Mais ações", o que o modal do recibo faz e se a
  // mensagem inicial já foi mandada neste aparelho.
  const [menuMais, setMenuMais] = useState(false)
  const [reciboModo, setReciboModo] = useState<'enviar' | 'baixar'>('enviar')
  // (a página só desenha a diligência no navegador, depois que os dados chegam)
  const [msgInicialEnviada, setMsgInicialEnviada] = useState(() => {
    try { return typeof window !== 'undefined' && localStorage.getItem(`msgInicial:${id}`) === '1' } catch { return false }
  })
  function marcarMsgInicial() {
    setMsgInicialEnviada(true)
    try { localStorage.setItem(`msgInicial:${id}`, '1') } catch { /* sem localStorage */ }
  }

  const d = useMemo(() => diligencias.find((x) => x.id === id), [diligencias, id])
  const adv = d ? advogadoMap.get(d.advogadoId) : undefined
  const eventoVinculado = useMemo(
    () => d?.eventoId ? (eventos.find((e) => e.id === d.eventoId) ?? null) : null,
    [eventos, d]
  )
  const isFuncionariaInterna = adv ? (
    adv.nomeCompleto.toLowerCase().includes('anne caroline') ||
    adv.nomeCompleto.toLowerCase().includes('caroline werner') ||
    adv.nomeCompleto.toLowerCase().includes('marcela lourenzini')
  ) : false

  useEffect(() => {
    if (eventoVinculado?.dataEvento) setDataRealizacao(eventoVinculado.dataEvento)
  }, [eventoVinculado])


  if (!d) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <AlertCircle className="w-12 h-12 text-slate-300" />
        <p className="text-slate-600 font-medium">Diligência não encontrada</p>
        <Link href="/diligencias"><Button variant="secondary">Voltar</Button></Link>
      </div>
    )
  }

  // Links de assinatura derivados do DB — persistem entre recarregamentos
  const linkContratoZap = d.linkAssinaturaAdvogadoContrato ?? null
  const linkReciboZap = d.linkAssinaturaAdvogadoRecibo ?? null

  const telefonesVitima = d.telefoneVitima.split(';').map((p) => p.trim()).filter(Boolean)
  const telPrincipal = telefonesVitima[0] ?? ''
  const whatsappVitima = buildWhatsAppUrl(telPrincipal, buildPesquisaMessage(nomeDoTelefone(d.vitima, d.telefoneVitima, telPrincipal), d.tipoEvento, d.empresaCliente))
  const isRemoto = d.modoDiligencia === 'Remoto'

  // Contratos já ASSINADOS deste mesmo advogado em outras diligências — podem ser
  // reaproveitados quando o serviço se repete (mesmo advogado). O recibo continua
  // sendo novo. (Item C)
  const contratosReusaveis = d.advogadoId
    ? diligencias
        .filter((x) => x.id !== d.id && x.advogadoId === d.advogadoId && !!x.anexos.contratoAssinado)
        .sort((a, b) => (b.dataAtendimento ?? b.createdAt).localeCompare(a.dataAtendimento ?? a.createdAt))
    : []

  async function handleReusarContrato(origem: Diligencia) {
    setReusando(true)
    try {
      await updateDiligencia(id, {
        anexos: {
          ...d!.anexos,
          contratoAssinado: origem.anexos.contratoAssinado,
          contratoGerado: origem.anexos.contratoGerado ?? d!.anexos.contratoGerado ?? 'contrato-reaproveitado.pdf',
        },
        statusAssinaturaContrato: 'assinado',
      })
      addToast('success', 'Contrato reaproveitado e marcado como assinado. Agora é só gerar o recibo novo.')
      setModalReusarContrato(false)
    } catch {
      addToast('error', 'Não consegui reaproveitar o contrato. Tente novamente.')
    } finally {
      setReusando(false)
    }
  }

  const podeFinalizar = d.status === StatusDiligencia.Realizada
    && (isRemoto || d.dispensarDocumentos || d.statusPagamento === StatusPagamento.Pago)
    && !d.cicloFinalizado

  const advPhone = adv ? telefoneAdvogado(adv) : ''
  const whatsappAdv = adv ? linkWhatsAppFinanceiro(adv) : '#'
  // WhatsApp "em branco": abre a conversa sem nenhuma mensagem pré-preenchida
  const whatsappAdvLimpo = adv ? `https://wa.me/55${advPhone}` : '#'

  // Pendência documental: só para presenciais não-Fadel não dispensadas (remotas e
  // Fadel não têm documento a anexar). Documentos marcados individualmente como
  // "não se aplica" (documentosDispensados) também saem da conta.
  const semDocumentos = isRemoto || fadelSemCusto(d) || d.dispensarDocumentos
  const dispensadosSet = new Set(d.documentosDispensados ?? [])
  const pendenciasDocumentais = !semDocumentos ? [
    !d.anexos.contratoAssinado && !dispensadosSet.has('contratoAssinado') && 'Contrato assinado',
    !d.anexos.reciboAssinado && !dispensadosSet.has('reciboAssinado') && 'Recibo assinado',
    (d.valorDiligencia ?? 0) > 0 && d.statusPagamento === StatusPagamento.Pago && !d.anexos.comprovantePagamento && !dispensadosSet.has('comprovantePagamento') && 'Comprovante de pagamento',
    !d.anexos.comprovanteServico && !dispensadosSet.has('comprovanteServico') && 'Comprovante de serviço',
  ].filter(Boolean) as string[] : []
  const temPendenciaDocumental = d.cicloFinalizado && pendenciasDocumentais.length > 0

  // Avisos (item B): pronto para gerar o PDF final e "já gerado em ..."
  const prontoParaPDF = !semDocumentos && pendenciasDocumentais.length === 0
  const contratoAssinado = d.statusAssinaturaContrato === 'assinado' || !!d.anexos.contratoAssinado
  const reciboAssinado = d.statusAssinaturaRecibo === 'assinado' || !!d.anexos.reciboAssinado
  const pdfGeradoQuando = d.pdfFinalGeradoEm
    ? (() => {
        const dt = new Date(d.pdfFinalGeradoEm)
        const p = (n: number) => String(n).padStart(2, '0')
        return `${p(dt.getDate())}/${p(dt.getMonth() + 1)}/${dt.getFullYear()} às ${p(dt.getHours())}:${p(dt.getMinutes())}`
      })()
    : null

  const whatsappZapContrato = adv && linkContratoZap
    ? buildWhatsAppZapSign(adv.whatsapp || adv.telefone, adv.nomeCompleto, d.ccc, 'contrato', linkContratoZap)
    : null

  const whatsappZapRecibo = adv && linkReciboZap
    ? buildWhatsAppZapSign(adv.whatsapp || adv.telefone, adv.nomeCompleto, d.ccc, 'recibo', linkReciboZap)
    : null

  // Lembrete (já recebeu o link e ainda não assinou)
  const lembreteZapContrato = adv && linkContratoZap
    ? buildWhatsAppLembreteZapSign(adv.whatsapp || adv.telefone, adv.nomeCompleto, d.ccc, 'contrato', linkContratoZap)
    : null

  const lembreteZapRecibo = adv && linkReciboZap
    ? buildWhatsAppLembreteZapSign(adv.whatsapp || adv.telefone, adv.nomeCompleto, d.ccc, 'recibo', linkReciboZap)
    : null

  const whatsappZapAdriana = d.linkAssinaturaAdriana
    ? buildWhatsAppAdriana(d.ccc, 'contrato', d.linkAssinaturaAdriana)
    : null

  function handleUpload(campo: keyof Anexos) {
    const input = inputRefs.current[campo]
    if (!input) return
    input.value = ''   // permite re-selecionar o mesmo arquivo
    input.click()
  }

  async function handleRemoverAnexo(campo: keyof Anexos, label: string) {
    if (!confirm(`Remover o arquivo "${label}"? Esta ação não pode ser desfeita.`)) return
    setUploadState((s) => ({ ...s, [campo]: 'uploading' }))
    try {
      await removerAnexo(id, campo)
      setUploadState((s) => ({ ...s, [campo]: 'idle' }))
    } catch (err) {
      console.error('[remover anexo]', err)
      setUploadState((s) => ({ ...s, [campo]: 'error' }))
    }
  }

  // Marca/desmarca um documento como "não se aplica" nesta diligência. O que fica
  // dispensado deixa de contar como pendência; se depois o documento chegar, é só
  // anexar normalmente (o anexo tem prioridade sobre a dispensa na exibição).
  async function toggleDispensaDoc(campo: keyof Anexos) {
    const atual = d!.documentosDispensados ?? []
    const jaDispensado = atual.includes(campo)
    const proximo = jaDispensado ? atual.filter((k) => k !== campo) : [...atual, campo]
    try {
      await updateDiligencia(id, { documentosDispensados: proximo })
      addToast('success', jaDispensado ? 'Documento voltou a ser exigido.' : 'Documento marcado como "não se aplica".')
      // Sem comprovante de serviço = a diligência já aconteceu: pergunta a data e marca realizada.
      if (!jaDispensado && campo === 'comprovanteServico' && d!.status !== StatusDiligencia.Realizada) {
        setModalRealizada(true)
      }
    } catch {
      addToast('error', 'Não foi possível salvar. Verifique sua conexão.')
    }
  }

  const handleFileChange = useCallback(async (campo: keyof Anexos, file: File | undefined) => {
    if (!file) return
    setUploadState((s) => ({ ...s, [campo]: 'uploading' }))
    try {
      await uploadAnexo(id, campo, file)
      setUploadState((s) => ({ ...s, [campo]: 'idle' }))
      // BO / comprovante de serviço chegou = diligência feita: pergunta a data e marca realizada.
      if (campo === 'comprovanteServico' && d?.status !== StatusDiligencia.Realizada) {
        setModalRealizada(true)
      }
    } catch (err) {
      console.error('[upload anexo]', err)
      setUploadState((s) => ({ ...s, [campo]: 'error' }))
      addToast('error', `Falha no upload: ${(err as Error).message}`)
    }
  }, [id, uploadAnexo, addToast, d?.status])

  // Várias fotos/PDFs de uma vez no Comprovante de serviço → janela para
  // conferir a ordem e juntar tudo num PDF só antes de anexar.
  function handleVariosArquivos(files: File[]) {
    const invalido = files.find((f) => !ehPdf(f) && !ehImagem(f))
    if (invalido) {
      addToast('error', `"${invalido.name}" não é foto nem PDF. Para juntar, escolha só fotos e PDFs.`)
      return
    }
    setPaginasJuntar(files.map((file) => ({ file, preview: ehImagem(file) ? URL.createObjectURL(file) : null })))
  }

  function fecharJuntar() {
    paginasJuntar?.forEach((p) => p.preview && URL.revokeObjectURL(p.preview))
    setPaginasJuntar(null)
  }

  function moverPagina(i: number, delta: number) {
    setPaginasJuntar((ps) => {
      if (!ps) return ps
      const j = i + delta
      if (j < 0 || j >= ps.length) return ps
      const novo = [...ps]
      ;[novo[i], novo[j]] = [novo[j], novo[i]]
      return novo
    })
  }

  function removerPagina(i: number) {
    setPaginasJuntar((ps) => {
      if (!ps) return ps
      const p = ps[i]
      if (p.preview) URL.revokeObjectURL(p.preview)
      return ps.filter((_, k) => k !== i)
    })
  }

  async function handleJuntarEAnexar() {
    if (!paginasJuntar?.length) return
    setJuntando(true)
    try {
      const pdf = await juntarEmPdf(paginasJuntar.map((p) => p.file), 'comprovante-servico.pdf')
      fecharJuntar()
      await handleFileChange('comprovanteServico', pdf)
    } catch (err) {
      console.error('[juntar comprovante]', err)
      addToast('error', `Não foi possível juntar os arquivos: ${(err as Error).message}`)
    } finally {
      setJuntando(false)
    }
  }

  function handleFinalizar() {
    if (!notaAdv) return
    const avaliacao: AvaliacaoAdvogado = {
      nota: notaAdv,
      observacao: obsAdv || undefined,
      contratariaNovamente: contratarNovamente,
    }
    finalizarCiclo(id, avaliacao)
    setModalFinalizar(false)
  }

  async function handleExcluir() {
    setExcluindo(true)
    try {
      await deleteDiligencia(id)
      router.push('/diligencias')   // some da tela e volta pra lista
    } catch {
      setExcluindo(false)           // erro já mostra toast; deixa o modal aberto p/ tentar de novo
    }
  }

  // Itens de upload da seção de documentos
  const itensUpload = [
    { campo: 'contratoAssinado' as const, label: 'Contrato assinado', descricao: 'Contrato assinado pelo advogado' },
    { campo: 'comprovanteServico' as const, label: 'Comprovante de serviço', descricao: 'Arquivo da advogada comprovando a realização' },
    { campo: 'comprovantePagamento' as const, label: 'Comprovante de pagamento', descricao: 'Recibo/comprovante do pagamento efetuado' },
    { campo: 'reciboAssinado' as const, label: 'Recibo assinado', descricao: 'Recibo assinado pelo advogado' },
  ]

  // Verifica quantos documentos estão anexados com URL real
  const totalDocs = itensUpload.filter((i) => !!d.anexos[i.campo]).length

  async function handleEnviarContratoZapSign() {
    if (!adv) { addToast('error', 'Advogado não encontrado para esta diligência.'); return }
    setEnviandoContratoZap(true)
    try {
      // Regenera o PDF como base64 (sem disparar download — já foi baixado antes)
      const { filename, base64 } = gerarContratoBase64Only(comValorDoDobro(d!, diligencias), adv)
      const res = await fetch('/api/zapsign/enviar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pdfBase64: base64,
          filename,
          tipo: 'contrato',
          diligenciaId: id,
          nomeAdvogado: adv.nomeCompleto,
          whatsappAdvogado: adv.whatsapp,
        }),
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({ error: 'Erro desconhecido' }))
        addToast('error', `ZapSign: ${errData.error ?? 'Falha ao enviar contrato.'}`)
        console.error('[zapsign contrato]', errData)
        return
      }
      const zapResult: EnviarZapSignResult = await res.json()
      // Persiste no banco — d.linkAssinaturaAdvogadoContrato é derivado do contexto após o update
      await updateDiligencia(id, {
        zapsignDocumentIdContrato: zapResult.documentToken,
        linkAssinaturaAdriana: zapResult.linkAdriana,
        linkAssinaturaAdvogadoContrato: zapResult.linkAdvogado,
        statusAssinaturaContrato: 'pendente',
      })
      atualizarAnexo(id, 'contratoGerado', filename)
      addToast('success', 'Contrato gerado e enviado para assinatura. Agora mande os links pelo WhatsApp.')
    } catch (err) {
      addToast('error', 'Erro ao enviar contrato para assinatura.')
      console.error('[zapsign contrato]', err)
    } finally {
      setEnviandoContratoZap(false)
    }
  }

  async function handleEnviarReciboZapSign(dataRecibo?: string) {
    if (!adv) { addToast('error', 'Advogado não encontrado para esta diligência.'); return }
    setEnviandoReciboZap(true)
    try {
      // Regenera o PDF como base64 (sem disparar download)
      const { filename, base64 } = gerarReciboBase64Only(comValorDoDobro(d!, diligencias), adv, dataRecibo)
      const res = await fetch('/api/zapsign/enviar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pdfBase64: base64,
          filename,
          tipo: 'recibo',
          diligenciaId: id,
          nomeAdvogado: adv.nomeCompleto,
          whatsappAdvogado: adv.whatsapp,
        }),
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({ error: 'Erro desconhecido' }))
        addToast('error', `ZapSign: ${errData.error ?? 'Falha ao enviar recibo.'}`)
        console.error('[zapsign recibo]', errData)
        return
      }
      const zapResult: EnviarZapSignResult = await res.json()
      // Persiste no banco — d.linkAssinaturaAdvogadoRecibo é derivado do contexto após o update
      await updateDiligencia(id, {
        zapsignDocumentIdRecibo: zapResult.documentToken,
        linkAssinaturaAdvogadoRecibo: zapResult.linkAdvogado,
        statusAssinaturaRecibo: 'pendente',
      })
      atualizarAnexo(id, 'reciboGerado', filename)
      addToast('success', 'Recibo gerado e enviado para assinatura. Agora mande o link pelo WhatsApp.')
    } catch (err) {
      addToast('error', 'Erro ao enviar recibo para assinatura.')
      console.error('[zapsign recibo]', err)
    } finally {
      setEnviandoReciboZap(false)
    }
  }

  async function handleGerarContrato() {
    if (!adv) { addToast('error', 'Advogado não encontrado para esta diligência.'); return }
    setGerandoContrato(true)
    try {
      const filename = gerarContratoPDF(comValorDoDobro(d!, diligencias), adv)
      atualizarAnexo(id, 'contratoGerado', filename)
      addToast('success', 'Contrato gerado com sucesso.')
    } catch (err) {
      addToast('error', 'Erro ao gerar contrato.')
      console.error('[gerar contrato]', err)
    } finally {
      setGerandoContrato(false)
    }
  }

  async function handleGerarRecibo(dataRecibo?: string) {
    if (!adv) { addToast('error', 'Advogado não encontrado para esta diligência.'); return }
    setGerandoRecibo(true)
    try {
      const filename = gerarReciboPDF(comValorDoDobro(d!, diligencias), adv, dataRecibo)
      atualizarAnexo(id, 'reciboGerado', filename)
      // Recibo novo = documento NÃO assinado. Se havia uma assinatura anterior
      // (ex.: recibo antigo já assinado, e agora um novo por causa de outro
      // pagamento), reseta status/link/token do ZapSign para liberar o reenvio.
      if (d!.statusAssinaturaRecibo || d!.linkAssinaturaAdvogadoRecibo || d!.zapsignDocumentIdRecibo) {
        await updateDiligencia(id, {
          statusAssinaturaRecibo: undefined,
          linkAssinaturaAdvogadoRecibo: undefined,
          zapsignDocumentIdRecibo: undefined,
        })
      }
      addToast('success', 'Recibo gerado com sucesso.')
    } catch (err) {
      addToast('error', 'Erro ao gerar recibo.')
      console.error('[gerar recibo]', err)
    } finally {
      setGerandoRecibo(false)
    }
  }

  // Ordem fixa do PDF final: contrato, recibo, comprovante de pagamento, comprovante de serviço.
  function itensPDFFinal(dLocal: Diligencia) {
    const ordemPDF = [
      { campo: 'contratoAssinado' as const, nome: 'Contrato assinado' },
      { campo: 'reciboAssinado' as const, nome: 'Recibo assinado' },
      { campo: 'comprovantePagamento' as const, nome: 'Comprovante de pagamento' },
      { campo: 'comprovanteServico' as const, nome: 'Comprovante de serviço' },
    ]
    return ordemPDF
      .filter((i) => {
        const url = dLocal.anexos[i.campo]
        return url && url.startsWith('http')
      })
      .map((i) => ({
        url: dLocal.anexos[i.campo]!,
        nome: i.nome,
      }))
  }

  // Salva o PDF final direto na pasta do mês no Google Drive do escritório
  // (Cliente / "MM - Mês AAAA"), pelo mês da diligência — o mesmo do nome do arquivo.
  async function handleSalvarNoDrive() {
    const dLocal = d!
    const itens = itensPDFFinal(dLocal)
    if (itens.length === 0) return

    const dataBruta = (dLocal.dataAtendimento || dLocal.dataEvento || dLocal.createdAt || '').split('T')[0]
    const [ano, mes] = dataBruta.split('-')
    if (!ano || !mes) {
      setPdfErro('Diligência sem data — não dá para saber em qual mês do Drive salvar.')
      return
    }

    setDriveLoading(true)
    setPdfErro(null)
    setDriveSalvo(null)
    try {
      const r = await salvarDiligenciaNoDrive(dLocal, adv?.nomeCompleto, diligencias)
      setDriveSalvo({ url: r.url, pasta: r.pasta })
      addToast('success', `${r.substituiu ? 'PDF atualizado' : 'PDF salvo'} no Drive: ${r.pasta}`)
      if (r.avisoErros) setPdfErro(r.avisoErros)
      const agora = new Date().toISOString()
      updateDiligencia(id, { pdfFinalGeradoEm: agora, pdfDriveUrl: r.url, pdfDriveEm: agora }).catch(() => {})
    } catch (err) {
      setPdfErro((err as Error).message)
    } finally {
      setDriveLoading(false)
    }
  }

  async function handleBaixarPDF() {
    const dLocal = d!   // seguro: função só é acessível após o guard `if (!d) return`
    const itens = itensPDFFinal(dLocal)
    if (itens.length === 0) return

    setPdfLoading(true)
    setPdfErro(null)
    try {
      await gerarPDFFinal(nomeArquivoPDFFinal(dLocal, adv?.nomeCompleto, diligencias), itens)
      // Marca que o PDF final foi gerado (aviso — não bloqueia gerar de novo).
      updateDiligencia(id, { pdfFinalGeradoEm: new Date().toISOString() }).catch(() => {})
    } catch (err) {
      setPdfErro((err as Error).message)
    } finally {
      setPdfLoading(false)
    }
  }

  // ── Passo a passo (substitui a antiga barra de botões) ─────────────────────
  // Etapas que não se aplicam a esta diligência nem aparecem.
  const linhaDobro = !!dobroDe(d)
  const semContratoRecibo = isRemoto || linhaDobro || d.dispensarDocumentos || fadelSemCusto(d)
  const semPagamento = isRemoto || fadelSemCusto(d)
  const realizada = d.status === StatusDiligencia.Realizada
  const pago = d.statusPagamento === StatusPagamento.Pago
  const servicoOk = semDocumentos || !!d.anexos.comprovanteServico || dispensadosSet.has('comprovanteServico')
  const pgtoOk = semDocumentos || !!d.anexos.comprovantePagamento || dispensadosSet.has('comprovantePagamento')
  const contratoEnviado = !!linkContratoZap || contratoAssinado
  const subindoServico = uploadState.comprovanteServico === 'uploading'
  const subindoPgto = uploadState.comprovantePagamento === 'uploading'

  function clicarEncerrar() {
    if (pendenciasDocumentais.length > 0) setModalPendencia(true)
    else if (isFuncionariaInterna) setModalFinalizarAnne(true)
    else setModalFinalizar(true)
  }
  function abrirRecibo(modo: 'enviar' | 'baixar') {
    setReciboModo(modo)
    setDataRecibo(d!.dataAtendimento || new Date().toISOString().split('T')[0])
    setModalRecibo(true)
  }

  const btnWA = (href: string, texto: string, onClick?: () => void, lembrete?: boolean) => (
    <a href={href} target="_blank" rel="noopener noreferrer" onClick={onClick}>
      <Button variant="secondary" size="sm">
        <MessageCircle className={`w-3.5 h-3.5 ${lembrete ? 'text-amber-600' : 'text-green-600'}`} /> {texto}
      </Button>
    </a>
  )
  const semAdvogado = (
    <div className="space-y-2">
      <Dica>Nenhum advogado escolhido nesta diligência.</Dica>
      <Link href={`/diligencias/${id}/editar`}>
        <Button variant="primary" size="sm"><Edit className="w-3.5 h-3.5" /> Escolher advogado</Button>
      </Link>
    </div>
  )

  const etapasPasso: EtapaPasso[] = []

  if (!isRemoto) {
    etapasPasso.push({
      id: 'msg',
      titulo: 'Mensagem inicial ao advogado',
      feito: msgInicialEnviada || contratoEnviado || realizada || d.cicloFinalizado,
      resumo: msgInicialEnviada ? 'Enviada' : undefined,
      conteudo: !adv ? semAdvogado : (
        <>
          <Dica>Apresenta você (financeiro) e avisa que o contrato vai chegar.</Dica>
          <div className="flex gap-2 flex-wrap">{btnWA(whatsappAdv, 'Enviar', marcarMsgInicial)}</div>
        </>
      ),
    })
  }

  if (!semContratoRecibo) {
    const reusar = !contratoAssinado && contratosReusaveis.length > 0 ? contratosReusaveis[0] : null
    etapasPasso.push({
      id: 'contrato',
      titulo: 'Contrato',
      feito: contratoEnviado,
      resumo: contratoAssinado ? 'Assinado' : linkContratoZap ? 'Enviado para assinatura' : undefined,
      conteudo: !adv ? semAdvogado : (
        <>
          {reusar && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 space-y-2">
              <p className="text-xs text-amber-800">
                💡 Este advogado já tem contrato assinado{reusar.ccc ? ` no CCC ${reusar.ccc}` : ''} ({formatDate(reusar.dataAtendimento ?? reusar.createdAt)}).
              </p>
              <Button variant="secondary" size="sm" onClick={() => setModalReusarContrato(true)}>
                <Copy className="w-3.5 h-3.5" /> Reusar esse contrato
              </Button>
            </div>
          )}
          {contratoAssinado
            ? <Dica>Contrato assinado ✅</Dica>
            : (
              <div className="flex gap-2 flex-wrap">
                <Button variant={linkContratoZap ? 'secondary' : 'primary'} size="sm" loading={enviandoContratoZap} onClick={handleEnviarContratoZapSign}>
                  <Send className="w-3.5 h-3.5" /> {linkContratoZap ? 'Gerar e enviar de novo' : 'Gerar e enviar p/ assinatura'}
                </Button>
              </div>
            )}
        </>
      ),
    })

    etapasPasso.push({
      id: 'links-contrato',
      titulo: 'Links do contrato',
      feito: contratoAssinado,
      resumo: contratoAssinado ? 'Assinado' : linkContratoZap ? 'Aguardando assinatura' : undefined,
      conteudo: !linkContratoZap
        ? <Dica>Primeiro gere e envie o contrato (etapa anterior).</Dica>
        : (
          <>
            {whatsappZapContrato && lembreteZapContrato && (
              <LinhaContato quem="Advogado">
                {btnWA(whatsappZapContrato, 'Enviar link')}
                {btnWA(lembreteZapContrato, 'Lembrar', undefined, true)}
              </LinhaContato>
            )}
            {whatsappZapAdriana && (
              <LinhaContato quem="Adriana">{btnWA(whatsappZapAdriana, 'Enviar link')}</LinhaContato>
            )}
            <Dica>Quando o contrato for assinado, esta etapa fica verde sozinha.</Dica>
          </>
        ),
    })
  }

  etapasPasso.push({
    id: 'servico',
    titulo: semDocumentos ? 'Diligência realizada' : 'BO / comprovante de serviço',
    feito: realizada && servicoOk,
    resumo: realizada
      ? `Realizada${d.dataAtendimento ? ` em ${formatDate(d.dataAtendimento)}` : ''}${!semDocumentos && !d.anexos.comprovanteServico && dispensadosSet.has('comprovanteServico') ? ' · sem comprovante' : ''}`
      : undefined,
    conteudo: semDocumentos
      ? (realizada
          ? <Dica>Diligência marcada como realizada ✅</Dica>
          : (
            <div className="flex gap-2 flex-wrap">
              <Button variant="primary" size="sm" onClick={() => setModalRealizada(true)}>
                <CheckCircle2 className="w-3.5 h-3.5" /> Marcar realizada
              </Button>
            </div>
          ))
      : (servicoOk
          ? (realizada
              ? <Dica>Comprovante ok ✅</Dica>
              : (
                <div className="flex gap-2 flex-wrap">
                  <Button variant="primary" size="sm" onClick={() => setModalRealizada(true)}>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Marcar realizada
                  </Button>
                </div>
              ))
          : (
            <>
              <Dica>Ao anexar (ou marcar que não tem), a diligência fica como realizada.</Dica>
              <div className="flex gap-2 flex-wrap">
                <Button variant="primary" size="sm" loading={subindoServico} onClick={() => handleUpload('comprovanteServico')}>
                  <Paperclip className="w-3.5 h-3.5" /> Anexar
                </Button>
                <Button variant="secondary" size="sm" disabled={subindoServico} onClick={() => toggleDispensaDoc('comprovanteServico')}>
                  <MinusCircle className="w-3.5 h-3.5" /> Não tem comprovante
                </Button>
              </div>
            </>
          )),
  })

  if (!semPagamento) {
    etapasPasso.push({
      id: 'pagamento',
      titulo: 'Pagamento',
      feito: pago && pgtoOk,
      resumo: pago ? `Pago · ${formatCurrency(comValorDoDobro(d, diligencias).valorDiligencia)}` : formatCurrency(comValorDoDobro(d, diligencias).valorDiligencia),
      conteudo: !pago
        ? (
          <div className="flex gap-2 flex-wrap">
            <Button variant="primary" size="sm" onClick={() => setModalPago(true)}>
              <DollarSign className="w-3.5 h-3.5" /> Registrar pagamento
            </Button>
          </div>
        )
        : pgtoOk
        ? <Dica>Pagamento registrado ✅</Dica>
        : (
          <>
            <Dica>Anexe o comprovante do pagamento.</Dica>
            <div className="flex gap-2 flex-wrap">
              <Button variant="primary" size="sm" loading={subindoPgto} onClick={() => handleUpload('comprovantePagamento')}>
                <Paperclip className="w-3.5 h-3.5" /> Anexar comprovante
              </Button>
              <Button variant="secondary" size="sm" disabled={subindoPgto} onClick={() => toggleDispensaDoc('comprovantePagamento')}>
                <MinusCircle className="w-3.5 h-3.5" /> Não tem comprovante
              </Button>
            </div>
          </>
        ),
    })
  }

  if (!semContratoRecibo) {
    etapasPasso.push({
      id: 'recibo',
      titulo: 'Recibo',
      feito: reciboAssinado,
      resumo: reciboAssinado ? 'Assinado' : linkReciboZap ? 'Aguardando assinatura' : undefined,
      conteudo: !adv ? semAdvogado : reciboAssinado
        ? <Dica>Recibo assinado ✅</Dica>
        : !linkReciboZap
        ? (
          <div className="flex gap-2 flex-wrap">
            <Button variant="primary" size="sm" loading={enviandoReciboZap} onClick={() => abrirRecibo('enviar')}>
              <Send className="w-3.5 h-3.5" /> Gerar e enviar p/ assinatura
            </Button>
          </div>
        )
        : (
          <>
            {whatsappZapRecibo && lembreteZapRecibo && (
              <LinhaContato quem="Advogado">
                {btnWA(whatsappZapRecibo, 'Enviar link')}
                {btnWA(lembreteZapRecibo, 'Lembrar', undefined, true)}
              </LinhaContato>
            )}
            <button type="button" onClick={() => abrirRecibo('enviar')} className="text-xs text-blue-600 hover:underline">
              Gerar e enviar um recibo novo
            </button>
          </>
        ),
    })
  }

  etapasPasso.push({
    id: 'encerrar',
    titulo: 'Encerrar',
    feito: d.cicloFinalizado,
    resumo: d.cicloFinalizado ? 'Ciclo finalizado' : undefined,
    conteudo: d.cicloFinalizado
      ? <Dica>Diligência encerrada ✅</Dica>
      : podeFinalizar
      ? (
        <>
          <Dica>{pendenciasDocumentais.length === 0 ? 'Tudo pronto ✅' : `Ainda falta: ${pendenciasDocumentais.join(', ')}. Dá para encerrar mesmo assim.`}</Dica>
          <div className="flex gap-2 flex-wrap">
            <Button variant="success" size="sm" onClick={clicarEncerrar}>
              <CheckCircle2 className="w-3.5 h-3.5" /> Encerrar
            </Button>
          </div>
        </>
      )
      : !realizada
      ? <Dica>Falta marcar a diligência como realizada.</Dica>
      : (
        <>
          <Dica>Para encerrar, registre o pagamento{semPagamento ? ' (sem custo — só confirmar)' : ''}.</Dica>
          <div className="flex gap-2 flex-wrap">
            <Button variant="primary" size="sm" onClick={() => setModalPago(true)}>
              <DollarSign className="w-3.5 h-3.5" /> Registrar pagamento
            </Button>
          </div>
        </>
      ),
  })

  // Menu "Mais ações" (⋯): o que se usa de vez em quando
  const itemMenu = 'w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left'
  const menuMaisAcoes = (
    <div className="relative">
      <Button variant="ghost" size="sm" onClick={() => setMenuMais((v) => !v)} aria-label="Mais ações">
        <MoreHorizontal className="w-4 h-4" /> Mais ações
      </Button>
      {menuMais && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setMenuMais(false)} />
          <div className="absolute right-0 mt-1 z-40 w-60 bg-white border border-slate-200 rounded-xl shadow-lg py-1" onClick={() => setMenuMais(false)}>
            {!isRemoto && adv && (
              <button type="button" className={itemMenu} onClick={handleGerarContrato}>
                <Download className="w-4 h-4 text-slate-400" /> Baixar contrato (PDF)
              </button>
            )}
            {!isRemoto && adv && (
              <button type="button" className={itemMenu} onClick={() => abrirRecibo('baixar')}>
                <Download className="w-4 h-4 text-slate-400" /> Baixar recibo (PDF)
              </button>
            )}
            {!isRemoto && adv && !contratoAssinado && contratosReusaveis.length > 0 && (
              <button type="button" className={itemMenu} onClick={() => setModalReusarContrato(true)}>
                <Copy className="w-4 h-4 text-slate-400" /> Reusar contrato assinado
              </button>
            )}
            {!isRemoto && (
              <Link href={`/pesquisa/${id}`} className={itemMenu}>
                <Phone className="w-4 h-4 text-slate-400" /> Pesquisa
              </Link>
            )}
            <a href={whatsappVitima} target="_blank" rel="noopener noreferrer" className={itemMenu}>
              <MessageCircle className="w-4 h-4 text-green-600" /> WhatsApp da vítima
            </a>
            {adv && (
              <a href={whatsappAdv} target="_blank" rel="noopener noreferrer" className={itemMenu} onClick={marcarMsgInicial}>
                <MessageCircle className="w-4 h-4 text-green-600" /> Msg inicial ao advogado
              </a>
            )}
          </div>
        </>
      )}
    </div>
  )

  return (
    <div className="space-y-4 max-w-4xl">
      {/* Navegação */}
      <div className="flex items-center gap-2">
        <BotaoVoltar fallback="/diligencias" />
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold text-slate-800 truncate">{tituloDiligencia(d)}</h1>
          <div className="flex items-center gap-2 mt-0.5">
            {d.ccc && <p className="text-xs text-blue-600 font-mono">{d.ccc}</p>}
            <EmpresaBadge empresaCliente={d.empresaCliente} />
          </div>
          {adv && (
            <p className="text-base text-slate-700 mt-1 truncate">
              <span className="text-slate-400 text-sm">Advogado:</span>{' '}
              <span className="font-semibold">{adv.nomeCompleto}</span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {d.cicloFinalizado && !temPendenciaDocumental && <Badge variant="success">Ciclo finalizado</Badge>}
          {temPendenciaDocumental && <Badge variant="warning">Pendência documental</Badge>}
          <Link href={`/diligencias/${id}/editar`}>
            <Button variant="secondary" size="sm"><Edit className="w-3.5 h-3.5" /> Editar</Button>
          </Link>
        </div>
      </div>

      {/* ── Diligência em dobro: aviso na linha dobrada e na principal ── */}
      {(() => {
        const principalId = dobroDe(d)
        const linhasDobro = diligencias.filter((x) => dobroDe(x) === d.id)
        if (principalId) {
          return (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
              Esta é a <strong>linha em dobro</strong>. Os documentos (contrato, recibo e comprovante) ficam na{' '}
              <Link href={`/diligencias/${principalId}`} className="underline font-medium">diligência principal</Link>.
            </div>
          )
        }
        if (linhasDobro.length > 0) {
          const total = comValorDoDobro(d, diligencias).valorDiligencia
          return (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
              Diligência <strong>dobrada</strong>: contrato e recibo saem com o total de{' '}
              <strong>{formatCurrency(total)}</strong> (esta linha + {linhasDobro.length === 1 ? 'a linha' : 'as linhas'} em dobro).
            </div>
          )
        }
        return null
      })()}

      {/* ── Alerta de documentos faltando ── */}
      {temPendenciaDocumental && (
        <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-sm font-semibold text-amber-800 mb-1">Documentos pendentes nesta diligência:</p>
            <div className="flex flex-wrap gap-2">
              {pendenciasDocumentais.map((doc) => (
                <span key={doc} className="inline-flex items-center gap-1 text-xs font-medium bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full border border-amber-200">
                  ⚠ {doc}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      <PassoAPasso etapas={etapasPasso} encerrado={d.cicloFinalizado} acoesTopo={menuMaisAcoes} />

      {/* Tipo + Progresso */}
      <div className="space-y-3 px-1">
        {/* Badges secundários: tipo e status operacionais */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Tipo:</span>
          <Badge variant={d.modoDiligencia === 'Presencial' ? 'default' : 'info'}>
            {d.modoDiligencia}
          </Badge>
          <span className="text-slate-200 select-none">|</span>
          {!isRemoto && <StatusPagamentoBadge status={d.statusPagamento} />}
          <StatusPesquisaBadge status={d.pesquisa.status} />
        </div>

        {/* Indicador de progresso */}
        <DiligenciaProgressBar d={d} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Vítima */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2"><User className="w-4 h-4 text-slate-400" /><CardTitle>Dados da Vítima</CardTitle></div>
          </CardHeader>
          <CardBody className="space-y-3">
            <DR label="Nome" value={d.vitima} />
            <DR label="Cargo" value={d.cargo} />
            <DR label="Empresa" value={d.empresa} />
            <DR label="Telefone" value={
              <span className="flex flex-col gap-0.5">
                {telefonesVitima.map((phone) => (
                  <a key={phone} href={`tel:${phone}`} className="flex items-center gap-1.5 text-blue-600 hover:underline">
                    <Phone className="w-3.5 h-3.5" />{formatPhone(phone)}
                  </a>
                ))}
              </span>
            } />
            <DR label="Cidade/UF" value={<span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-slate-400" />{d.cidade}/{d.uf}</span>} />
            {d.dpRegistrou && <DR label="DP" value={d.dpRegistrou} />}
          </CardBody>
        </Card>

        {/* Evento — exibido primeiro (order-first) */}
        <Card className="order-first">
          <CardHeader>
            <div className="flex items-center gap-2"><Building className="w-4 h-4 text-slate-400" /><CardTitle>Dados do Evento</CardTitle></div>
          </CardHeader>
          <CardBody className="space-y-3">
            <DR label="CCC" value={<span className="font-mono text-blue-700">{d.ccc}</span>} />
            {eventoVinculado?.dataEvento && (
              <DR
                label="Data do evento"
                value={`${formatDate(eventoVinculado.dataEvento)}${eventoVinculado.horaEvento ? ` às ${eventoVinculado.horaEvento.slice(0, 5)}` : ''}`}
              />
            )}
            {(d.dataInformativo || eventoVinculado?.dataRecebimento) && (
              <DR
                label="Data do informativo"
                value={(() => {
                  const data = d.dataInformativo ?? eventoVinculado?.dataRecebimento
                  const hora = d.horaInformativo ?? eventoVinculado?.horaRecebimento
                  return `${formatDate(data!)}${hora ? ` às ${hora.slice(0, 5)}` : ''}`
                })()}
              />
            )}
            {d.dataAtendimento && <DR label="Data do atendimento" value={formatDate(d.dataAtendimento)} />}
            <DR label="Tipo de evento" value={d.tipoEvento} />
            <DR label="Tipo de diligência" value={d.tipoDiligencia} />
            <DR label="Modo" value={d.modoDiligencia} />
            <DR label="Valor" value={<span className="font-semibold">{formatCurrency(d.valorDiligencia)}</span>} />
            {d.observacoes && <DR label="Observações da diligência" value={d.observacoes} />}
          </CardBody>
        </Card>

        {/* Advogado */}
        {adv && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2"><User className="w-4 h-4 text-slate-400" /><CardTitle>Advogado</CardTitle></div>
                <Link href={`/advogados/${adv.id}`}><Button variant="ghost" size="sm"><ExternalLink className="w-3.5 h-3.5" /></Button></Link>
              </div>
            </CardHeader>
            <CardBody className="space-y-3">
              <DR label="Nome" value={adv.nomeCompleto} />
              {adv.cpf && <DR label="CPF" value={formatCPF(adv.cpf)} />}
              <DR label="OAB" value={adv.oab} />
              <DR label="WhatsApp" value={
                <a href={whatsappAdvLimpo} target="_blank" rel="noopener noreferrer" title="Abrir WhatsApp sem mensagem" className="flex items-center gap-1.5 text-green-600 hover:underline">
                  <MessageCircle className="w-3.5 h-3.5" />{formatPhone(adv.whatsapp || adv.telefone)}
                </a>
              } />
              <DR label="Pix" value={adv.chavePix ? (
                <span className="flex items-center gap-1.5">
                  {adv.chavePix}
                  <button
                    type="button"
                    onClick={() => { navigator.clipboard.writeText(adv.chavePix!); addToast('success', 'Pix copiado!') }}
                    className="text-slate-400 hover:text-blue-600 transition-colors"
                    title="Copiar chave Pix"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </span>
              ) : undefined} />
              {d.obsAdvogado && <DR label="Obs. sobre o advogado" value={d.obsAdvogado} />}
              {d.avaliacao && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-medium text-slate-400 mb-1">Avaliação</p>
                  <div className="flex items-center gap-1 mb-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={`w-4 h-4 ${n <= d.avaliacao!.nota ? 'fill-amber-400 text-amber-400' : 'text-slate-200'}`} />
                    ))}
                    <span className="text-xs text-slate-500 ml-1">{NOTA_LABELS[d.avaliacao.nota]}</span>
                  </div>
                  {d.avaliacao.observacao && <p className="text-xs text-slate-600 italic">"{d.avaliacao.observacao}"</p>}
                  {d.avaliacao.contratariaNovamente !== undefined && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Contrataria novamente: <strong>{d.avaliacao.contratariaNovamente ? 'Sim' : 'Não'}</strong>
                    </p>
                  )}
                </div>
              )}
            </CardBody>
          </Card>
        )}

        {/* Pesquisa */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2"><MessageCircle className="w-4 h-4 text-slate-400" /><CardTitle>Pesquisa</CardTitle></div>
              <Link href={`/pesquisa/${id}`}><Button variant="ghost" size="sm">Gerenciar</Button></Link>
            </div>
          </CardHeader>
          <CardBody className="space-y-3">
            <StatusPesquisaBadge status={d.pesquisa.status} />
            {d.pesquisa.dataEnvioWhatsApp && <DR label="WA enviado" value={formatDataHora(d.pesquisa.dataEnvioWhatsApp, d.pesquisa.horaEnvioWhatsApp)} />}
            {d.pesquisa.dataCombinada && <DR label="Retorno" value={formatDate(d.pesquisa.dataCombinada)} />}
            {d.pesquisa.respostaVitima && <DR label="Resposta" value={d.pesquisa.respostaVitima} />}
          </CardBody>
        </Card>
      </div>

      {/* ── DOCUMENTOS E COMPROVANTES ── */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-slate-400" />
              <CardTitle>Documentos e Comprovantes</CardTitle>
              <span className="text-xs text-slate-400">({totalDocs}/{itensUpload.length} anexados)</span>
              {!semDocumentos && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium">
                  <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded ${contratoAssinado ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                    {contratoAssinado ? <CheckCircle2 className="w-3 h-3" /> : <span className="w-2.5 h-2.5 rounded-full border border-slate-300 inline-block" />} Contrato
                  </span>
                  <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded ${reciboAssinado ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                    {reciboAssinado ? <CheckCircle2 className="w-3 h-3" /> : <span className="w-2.5 h-2.5 rounded-full border border-slate-300 inline-block" />} Recibo
                  </span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => updateDiligencia(id, { dispensarDocumentos: !d.dispensarDocumentos })}
                className={`text-xs font-medium px-2.5 py-1 rounded-lg transition-colors border ${
                  d.dispensarDocumentos
                    ? 'bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                }`}
                title="Marcar que esta diligência não tem documentos a anexar"
              >
                {d.dispensarDocumentos ? 'Sem documentos (ativo)' : 'Sem documentos'}
              </button>
              {totalDocs > 0 && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowDownloads((v) => !v)}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {showDownloads ? 'Ocultar links' : 'Links individuais'}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleBaixarPDF}
                    disabled={pdfLoading}
                  >
                    {pdfLoading
                      ? <><span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" /> Gerando PDF...</>
                      : <><Download className="w-3.5 h-3.5" /> Baixar PDF final</>
                    }
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleSalvarNoDrive}
                    disabled={driveLoading || pdfLoading}
                    title="Gera o PDF final e salva direto na pasta do mês no Google Drive"
                  >
                    {driveLoading
                      ? <><span className="w-3.5 h-3.5 border-2 border-slate-400 border-t-transparent rounded-full animate-spin inline-block" /> Salvando no Drive...</>
                      : <><CloudUpload className="w-3.5 h-3.5" /> Salvar no Drive</>
                    }
                  </Button>
                </div>
              )}
            </div>
          </div>
        </CardHeader>
        <CardBody>
          {/* Erro do PDF */}
          {pdfErro && (
            <div className="mb-3 flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
              {pdfErro}
              <button className="ml-auto text-red-500 hover:text-red-700" onClick={() => setPdfErro(null)}>✕</button>
            </div>
          )}

          {/* Já está no Drive (de um envio anterior) */}
          {!driveSalvo && d.pdfDriveUrl && (
            <div className="mb-3 flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              <CloudUpload className="w-3.5 h-3.5 flex-shrink-0" />
              <span>✓ No Drive{d.pdfDriveEm ? ` desde ${formatDate(d.pdfDriveEm.slice(0, 10))}` : ''}. Se mudar algum documento, salve de novo.</span>
              <a href={d.pdfDriveUrl} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline">
                Abrir <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {/* Confirmação do envio ao Google Drive */}
          {driveSalvo && (
            <div className="mb-3 flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              <CloudUpload className="w-3.5 h-3.5 flex-shrink-0" />
              <span>Salvo no Drive em <strong className="font-semibold">{driveSalvo.pasta}</strong>.</span>
              <a href={driveSalvo.url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline">
                Abrir <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {/* Avisos (item B): pronto para gerar / PDF já gerado */}
          {!semDocumentos && (prontoParaPDF || pdfGeradoQuando) && (
            <div className="mb-4 space-y-2">
              {prontoParaPDF && (
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                  Tudo pronto — todos os documentos estão anexados. Você já pode gerar o PDF final.
                </div>
              )}
              {pdfGeradoQuando && (
                <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <Download className="w-3.5 h-3.5 flex-shrink-0 text-slate-400" />
                  <span>PDF final já gerado em <strong className="font-semibold text-slate-700">{pdfGeradoQuando}</strong>. Pode gerar de novo se alterou algo.</span>
                </div>
              )}
            </div>
          )}

          {/* Painel de links individuais */}
          {showDownloads && totalDocs > 0 && (
            <div className="mb-4 p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Links de download</p>
              {itensUpload.map((item) => {
                const url = d.anexos[item.campo]
                if (!url) return null
                const isUrl = url.startsWith('http')
                return (
                  <div key={item.campo} className="flex items-center gap-2">
                    <FileText className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    {isUrl ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        download
                        className="text-sm text-blue-600 hover:underline truncate flex-1"
                      >
                        {item.label}
                      </a>
                    ) : (
                      <span className="text-sm text-slate-500 truncate flex-1">{item.label} — {url}</span>
                    )}
                    {isUrl && (
                      <a href={url} target="_blank" rel="noopener noreferrer" download>
                        <Download className="w-3.5 h-3.5 text-slate-400 hover:text-blue-600" />
                      </a>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {itensUpload.map((item) => {
              const valor = d.anexos[item.campo]
              const estado = uploadState[item.campo] ?? 'idle'
              const uploading = estado === 'uploading'
              const erro = estado === 'error'
              // "Não se aplica" só faz sentido quando ainda não há arquivo e a
              // diligência exige documentos (não é remota/Fadel/sem documentos).
              const dispensado = !valor && dispensadosSet.has(item.campo)
              const podeDispensar = !valor && !semDocumentos
              return (
                <div
                  key={item.campo}
                  className={`border rounded-xl p-3.5 flex items-start gap-3 ${
                    uploading ? 'border-blue-200 bg-blue-50'
                    : erro ? 'border-red-200 bg-red-50'
                    : valor ? 'border-emerald-200 bg-emerald-50'
                    : dispensado ? 'border-slate-200 bg-slate-100'
                    : 'border-dashed border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className={`mt-0.5 rounded-lg p-1.5 ${
                    uploading ? 'bg-blue-100'
                    : erro ? 'bg-red-100'
                    : valor ? 'bg-emerald-100'
                    : 'bg-slate-100'
                  }`}>
                    {uploading
                      ? <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                      : valor
                      ? <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      : dispensado
                      ? <MinusCircle className="w-4 h-4 text-slate-400" />
                      : <FileText className="w-4 h-4 text-slate-400" />
                    }
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium ${
                      uploading ? 'text-blue-800'
                      : erro ? 'text-red-700'
                      : valor ? 'text-emerald-800'
                      : dispensado ? 'text-slate-500'
                      : 'text-slate-700'
                    }`}>{item.label}</p>

                    {uploading && <p className="text-xs text-blue-600 mt-0.5">Enviando...</p>}
                    {erro && <p className="text-xs text-red-600 mt-0.5">Erro no upload. Tente novamente.</p>}
                    {!uploading && !erro && valor && (
                      valor.startsWith('http') ? (
                        <a
                          href={valor}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-emerald-600 hover:underline truncate block mt-0.5"
                          title={valor}
                        >
                          Arquivo anexado — ver
                        </a>
                      ) : (
                        <p className="text-xs text-emerald-600 truncate mt-0.5" title={valor}>{valor}</p>
                      )
                    )}
                    {!uploading && !erro && !valor && dispensado && (
                      <p className="text-xs text-slate-500 mt-0.5">Não se aplica — não conta como pendência.</p>
                    )}
                    {!uploading && !erro && !valor && !dispensado && (
                      <p className="text-xs text-slate-400 mt-0.5">{item.descricao}</p>
                    )}

                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                      <button
                        disabled={uploading}
                        onClick={() => handleUpload(item.campo)}
                        className={`text-xs font-medium px-2.5 py-1 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                          uploading ? 'bg-blue-100 text-blue-700'
                          : valor ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                          : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                        }`}
                      >
                        <Upload className="w-3 h-3 inline mr-1" />
                        {uploading ? 'Enviando...' : valor ? 'Substituir' : 'Anexar'}
                      </button>
                      {valor && !uploading && (
                        <button
                          onClick={() => handleRemoverAnexo(item.campo, item.label)}
                          className="text-xs font-medium px-2 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                          title="Remover arquivo"
                        >
                          <Trash2 className="w-3 h-3 inline" />
                        </button>
                      )}
                      {podeDispensar && !uploading && (
                        <button
                          onClick={() => toggleDispensaDoc(item.campo)}
                          className={`text-xs font-medium px-2.5 py-1 rounded-lg transition-colors border ${
                            dispensado
                              ? 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                              : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                          }`}
                          title={dispensado ? 'Voltar a exigir este documento' : 'Marcar que este documento não se aplica nesta diligência'}
                        >
                          {dispensado
                            ? 'Voltar a exigir'
                            : <><MinusCircle className="w-3 h-3 inline mr-1" /> Não se aplica</>
                          }
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Input file oculto */}
                  <input
                    ref={(el) => { inputRefs.current[item.campo] = el }}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                    multiple={item.campo === 'comprovanteServico'}
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? [])
                      if (files.length > 1) handleVariosArquivos(files)
                      else handleFileChange(item.campo, files[0])
                    }}
                  />
                </div>
              )
            })}
          </div>

          {/* Contrato e recibo gerados (somente status — geração via /documentos) */}
          {(d.anexos.contratoGerado || d.anexos.reciboGerado) && (
            <div className="mt-3 pt-3 border-t border-slate-100">
              <p className="text-xs font-medium text-slate-400 mb-2">Gerados automaticamente</p>
              <div className="flex flex-wrap gap-2">
                {d.anexos.contratoGerado && (
                  <span className="inline-flex items-center gap-1.5 text-xs bg-slate-100 text-slate-600 px-2.5 py-1 rounded-lg">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Contrato gerado
                  </span>
                )}
                {d.anexos.reciboGerado && (
                  <span className="inline-flex items-center gap-1.5 text-xs bg-slate-100 text-slate-600 px-2.5 py-1 rounded-lg">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Recibo gerado
                  </span>
                )}
              </div>
            </div>
          )}

          {/* ZapSign — status de assinatura digital (lê do DB — persiste entre recarregamentos) */}
          {(d.statusAssinaturaContrato || d.statusAssinaturaRecibo) && (
            <div className="mt-3 pt-3 border-t border-slate-100">
              <p className="text-xs font-medium text-slate-400 mb-2">Assinatura digital (ZapSign)</p>
              <div className="space-y-2">
                {d.statusAssinaturaContrato && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {d.statusAssinaturaContrato === 'assinado' ? (
                      <span className="inline-flex items-center gap-1.5 text-xs bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-lg">
                        <CheckCircle2 className="w-3 h-3" /> Contrato assinado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs bg-blue-50 text-blue-700 px-2.5 py-1 rounded-lg">
                        <Send className="w-3 h-3" /> Contrato enviado — aguardando assinatura
                      </span>
                    )}
                    {d.anexos.contratoAssinado && (
                      <a href={d.anexos.contratoAssinado} target="_blank" rel="noopener noreferrer">
                        <button className="inline-flex items-center gap-1 text-xs text-blue-700 hover:text-blue-800 font-medium px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors">
                          <Download className="w-3 h-3" /> Baixar assinado
                        </button>
                      </a>
                    )}
                    {whatsappZapContrato && d.statusAssinaturaContrato !== 'assinado' && (
                      <a href={whatsappZapContrato} target="_blank" rel="noopener noreferrer">
                        <button className="inline-flex items-center gap-1 text-xs text-green-700 hover:text-green-800 font-medium px-2 py-1 rounded-lg hover:bg-green-50 transition-colors">
                          <MessageCircle className="w-3 h-3" /> WA advogado
                        </button>
                      </a>
                    )}
                    {whatsappZapAdriana && d.statusAssinaturaContrato !== 'assinado' && (
                      <a href={whatsappZapAdriana} target="_blank" rel="noopener noreferrer">
                        <button className="inline-flex items-center gap-1 text-xs text-green-700 hover:text-green-800 font-medium px-2 py-1 rounded-lg hover:bg-green-50 transition-colors">
                          <MessageCircle className="w-3 h-3" /> WA Adriana
                        </button>
                      </a>
                    )}
                  </div>
                )}
                {d.statusAssinaturaRecibo && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {d.statusAssinaturaRecibo === 'assinado' ? (
                      <span className="inline-flex items-center gap-1.5 text-xs bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-lg">
                        <CheckCircle2 className="w-3 h-3" /> Recibo assinado
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs bg-blue-50 text-blue-700 px-2.5 py-1 rounded-lg">
                        <Send className="w-3 h-3" /> Recibo enviado — aguardando assinatura
                      </span>
                    )}
                    {d.anexos.reciboAssinado && (
                      <a href={d.anexos.reciboAssinado} target="_blank" rel="noopener noreferrer">
                        <button className="inline-flex items-center gap-1 text-xs text-blue-700 hover:text-blue-800 font-medium px-2 py-1 rounded-lg hover:bg-blue-50 transition-colors">
                          <Download className="w-3 h-3" /> Baixar assinado
                        </button>
                      </a>
                    )}
                    {whatsappZapRecibo && d.statusAssinaturaRecibo !== 'assinado' && (
                      <a href={whatsappZapRecibo} target="_blank" rel="noopener noreferrer">
                        <button className="inline-flex items-center gap-1 text-xs text-green-700 hover:text-green-800 font-medium px-2 py-1 rounded-lg hover:bg-green-50 transition-colors">
                          <MessageCircle className="w-3 h-3" /> WA advogado
                        </button>
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      {/* CCC histórico */}
      <CCCHistorico ccc={d.ccc} diligenciaAtualId={id} todasDiligencias={diligencias} />

      {/* Observação interna */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-400" />
              <CardTitle>Observação interna</CardTitle>
            </div>
            {!editandoObs && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { setObsInterna(d.observacaoInterna ?? ''); setEditandoObs(true) }}
              >
                <Edit className="w-3.5 h-3.5" /> {d.observacaoInterna ? 'Editar' : 'Adicionar'}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardBody>
          {editandoObs ? (
            <div className="space-y-3">
              <Textarea
                label=""
                value={obsInterna}
                onChange={(e) => setObsInterna(e.target.value)}
                placeholder="Anotações internas — não aparecem no contrato nem no recibo."
                rows={4}
              />
              <div className="flex gap-2 justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditandoObs(false)}
                  disabled={salvandoObs}
                >
                  Cancelar
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={salvandoObs}
                  onClick={async () => {
                    setSalvandoObs(true)
                    try {
                      await updateDiligencia(id, { observacaoInterna: obsInterna || undefined })
                      setEditandoObs(false)
                    } finally {
                      setSalvandoObs(false)
                    }
                  }}
                >
                  {salvandoObs ? 'Salvando...' : 'Salvar'}
                </Button>
              </div>
            </div>
          ) : d.observacaoInterna ? (
            <p className="text-sm text-slate-700 whitespace-pre-wrap">{d.observacaoInterna}</p>
          ) : (
            <p className="text-sm text-slate-400 italic">Nenhuma observação interna registrada.</p>
          )}
        </CardBody>
      </Card>

      {/* Nova diligência CCC / Diligência Dobrada — específico do fluxo BAT (depende do CCC) */}
      {d.empresaCliente !== EmpresaCliente.VTAL && (
        <div className="pb-6 flex flex-wrap gap-2">
          <Link href={`/diligencias/nova?ccc=${d.ccc}&fromId=${d.id}`}>
            <Button variant="secondary" size="sm">
              <Plus className="w-3.5 h-3.5" /> Nova diligência para {d.ccc}
            </Button>
          </Link>
          <Link href={`/diligencias/nova?ccc=${d.ccc}&fromId=${d.id}&dobrada=true`}>
            <Button variant="secondary" size="sm" className="border-amber-300 text-amber-700 hover:bg-amber-50">
              <Plus className="w-3.5 h-3.5" /> Registrar Diligência Dobrada
            </Button>
          </Link>
        </div>
      )}

      {/* Modal pendência documental — antes de finalizar */}
      <Modal open={modalPendencia} onClose={() => setModalPendencia(false)} title="Pendências documentais" size="sm">
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl p-3">
            <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
            <div>
              <p className="text-sm font-medium text-amber-800 mb-1">Faltam os seguintes documentos:</p>
              <ul className="space-y-0.5">
                {pendenciasDocumentais.map((p) => (
                  <li key={p} className="text-sm text-amber-700">• {p}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="text-xs text-slate-500">Você pode <strong>concluir mesmo assim</strong>: a diligência sai de &ldquo;Em andamento&rdquo;, mas fica listada no Dashboard em <strong>&ldquo;Pendências de documentos&rdquo;</strong> até cada documento ser anexado. Se algum documento nunca vai vir (ex.: o advogado não assina o recibo), marque <strong>&ldquo;Não se aplica&rdquo;</strong> ao lado dele.</p>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" size="sm" onClick={() => setModalPendencia(false)}>Voltar e resolver</Button>
            <Button autoFocus variant="success" size="sm" onClick={() => {
              setModalPendencia(false)
              if (isFuncionariaInterna) setModalFinalizarAnne(true)
              else setModalFinalizar(true)
            }}>
              <CheckCircle2 className="w-3.5 h-3.5" /> Concluir mesmo assim
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal confirmar realização */}
      <Modal open={modalRealizada} onClose={() => setModalRealizada(false)} title="Confirmar realização" size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600">Qual foi a <strong>data da diligência</strong>? Ela será marcada como <strong>realizada</strong>.</p>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Data de realização</label>
            <input
              type="date"
              value={dataRealizacao}
              onChange={(e) => setDataRealizacao(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" size="sm" onClick={() => setModalRealizada(false)}>Cancelar</Button>
            <Button autoFocus variant="success" size="sm" onClick={() => { marcarRealizada(id, dataRealizacao || undefined); setModalRealizada(false) }}>Confirmar</Button>
          </div>
        </div>
      </Modal>

      {/* Modal gerar recibo — escolher a data */}
      <Modal open={modalRecibo} onClose={() => setModalRecibo(false)} title="Gerar recibo" size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600">Escolha a <strong>data do recibo</strong> (dia do pagamento). Aparece no campo &quot;Local e data&quot;.</p>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Data do recibo</label>
            <input
              type="date"
              value={dataRecibo}
              onChange={(e) => setDataRecibo(e.target.value)}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" size="sm" onClick={() => setModalRecibo(false)}>Cancelar</Button>
            <Button
              autoFocus
              variant="primary"
              size="sm"
              disabled={!dataRecibo}
              onClick={() => {
                setModalRecibo(false)
                if (reciboModo === 'enviar') handleEnviarReciboZapSign(dataRecibo || undefined)
                else handleGerarRecibo(dataRecibo || undefined)
              }}
            >
              {reciboModo === 'enviar' ? 'Gerar e enviar p/ assinatura' : 'Baixar recibo'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal reaproveitar contrato assinado (item C) */}
      <Modal open={modalReusarContrato} onClose={() => { if (!reusando) setModalReusarContrato(false) }} title="Reusar contrato assinado" size="lg">
        <div className="p-5 space-y-3">
          <p className="text-sm text-slate-600">
            Contratos já assinados de <strong>{adv?.nomeCompleto ?? 'este advogado'}</strong>. Escolha um para reaproveitar
            nesta diligência — ele entra como <strong>contrato assinado</strong>, e você segue só com o recibo novo.
          </p>
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-50 border border-slate-100 rounded-lg">
            {contratosReusaveis.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-6">Nenhum contrato assinado deste advogado.</p>
            ) : contratosReusaveis.map((x) => (
              <button
                key={x.id}
                type="button"
                disabled={reusando}
                onClick={() => handleReusarContrato(x)}
                className="w-full text-left px-3 py-2.5 hover:bg-blue-50 transition-colors flex items-center justify-between gap-3 disabled:opacity-50"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-700 truncate">{x.ccc || 'sem CCC'} — {x.vitima || 'sem vítima'}</p>
                  <p className="text-xs text-slate-400">{formatCurrency(x.valorDiligencia)} · {formatDate(x.dataAtendimento ?? x.createdAt)}</p>
                </div>
                <Copy className="w-4 h-4 text-slate-400 flex-shrink-0" />
              </button>
            ))}
          </div>
          {reusando && <p className="text-xs text-blue-600 text-center">Reaproveitando...</p>}
        </div>
      </Modal>

      {/* Modal registrar pagamento */}
      <Modal open={modalPago} onClose={() => setModalPago(false)} title="Registrar pagamento" size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600">Confirma pagamento de <strong>{formatCurrency(d.valorDiligencia)}</strong>?</p>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" size="sm" onClick={() => setModalPago(false)}>Cancelar</Button>
            <Button autoFocus variant="primary" size="sm" onClick={() => { marcarPago(id); setModalPago(false) }}>Confirmar</Button>
          </div>
        </div>
      </Modal>

      {/* Modal finalizar ciclo — Anne Caroline (sem avaliação) */}
      <Modal open={modalFinalizarAnne} onClose={() => setModalFinalizarAnne(false)} title="Finalizar ciclo" size="sm">
        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600">Confirma a finalização do ciclo da diligência de <strong>{tituloDiligencia(d)}</strong>?</p>
          <div className="flex gap-2 justify-end">
            <Button variant="secondary" size="sm" onClick={() => setModalFinalizarAnne(false)}>Cancelar</Button>
            <Button autoFocus variant="success" size="sm" onClick={() => { finalizarCiclo(id); setModalFinalizarAnne(false) }}>Finalizar ciclo</Button>
          </div>
        </div>
      </Modal>

      {/* Modal finalizar ciclo com avaliação do advogado */}
      <Modal open={modalFinalizar} onClose={() => setModalFinalizar(false)} title="Finalizar ciclo" size="md">
        <div className="p-5 space-y-5">
          <p className="text-sm text-slate-600">Antes de finalizar, avalie o desempenho do advogado:</p>

          <AvaliacaoAdvogadoCampos
            nota={notaAdv} setNota={setNotaAdv}
            obs={obsAdv} setObs={setObsAdv}
            contratar={contratarNovamente} setContratar={setContratarNovamente}
          />

          {/* Não sabe a nota? Finaliza e deixa a avaliação para a Anne (Dashboard). */}
          <button
            type="button"
            onClick={() => { finalizarCiclo(id, undefined, { anneVaiAvaliar: true }); setModalFinalizar(false) }}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-amber-300 bg-amber-50/50 text-sm font-medium text-amber-800 hover:bg-amber-50 hover:border-amber-400 transition-colors"
          >
            <Star className="w-4 h-4" /> A Anne vai avaliar
          </button>

          <div className="flex gap-2 justify-end pt-1">
            <Button variant="secondary" size="sm" onClick={() => setModalFinalizar(false)}>Cancelar</Button>
            <Button
              variant="success"
              size="sm"
              onClick={handleFinalizar}
              disabled={!notaAdv}
            >
              Finalizar ciclo
            </Button>
          </div>
          {!notaAdv && (
            <p className="text-xs text-red-500 text-right -mt-3">Dê a nota ou clique em &ldquo;A Anne vai avaliar&rdquo;</p>
          )}
        </div>
      </Modal>

      {/* Excluir diligência — botão discreto no rodapé, longe do fluxo normal */}
      <div className="pt-8 mt-4 border-t border-slate-100 flex justify-end">
        <button
          type="button"
          onClick={() => setModalExcluir(true)}
          className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" /> Excluir diligência
        </button>
      </div>

      <Modal
        open={!!paginasJuntar}
        onClose={() => !juntando && fecharJuntar()}
        title="Juntar comprovante de serviço"
        size="md"
      >
        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-600">
            Confira a ordem das páginas. Os arquivos serão juntados num <strong>PDF único</strong> e anexados como comprovante de serviço.
          </p>
          <ol className="space-y-2">
            {paginasJuntar?.map((p, i) => (
              <li key={p.preview ?? `${p.file.name}-${i}`} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2">
                <span className="w-6 text-center text-xs font-semibold text-slate-500">{i + 1}</span>
                {p.preview
                  ? <img src={p.preview} alt="" className="w-12 h-16 object-cover rounded border border-slate-200 bg-slate-50" />
                  : <div className="w-12 h-16 rounded border border-slate-200 bg-red-50 flex items-center justify-center"><FileText className="w-5 h-5 text-red-500" /></div>
                }
                <p className="flex-1 min-w-0 text-xs text-slate-700 truncate" title={p.file.name}>{p.file.name}</p>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => moverPagina(i, -1)}
                    disabled={juntando || i === 0}
                    className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                    title="Subir"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => moverPagina(i, 1)}
                    disabled={juntando || i === paginasJuntar.length - 1}
                    className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                    title="Descer"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => removerPagina(i)}
                    disabled={juntando}
                    className="p-2 rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-30"
                    title="Tirar esta página"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={fecharJuntar} disabled={juntando}>Cancelar</Button>
            <Button size="sm" onClick={handleJuntarEAnexar} disabled={juntando || !paginasJuntar?.length}>
              {juntando ? 'Juntando...' : `Juntar ${paginasJuntar?.length ?? 0} e anexar`}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={modalExcluir} onClose={() => !excluindo && setModalExcluir(false)} title="Excluir diligência" size="sm">
        <div className="space-y-4">
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>Esta ação é <strong>permanente</strong> e não pode ser desfeita.</span>
          </div>
          <p className="text-sm text-slate-600">
            Vai excluir a diligência de <strong>{tituloDiligencia(d)}</strong>
            {d.ccc ? <> (<strong>{d.ccc}</strong>)</> : ''} e o histórico de ligações dela.
            Os arquivos já anexados no armazenamento não são apagados.
          </p>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" size="sm" disabled={excluindo} onClick={() => setModalExcluir(false)}>
              Cancelar
            </Button>
            <Button variant="danger" size="sm" loading={excluindo} onClick={handleExcluir}>
              <Trash2 className="w-4 h-4" /> Excluir definitivamente
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

function DiligenciaProgressBar({ d }: { d: Diligencia }) {
  const atual = etapaAtual(d)
  const total = ETAPAS_PROGRESSO.length
  const todaConcluida = d.cicloFinalizado

  return (
    <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 shadow-sm">
      <div className="overflow-x-auto pb-1">
        <div className="flex items-start min-w-max">
          {ETAPAS_PROGRESSO.map((etapa, i) => {
            const done = todaConcluida || i < atual
            const active = !todaConcluida && i === atual
            return (
              <div key={i} className="flex items-start">
                {/* Etapa */}
                <div className="flex flex-col items-center gap-1.5">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold border-2 flex-shrink-0 transition-all ${
                    done
                      ? 'bg-emerald-500 border-emerald-500 text-white'
                      : active
                      ? 'bg-blue-600 border-blue-600 text-white ring-2 ring-offset-1 ring-blue-200'
                      : 'bg-white border-slate-200 text-slate-400'
                  }`}>
                    {done ? '✓' : i + 1}
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className={`text-xs whitespace-nowrap text-center leading-tight ${
                      done ? 'text-emerald-600 font-medium'
                      : active ? 'text-blue-700 font-semibold'
                      : 'text-slate-400'
                    }`}>
                      {etapa.label}
                    </span>
                    {etapa.sub && (
                      <span className={`text-[10px] whitespace-nowrap text-center leading-tight ${
                        done ? 'text-emerald-400' : active ? 'text-blue-400' : 'text-slate-300'
                      }`}>
                        {etapa.sub}
                      </span>
                    )}
                  </div>
                </div>

                {/* Conector */}
                {i < total - 1 && (
                  <div className={`h-px w-10 mt-4 mx-2 flex-shrink-0 ${
                    todaConcluida || i < atual ? 'bg-emerald-400' : 'bg-slate-200'
                  }`} />
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function DR({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs font-medium text-slate-400">{label}</span>
      <span className="text-sm text-slate-800">{value || '—'}</span>
    </div>
  )
}
