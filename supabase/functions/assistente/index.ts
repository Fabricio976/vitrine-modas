// A conversa do assistente roda AQUI, e não numa server action do Next, por um
// motivo de infraestrutura: a função do Netlify morre em 10s (plano Free) e uma
// conversa com tool calling leva de 20s a 40s. O limite daqui é 150s de wall
// clock, e o teto de CPU (2s) não conta espera de rede — que é quase tudo o que
// esta função faz. Plano em .claude/plans/2026-09-22-assistente-edge-function.md
//
// Este arquivo é Deno, não Node: fica fora do tsconfig e do vitest de propósito.

import { GoogleGenAI } from '@google/genai'
import { createClient } from '@supabase/supabase-js'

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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  // O JWT da sessão vem do navegador e é repassado ao cliente Supabase: a RLS
  // continua valendo exatamente como valia na server action. Zero service_role.
  const autorizacao = req.headers.get('Authorization')
  if (!autorizacao) return json({ erro: 'Sessão expirada. Entre de novo para usar o assistente.' }, 401)

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    { global: { headers: { Authorization: autorizacao } } },
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return json({ erro: 'Sessão expirada. Entre de novo para usar o assistente.' }, 401)

  // Esqueleto: prova que o SDK do Gemini carrega no Deno e que a sessão chega.
  // A conversa entra aqui na tarefa 5 do plano.
  const chave = Deno.env.get('GEMINI_API_KEY')
  if (!chave) return json({ erro: 'GEMINI_API_KEY não configurada.' }, 500)

  const ai = new GoogleGenAI({ apiKey: chave })

  return json({ ok: true, sdkCarregado: typeof ai.models.generateContent === 'function' })
})
