'use client'

import { useRouter } from 'next/navigation'
import { Topo } from '@/components/Topo'
import { Aviso } from '@/components/Aviso'

const PASSOS = [
  {
    titulo: 'Toque em Compartilhar',
    detalhe: 'O quadradinho com a seta pra cima, na barra de baixo.',
  },
  {
    titulo: 'Adicionar à Tela de Início',
    detalhe: 'Role a lista até achar. Depois toque em Adicionar.',
  },
]

export default function PaginaInstalar() {
  const router = useRouter()

  return (
    <div className="tela-app">
      <Topo titulo="Instalar no iPhone" aoVoltar={() => router.push('/mais')} />
      <div className="corpo">
        <p className="m-0 text-[14.5px] text-txt2">
          Precisa ser pelo <strong className="text-txt">Safari</strong>. Pelo Chrome não funciona igual.
        </p>

        {PASSOS.map((passo, i) => (
          <div className="cartao" key={passo.titulo}>
            <div className="flex gap-[14px] items-start">
              <div className="font-serif text-2xl text-ouro">{i + 1}</div>
              <div>
                <div className="font-bold">{passo.titulo}</div>
                <div className="text-[13.5px] text-txt3">{passo.detalhe}</div>
              </div>
            </div>
          </div>
        ))}

        <Aviso tom="ouro">
          Vira um ícone igual a qualquer app. <strong className="inline">Instalado é obrigatório</strong> no
          iPhone: só assim a venda offline fica guardada com segurança.
        </Aviso>
      </div>
    </div>
  )
}
