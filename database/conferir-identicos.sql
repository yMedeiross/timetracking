-- Só leitura: lançamentos idênticos ainda não removidos (mesma data, horário, processo e atividade).
-- Cada linha do resultado é um grupo; "copias" diz quantas vezes ele aparece. Resultado vazio = nenhum repetido.
SELECT data, inicio, fim, MIN(processo) AS processo, MIN(atividade) AS atividade, COUNT(*) AS copias
FROM entries
WHERE deleted = 0
GROUP BY user_id, data, inicio, fim,
  LOWER(REPLACE(REPLACE(REPLACE(REPLACE(processo, '.', ''), '-', ''), '/', ''), ' ', '')),
  LOWER(TRIM(atividade))
HAVING COUNT(*) > 1
ORDER BY data DESC, inicio;
