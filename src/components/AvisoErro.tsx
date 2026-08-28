export function AvisoErro({ mensagem }: { mensagem: string }) {
  return (
    <div className="aviso erro">
      <span className="icone">!</span>
      <span>{mensagem}</span>
    </div>
  )
}
