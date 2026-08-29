// O zxing-wasm busca o .wasm de um CDN por padrao. O CSP do app so permite a
// propria origem, e um scanner que depende de CDN morre exatamente quando o
// wi-fi da loja cai — que e o cenario para o qual o modo offline existe.
// Copiar na instalacao (em vez de commitar o binario) mantem o arquivo em
// sincronia com a versao do pacote: atualizar a dependencia recopia sozinho.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)

// zxing-wasm so exporta seus entrypoints JS (exports fechado no package.json),
// entao o .wasm nao resolve por subpath direto — achamos a raiz do pacote a
// partir de um entrypoint que resolve, e montamos o caminho do binario a mao.
const entrypoint = require.resolve('zxing-wasm')
const raiz = entrypoint.slice(0, entrypoint.indexOf('zxing-wasm') + 'zxing-wasm'.length)
const origem = join(raiz, 'dist', 'reader', 'zxing_reader.wasm')
const destino = join(process.cwd(), 'public', 'zxing_reader.wasm')

mkdirSync(dirname(destino), { recursive: true })
copyFileSync(origem, destino)
console.log(`wasm copiado: ${destino}`)
