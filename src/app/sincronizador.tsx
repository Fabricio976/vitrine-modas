'use client'

import { useEffect, useState } from 'react'
import { atualizarRetrato, sincronizarFila } from '@/lib/offline/sincronizar'
import { contarFila } from '@/lib/offline/deposito'

export function SincronizadorOffline() {
  const [pendentes, setPendentes] = useState(0)
  // Sempre comeca true no servidor E no cliente — evita mismatch de hidratacao.
  // Node 24 expoe um `navigator` global proprio (sem `.onLine`), entao ler
  // `navigator.onLine` durante a renderizacao no servidor daria `undefined`
  // (falso) ali e o valor real (verdadeiro) so no cliente — dois HTMLs
  // diferentes. A correcao roda depois do mount, dentro de uma microtask.
  const [online, setOnline] = useState(true)

  useEffect(() => {
    let vivo = true

    // Registra o service worker aqui, nao como <script> bruto no layout:
    // React 19 sinaliza tag <script> renderizada via JSX como ambigua sobre
    // quando executa, e este componente ja e o lugar de todo bootstrap offline.
    //
    // So em producao: em `next dev` os chunks de /_next/static/ podem manter
    // a mesma URL entre recompilacoes, e o sw.js cacheia esse caminho "para
    // sempre" (comentario em public/sw.js) por ser assim que builds de
    // producao funcionam de verdade (hash no nome = conteudo imutavel). Sem
    // essa guarda, o dev registra o SW, ele passa a servir bundle velho do
    // cache, e uma edicao de codigo parece nao ter efeito nenhum no navegador
    // — causa raiz de varias sessoes de "por que minha mudanca nao aparece".
    if (process.env.NODE_ENV === 'production') {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js').catch(() => {})
      }
    } else {
      // Auto-limpeza de um SW que tenha sobrado de antes desta guarda existir
      // (dev registrava sem checar ambiente). Sem isso, um celular ou
      // navegador que já tinha o SW instalado ficaria preso nele para sempre:
      // a guarda acima impede um registro NOVO, mas não desfaz um antigo — e
      // sem devtools à mão (ex. celular) não dá pra pedir "abre o Application
      // > Service Workers e desregistra". Só recarrega se achou algo pra
      // limpar, pra não entrar em loop de reload a cada mount.
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then((regs) => {
          if (regs.length === 0) return
          Promise.all(regs.map((r) => r.unregister()))
            .then(() => (typeof caches !== 'undefined' ? caches.keys() : []))
            .then((nomes) => Promise.all(nomes.map((n) => caches.delete(n))))
            .finally(() => window.location.reload())
        })
      }
    }

    async function rodar() {
      if (!vivo) return
      const restantes = await sincronizarFila()
      if (!vivo) return
      setPendentes(restantes)
      // atualizarRetrato ja se protege sozinha: nao faz nada com fila pendente.
      await atualizarRetrato()
    }

    async function contar() {
      if (vivo) setPendentes(await contarFila())
    }

    queueMicrotask(() => { if (vivo) setOnline(navigator.onLine) })
    contar()
    rodar()

    const aoVoltar = () => { setOnline(true); rodar() }
    const aoCair = () => setOnline(false)
    window.addEventListener('online', aoVoltar)
    window.addEventListener('offline', aoCair)

    // navigator.onLine mente: diz "online" no wi-fi da loja mesmo sem internet
    // de verdade. A tentativa periodica e o que realmente descobre.
    const relogio = setInterval(rodar, 30_000)

    return () => {
      vivo = false
      window.removeEventListener('online', aoVoltar)
      window.removeEventListener('offline', aoCair)
      clearInterval(relogio)
    }
  }, [])

  if (pendentes === 0 && online) return null

  return (
    <div role="status" className="tarja-offline">
      {pendentes > 0
        ? `${pendentes} ${pendentes === 1 ? 'venda espera' : 'vendas esperam'} para subir — não feche o app`
        : 'Sem internet — a venda continua funcionando'}
    </div>
  )
}
