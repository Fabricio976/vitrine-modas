'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  atualizarRetrato, sincronizarFila, sincronizarVinculos, avisoDoRetrato, avisoDosVinculos,
} from '@/lib/offline/sincronizar'
import { contarFila } from '@/lib/offline/deposito'
import { aguardarSessao } from '@/lib/sessao/portao'
import { flexionar } from '@/lib/plural'

export function SincronizadorOffline() {
  const [pendentes, setPendentes] = useState(0)
  const [vinculosDivergentes, setVinculosDivergentes] = useState(0)
  const [online, setOnline] = useState(true)
  const falhaDoRetrato = useSyncExternalStore(avisoDoRetrato.assinar, avisoDoRetrato.ler, () => null)
  const recusaDosVinculos = useSyncExternalStore(avisoDosVinculos.assinar, avisoDosVinculos.ler, () => null)
  const [falhaDoOffline, setFalhaDoOffline] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true

    if ('serviceWorker' in navigator) {
      if (process.env.NODE_ENV === 'production') {
        navigator.serviceWorker.register('/sw.js').catch((e: unknown) => {
          // Sem service worker o app não abre sem internet, e nada mais na tela
          // denuncia isso.
          console.error('service worker:', e)
          if (vivo) setFalhaDoOffline(String(e))
        })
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

  if (
    pendentes === 0 && online && vinculosDivergentes === 0
    && !falhaDoRetrato && !recusaDosVinculos && !falhaDoOffline
  ) return null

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
      {recusaDosVinculos && (
        <div role="alert" className="tarja-offline">
          {recusaDosVinculos.quantidade} {flexionar(recusaDosVinculos.quantidade, 'código bipado', 'códigos bipados')}
          {' '}não {flexionar(recusaDosVinculos.quantidade, 'sincronizou', 'sincronizaram')}: {recusaDosVinculos.motivo}
        </div>
      )}
      {falhaDoRetrato && (
        <div role="alert" className="tarja-offline">Estoque deste celular desatualizado: {falhaDoRetrato}</div>
      )}
      {falhaDoOffline && (
        <div role="alert" className="tarja-offline">Modo sem internet desligado neste celular: {falhaDoOffline}</div>
      )}
    </>
  )
}
