import { NextResponse, type NextRequest } from 'next/server'
import { criarClienteServidor } from '@/lib/supabase/server'
import { paraCsv } from '@/lib/csv'
import { dataNaLoja } from '@/lib/data'

// Lista fechada: um nome de tabela vindo direto da query string seria porta
// aberta para qualquer coisa que a sessão consegue ler.
const TABELAS = [
  'marcas', 'tipos_peca', 'itens_estoque', 'vendas', 'venda_itens', 'movimentos_estoque',
] as const

export async function GET(request: NextRequest) {
  const supabase = await criarClienteServidor()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new NextResponse('Não autorizado', { status: 401 })

  const tabela = request.nextUrl.searchParams.get('tabela') ?? ''
  if (!(TABELAS as readonly string[]).includes(tabela)) {
    return new NextResponse('Tabela inválida', { status: 400 })
  }

  const { data, error } = await supabase.from(tabela).select('*')
  if (error) {
    console.error('exportar:', error.message)
    return new NextResponse('Falha ao exportar', { status: 500 })
  }

  const csv = paraCsv((data ?? []) as Record<string, unknown>[])

  return new NextResponse(`﻿${csv}`, {
    headers: {
      // O BOM faz o Excel em pt-BR abrir o acento certo em vez de mostrar
      // "CAMISETA BÃSICA".
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="vitrine-${tabela}-${dataNaLoja()}.csv"`,
    },
  })
}
