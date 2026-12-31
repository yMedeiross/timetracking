# Contrato da API

Este arquivo é a fonte da verdade entre a interface (`public/assets/js`) e o servidor (`public/api`). Mudança aqui precisa ser combinada antes: os dois lados dependem dele.

## Regras gerais

- Base: `api/`, relativa à página (o sistema pode ficar numa subpasta). Mesma origem, sem CORS.
- Corpo e resposta em JSON UTF-8. Datas `AAAA-MM-DD`, horas `HH:MM`.
- Autenticação em duas etapas: senha e código (TOTP). Só depois do código existe sessão.
- Sessão por cookie `HttpOnly`, `SameSite=Strict` e `Secure`, com o nome `__Host-TTSESSID` (numa subpasta, `TTSESSID`). Só em `localhost` o `Secure` e o prefixo são dispensados. Vale 30 dias a partir do login, ou 7 dias sem uso.
- Todo `POST` exige o cabeçalho `X-Requested-With: TimeTracking`. Sem ele: `403`.
- Erros: `{ "erro": "<codigo>", "mensagem": "<texto para a pessoa>" }`.

| Status | `erro` | Quando |
|---|---|---|
| 400 | `invalido` | corpo malformado ou campo fora da regra |
| 401 | `sessao` | sem sessão válida |
| 401 | `credenciais` | login ou senha errados |
| 401 | `codigo` | código do 2FA ou de recuperação errado ou já usado |
| 403 | `proibido` | cabeçalho ausente, token errado |
| 413 | `grande` | mais de 2000 registros num envio, ou corpo acima de 16 KB em `login`, `codigo` e `setup` |
| 429 | `tentativas` | 5 erros em 15 min: login (por IP e por login), código (por usuário) ou setup (por IP) |
| 500 | `interno` | falha do servidor (sem detalhes na resposta) |
| 500 | `config` | falta `chave_2fa` no `config.php`: ninguém entra |

## Modo demonstração

A interface chama `GET api/session` ao abrir. Ela só entra em modo demonstração (tudo no `localStorage`, com dados de exemplo e sem login) quando não existe servidor: arquivo aberto direto, ou `404`/`405`/`501` sem JSON (GitHub Pages, hospedagem sem PHP). Queda, erro do servidor ou falta de rede mostram o login com um aviso, nunca a demonstração.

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
Primeira etapa. Corpo: `{ "login": "…", "senha": "…" }`
- `200` `{ "etapa": "codigo" }`: falta o código do aplicativo
- `200` `{ "etapa": "cadastro", "segredo": "BASE32", "uri": "otpauth://totp/…" }`: primeiro acesso, falta cadastrar o aplicativo. O QR code é desenhado no próprio navegador
- `401` `credenciais`, `429` `tentativas`

O cookie recebido aqui só serve para `POST api/codigo`, por 10 minutos.

### `POST api/codigo`
Segunda etapa. Corpo: `{ "codigo": "123456", "trocar": false }`. `codigo` é o do aplicativo (6 dígitos) ou um de recuperação (`XXXX-XXXX-XXXX`).
- `200` igual a `GET api/session`: sessão aberta, com id novo. Traz também:
  - `"recuperacao": [10 códigos]` ao concluir um cadastro. É a única vez que aparecem
  - `"recuperacaoRestantes": 9` ao entrar com um código de recuperação
- `200` com `"etapa": "cadastro"`: código de recuperação com `"trocar": true` (celular perdido). O aplicativo antigo só deixa de valer quando o novo é confirmado; nesse momento todas as sessões abertas caem e os códigos de recuperação são trocados
- `401` `codigo`; `401` `sessao` (passou de 10 minutos: volta para a senha); `429` `tentativas`

TOTP da RFC 6238: SHA-1, 6 dígitos, 30 s, com tolerância de uma janela para cada lado. Cada código vale uma vez.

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

"Juntar planilhas" é um `sync` só com os lançamentos novos, os que têm versão mais recente na planilha e os que a pessoa pediu para trazer de volta. Nenhuma ação da interface remove o histórico inteiro: a única remoção é a de um registro por vez.

