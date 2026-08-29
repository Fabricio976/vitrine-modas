'use client'

import { useRouter } from 'next/navigation'
import { IconeCheck, IconeSetaEsquerda } from '@/components/Icones'

export default function PaginaInstalar() {
  const router = useRouter()

  return (
    <div className="tela-app">
      <div className="topo">
        <button className="voltar" onClick={() => router.push('/mais')}>
          <IconeSetaEsquerda width={20} height={20} />
        </button>
        <span className="titulo">Instalar no iPhone</span>
      </div>
      <div className="corpo">
        <p className="m-0 text-[14.5px] text-txt2">
          Precisa ser pelo <strong className="text-txt">Safari</strong>. Pelo Chrome não funciona igual.
        </p>

        <div className="cartao">
          <div className="flex gap-[14px] items-start">
            <div className="font-serif text-2xl text-ouro">1</div>
            <div>
              <div className="font-bold">Toque em Compartilhar</div>
              <div className="text-[13.5px] text-txt3">
                O quadradinho com a seta pra cima, na barra de baixo.
              </div>
            </div>
          </div>
        </div>

        <div className="cartao">
          <div className="flex gap-[14px] items-start">
            <div className="font-serif text-2xl text-ouro">2</div>
            <div>
              <div className="font-bold">Adicionar à Tela de Início</div>
              <div className="text-[13.5px] text-txt3">
                Role a lista até achar. Depois toque em Adicionar.
              </div>
            </div>
          </div>
        </div>

        <div className="aviso ouro">
          <span className="icone">
            <IconeCheck width={12} height={12} />
          </span>
          <span>
            Vira um ícone igual a qualquer app. <strong className="inline">Instalado é obrigatório</strong> no
            iPhone: só assim a venda offline fica guardada com segurança.
          </span>
        </div>
      </div>
    </div>
  )
}
