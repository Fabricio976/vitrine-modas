export const chaves = {
  catalogoMarcas: () => 'catalogo:marcas',
  catalogoTipos: () => 'catalogo:tipos',
  catalogoConfig: () => 'catalogo:config',
  estoqueLista: () => 'estoque:lista',
  estoquePendentes: () => 'estoque:pendentes',
  diaVendasHoje: () => 'dia:vendas:hoje',
  diaVendasDoMes: (mesIso: string) => `dia:vendas:${mesIso}`,
  painelResumo: (mesIso: string) => `painel:resumo:${mesIso}`,
  painelDiario: () => 'painel:diario',
  painelPorMarca: (mesIso: string) => `painel:marca:${mesIso}`,
  painelEvolucao: (mesesIso: string[]) => `painel:evolucao:${mesesIso.join(',')}`,
  reporBaixo: () => 'repor:baixo',
  reporParado: () => 'repor:parado',
  vendidosTop: () => 'vendidos:top',
  fiadoDevedores: () => 'fiado:devedores',
  fiadoExtrato: (clienteId: string) => `fiado:extrato:${clienteId}`
};