Planilha `.xlsx`: a coluna `ID` é o `id` e `Versão` é o `updatedAt`. Linha sem ID recebe um id calculado do conteúdo, então a mesma linha tem sempre o mesmo id.

### `GET api/export`
Para os backups. Não usa sessão: exige o cabeçalho `X-Export-Token` igual ao `export_token` do `config.php`.

- `200`
```jsonc
{
  "geradoEm": "2026-12-30T17:00:00-03:00",
  "usuarios": [
    { "login": "maria",
      "config": { "minimo": 120, "meta": 140, "nome": "Maria" },
      "entries": [ { "id": "…", "data": "…", "inicio": "…", "fim": "…", "horas": 1.5, "processo": "…", "atividade": "…", "subiu": false, "updatedAt": 1798679470481 } ],
      "folgas": [ { "data": "…", "motivo": "…" } ] }
  ]
}
```
Só registros não removidos, ordenados por data e início.

### `POST api/setup`
Cria o primeiro usuário. Só funciona enquanto a tabela `users` está vazia.

Corpo: `{ "token": "<setup_token do config.php>", "login": "…", "senha": "…" }` (senha com 10+ caracteres)
- `201`, `403` `proibido` (token errado ou já existe usuário)

## Detalhes que fecham o contrato

- **Confirmação do sync**: a resposta traz tudo com `rev > since` e também a versão guardada de todo registro enviado que perdeu o conflito, mesmo com `rev <= since`. Em qualquer `200`, o cliente tira da fila o que mandou naquele pedido.
- **`rev`**: contador por usuário; só anda quando algo é gravado. Um `since` maior que o `rev` do servidor (banco restaurado) vale como 0: volta tudo.
- **Config**: mesma regra de conflito. Antes da primeira gravação: `{ "minimo": 120, "meta": 140, "nome": "", "updatedAt": 0 }`.
- **Tipos estritos** na resposta: `subiu` e `deleted` booleanos, `updatedAt` número. Banco em `utf8mb4`.
- **Limite de 2000**: conta `entries` + `folgas` do pedido; o `413` vem antes da validação. O cliente envia filas grandes em lotes de até 1000.
- **Login**: após 5 erros em 15 min, a 6ª tentativa em diante recebe `429`, por IP ou por login. Login certo zera o contador daquele login. Enquanto bloqueado, até a senha certa recebe `429`.
- **Validação** (`400 invalido`): data inexistente no calendário, hora fora de `00:00`–`23:59`, campo obrigatório ausente, tipo errado, `processo` ou `atividade` só com espaços, `motivo` acima de 200, `nome` acima de 40, `minimo`/`meta` fora de 1–744. `entries`, `folgas` e `config` podem ser omitidos do corpo.
- **Precedência**: cabeçalho ausente (`403`) antes de sessão (`401`). Rota inexistente: `404` `rota`. Método errado: `405` `metodo`. `logout` sem sessão: `204`.
- **Setup**: `201` `{ "ok": true }`, sem criar sessão. `login` em `[a-z0-9._-]{3,40}`. Senha curta: `400 invalido`.
- **Export**: `folgas` por data, `usuarios` por login, `horas` com 2 casas, `updatedAt` em cada lançamento.

## Fora da web

- `php public/api/cron.php` — só linha de comando (cron do cPanel). Grava o snapshot diário e envia o e-mail com CSV e JSON.
- Desenvolvimento local: `php -S localhost:8080 scripts/dev-router.php`, servindo `public/` e encaminhando `api/*` para `public/api/index.php`, com SQLite.
- Em produção, `public/api/.htaccess` encaminha `api/*` para `index.php` e bloqueia acesso direto a `config.php` e `lib/`.

## Lançamentos duplicados

- A chave no banco é `(user_id, id)`: reenviar o mesmo lançamento nunca cria outra linha.
- A tela avisa antes de salvar um lançamento idêntico (mesma data, horário, processo e atividade), mostra os que já existem e só remove o que a pessoa escolher.
- `database/conferir-identicos.sql` lista os idênticos direto no banco. É uma consulta só de leitura.
