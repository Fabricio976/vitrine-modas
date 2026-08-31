-- Remove a margem padrao e o arredondamento configuraveis.
--
-- O preco de venda deixou de ser sugerido a partir de uma margem global:
-- na conferencia da nota o usuario informa o imposto pago por fora e a margem
-- daquela nota (a antecipacao do ICMS varia com a UF do emitente, entao um
-- valor unico nao servia), e na entrada manual o preco e sempre digitado.
--
-- O arredondamento tambem virou regra fixa no codigo (multiplo de 5, em
-- lib/preco.ts). As colunas ficariam sem nenhum leitor, e o check de
-- `arredondamento` passaria a listar opcoes que o sistema nao implementa mais
-- — um valor guardado que ninguem consulta e pior que coluna nenhuma, porque
-- parece configuracao viva.
--
-- `estoque_minimo` continua em uso (actions/relatorios.ts), entao a tabela fica.

alter table public.configuracoes
  drop column if exists margem_padrao,
  drop column if exists arredondamento;
