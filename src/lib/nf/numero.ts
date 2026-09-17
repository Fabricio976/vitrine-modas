export function numeroBr(txt: string): number | null {
  const limpo = txt.trim()
  if (!/^\d+(,\d+)?$|^\d{1,3}(\.\d{3})+(,\d+)?$|^\d+(\.\d+)?$/.test(limpo)) return null

  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo

  const n = Number(normalizado)
  return Number.isFinite(n) ? n : null
}
