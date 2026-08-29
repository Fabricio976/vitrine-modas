import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill'

// Formatos de varejo, e so eles. Cada formato a mais e trabalho por quadro e
// mais chance de falso positivo — a etiqueta de roupa e EAN-13 ou Code 128.
export const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'code_128'] as const

const NOME_WASM = '/zxing_reader.wasm'

let detector: Promise<BarcodeDetector> | null = null

/**
 * Carrega o decodificador sob demanda, uma vez por sessao.
 *
 * Sao ~1 MB de WebAssembly: carregar no boot faria toda tela do app pagar por
 * um recurso que so a camera usa. `locateFile` aponta para a copia local
 * porque o padrao do zxing-wasm e um CDN, que o CSP bloqueia e que nao existe
 * quando a loja esta sem internet.
 */
export function obterDetector(): Promise<BarcodeDetector> {
  detector ??= (async () => {
    await prepareZXingModule({
      overrides: { locateFile: () => NOME_WASM },
      fireImmediately: true,
    })
    return new BarcodeDetector({ formats: [...FORMATOS] })
  })()

  return detector
}
