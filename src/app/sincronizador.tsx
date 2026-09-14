'use client'

import { useEffect, useState } from 'react'
import { atualizarRetrato, sincronizarFila, sincronizarVinculos } from '@/lib/offline/sincronizar'
import { contarFila } from '@/lib/offline/deposito'
import { aguardarSessao } from '@/lib/sessao/portao'
import { flexionar } from '@/lib/plural'

export function SincronizadorOffline() {
  const [pendentes, setPendentes] = useState(0)
  const [vinculosDivergentes, setVinculosDivergentes] = useState(0)
  const [online, setOnline] = useState(true)

  useEffect(() => {
    let vivo = true

    if ('serviceWorker' in navigator) {
      if (process.env.NODE_ENV === 'production') {
        navigator.serviceWorker.register('/sw.js').catch(() => {})
      } else {
        // Em dev o service worker so atrapalha: serve build velho. Some com
        // ele e recarrega a pagina uma vez.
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
      // Sem sessão ainda (ex.: parado em /login), toda chamada abaixo falha
      // por RLS — é ruído, não erro real. Sem sessão local, o portão resolve
      // sem ir na rede, então isso não atrasa o ciclo normal já logado; e o
      // intervalo de 30s tenta de novo sozinho assim que a sessão aparecer.
      const veredito = await aguardarSessao()
      if (!vivo || veredito.estado !== 'liberado') return
      const restantes = await sincronizarFila()
      const divergentes = await sincronizarVinculos()
      if (!vivo) return
      setPendentes(restantes)
      // Divergencias acumulam entre ciclos: cada uma e uma peca que alguem
      // bipou errado e precisa de olhar humano, nao um contador que zera
      // sozinho no proximo sync.
      if (divergentes > 0) setVinculosDivergentes((atual) => atual + divergentes)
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

  if (pendentes === 0 && online && vinculosDivergentes === 0) return null

  return (
    <>
      {(pendentes > 0 || !online) && (
        <div role="status" className="tarja-offline">
          {pendentes > 0
            ? `${pendentes} ${flexionar(pendentes, 'venda espera', 'vendas esperam')} para subir — não feche o app`
            : 'Sem internet — a venda continua funcionando'}
        </div>
      )}
      {vinculosDivergentes > 0 && (
        <div role="status" className="tarja-offline">
          {vinculosDivergentes} {flexionar(vinculosDivergentes, 'código bipado', 'códigos bipados')} offline
          {' '}não bateu com a nota — confira em Estoque
        </div>
      )}
    </>
  )
}
