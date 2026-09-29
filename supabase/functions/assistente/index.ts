// A conversa do assistente roda AQUI, e não numa server action do Next, por um
// motivo de infraestrutura: a função do Netlify morre em 10s (plano Free) e uma
// conversa com tool calling leva de 20s a 40s. O limite daqui é 150s de wall
// clock, e o teto de CPU (2s) não conta espera de rede — que é quase tudo o que
// esta função faz.
//
// O que roda aqui é o MESMO código do Next: `responder`, `conversa`, `proposta`
// e `falhas` vêm de `src/` pelo import map do deno.json. O único módulo escrito
// para o Deno é `fonte-supabase.ts`, porque o acesso a dados do Next depende de
// `next/headers`. Este arquivo fica fora do tsconfig e do vitest de propósito.
//
// Escrever continua fora daqui: esta função só produz propostas. Aplicar é a
// server action `aplicarProposta`, disparada pelo toque da pessoa sobre ids
// reais — o mesmo desenho de antes, agora com uma fronteira de runtime a mais.

import { createClient } from '@supabase/supabase-js'
import { responder } from '@/lib/assistente/responder.ts'
import type { Mensagem } from '@/lib/assistente/tipos.ts'
import { fonteSupabase } from './fonte-supabase.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  })
}

const SESSAO_EXPIRADA = 'Sessão expirada. Entre de novo para usar o assistente.'

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ erro: 'Método não suportado.' }, 405)

  // O JWT da sessão vem do navegador e é repassado ao cliente Supabase: a RLS
  // vale aqui igual valia na server action. Zero service_role.
  const autorizacao = req.headers.get('Authorization')
  if (!autorizacao) return json({ erro: SESSAO_EXPIRADA }, 401)

  const cliente = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: autorizacao } } },
  )

  // Conferida ANTES de chamar o Gemini, como na action: sem isto, quem não tem
  // credencial não escreveria no banco (a RLS barra) mas queimaria a cota.
  const { data: { user } } = await cliente.auth.getUser()
  if (!user) return json({ erro: SESSAO_EXPIRADA }, 401)

  let corpo: { historico?: Mensagem[]; texto?: string }
  try {
    corpo = await req.json()
  } catch {
    return json({ erro: 'Pedido malformado.' }, 400)
  }

  // 200 mesmo com `{ erro }`: é resposta da conversa, não falha de transporte.
  // A tela distingue os dois — o `catch` de rede dela existe para a queda de
  // verdade, e confundir os casos foi o que escondeu este problema por dias.
  return json(await responder(corpo.historico ?? [], corpo.texto ?? '', fonteSupabase(cliente)))
})
