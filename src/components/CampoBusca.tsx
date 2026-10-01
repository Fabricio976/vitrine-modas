import { IconeLupa } from './Icones'

export function CampoBusca({
  valor,
  aoMudar,
  placeholder,
}: {
  valor: string
  aoMudar: (valor: string) => void
  placeholder: string
}) {
  return (
    <div className="campo relative">
      <input
        className="entrada pl-10"
        placeholder={placeholder}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
      />
      <span
        className="glifo absolute left-[13px] top-1/2 -translate-y-1/2 w-[17px] h-[17px] text-txt3"
      >
        <IconeLupa width={17} height={17} />
      </span>
    </div>
  )
}
