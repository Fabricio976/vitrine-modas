'use client'

import { useEffect, useRef, useState } from 'react'
import { obterDetector } from '@/lib/codigo-barras/decodificador'
import { criarAntiRepeticao } from '@/lib/codigo-barras/leitura'

type Props = {
  onLido: (codigo: string) => void
  onFechar: () => void
}

/**
 * O decodificador nao depende do modelo do aparelho — o WebAssembly viaja com
 * o app. O que depende do modelo e a OTICA: camera basica foca mal de perto e a etiqueta sai borrada.
 *
 */
const RESTRICOES_CAMERA: MediaTrackConstraints = {
  facingMode: 'environment',
  width: { ideal: 1280 },
  height: { ideal: 720 },
  // focusMode nao esta no tipo padrao do TS e o suporte varia por navegador;
  // como e `ideal` por natureza (constraint desconhecida e ignorada), o cast
  // e seguro e o pior caso e o foco automatico de sempre.
  ...({ focusMode: 'continuous' } as MediaTrackConstraints),
}

/**
 * A folha da camera. Devolve o codigo lido e sai de cena, nao sabe o que e
 * estoque, nao sabe o que e venda. Quem chama decide o que fazer com o numero,
 * e e por isso que o mesmo componente serve a entrada de arara e o balcao.
 */
export function LeitorCodigo({ onLido, onFechar }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    let vivo = true
    let stream: MediaStream | null = null
    let quadro = 0
    const passa = criarAntiRepeticao()

    async function iniciar() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: RESTRICOES_CAMERA })
        if (!vivo) { stream.getTracks().forEach((t) => t.stop()); return }

        const el = video.current
        if (!el) return
        el.srcObject = stream
        await el.play()

        const detector = await obterDetector()
        if (!vivo) return
        setCarregando(false)

        const procurar = async () => {
          if (!vivo || !video.current) return
          try {
            const achados = await detector.detect(video.current)
            for (const a of achados) {
              if (a.rawValue && passa(a.rawValue, performance.now())) {
                onLido(a.rawValue)
                return // uma leitura por abertura; quem chama reabre se quiser
              }
            }
          } catch {
            // Quadro ilegivel e rotina (foco, reflexo, movimento): tentar de
            // novo E o tratamento. Falha de camera e de decodificador ja
            // aconteceram antes daqui, no try de fora, e sao visiveis.
          }
          quadro = requestAnimationFrame(procurar)
        }
        quadro = requestAnimationFrame(procurar)
      } catch (e) {
        if (!vivo) return
        setCarregando(false)
        setErro(mensagemDeErro(e))
      }
    }

    iniciar()

    return () => {
      vivo = false
      cancelAnimationFrame(quadro)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onLido])

  return (
    <div className="leitor-camera">
      <div className="topo">
        <h4>Aponte para o código de barras</h4>
      </div>

      <div className="visor">
        {erro ? (
          <p className="aviso erro" style={{ margin: 16, maxWidth: 420 }}>
            <span className="icone">!</span>
            <span>{erro}</span>
          </p>
        ) : (
          <>
            <video ref={video} playsInline muted className="camera" />
            {carregando && <p className="status">Abrindo a câmera…</p>}
          </>
        )}
      </div>

      <div className="rodape">
        <button className="botao vazado" onClick={onFechar}>
          {erro ? 'Voltar e buscar na lista' : 'Cancelar'}
        </button>
      </div>
    </div>
  )
}

function mensagemDeErro(e: unknown): string {
  const nome = e instanceof Error ? e.name : ''
  if (nome === 'NotAllowedError') {
    return 'A câmera está bloqueada para este site. Libere nos ajustes do navegador, ou busque a peça na lista.'
  }
  if (nome === 'NotFoundError') {
    return 'Não encontrei uma câmera neste aparelho. Busque a peça na lista.'
  }
  return 'Não consegui abrir a câmera. Busque a peça na lista.'
}
