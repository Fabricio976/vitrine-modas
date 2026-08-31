'use client'

import { useEffect } from 'react'
import { criarClienteBrowser } from '@/lib/supabase/client'
import { aguardarSessao } from '@/lib/sessao/portao'
import { rotaAposVeredito } from '@/lib/sessao/rotas'

/**
 * Portão de navegação do app. Assumiu o papel que era do proxy.ts: conferir a
 * sessão ao abrir e redirecionar. Deliberadamente não reconfere a sessão a
 * cada vez que o app volta a ficar visível — o SDK do Supabase já tenta o
 * refresh sozinho em segundo plano e só avisa via SIGNED_OUT quando realmente
 * não há mais volta.
 */
export function GuardaSessao() {
  useEffect(() => {
    let vivo = true

    // rotaAposVeredito devolve o destino completo, query string incluída — a
    // decisão fica toda na função pura testada, e aqui só se aplica.
    aguardarSessao().then((veredito) => {
      if (!vivo) return
      const destino = rotaAposVeredito(veredito, window.location.pathname + window.location.search)
      if (destino) window.location.href = destino
    })

    const supabase = criarClienteBrowser()

    const { data: assinatura } = supabase.auth.onAuthStateChange((evento) => {
      if (evento !== 'SIGNED_OUT') return
      if (window.location.pathname === '/login') return
      // Reload de pagina inteira, nao router.push: a sessao caiu de um jeito
      // que pode deixar cache do SWR e outro estado React inconsistente
      // recarregar do zero é mais seguro que tentar preservar isso
      window.location.href = '/login?motivo=sessao'
    })

    return () => {
      vivo = false
      assinatura.subscription.unsubscribe()
    }
  }, [])

  return null
}
