import { Aviso } from './Aviso'

export function AvisoErro({ mensagem }: { mensagem: string }) {
  return <Aviso tom="erro">{mensagem}</Aviso>
}
