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
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }

    async function rodar() {
      if (!vivo) return
      const restantes = await sincronizarFila()
      if (!vivo) return
      setPendentes(restantes)
      if (restantes === 0) await atualizarRetrato()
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
