'use client'

import { useState, useMemo, Suspense, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  FileText, CheckCircle2, Upload, Download, ArrowRight, MessageCircle, PlusCircle, Clock, ExternalLink, Link2,
} from 'lucide-react'
import { useDiligencias } from '@/context/DiligenciasContext'
import { useAdvogados } from '@/context/AdvogadosContext'
import { Card, CardHeader, CardBody } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { SearchInput } from '@/components/ui/SearchInput'
import { Modal } from '@/components/ui/Modal'
import { AdvogadoPicker } from '@/components/advogados/AdvogadoPicker'
import { linkWhatsAppFinanceiro, telefoneAdvogado } from '@/lib/mensagemFinanceiro'
import { StatusDiligenciaBadge } from '@/components/shared/StatusBadge'
import { formatCurrency, tituloDiligencia, normalizarBusca } from '@/lib/utils'
import { gerarContratoPDF, gerarReciboPDF, gerarContratoParaZapSign, gerarReciboParaZapSign, gerarContratoAvulsoParaZapSign, gerarReciboAvulsoParaZapSign } from '@/lib/pdf'
import { mesclarPdfsBase64 } from '@/lib/pdfFinal'
import { buildWhatsAppZapSign, buildWhatsAppAdriana } from '@/services/zapsignService'
import { fetchDocumentosAvulsos, insertDocumentoAvulso } from '@/services/documentosAvulsosDB'
import { Diligencia, Advogado, Anexos, DocumentoAvulso, EmpresaCliente } from '@/types'
import type { EnviarZapSignResult } from '@/app/api/zapsign/enviar/route'

const CAMPOS_ANEXOS: { key: keyof Anexos; label: string; seq: number }[] = [
  { key: 'contratoGerado', label: 'Contrato gerado', seq: 1 },
  { key: 'contratoAssinado', label: 'Contrato assinado', seq: 2 },
  { key: 'reciboGerado', label: 'Recibo gerado', seq: 3 },
  { key: 'reciboAssinado', label: 'Recibo assinado', seq: 4 },
  { key: 'comprovantePagamento', label: 'Comprov. pagamento', seq: 5 },
  { key: 'comprovanteServico', label: 'Comprov. serviço', seq: 6 },
]

function getProgresso(anexos: Anexos): number {
  const preenchidos = CAMPOS_ANEXOS.filter((c) => !!anexos[c.key]).length
  return Math.round((preenchidos / CAMPOS_ANEXOS.length) * 100)
}

function getProximoPasso(anexos: Anexos): { key: keyof Anexos; label: string } | null {
  for (const c of CAMPOS_ANEXOS) {
    if (!anexos[c.key]) return c
  }
  return null
}

function podGerarPDF(anexos: Anexos): boolean {
  return CAMPOS_ANEXOS.every((c) => !!anexos[c.key])
}

// Passos que geram PDF real (os demais são "marcar como feito" / upload manual)
const GERA_PDF: Partial<Record<keyof Anexos, 'contrato' | 'recibo'>> = {
  contratoGerado: 'contrato',
  reciboGerado: 'recibo',
}

function rotuloBotaoProximo(key: keyof Anexos, label: string): string {
  if (key === 'contratoGerado') return 'Gerar + enviar ZapSign'
  if (key === 'reciboGerado') return 'Gerar + enviar ZapSign'
  return `Marcar: ${label}`
}

function rotuloBotaoModal(key: keyof Anexos, presente: boolean): string {
  if (key === 'contratoGerado') return presente ? 'Reenviar ZapSign' : 'Gerar + enviar ZapSign'
  if (key === 'reciboGerado') return presente ? 'Reenviar ZapSign' : 'Gerar + enviar ZapSign'
  return presente ? 'Marcar novamente' : 'Marcar como feito'
}

