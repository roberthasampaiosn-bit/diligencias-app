import type { Advogado } from '@/types'

// Mensagem padrão de apresentação do financeiro (Roberta) ao advogado.
// Usada na página da diligência e no documento avulso.
export function mensagemFinanceiro(adv: Advogado): string {
  const primeiroNome = adv.nomeCompleto.split(' ')[0]
  return [
    `Olá Dr.(a) ${primeiroNome}, tudo bem?`,
    '',
    'Meu nome é Roberta, sou do financeiro do escritório ARodrigues.',
    '',
    'A Dra. Anne já nos repassou seus dados em relação à diligência solicitada. Estou entrando em contato para dar seguimento à parte administrativa e de pagamento.',
    '',
    'Vou encaminhar o contrato para assinatura e, após a conclusão da diligência, lhe encaminharei o comprovante de pagamento e, em seguida, o link para a assinatura do recibo.',
    '',
    'Fico à disposição.',
    '',
    'Obrigada',
  ].join('\n')
}

export function telefoneAdvogado(adv: Advogado): string {
  return (adv.whatsapp || adv.telefone || '').replace(/\D/g, '')
}

export function linkWhatsAppFinanceiro(adv: Advogado): string {
  return `https://wa.me/55${telefoneAdvogado(adv)}?text=${encodeURIComponent(mensagemFinanceiro(adv))}`
}
