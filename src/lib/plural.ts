export function flexionar(quantidade: number, singular: string, formaPlural?: string): string {
  return quantidade === 1 ? singular : formaPlural ?? `${singular}s`
}

export function plural(quantidade: number, singular: string, formaPlural?: string): string {
  return `${quantidade} ${flexionar(quantidade, singular, formaPlural)}`
}
