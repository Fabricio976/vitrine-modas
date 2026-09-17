import type { Marca } from '@/actions/catalogo'
import { Aviso } from './Aviso'

export function SugestaoMarca({
  sugestao,
  ocupado,
  aoUsar,
  aoCriarNova,
}: {
  sugestao: Marca | null
  ocupado: boolean
  aoUsar: (marca: Marca) => void
  aoCriarNova: () => void
}) {
  if (!sugestao) return null

  return (
    <>
      <Aviso tom="atencao">
        Já existe uma marca parecida: <strong className="inline">{sugestao.nome}</strong>.
      </Aviso>
      <div className="dupla">
        <button className="botao vazado menor" disabled={ocupado} onClick={() => aoUsar(sugestao)}>
          Usar &ldquo;{sugestao.nome}&rdquo;
        </button>
        <button className="botao vazado menor" disabled={ocupado} onClick={aoCriarNova}>
          Não, é outra marca
        </button>
      </div>
    </>
  )
}
