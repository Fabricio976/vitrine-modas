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
        <p style={{ margin: 0, fontSize: 14.5, color: 'var(--txt2)' }}>
          Precisa ser pelo <strong style={{ color: 'var(--txt)' }}>Safari</strong>. Pelo Chrome não funciona igual.
        </p>

        <div className="cartao">
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
            <div style={{ fontFamily: '"Bodoni Moda", Georgia, serif', fontSize: 26, color: 'var(--ouro)' }}>1</div>
            <div>
              <div style={{ fontWeight: 700 }}>Toque em Compartilhar</div>
              <div style={{ fontSize: 13.5, color: 'var(--txt3)' }}>
                O quadradinho com a seta pra cima, na barra de baixo.
              </div>
            </div>
          </div>
        </div>

        <div className="cartao">
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
            <div style={{ fontFamily: '"Bodoni Moda", Georgia, serif', fontSize: 26, color: 'var(--ouro)' }}>2</div>
            <div>
              <div style={{ fontWeight: 700 }}>Adicionar à Tela de Início</div>
              <div style={{ fontSize: 13.5, color: 'var(--txt3)' }}>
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
            Vira um ícone igual a qualquer app. <strong style={{ display: 'inline' }}>Instalado é obrigatório</strong> no
            iPhone: só assim a venda offline fica guardada com segurança.
          </span>
        </div>
      </div>
    </div>
  )
}
