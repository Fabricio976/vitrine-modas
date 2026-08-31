// Guarda a CASCA do app (HTML, JS, CSS) para ele abrir com o wi-fi caido.
// Dados nunca sao guardados aqui: estoque e venda moram no IndexedDB, que o
// app controla. Um saldo velho vindo de cache HTTP seria invisivel e mentiroso.
const CACHE = 'vitrine-casca-v2'
const ESSENCIAL = ['/', '/manifest.webmanifest', '/icone-192.png', '/icone-512.png', '/zxing_reader.wasm']

self.addEventListener('install', (event) => {
  // Cada URL por conta propria, nao addAll: addAll falha tudo-ou-nada, entao
  // uma unica entrada quebrada (uma pagina que ainda nao existe, um icone
  // renomeado) derrubaria a instalacao inteira do service worker.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        Promise.all(
          ESSENCIAL.map((url) =>
            fetch(url)
              .then((resp) => (resp.ok ? c.put(url, resp) : null))
              .catch(() => null),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)

  // Supabase e as rotas de API NUNCA passam pelo cache. Servir uma resposta
  // velha aqui seria o app mostrar estoque que nao existe mais.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  // Navegacao: rede primeiro (para pegar deploy novo), cache como rede de
  // seguranca. E o que faz o app abrir em vez de mostrar o dinossauro.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          // resp.redirected: a navegacao foi redirecionada (ex.: sessao
          // expirada mandando para /login). Cachear esse conteudo sob a
          // chave da URL original ('/') envenenaria o fallback offline com
          // a tela de login em vez da tela de vendas.
          if (resp.ok && !resp.redirected) {
            const copia = resp.clone()
            caches.open(CACHE).then((c) => c.put(req, copia))
          }
          return resp
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('/'))),
    )
    return
  }

  // O .wasm do leitor mora em public/, fora de /_next/static/, entao nao cai
  // na regra abaixo. Sem esta, a primeira bipada depois do wi-fi cair tentaria
  // baixar 1 MB e falharia — exatamente quando o offline deveria salvar.
  if (url.pathname === '/zxing_reader.wasm') {
    event.respondWith(
      caches.match(req).then(
        (cacheado) =>
          cacheado ||
          fetch(req).then((resp) => {
            const copia = resp.clone()
            caches.open(CACHE).then((c) => c.put(req, copia))
            return resp
          }),
      ),
    )
    return
  }

  // Build do Next tem hash no nome: mesmo URL = mesmo conteudo, para sempre.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(req).then(
        (cacheado) =>
          cacheado ||
          fetch(req).then((resp) => {
            const copia = resp.clone()
            caches.open(CACHE).then((c) => c.put(req, copia))
            return resp
          }),
      ),
    )
  }
})
