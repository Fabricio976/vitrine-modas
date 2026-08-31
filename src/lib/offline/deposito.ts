// IndexedDB cru, sem biblioteca: sao ~5 operacoes e uma dependencia nova nao se
// paga. Este arquivo e so I/O — toda decisao mora em fila.ts, que tem teste.

import type { VendaNaFila } from '@/lib/offline/fila'
import type { VinculoNaFila } from '@/lib/offline/vinculos'

const BANCO = 'vitrine-offline'
// v2: lojas de codigos de barras e da fila de vinculos. Sem subir a versao, o
// onupgradeneeded nao roda em quem ja abriu o app antes e as lojas novas nunca
// nascem — quebra so em aparelho ja usado, nunca no seu.
const VERSAO = 2
const CATALOGO = 'catalogo'
const CLIENTES = 'clientes'
const FILA = 'fila'
const CODIGOS = 'codigos'
const VINCULOS = 'vinculos'

export type LinhaCatalogo = {
  id: string
  marca: string
  tipo: string
  modelo: string | null
  tamanho: string | null
  preco: number
  saldo: number
}

export type ClienteLocal = {
  id: string
  nome: string
  telefone: string | null
  saldo: number
}

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(BANCO, VERSAO)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(CATALOGO)) db.createObjectStore(CATALOGO, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(CLIENTES)) db.createObjectStore(CLIENTES, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(FILA)) db.createObjectStore(FILA, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(CODIGOS)) db.createObjectStore(CODIGOS, { keyPath: 'codigo' })
      if (!db.objectStoreNames.contains(VINCULOS)) db.createObjectStore(VINCULOS, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function transacao<T>(
  loja: string,
  modo: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return abrir().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(loja, modo)
        const req = fn(tx.objectStore(loja))
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
        tx.oncomplete = () => db.close()
      }),
  )
}

async function trocarTudo(loja: string, linhas: object[]): Promise<void> {
  const db = await abrir()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(loja, 'readwrite')
    const store = tx.objectStore(loja)
    store.clear()
    for (const l of linhas) store.put(l)
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => reject(tx.error)
  })
}

/** Substitui o retrato inteiro. Chamado sempre que houver internet. */
export async function salvarCatalogo(linhas: LinhaCatalogo[], clientes: ClienteLocal[]): Promise<void> {
  await trocarTudo(CATALOGO, linhas)
  await trocarTudo(CLIENTES, clientes)
}

export function lerCatalogo(): Promise<LinhaCatalogo[]> {
  return transacao<LinhaCatalogo[]>(CATALOGO, 'readonly', (s) => s.getAll() as IDBRequest<LinhaCatalogo[]>)
}

export function lerClientes(): Promise<ClienteLocal[]> {
  return transacao<ClienteLocal[]>(CLIENTES, 'readonly', (s) => s.getAll() as IDBRequest<ClienteLocal[]>)
}

/**
 * Baixa o saldo do retrato local logo apos a venda offline. Sem isto, vender
 * duas vezes a mesma ultima peca offline pareceria possivel na tela.
 */
export async function baixarSaldoLocal(itemId: string, quantidade: number): Promise<void> {
  const db = await abrir()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(CATALOGO, 'readwrite')
    const store = tx.objectStore(CATALOGO)
    const req = store.get(itemId)
    req.onsuccess = () => {
      const linha = req.result as LinhaCatalogo | undefined
      if (linha) store.put({ ...linha, saldo: linha.saldo - quantidade })
    }
    tx.oncomplete = () => { db.close(); resolve() }
    tx.onerror = () => reject(tx.error)
  })
}

export async function enfileirar(venda: VendaNaFila): Promise<void> {
  await transacao(FILA, 'readwrite', (s) => s.put(venda))
}

export function lerFila(): Promise<VendaNaFila[]> {
  return transacao<VendaNaFila[]>(FILA, 'readonly', (s) => s.getAll() as IDBRequest<VendaNaFila[]>)
}

export async function atualizarNaFila(venda: VendaNaFila): Promise<void> {
  await transacao(FILA, 'readwrite', (s) => s.put(venda))
}

export async function removerDaFila(id: string): Promise<void> {
  await transacao(FILA, 'readwrite', (s) => s.delete(id))
}

export function contarFila(): Promise<number> {
  return transacao<number>(FILA, 'readonly', (s) => s.count())
}

export type CodigoLocal = {
  codigo: string
  itemId: string
}

/** Substitui o retrato inteiro de códigos. */
export async function salvarCodigos(codigos: CodigoLocal[]): Promise<void> {
  await trocarTudo(CODIGOS, codigos)
}

export function lerCodigo(codigo: string): Promise<CodigoLocal | undefined> {
  return transacao<CodigoLocal | undefined>(CODIGOS, 'readonly', (s) => s.get(codigo))
}

export async function enfileirarVinculo(v: VinculoNaFila): Promise<void> {
  await transacao(VINCULOS, 'readwrite', (s) => s.put(v))
}

export function lerFilaVinculos(): Promise<VinculoNaFila[]> {
  return transacao<VinculoNaFila[]>(VINCULOS, 'readonly', (s) => s.getAll() as IDBRequest<VinculoNaFila[]>)
}

export async function removerVinculoDaFila(id: string): Promise<void> {
  await transacao(VINCULOS, 'readwrite', (s) => s.delete(id))
}

/** Guarda o código localmente na hora do aprendizado, para a próxima bipada já achar. */
export async function guardarCodigo(c: CodigoLocal): Promise<void> {
  await transacao(CODIGOS, 'readwrite', (s) => s.put(c))
}

/** Apaga um vínculo local que o servidor contradisse. */
export async function removerCodigoLocal(codigo: string): Promise<void> {
  await transacao(CODIGOS, 'readwrite', (s) => s.delete(codigo))
}
