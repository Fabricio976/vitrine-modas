'use client'

import { useEffect } from 'react'
import { criarClienteBrowser } from '@/lib/supabase/client'

/**
 * Deliberadamente não reconfere a sessão a cada vez que o app volta a ficar
 * visível: isso já foi tentado e expulsava o funcionário por qualquer soneca
 * de rede no instante exato de trocar de app no celular. O SDK do Supabase
 * já tenta o refresh sozinho em segundo plano e só avisa via SIGNED_OUT
 * quando realmente não há mais volta.
 */
export function GuardaSessao() {
  useEffect(() => {
    const supabase = criarClienteBrowser()

    const { data: assinatura } = supabase.auth.onAuthStateChange((evento) => {
      if (evento !== 'SIGNED_OUT') return
      if (window.location.pathname === '/login') return
      // Reload de pagina inteira, nao router.push: a sessao caiu de um jeito
      // que pode deixar cache do SWR e outro estado React inconsistente
      // recarregar do zero é mais seguro que tentar preservar isso
      window.location.href = '/login?motivo=sessao'
    })

    return () => assinatura.subscription.unsubscribe()
  }, [])

  return null
}
