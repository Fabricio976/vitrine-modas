import { mutate } from 'swr';

export function invalidarCatalogo() {
  mutate(
    (key) => typeof key === 'string' && key.startsWith('catalogo:')
  );
}

export function invalidarEstoque() {
  mutate(
    (key) => typeof key === 'string' && (
      key.startsWith('estoque:') ||
      key.startsWith('repor:') ||
      key.startsWith('vendidos:') ||
      key.startsWith('painel:')
    )
  );
}

export function invalidarVendas() {
  mutate(
    (key) => typeof key === 'string' && (
      key.startsWith('dia:') ||
      key.startsWith('painel:') ||
      key.startsWith('repor:') ||
      key.startsWith('vendidos:') ||
      key.startsWith('estoque:')
    )
  );
}

export function invalidarFiado() {
  mutate(
    (key) => typeof key === 'string' && key.startsWith('fiado:')
  );
}
