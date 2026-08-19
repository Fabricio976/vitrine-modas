-- Dicionario de tipos de peca, pre-carregado.
--
-- O nome canonico e o que o funcionario ve na tela, entao vai acentuado.
-- Os aliases sao guardados normalizados (maiuscula, sem acento) porque a busca
-- e uma checagem de pertencimento no array contra public.normalizar(<termo da nota>).
insert into public.tipos_peca (nome, aliases) values
  ('Camiseta',   array['CAMISETA', 'CAMISA', 'CAM', 'T-SHIRT', 'TSHIRT', 'BABY LOOK']),
  ('Polo',       array['POLO', 'CAMISA POLO', 'CAMISETA POLO']),
  ('Regata',     array['REGATA', 'MACHAO']),
  ('Bermuda',    array['BERMUDA', 'BERMUDAS']),
  ('Boardshort', array['BOARDSHORT', 'BOARD SHORT', 'BOARD', 'BOARD OCEAN', 'SHORT PRAIA']),
  ('Calça',      array['CALCA', 'CALCAS', 'JEANS']),
  ('Short',      array['SHORT', 'SHORTS', 'SHORTINHO']),
  ('Blusa',      array['BLUSA', 'BLUSINHA']),
  ('Vestido',    array['VESTIDO']),
  ('Saia',       array['SAIA']),
  ('Moletom',    array['MOLETOM', 'BLUSA DE FRIO', 'CASACO']),
  ('Jaqueta',    array['JAQUETA']),
  ('Boné',       array['BONE', 'BONES', 'CAP']),
  ('Sunga',      array['SUNGA']),
  ('Biquíni',    array['BIQUINI']),
  ('Chinelo',    array['CHINELO', 'SANDALIA'])
on conflict do nothing;
