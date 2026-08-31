import { criarClienteBrowser } from '@/lib/supabase/client'

/**
 * Veredito sobre a sessão no momento em que o app abre.
 *
 * 'sem-sessao' carrega o motivo porque o /login só pode mostrar "Sua sessão
 * expirou" quando havia sessão de verdade (motivo 'expirou') — para quem
 * nunca entrou neste aparelho (motivo 'ausente') aquele aviso seria mentira.
 *
 * 'indefinido' carrega o motivo em vez de virar um booleano porque 'rede' é
 * condição esperada (loja sem internet) e 'inesperado' é falha que precisa
 * aparecer. Nenhum dos dois pode ser confundido com 'sem-sessao': tratar
 * queda de internet como logout transformaria uma falha real num estado
 * plausível, indistinguível do verdadeiro.
 */
export type Veredito =
  | { estado: 'liberado' }
  | { estado: 'sem-sessao'; motivo: 'expirou' | 'ausente' }
  | { estado: 'indefinido'; motivo: 'rede' | 'inesperado'; erro: unknown }

/** Só o pedaço do cliente Supabase que o portão usa — o resto não interessa e atrapalharia o teste. */
export type LeitorSessao = {
  getSession(): Promise<{ data: { session: unknown | null }; error: unknown }>
}

/**
 * `isAuthRetryableFetchError` não é reexportado por `@supabase/supabase-js`, e
 * `@supabase/auth-js` é dependência transitiva (não declarada no
 * package.json). O helper oficial faz exatamente `error.name ===
 * 'AuthRetryableFetchError'`, então comparar o nome é a mesma checagem sem
 * depender de pacote que não declaramos.
 *
 * O default é 'inesperado', nunca 'sessao-morta': se um dia o Supabase
 * renomear um erro, o pior desfecho tem que ser "o app não expulsa ninguém e
 * mostra erro visível", jamais "expulsou por engano".
 */
export function classificarErroSessao(erro: unknown): 'rede' | 'sessao-morta' | 'inesperado' {
  const nome = (erro as { name?: unknown } | null)?.name
  if (nome === 'AuthRetryableFetchError') return 'rede'
  if (nome === 'AuthApiError' || nome === 'AuthSessionMissingError') return 'sessao-morta'
  return 'inesperado'
}

export async function verificar(leitor: LeitorSessao): Promise<Veredito> {
  const { data, error } = await leitor.getSession()

  // getSession() devolve a sessão renovada quando o refresh dá certo, e
  // devolve a sessão antiga (com error null) quando o refresh falha mas o
  // access token ainda está dentro da validade real — a tolerância é do
  // próprio auth-js. Sessão presente é sessão utilizável.
  if (data.session) return { estado: 'liberado' }

  // Sem sessão e sem erro: nunca houve login neste aparelho. Verificação
  // local e conclusiva, não depende de rede.
  if (!error) return { estado: 'sem-sessao', motivo: 'ausente' }

  const classe = classificarErroSessao(error)
  if (classe === 'sessao-morta') return { estado: 'sem-sessao', motivo: 'expirou' }
  return { estado: 'indefinido', motivo: classe === 'rede' ? 'rede' : 'inesperado', erro: error }
}

const TIMEOUT_PADRAO_MS = 3_000

/**
 * O portão existe para SERIALIZAR o refresh, não para bloquear tela.
 *
 * Sem ele, as 6 buscas simultâneas do painel viram 6 Server Actions, cada uma
 * com seu próprio createServerClient, todas tentando renovar o mesmo refresh
 * token ao mesmo tempo. O Supabase rotaciona refresh token; refresh
 * concorrente é exatamente o caso de reuso. O auth-js já serializa isso, mas
 * só dentro de um cliente do navegador — Server Actions não compartilham lock
 * nenhum. Por isso o ponto único fica aqui, antes das buscas saírem.
 */
export function criarPortao(leitor: LeitorSessao, timeoutMs = TIMEOUT_PADRAO_MS) {
  let emVoo: Promise<Veredito> | null = null
  let terminal: Veredito | null = null

  async function correr(): Promise<Veredito> {
    let cancelar: ReturnType<typeof setTimeout> | undefined
    const porTempo = new Promise<Veredito>((resolve) => {
      cancelar = setTimeout(
        () => resolve({
          estado: 'indefinido',
          motivo: 'rede',
          erro: new Error(`sessão não respondeu em ${timeoutMs}ms`),
        }),
        timeoutMs,
      )
    })

    try {
      const veredito = await Promise.race([verificar(leitor), porTempo])
      // Só 'liberado' é terminal de verdade. 'sem-sessao' PODE virar
      // 'liberado' sem reload de página inteira — o login roda numa Server
      // Action que termina em redirect('/'), que o Next App Router faz como
      // navegação client-side, sem recarregar o módulo JS. Cachear
      // 'sem-sessao' aqui prendia esse veredito velho pro resto da aba: quem
      // logava via /login continuava vendo "sem sessão" nas telas com SWR
      // até dar F5 na mão. Guardar sessão nula não custa rede (é leitura
      // local), então não tem motivo pra cachear — só 'indefinido' também
      // fica de fora, pelo motivo já documentado abaixo.
      if (veredito.estado === 'liberado') terminal = veredito
      return veredito
    } finally {
      clearTimeout(cancelar)
    }
  }

  return {
    aguardar(): Promise<Veredito> {
      if (terminal) return Promise.resolve(terminal)
      emVoo ??= correr().finally(() => { emVoo = null })
      return emVoo
    },
  }
}

let portaoDoApp: ReturnType<typeof criarPortao> | null = null

/** Instância única do app. Todo consumidor passa por aqui. */
export function aguardarSessao(): Promise<Veredito> {
  portaoDoApp ??= criarPortao({
    getSession: () => criarClienteBrowser().auth.getSession(),
  })
  return portaoDoApp.aguardar()
}
