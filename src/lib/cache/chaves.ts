export const chaves = {
  catalogoMarcas: () => 'catalogo:marcas',
  catalogoTipos: () => 'catalogo:tipos',
  estoqueLista: () => 'estoque:lista',
  estoquePendentes: () => 'estoque:pendentes',
  diaVendasHoje: () => 'dia:vendas:hoje',
  diaVendasDoMes: (mesIso: string) => `dia:vendas:${mesIso}`,
  // Prefixo `dia:` de propósito: invalidarVendas() limpa por prefixo, e receber
  // um fiado agora mexe no total do mês tanto quanto uma venda nova.
  diaRecebimentosHoje: () => 'dia:recebimentos:hoje',
  diaRecebimentosDoMes: (mesIso: string) => `dia:recebimentos:${mesIso}`,
  painelResumo: (mesIso: string) => `painel:resumo:${mesIso}`,
  painelDiario: () => 'painel:diario',
  painelPorMarca: (mesIso: string) => `painel:marca:${mesIso}`,
  painelEvolucao: (mesesIso: string[]) => `painel:evolucao:${mesesIso.join(',')}`,
  reporParado: () => 'repor:parado',
  vendidosTop: () => 'vendidos:top',
  fiadoDevedores: () => 'fiado:devedores',
  fiadoExtrato: (clienteId: string) => `fiado:extrato:${clienteId}`
};
