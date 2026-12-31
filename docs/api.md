# Contrato da API

Este arquivo é a fonte da verdade entre a interface (`public/assets/js`) e o servidor (`public/api`). Mudança aqui precisa ser combinada antes: os dois lados dependem dele.

## Regras gerais

- Base: `api/`, relativa à página (o sistema pode ficar numa subpasta). Mesma origem, sem CORS.
- Corpo e resposta em JSON UTF-8. Datas `AAAA-MM-DD`, horas `HH:MM`.
- Autenticação por cookie de sessão (`HttpOnly`, `SameSite=Lax`, `Secure` quando em HTTPS).
- Todo `POST` exige o cabeçalho `X-Requested-With: TimeTracking`. Sem ele: `403`.
- Erros: `{ "erro": "<codigo>", "mensagem": "<texto para a pessoa>" }`.

| Status | `erro` | Quando |
|---|---|---|
| 400 | `invalido` | corpo malformado ou campo fora da regra |
| 401 | `sessao` | sem sessão válida |
| 401 | `credenciais` | login ou senha errados |
| 403 | `proibido` | cabeçalho ausente, token errado |
| 413 | `grande` | mais de 2000 registros num envio |
| 429 | `tentativas` | 5 logins errados em 15 min (por IP e por login) |
| 500 | `interno` | falha do servidor (sem detalhes na resposta) |

## Modo demonstração

A interface chama `GET api/session` ao abrir. Se a resposta não for JSON com status 200 ou 401 (arquivo aberto direto, GitHub Pages, servidor sem PHP), ela entra em modo demonstração: tudo fica só no `localStorage`, com dados de exemplo, sem tela de login.

## Tipos

```jsonc
// Lançamento
{
  "id": "uuid",              // gerado no cliente; [A-Za-z0-9-]{8,64}
  "data": "2026-12-30",
  "inicio": "09:00",
  "fim": "10:30",            // fim > inicio
  "processo": "0001234-56.2026.8.26.0100",   // 1 a 120 caracteres
  "atividade": "Peticionamento",              // 1 a 300 caracteres
  "subiu": false,
  "updatedAt": 1798679470481, // ms, relógio do cliente, no momento da alteração
  "deleted": false            // true = removido (o registro continua existindo)
}
// "horas" não trafega: é sempre (fim - inicio) / 60.

// Folga (chave = data)
{ "data": "2026-12-31", "motivo": "Ponte", "updatedAt": 1798679470481, "deleted": false }

// Config do usuário
{ "minimo": 120, "meta": 140, "nome": "Maria", "updatedAt": 1798679470481 }

// Instância (white label; vem de config.php, só leitura)
{ "nomeApp": "Time Tracking", "atividades": ["Peticionamento", "Análise dos autos"] }
```

## Rotas

### `GET api/session`
- `200` `{ "user": { "id": 1, "login": "maria" }, "instancia": { … } }`
- `401` `sessao`

### `POST api/login`
Corpo: `{ "login": "…", "senha": "…" }`
- `200` igual a `GET api/session`
- `401` `credenciais`, `429` `tentativas`

### `POST api/logout`
- `204`

### `POST api/sync`
Única rota de dados. Envia o que mudou no aparelho e recebe o que mudou no servidor.

Corpo:
```jsonc
{
  "since": 0,          // último "rev" recebido; 0 = quero tudo
  "entries": [ … ],    // lançamentos alterados no aparelho (pode ser [])
  "folgas": [ … ],
  "config": null       // ou o objeto de config, se mudou
}
```

Regra de conflito, por registro: grava se `updatedAt` recebido for maior ou igual ao guardado; senão ignora o recebido. `updatedAt` acima de agora + 5 min é rebaixado para agora. Tudo numa transação.

Resposta `200`:
```jsonc
{
  "rev": 42,           // contador do servidor; o cliente guarda e manda como "since"
  "entries": [ … ],    // tudo com rev > since, já com o resultado do conflito, inclusive deleted
  "folgas": [ … ],
  "config": { … }      // sempre presente
}
```

O cliente aplica a resposta por cima do estado local (por `id` / `data`) e descarta os `deleted`. Como a resposta inclui os registros que ele acabou de mandar, serve de confirmação: só então a fila local é esvaziada.

"Usar Arquivo" (trocar tudo por uma planilha) é um `sync` com os lançamentos atuais marcados `deleted` mais os importados.

### `GET api/export`
Para os backups. Não usa sessão: exige o cabeçalho `X-Export-Token` igual ao `export_token` do `config.php`.

- `200`
```jsonc
{
  "geradoEm": "2026-12-30T17:00:00-03:00",
  "usuarios": [
    { "login": "maria",
      "config": { "minimo": 120, "meta": 140, "nome": "Maria" },
      "entries": [ { "id": "…", "data": "…", "inicio": "…", "fim": "…", "horas": 1.5, "processo": "…", "atividade": "…", "subiu": false } ],
      "folgas": [ { "data": "…", "motivo": "…" } ] }
  ]
}
```
Só registros não removidos, ordenados por data e início.

### `POST api/setup`
Cria o primeiro usuário. Só funciona enquanto a tabela `users` está vazia.

Corpo: `{ "token": "<setup_token do config.php>", "login": "…", "senha": "…" }` (senha com 10+ caracteres)
- `201`, `403` `proibido` (token errado ou já existe usuário)

## Fora da web

- `php public/api/cron.php` — só linha de comando (cron do cPanel). Grava o snapshot diário e envia o e-mail com CSV e JSON.
- Desenvolvimento local: `php -S localhost:8080 scripts/dev-router.php`, servindo `public/` e encaminhando `api/*` para `public/api/index.php`, com SQLite.
- Em produção, `public/api/.htaccess` encaminha `api/*` para `index.php` e bloqueia acesso direto a `config.php` e `lib/`.
