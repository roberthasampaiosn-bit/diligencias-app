'use client'

import { useState, type ReactNode } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight } from 'lucide-react'

// Passo a passo da diligência: mostra as etapas na ordem do trabalho do
// financeiro. Só a etapa atual (a primeira não feita) fica aberta com os
// botões; as outras ficam numa linha e abrem com um toque — nada é travado.

export interface EtapaPasso {
  id: string
  titulo: string
  feito: boolean
  resumo?: string          // texto curto ao lado do título (ex.: "Assinado")
  conteudo: ReactNode      // botões / instruções da etapa
}

interface Props {
  etapas: EtapaPasso[]
  acoesTopo?: ReactNode    // ex.: menu "Mais ações"
  encerrado?: boolean
}

export function PassoAPasso({ etapas, acoesTopo, encerrado }: Props) {
  const atualIdx = etapas.findIndex((e) => !e.feito)
  // null = segue a etapa atual; string = a pessoa tocou em outra etapa
  const [aberta, setAberta] = useState<string | null>(null)
  const idAberta = aberta ?? (atualIdx >= 0 ? etapas[atualIdx].id : null)

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm">
      <div className="flex items-center justify-between px-4 pt-3 pb-2">
        <p className="text-sm font-semibold text-slate-700">
          {encerrado ? 'Diligência encerrada ✅' : 'Passo a passo'}
        </p>
        {acoesTopo}
      </div>
      <ol className="divide-y divide-slate-100">
        {etapas.map((e, i) => {
          const atual = i === atualIdx
          const expandida = idAberta === e.id
          return (
            <li key={e.id} className={atual ? 'bg-blue-50/40' : ''}>
              <button
                type="button"
                onClick={() => setAberta(expandida ? '__nenhuma__' : e.id)}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-left"
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                    e.feito
                      ? 'bg-emerald-500 text-white'
                      : atual
                      ? 'bg-blue-600 text-white ring-2 ring-offset-1 ring-blue-200'
                      : 'bg-slate-100 text-slate-400'
                  }`}
                >
                  {e.feito ? <CheckCircle2 className="w-4 h-4" /> : i + 1}
                </span>
                <span className="flex-1 min-w-0">
                  <span
                    className={`text-sm ${
                      e.feito ? 'text-emerald-700' : atual ? 'text-blue-800 font-semibold' : 'text-slate-500'
                    }`}
                  >
                    {e.titulo}
                  </span>
                  {e.resumo && (
                    <span className={`block text-xs ${e.feito ? 'text-emerald-500' : 'text-slate-400'}`}>{e.resumo}</span>
                  )}
                </span>
                {atual && !expandida && <span className="text-[11px] font-medium text-blue-600">agora</span>}
                {expandida
                  ? <ChevronDown className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  : <ChevronRight className="w-4 h-4 text-slate-300 flex-shrink-0" />}
              </button>
              {expandida && <div className="px-4 pb-3 pl-[52px] space-y-2">{e.conteudo}</div>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// Linha "Advogado: [botões]" / "Adriana: [botões]" dentro de uma etapa.
export function LinhaContato({ quem, children }: { quem: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs font-medium text-slate-500 w-16 flex-shrink-0">{quem}:</span>
      {children}
    </div>
  )
}

export function Dica({ children }: { children: ReactNode }) {
  return <p className="text-xs text-slate-500">{children}</p>
}