function DocumentosContent() {
  const searchParams = useSearchParams()
  const dilIdParam = searchParams.get('diligenciaId') || ''
  const { diligencias, atualizarAnexo, updateDiligencia, refetch } = useDiligencias()
  const { advogados, advogadoMap } = useAdvogados()
  const [search, setSearch] = useState('')
  const [modalDil, setModalDil] = useState<Diligencia | null>(null)
  const [gerando, setGerando] = useState<string | null>(null)

  // ── Estado modal avulso ───────────────────────────────────────────────────
  const [modalAvulso, setModalAvulso] = useState(false)
  const [avulsoAdvogadoId, setAvulsoAdvogadoId] = useState('')
  const [avulsoEmpresa, setAvulsoEmpresa] = useState<EmpresaCliente>(EmpresaCliente.BatBrasil)
  const [avulsoValor, setAvulsoValor] = useState('')
  const [avulsoTipo, setAvulsoTipo] = useState<'contrato' | 'recibo' | 'ambos' | 'juntos'>('contrato')
  const [avulsoData, setAvulsoData] = useState('')
  const [avulsoServico, setAvulsoServico] = useState('')
  const [avulsoGerando, setAvulsoGerando] = useState(false)
  const [avulsoResultado, setAvulsoResultado] = useState<{
    contrato?: EnviarZapSignResult & { filename: string; dataUri: string }
    recibo?: EnviarZapSignResult & { filename: string; dataUri: string }
    juntos?: EnviarZapSignResult & { filename: string; dataUri: string }
  } | null>(null)

  // ── Histórico de avulsos ──────────────────────────────────────────────────
  const [historico, setHistorico] = useState<DocumentoAvulso[]>([])
  const [modalHistorico, setModalHistorico] = useState(false)

  // ── Vincular avulso a um CCC (item D) ─────────────────────────────────────
  const [vincularAvulso, setVincularAvulso] = useState<DocumentoAvulso | null>(null)
  const [vincularBusca, setVincularBusca] = useState('')
  const [vinculando, setVinculando] = useState(false)

  async function handleVincular(diligenciaId: string) {
    if (!vincularAvulso) return
    const doc = vincularAvulso
    const contrato = doc.zapsignTokenContrato
      ? { token: doc.zapsignTokenContrato, filename: doc.filenameContrato, linkAdriana: doc.linkAssinaturaAdriana, linkAdvogado: doc.linkAssinaturaAdvogadoContrato }
      : undefined
    const recibo = doc.zapsignTokenRecibo
      ? { token: doc.zapsignTokenRecibo, filename: doc.filenameRecibo, linkAdvogado: doc.linkAssinaturaAdvogadoRecibo }
      : undefined
    setVinculando(true)
    try {
      const res = await fetch('/api/avulso/vincular', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avulsoId: doc.id, diligenciaId, contrato, recibo }),
      })
      if (!res.ok) { const e = await res.json().catch(() => ({ error: 'Erro' })); alert(`Vincular: ${e.error}`); return }
      const alvo = diligencias.find((d) => d.id === diligenciaId)
      // Leva também o advogado e o valor do avulso para a diligência (o CCC
      // costuma chegar depois, sem advogado). Atribuir advogado tira da triagem.
      const patch: Partial<Diligencia> = {}
      if (doc.advogadoId && alvo?.advogadoId !== doc.advogadoId) patch.advogadoId = doc.advogadoId
      if (doc.valor > 0 && alvo?.valorDiligencia !== doc.valor) patch.valorDiligencia = doc.valor
      if (Object.keys(patch).length > 0) {
        try { await updateDiligencia(diligenciaId, patch) }
        catch (e) { alert(`Documentos vinculados, mas não consegui gravar advogado/valor: ${e instanceof Error ? e.message : e}`) }
      }
      await carregarHistorico()
      refetch()
      setVincularAvulso(null); setVincularBusca('')
      alert(`Avulso vinculado${alvo?.ccc ? ` a ${alvo.ccc}` : ''}. Contrato/recibo, advogado e valor já aparecem na diligência e entram no PDF final.`)
    } finally {
      setVinculando(false)
    }
  }

  const carregarHistorico = useCallback(async () => {
    try {
      const docs = await fetchDocumentosAvulsos()
      setHistorico(docs)
    } catch {
      // falha silenciosa — histórico não bloqueia a página
    }
  }, [])

  useEffect(() => { carregarHistorico() }, [carregarHistorico])

  function abrirModalAvulso() {
    setAvulsoAdvogadoId('')
    setAvulsoEmpresa(EmpresaCliente.BatBrasil)
    setAvulsoValor('')
    setAvulsoTipo('contrato')
    setAvulsoData('')
    setAvulsoServico('')
    setAvulsoResultado(null)
    setModalAvulso(true)
  }

  async function handleGerarAvulso() {
    const adv = advogadoMap.get(avulsoAdvogadoId)
    if (!adv) { alert('Selecione um advogado.'); return }
    const valor = parseFloat(avulsoValor.replace(',', '.'))
    if (!valor || valor <= 0) { alert('Informe um valor válido.'); return }

    setAvulsoGerando(true)
    try {
      const dados = { valor, dataAtendimento: avulsoData || undefined, tipoServico: avulsoServico || undefined }
      const resultado: typeof avulsoResultado = {}

      // "Juntos": contrato + recibo mesclados em UM documento → advogado assina 1x.
      if (avulsoTipo === 'juntos') {
        const contrato = gerarContratoAvulsoParaZapSign(dados, adv, avulsoEmpresa)
        const recibo = gerarReciboAvulsoParaZapSign(dados, adv, avulsoEmpresa)
        const merged = await mesclarPdfsBase64([contrato.base64, recibo.base64])
        const primeiroNome = adv.nomeCompleto.split(' ')[0]
        const dataStr = new Date().toISOString().split('T')[0].replace(/-/g, '')
        const filename = `contrato-recibo-AVULSO-${primeiroNome}-${dataStr}.pdf`
        const res = await fetch('/api/zapsign/enviar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pdfBase64: merged, filename, tipo: 'contrato_recibo', nomeAdvogado: adv.nomeCompleto, whatsappAdvogado: adv.whatsapp ?? '' }),
        })
        if (!res.ok) { const e = await res.json().catch(() => ({ error: 'Erro' })); alert(`ZapSign: ${e.error}`); return }
        resultado.juntos = { ...(await res.json() as EnviarZapSignResult), filename, dataUri: `data:application/pdf;base64,${merged}` }
      }

      if (avulsoTipo === 'contrato' || avulsoTipo === 'ambos') {
        const { filename, base64, dataUri } = gerarContratoAvulsoParaZapSign(dados, adv, avulsoEmpresa)
        const res = await fetch('/api/zapsign/enviar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pdfBase64: base64, filename, tipo: 'contrato', nomeAdvogado: adv.nomeCompleto, whatsappAdvogado: adv.whatsapp ?? '' }),
        })
        if (!res.ok) { const e = await res.json().catch(() => ({ error: 'Erro' })); alert(`ZapSign contrato: ${e.error}`); return }
        resultado.contrato = { ...(await res.json() as EnviarZapSignResult), filename, dataUri }
      }

      if (avulsoTipo === 'recibo' || avulsoTipo === 'ambos') {
        const { filename, base64, dataUri } = gerarReciboAvulsoParaZapSign(dados, adv, avulsoEmpresa)
        const res = await fetch('/api/zapsign/enviar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pdfBase64: base64, filename, tipo: 'recibo', nomeAdvogado: adv.nomeCompleto, whatsappAdvogado: adv.whatsapp ?? '' }),
        })
        if (!res.ok) { const e = await res.json().catch(() => ({ error: 'Erro' })); alert(`ZapSign recibo: ${e.error}`); return }
        resultado.recibo = { ...(await res.json() as EnviarZapSignResult), filename, dataUri }
      }

      setAvulsoResultado(resultado)

      // Persiste no banco para acesso posterior (inclusive no mobile)
      try {
        await insertDocumentoAvulso({
          advogadoId: adv.id,
          advogadoNome: adv.nomeCompleto,
          tipo: avulsoTipo,
          valor,
          dataAtendimento: avulsoData || undefined,
          tipoServico: avulsoServico || undefined,
          filenameContrato: resultado.contrato?.filename ?? resultado.juntos?.filename,
          zapsignTokenContrato: resultado.contrato?.documentToken ?? resultado.juntos?.documentToken,
          linkAssinaturaAdriana: resultado.contrato?.linkAdriana ?? resultado.juntos?.linkAdriana,
          linkAssinaturaAdvogadoContrato: resultado.contrato?.linkAdvogado ?? resultado.juntos?.linkAdvogado,
          filenameRecibo: resultado.recibo?.filename,
          zapsignTokenRecibo: resultado.recibo?.documentToken,
          linkAssinaturaAdvogadoRecibo: resultado.recibo?.linkAdvogado,
        })
        await carregarHistorico()
      } catch {
        // falha silenciosa — resultado já está visível no modal
      }
    } finally {
      setAvulsoGerando(false)
    }
  }

  const lista = useMemo(() => {
    let l = dilIdParam ? diligencias.filter((d) => d.id === dilIdParam) : diligencias
    if (search) {
      const q = normalizarBusca(search)
      l = l.filter((d) => normalizarBusca(d.vitima).includes(q) || normalizarBusca(d.ccc).includes(q))
    }
    return [...l].sort((a, b) => getProgresso(a.anexos) - getProgresso(b.anexos))
  }, [diligencias, search, dilIdParam])

  async function handleAcao(dilId: string, campo: keyof Anexos) {
    const tipo = GERA_PDF[campo]
    const diligencia = diligencias.find((d) => d.id === dilId)
    if (!diligencia) return

    if (tipo) {
      const adv: Advogado | undefined = advogadoMap.get(diligencia.advogadoId)
      if (!adv) {
        alert('Advogado não encontrado para esta diligência.')
        return
      }
      const key = `${dilId}-${campo}`
      setGerando(key)
      try {
        // Gera PDF, dispara download local e obtém base64 para ZapSign
        const { filename, base64 } =
          tipo === 'contrato'
            ? gerarContratoParaZapSign(diligencia, adv)
            : gerarReciboParaZapSign(diligencia, adv)

        // Marca o anexo *Gerado como feito imediatamente
        atualizarAnexo(dilId, campo, filename)

        // Envia para ZapSign via rota de API (token fica server-side)
        const res = await fetch('/api/zapsign/enviar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pdfBase64: base64,
            filename,
            tipo,
            diligenciaId: dilId,
            nomeAdvogado: adv.nomeCompleto,
            whatsappAdvogado: adv.whatsapp,
          }),
        })

        if (!res.ok) {
          const errData = await res.json().catch(() => ({ error: 'Erro desconhecido' }))
          alert(`ZapSign: ${errData.error ?? 'Falha ao enviar documento.'}`)
          return
        }

        const zapResult: EnviarZapSignResult = await res.json()

        // Persiste os dados ZapSign no banco + estado local
        if (tipo === 'contrato') {
          await updateDiligencia(dilId, {
            zapsignDocumentIdContrato: zapResult.documentToken,
            linkAssinaturaAdriana: zapResult.linkAdriana,
            linkAssinaturaAdvogadoContrato: zapResult.linkAdvogado,
            statusAssinaturaContrato: 'pendente',
          })
        } else {
          await updateDiligencia(dilId, {
            zapsignDocumentIdRecibo: zapResult.documentToken,
            linkAssinaturaAdvogadoRecibo: zapResult.linkAdvogado,
            statusAssinaturaRecibo: 'pendente',
          })
        }

        // Atualiza referência do modal se estiver aberto
        setModalDil((prev) => {
          if (!prev || prev.id !== dilId) return prev
          return diligencias.find((d) => d.id === dilId) ?? prev
        })
      } finally {
        setGerando(null)
      }
    } else {
      // Passos manuais: apenas marca como feito com placeholder
      atualizarAnexo(dilId, campo, `${campo}-${dilId}.pdf`)
      setModalDil((prev) => {
        if (!prev || prev.id !== dilId) return prev
        return diligencias.find((d) => d.id === dilId) ?? prev
      })
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">Documentos</h1>
          <p className="text-sm text-slate-500 mt-0.5">Contratos, recibos e comprovantes por diligência</p>
        </div>
        <div className="flex gap-2">
          {historico.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setModalHistorico(true)}>
              <Clock className="w-4 h-4" />
              Avulsos ({historico.length})
            </Button>
          )}
          <Button size="sm" onClick={abrirModalAvulso}>
            <PlusCircle className="w-4 h-4" />
            Documento avulso
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <SearchInput value={search} onChange={setSearch} placeholder="Buscar vítima, CCC..." className="sm:w-64" />
        </CardHeader>

        <CardBody className="p-0">
          <div className="divide-y divide-slate-50">
            {lista.map((d) => {
              const adv = advogadoMap.get(d.advogadoId)
              const prog = getProgresso(d.anexos)
              const proximo = getProximoPasso(d.anexos)
              const completo = podGerarPDF(d.anexos)
              return (
                <div key={d.id} className="px-5 py-4">
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div>
                      <div className="flex items-center gap-2 mb-0.5">
                        <Link href={`/diligencias/${d.id}`} className="font-semibold text-slate-800 hover:text-blue-600 text-sm">{tituloDiligencia(d)}</Link>
                        <StatusDiligenciaBadge status={d.status} />
                      </div>
                      {d.ccc && <p className="text-xs font-mono text-blue-600">{d.ccc}</p>}
                      <p className="text-xs text-slate-500">{adv?.nomeCompleto ?? '—'} · {formatCurrency(d.valorDiligencia)}</p>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <div className="text-right">
                        <p className="text-xs text-slate-500 mb-0.5">{prog}% completo</p>
                        <div className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${completo ? 'bg-emerald-500' : prog >= 50 ? 'bg-amber-400' : 'bg-slate-300'}`}
                            style={{ width: `${prog}%` }}
                          />
                        </div>
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => setModalDil(d)}>
                        Gerenciar
                      </Button>
                    </div>
                  </div>

                  {/* Pipeline visual */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {CAMPOS_ANEXOS.map((c) => {
                      const ok = !!d.anexos[c.key]
                      const isNext = !ok && proximo?.key === c.key
                      return (
                        <div
                          key={c.key}
                          className={`flex flex-col items-center gap-1 py-2 px-1 rounded-lg border text-center transition-colors ${
                            ok ? 'border-emerald-200 bg-emerald-50'
                            : isNext ? 'border-blue-300 bg-blue-50'
                            : 'border-dashed border-slate-200 bg-white'
                          }`}
                        >
                          {ok
                            ? <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                            : isNext
                            ? <ArrowRight className="w-4 h-4 text-blue-500" />
                            : <FileText className="w-4 h-4 text-slate-300" />
                          }
                          <span className="text-xs text-slate-500 leading-tight">{c.label}</span>
                        </div>
                      )
                    })}
                  </div>

                  {/* Próximo passo rápido */}
                  {proximo && (
                    <div className="mt-3 flex items-center gap-2 flex-wrap">
                      <span className="text-xs text-slate-500">Próximo:</span>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={gerando === `${d.id}-${proximo.key}`}
                        onClick={() => handleAcao(d.id, proximo.key)}
                      >
                        {GERA_PDF[proximo.key]
                          ? <Download className="w-3.5 h-3.5" />
                          : <Upload className="w-3.5 h-3.5" />
                        }
                        {rotuloBotaoProximo(proximo.key, proximo.label)}
                      </Button>

                      {/* Botões WhatsApp após gerar contrato */}
                      {proximo.key === 'contratoAssinado' && d.linkAssinaturaAdriana && adv && (
                        <>
                          <a
                            href={buildWhatsAppAdriana(d.ccc, 'contrato', d.linkAssinaturaAdriana)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button size="sm" variant="secondary">
                              <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                              WhatsApp Adriana
                            </Button>
                          </a>
                          {d.linkAssinaturaAdvogadoContrato && (
                            <a
                              href={buildWhatsAppZapSign(adv.whatsapp, adv.nomeCompleto, d.ccc, 'contrato', d.linkAssinaturaAdvogadoContrato)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Button size="sm" variant="secondary">
                                <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                                WhatsApp Advogado
                              </Button>
                            </a>
                          )}
                        </>
                      )}

                      {/* Botão WhatsApp após gerar recibo */}
                      {proximo.key === 'reciboAssinado' && d.linkAssinaturaAdvogadoRecibo && adv && (
                        <a
                          href={buildWhatsAppZapSign(adv.whatsapp, adv.nomeCompleto, d.ccc, 'recibo', d.linkAssinaturaAdvogadoRecibo)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Button size="sm" variant="secondary">
                            <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                            WhatsApp Advogado
                          </Button>
                        </a>
                      )}
                    </div>
                  )}

                  {completo && (
                    <div className="mt-3 flex items-center gap-2 text-xs text-emerald-600">
                      <CheckCircle2 className="w-4 h-4" />
                      Todos os documentos concluídos
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </CardBody>
      </Card>

      {/* Modal gerenciar */}
      <Modal open={!!modalDil} onClose={() => setModalDil(null)} title={`Documentos — ${modalDil ? tituloDiligencia(modalDil) : ''}`} size="lg">
        {modalDil && (() => {
          const currentDil = diligencias.find((d) => d.id === modalDil.id) ?? modalDil
          const adv = advogadoMap.get(currentDil.advogadoId)
          return (
            <div className="p-5 space-y-3">
              {CAMPOS_ANEXOS.map((c, i) => {
                const presente = !!currentDil.anexos[c.key]
                const prevDone = i === 0 || !!currentDil.anexos[CAMPOS_ANEXOS[i - 1].key]
                const bloqueado = !presente && !prevDone
                const isGerador = !!GERA_PDF[c.key]
                const loading = gerando === `${currentDil.id}-${c.key}`
                return (
                  <div key={c.key} className={`flex flex-col gap-2 py-3 border-b border-slate-50 last:border-0 ${bloqueado ? 'opacity-50' : ''}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${presente ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
                          {c.seq}
                        </div>
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${presente ? 'bg-emerald-100' : 'bg-slate-100'}`}>
                          {presente ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <FileText className="w-4 h-4 text-slate-400" />}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-slate-700">{c.label}</p>
                          {presente && <p className="text-xs text-emerald-600 truncate max-w-[200px]">{currentDil.anexos[c.key]}</p>}
                          {bloqueado && <p className="text-xs text-slate-400">Complete o passo anterior primeiro</p>}
                        </div>
                      </div>
                      <div className="flex gap-2 flex-shrink-0">
                        {!bloqueado && (
                          <Button
                            size="sm"
                            variant={isGerador ? 'secondary' : 'ghost'}
                            loading={loading}
                            onClick={() => handleAcao(currentDil.id, c.key)}
                          >
                            {isGerador
                              ? <Download className="w-3.5 h-3.5" />
                              : <Upload className="w-3.5 h-3.5" />
                            }
                            {rotuloBotaoModal(c.key, presente)}
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Botões WhatsApp — contrato */}
                    {c.key === 'contratoGerado' && presente && (
                      <div className="flex gap-2 flex-wrap pl-16">
                        {currentDil.linkAssinaturaAdriana && (
                          <a
                            href={buildWhatsAppAdriana(currentDil.ccc, 'contrato', currentDil.linkAssinaturaAdriana)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button size="sm" variant="ghost">
                              <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                              WhatsApp Adriana
                            </Button>
                          </a>
                        )}
                        {currentDil.linkAssinaturaAdvogadoContrato && adv && (
                          <a
                            href={buildWhatsAppZapSign(adv.whatsapp, adv.nomeCompleto, currentDil.ccc, 'contrato', currentDil.linkAssinaturaAdvogadoContrato)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button size="sm" variant="ghost">
                              <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                              WhatsApp Advogado
                            </Button>
                          </a>
                        )}
                        {currentDil.statusAssinaturaContrato === 'assinado' && (
                          <span className="text-xs text-emerald-600 flex items-center gap-1 self-center">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Contrato assinado
                          </span>
                        )}
                      </div>
                    )}

                    {/* Botões WhatsApp — recibo */}
                    {c.key === 'reciboGerado' && presente && (
                      <div className="flex gap-2 flex-wrap pl-16">
                        {currentDil.linkAssinaturaAdvogadoRecibo && adv && (
                          <a
                            href={buildWhatsAppZapSign(adv.whatsapp, adv.nomeCompleto, currentDil.ccc, 'recibo', currentDil.linkAssinaturaAdvogadoRecibo)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Button size="sm" variant="ghost">
                              <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                              WhatsApp Advogado
                            </Button>
                          </a>
                        )}
                        {currentDil.statusAssinaturaRecibo === 'assinado' && (
                          <span className="text-xs text-emerald-600 flex items-center gap-1 self-center">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Recibo assinado
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )
        })()}
      </Modal>


      {/* ── Modal Histórico de Avulsos ───────────────────────────────────── */}
      <Modal open={modalHistorico} onClose={() => setModalHistorico(false)} title="Documentos avulsos gerados" size="lg">
        <div className="p-5 space-y-3">
          {historico.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-6">Nenhum documento avulso gerado ainda.</p>
          ) : (
            historico.map((doc) => {
              const adv = advogadoMap.get(doc.advogadoId ?? '')
              const data = new Date(doc.createdAt).toLocaleDateString('pt-BR')
              const temContrato = !!(doc.filenameContrato || doc.linkAssinaturaAdriana || doc.linkAssinaturaAdvogadoContrato)
              const temRecibo   = !!(doc.filenameRecibo   || doc.linkAssinaturaAdvogadoRecibo)
              return (
                <div key={doc.id} className="border border-slate-100 rounded-xl p-4 space-y-3">
                  {/* Cabeçalho */}
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-700">{doc.advogadoNome}</p>
                      <p className="text-xs text-slate-400">{data} · {formatCurrency(doc.valor)}{doc.tipoServico ? ` · ${doc.tipoServico}` : ''}</p>
                    </div>
                    <span className="text-xs font-medium text-blue-600 bg-blue-50 rounded-full px-2.5 py-1 capitalize flex-shrink-0">{doc.tipo}</span>
                  </div>

                  {/* Vincular a um CCC (item D) */}
                  {doc.diligenciaVinculadaId ? (
                    <div className="text-xs text-emerald-600 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Vinculado a {diligencias.find((d) => d.id === doc.diligenciaVinculadaId)?.ccc ?? 'um CCC'}
                    </div>
                  ) : (
                    <div>
                      <Button size="sm" variant="secondary" onClick={() => { setVincularAvulso(doc); setVincularBusca('') }}>
                        <Link2 className="w-3.5 h-3.5" /> Vincular a um CCC
                      </Button>
                    </div>
                  )}

                  {/* Mensagem inicial do financeiro ao advogado */}
                  {adv && telefoneAdvogado(adv) && (
                    <div>
                      <a href={linkWhatsAppFinanceiro(adv)} target="_blank" rel="noopener noreferrer" title="Mensagem padrão: Roberta do financeiro">
                        <Button size="sm" variant="secondary">
                          <MessageCircle className="w-3.5 h-3.5 text-green-600" /> Mensagem inicial (WhatsApp)
                        </Button>
                      </a>
                    </div>
                  )}

                  {/* Contrato */}
                  {temContrato && (
                    <div className="bg-slate-50 rounded-lg p-3 space-y-2">
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Contrato</p>
                      <div className="flex gap-2 flex-wrap">
                        {doc.linkAssinaturaAdriana && (
                          <a href={buildWhatsAppAdriana('AVULSO', 'contrato', doc.linkAssinaturaAdriana)} target="_blank" rel="noopener noreferrer">
                            <Button size="sm" variant="secondary">
                              <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                              WA Adriana
                            </Button>
                          </a>
                        )}
                        {doc.linkAssinaturaAdvogadoContrato && (
                          <a href={buildWhatsAppZapSign(adv?.whatsapp, doc.advogadoNome, 'AVULSO', 'contrato', doc.linkAssinaturaAdvogadoContrato)} target="_blank" rel="noopener noreferrer">
                            <Button size="sm" variant="secondary">
                              <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                              WA Advogado
                            </Button>
                          </a>
                        )}
                        {doc.zapsignTokenContrato && (
                          <a href={`https://app.zapsign.com.br/verificar/${doc.zapsignTokenContrato}`} target="_blank" rel="noopener noreferrer">
                            <Button size="sm" variant="ghost">
                              <ExternalLink className="w-3.5 h-3.5 text-blue-500" />
                              Ver / Baixar assinado
                            </Button>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Recibo */}
                  {temRecibo && (
                    <div className="bg-slate-50 rounded-lg p-3 space-y-2">
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Recibo</p>
                      <div className="flex gap-2 flex-wrap">
                        {doc.linkAssinaturaAdvogadoRecibo && (
                          <a href={buildWhatsAppZapSign(adv?.whatsapp, doc.advogadoNome, 'AVULSO', 'recibo', doc.linkAssinaturaAdvogadoRecibo)} target="_blank" rel="noopener noreferrer">
                            <Button size="sm" variant="secondary">
                              <MessageCircle className="w-3.5 h-3.5 text-green-600" />
                              WA Advogado
                            </Button>
                          </a>
                        )}
                        {doc.zapsignTokenRecibo && (
                          <a href={`https://app.zapsign.com.br/verificar/${doc.zapsignTokenRecibo}`} target="_blank" rel="noopener noreferrer">
                            <Button size="sm" variant="ghost">
                              <ExternalLink className="w-3.5 h-3.5 text-blue-500" />
                              Ver / Baixar assinado
                            </Button>
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </Modal>

      {/* ── Modal Documento Avulso ─────────────────────────────────────────── */}
      <Modal open={modalAvulso} onClose={() => setModalAvulso(false)} title="Novo documento avulso" size="lg">
        <div className="p-5 space-y-4">
          {!avulsoResultado ? (
            <>
              {/* Advogado */}
              <div>
                <AdvogadoPicker label="Advogado" value={avulsoAdvogadoId} onChange={setAvulsoAdvogadoId}
                  advogados={advogados} />
                <a href="/advogados/novo" target="_blank" rel="noopener noreferrer" className="mt-1 text-xs text-blue-600 hover:underline inline-flex items-center gap-1">
                  <PlusCircle className="w-3 h-3" /> Cadastrar novo
                </a>
              </div>

              {/* Painel de dados do advogado selecionado */}
              {avulsoAdvogadoId && (() => {
                const adv = advogadoMap.get(avulsoAdvogadoId)
                if (!adv) return null
                const precisaContrato = avulsoTipo === 'contrato' || avulsoTipo === 'ambos' || avulsoTipo === 'juntos'
                const precisaRecibo   = avulsoTipo === 'recibo'   || avulsoTipo === 'ambos' || avulsoTipo === 'juntos'
                const campos: { label: string; valor?: string; usadoEm: string }[] = [
                  { label: 'Nome completo', valor: adv.nomeCompleto, usadoEm: 'contrato e recibo' },
                  { label: 'CPF',          valor: adv.cpf,          usadoEm: 'contrato e recibo' },
                  { label: 'OAB',          valor: adv.oab,          usadoEm: 'contrato' },
                  { label: 'Endereço',     valor: adv.endereco,     usadoEm: 'contrato' },
                  { label: 'Chave PIX',    valor: adv.chavePix,     usadoEm: 'recibo' },
                  { label: 'WhatsApp',     valor: adv.whatsapp,     usadoEm: 'envio ZapSign' },
                ]
                const camposFiltrados = campos.filter((c) => {
                  if (c.usadoEm === 'contrato') return precisaContrato
                  if (c.usadoEm === 'recibo') return precisaRecibo
                  return true
                })
                const temFaltando = camposFiltrados.some((c) => !c.valor)
                return (
                  <div className={`rounded-lg border p-3 space-y-1.5 ${temFaltando ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}>
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-xs font-semibold text-slate-600">Dados do advogado</p>
                      <div className="flex items-center gap-3">
                        {telefoneAdvogado(adv) && (
                          <a href={linkWhatsAppFinanceiro(adv)} target="_blank" rel="noopener noreferrer"
                            title="Mensagem padrão: Roberta do financeiro">
                            <Button size="sm" variant="secondary">
                              <MessageCircle className="w-3.5 h-3.5 text-green-600" /> Mensagem inicial (WhatsApp)
                            </Button>
                          </a>
                        )}
                        <a href={`/advogados/${adv.id}/editar`} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline">
                          Editar cadastro ↗
                        </a>
                      </div>
                    </div>
                    {camposFiltrados.map((c) => (
                      <div key={c.label} className="flex items-center gap-2 text-xs">
                        {c.valor
                          ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                          : <span className="w-3.5 h-3.5 rounded-full border-2 border-amber-400 flex-shrink-0 inline-block" />
                        }
                        <span className="text-slate-500 w-24 flex-shrink-0">{c.label}</span>
                        <span className={c.valor ? 'text-slate-700 truncate' : 'text-amber-600 font-medium'}>
                          {c.valor || 'não preenchido'}
                        </span>
                      </div>
                    ))}
                    {temFaltando && (
                      <p className="text-xs text-amber-700 pt-1">Campos faltando serão deixados em branco no documento. Clique em "Editar cadastro" para completar.</p>
                    )}
                  </div>
                )
              })()}

              {/* Empresa cliente */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Empresa cliente</label>
                <div className="flex gap-2">
                  {([EmpresaCliente.BatBrasil, EmpresaCliente.VTAL] as const).map((emp) => (
                    <button
                      key={emp}
                      type="button"
                      onClick={() => setAvulsoEmpresa(emp)}
                      className={`flex-1 py-2 rounded-lg border text-sm font-medium transition-colors ${
                        avulsoEmpresa === emp
                          ? emp === EmpresaCliente.VTAL
                            ? 'border-purple-500 bg-purple-50 text-purple-700'
                            : 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {emp}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tipo de documento */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Tipo de documento</label>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { t: 'contrato', label: 'Só contrato' },
                    { t: 'recibo',   label: 'Só recibo' },
                    { t: 'ambos',    label: 'Ambos (2 links)' },
                    { t: 'juntos',   label: 'Contrato + recibo (1 assinatura)' },
                  ] as const).map(({ t, label }) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setAvulsoTipo(t)}
                      className={`py-2 px-2 rounded-lg border text-sm font-medium transition-colors ${avulsoTipo === t ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:border-slate-300'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {avulsoTipo === 'juntos' && (
                  <p className="text-xs text-slate-500 mt-1.5">
                    Contrato e recibo saem num só documento — o advogado assina uma única vez (Adriana também assina, pelo contrato).
                  </p>
                )}
              </div>

              {/* Valor */}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Valor (R$)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Ex: 350,00"
                  value={avulsoValor}
                  onChange={(e) => setAvulsoValor(e.target.value)}
                />
              </div>

              {/* Data de atendimento (recibo) */}
              {(avulsoTipo === 'recibo' || avulsoTipo === 'ambos' || avulsoTipo === 'juntos') && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Data do serviço <span className="text-slate-400">(opcional)</span></label>
                  <input
                    type="date"
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    value={avulsoData}
                    onChange={(e) => setAvulsoData(e.target.value)}
                  />
                </div>
              )}

              {/* Tipo de serviço (recibo) */}
              {(avulsoTipo === 'recibo' || avulsoTipo === 'ambos' || avulsoTipo === 'juntos') && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Tipo de serviço <span className="text-slate-400">(opcional)</span></label>
                  <input
                    type="text"
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Ex: Registro de BO na DP"
                    value={avulsoServico}
                    onChange={(e) => setAvulsoServico(e.target.value)}
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={() => setModalAvulso(false)}>Cancelar</Button>
                <Button loading={avulsoGerando} onClick={handleGerarAvulso}>
                  <Download className="w-4 h-4" />
                  Gerar + enviar ZapSign
                </Button>
              </div>
            </>
          ) : (
            /* Resultado após geração */
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-600 font-medium">
                <CheckCircle2 className="w-5 h-5" />
                Documento(s) gerado(s) e enviado(s) ao ZapSign!
              </div>

              {avulsoResultado.juntos && (() => {
                const adv = advogadoMap.get(avulsoAdvogadoId)
                const { linkAdriana, linkAdvogado, dataUri, filename } = avulsoResultado.juntos!
                return (
                  <div className="border border-emerald-100 bg-emerald-50 rounded-lg p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Contrato + Recibo (1 assinatura)</p>
                      <a href={dataUri} download={filename}>
                        <Button size="sm" variant="secondary"><Download className="w-3.5 h-3.5" />Baixar PDF</Button>
                      </a>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {linkAdriana && (
                        <a href={buildWhatsAppAdriana('AVULSO', 'contrato', linkAdriana)} target="_blank" rel="noopener noreferrer">
                          <Button size="sm" variant="secondary"><MessageCircle className="w-3.5 h-3.5 text-green-600" />WA Adriana</Button>
                        </a>
                      )}
                      {adv && linkAdvogado && (
                        <a href={buildWhatsAppZapSign(adv.whatsapp, adv.nomeCompleto, 'AVULSO', 'contrato', linkAdvogado)} target="_blank" rel="noopener noreferrer">
                          <Button size="sm" variant="secondary"><MessageCircle className="w-3.5 h-3.5 text-green-600" />WA Advogado</Button>
                        </a>
                      )}
                    </div>
                    <div className="space-y-1.5 bg-white rounded-lg p-2.5">
                      {linkAdriana && (
                        <div className="flex items-start gap-2">
                          <span className="text-xs text-slate-400 w-24 flex-shrink-0 pt-0.5">Adriana assina:</span>
                          <a href={linkAdriana} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline break-all flex items-start gap-1">
                            <ExternalLink className="w-3 h-3 flex-shrink-0 mt-0.5" />{linkAdriana}
                          </a>
                        </div>
                      )}
                      {linkAdvogado && (
                        <div className="flex items-start gap-2">
                          <span className="text-xs text-slate-400 w-24 flex-shrink-0 pt-0.5">Advogado assina:</span>
                          <a href={linkAdvogado} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline break-all flex items-start gap-1">
                            <ExternalLink className="w-3 h-3 flex-shrink-0 mt-0.5" />{linkAdvogado}
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })()}

              {avulsoResultado.contrato && (() => {
                const adv = advogadoMap.get(avulsoAdvogadoId)
                const { linkAdriana, linkAdvogado, dataUri, filename } = avulsoResultado.contrato!
                return (
                  <div className="border border-emerald-100 bg-emerald-50 rounded-lg p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Contrato</p>
                      <a href={dataUri} download={filename}>
                        <Button size="sm" variant="secondary"><Download className="w-3.5 h-3.5" />Baixar PDF</Button>
                      </a>
                    </div>
                    {/* Botões WhatsApp */}
                    <div className="flex gap-2 flex-wrap">
                      {linkAdriana && (
                        <a href={buildWhatsAppAdriana('AVULSO', 'contrato', linkAdriana)} target="_blank" rel="noopener noreferrer">
                          <Button size="sm" variant="secondary"><MessageCircle className="w-3.5 h-3.5 text-green-600" />WA Adriana</Button>
                        </a>
                      )}
                      {adv && linkAdvogado && (
                        <a href={buildWhatsAppZapSign(adv.whatsapp, adv.nomeCompleto, 'AVULSO', 'contrato', linkAdvogado)} target="_blank" rel="noopener noreferrer">
                          <Button size="sm" variant="secondary"><MessageCircle className="w-3.5 h-3.5 text-green-600" />WA Advogado</Button>
                        </a>
                      )}
                    </div>
                    {/* Links diretos sempre visíveis */}
                    <div className="space-y-1.5 bg-white rounded-lg p-2.5">
                      {linkAdriana ? (
                        <div className="flex items-start gap-2">
                          <span className="text-xs text-slate-400 w-24 flex-shrink-0 pt-0.5">Adriana assina:</span>
                          <a href={linkAdriana} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline break-all flex items-start gap-1">
                            <ExternalLink className="w-3 h-3 flex-shrink-0 mt-0.5" />{linkAdriana}
                          </a>
                        </div>
                      ) : (
                        <p className="text-xs text-amber-600">Link de Adriana não retornado pelo ZapSign.</p>
                      )}
                      {linkAdvogado ? (
                        <div className="flex items-start gap-2">
                          <span className="text-xs text-slate-400 w-24 flex-shrink-0 pt-0.5">Advogado assina:</span>
                          <a href={linkAdvogado} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline break-all flex items-start gap-1">
                            <ExternalLink className="w-3 h-3 flex-shrink-0 mt-0.5" />{linkAdvogado}
                          </a>
                        </div>
                      ) : (
                        <p className="text-xs text-amber-600">Link do advogado não retornado pelo ZapSign.</p>
                      )}
                    </div>
                  </div>
                )
              })()}

              {avulsoResultado.recibo && (() => {
                const adv = advogadoMap.get(avulsoAdvogadoId)
                const { linkAdvogado, dataUri, filename } = avulsoResultado.recibo!
                return (
                  <div className="border border-emerald-100 bg-emerald-50 rounded-lg p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Recibo</p>
                      <a href={dataUri} download={filename}>
                        <Button size="sm" variant="secondary"><Download className="w-3.5 h-3.5" />Baixar PDF</Button>
                      </a>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {adv && linkAdvogado && (
                        <a href={buildWhatsAppZapSign(adv.whatsapp, adv.nomeCompleto, 'AVULSO', 'recibo', linkAdvogado)} target="_blank" rel="noopener noreferrer">
                          <Button size="sm" variant="secondary"><MessageCircle className="w-3.5 h-3.5 text-green-600" />WA Advogado</Button>
                        </a>
                      )}
                    </div>
                    <div className="bg-white rounded-lg p-2.5">
                      {linkAdvogado ? (
                        <div className="flex items-start gap-2">
                          <span className="text-xs text-slate-400 w-24 flex-shrink-0 pt-0.5">Advogado assina:</span>
                          <a href={linkAdvogado} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline break-all flex items-start gap-1">
                            <ExternalLink className="w-3 h-3 flex-shrink-0 mt-0.5" />{linkAdvogado}
                          </a>
                        </div>
                      ) : (
                        <p className="text-xs text-amber-600">Link do advogado não retornado pelo ZapSign.</p>
                      )}
                    </div>
                  </div>
                )
              })()}

              <div className="flex justify-end pt-2">
                <Button variant="ghost" onClick={() => setModalAvulso(false)}>Fechar</Button>
                <Button className="ml-2" onClick={abrirModalAvulso}>Novo avulso</Button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* ── Modal: Vincular avulso a um CCC (item D) ───────────────────────── */}
      <Modal
        open={!!vincularAvulso}
        onClose={() => { if (!vinculando) { setVincularAvulso(null); setVincularBusca('') } }}
        title="Vincular avulso a um CCC"
        size="lg"
      >
        <div className="p-5 space-y-3">
          <p className="text-sm text-slate-600">
            Escolha a diligência (CCC) onde este avulso de <strong>{vincularAvulso?.advogadoNome}</strong> deve entrar.
            O contrato/recibo (e o assinado, se já houver), o advogado e o valor ({formatCurrency(vincularAvulso?.valor ?? 0)})
            passam a fazer parte daquela diligência e do PDF final.
          </p>
          <SearchInput value={vincularBusca} onChange={setVincularBusca} placeholder="Buscar por CCC ou vítima..." />
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-50 border border-slate-100 rounded-lg">
            {(() => {
              const q = normalizarBusca(vincularBusca)
              const opcoes = diligencias
                .filter((d) => !q || normalizarBusca(d.ccc).includes(q) || normalizarBusca(d.vitima).includes(q))
                .slice(0, 40)
              if (opcoes.length === 0) {
                return <p className="text-sm text-slate-400 text-center py-6">Nenhuma diligência encontrada.</p>
              }
              return opcoes.map((d) => {
                const jaTemDocs = !!(d.anexos.contratoAssinado || d.anexos.reciboAssinado || d.zapsignDocumentIdContrato || d.zapsignDocumentIdRecibo)
                return (
                  <button
                    key={d.id}
                    type="button"
                    disabled={vinculando}
                    onClick={() => {
                      const av = vincularAvulso
                      const avisos: string[] = []
                      if (jaTemDocs) avisos.push('já tem contrato/recibo')
                      if (d.advogadoId && av?.advogadoId && d.advogadoId !== av.advogadoId) {
                        avisos.push(`já tem outro advogado (${advogadoMap.get(d.advogadoId)?.nomeCompleto ?? '?'})`)
                      }
                      if (d.valorDiligencia && av?.valor && d.valorDiligencia !== av.valor) {
                        avisos.push(`já tem outro valor (${formatCurrency(d.valorDiligencia)})`)
                      }
                      if (avisos.length > 0 && !confirm(`A diligência ${d.ccc || ''} ${avisos.join(', ')}. Vincular o avulso vai SUBSTITUIR pelos dados do avulso. Continuar?`)) return
                      handleVincular(d.id)
                    }}
                    className="w-full text-left px-3 py-2.5 hover:bg-blue-50 transition-colors flex items-center justify-between gap-3 disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-700 truncate">{d.vitima || '(sem vítima)'}</p>
                      <p className="text-xs text-slate-400">
                        {d.ccc || 'sem CCC'} · {d.cidade}/{d.uf}
                        {' · '}{d.advogadoId ? (advogadoMap.get(d.advogadoId)?.nomeCompleto ?? 'advogado') : 'sem advogado'}
                      </p>
                    </div>
                    {jaTemDocs && <span className="text-[10px] text-amber-600 flex-shrink-0">já tem docs</span>}
                  </button>
                )
              })
            })()}
          </div>
          {vinculando && <p className="text-xs text-blue-600 text-center">Vinculando e buscando o assinado no ZapSign...</p>}
        </div>
      </Modal>
    </div>
  )
}

export default function DocumentosPage() {
  return <Suspense><DocumentosContent /></Suspense>
}
