import { type NextRequest } from 'next/server'
import { atualizarSessao } from '@/lib/supabase/middleware'

export async function middleware(request: NextRequest) {
  return await atualizarSessao(request)
}

export const config = {
  // sw.js e manifest.webmanifest ficam de fora: precisam ser buscaveis sem
  // sessao, senao o navegador nunca consegue registrar o service worker antes
  // do primeiro login — a instalacao do app trava num redirect para /login.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
