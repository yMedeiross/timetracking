# Testes

Tudo roda com o Node, sem dependências (testado com o Node 26; precisa de `fetch` e `node:test` nativos). `npm test` executa `node --test`, que encontra `tests/*.test.mjs`.

| Arquivo | O que cobre | Precisa de |
|---|---|---|
| `core.test.mjs` | funções puras de `public/assets/js/core.js`: feriados, dias úteis, datas, KPIs, `fmtH`, `parseDur` | nada |
| `repetidos.test.mjs` | `chaveProc` e `repetidos` (processo lançado 2 ou mais vezes no mesmo dia) | as duas funções em `core.js`; sem elas, fica pulada |
| `api.test.mjs` | a API HTTP, conforme `docs/api.md` | servidor no ar com banco vazio e as variáveis abaixo; sem `TT_API`, fica pulada |
| `seguranca.test.mjs` | 2FA, sessão, cookies, limites de tentativa, IP atrás da Cloudflare, cabeçalhos, CSV, bibliotecas | PHP no PATH (ou `TT_PHP`) com openssl, mbstring e pdo_sqlite; sobe o próprio servidor. Sem isso, os testes de servidor ficam pulados |
| `roteiro-mobile.md` | roteiro de verificação no navegador em 375, 768 e 1280 px | navegador |

## Testes de unidade

```bash
npm test                               # tudo (a suíte da API fica pulada sem TT_API)
node --test tests/core.test.mjs        # um arquivo só
```

Teste marcado como `todo` é um defeito conhecido de `core.js`, registrado e ainda não corrigido: aparece no resumo, mas não derruba a execução.

## Testes da API

A suíte cria o próprio usuário, grava cerca de 2 mil registros e termina estourando o limite de tentativas de login. Por isso:

- rode só contra um servidor de desenvolvimento, **nunca contra produção**;
- o banco precisa estar **vazio** (sem nenhum usuário); zere o banco antes de cada execução;
- depois da execução, o IP de quem rodou fica bloqueado para login por 15 minutos naquele banco.

| Variável | Valor |
|---|---|
| `TT_API` | endereço da página, a pasta que contém `api/` (ex.: `http://localhost:8091/`) |
| `TT_SETUP_TOKEN` | o `setup_token` do `config.php` do servidor de teste (que também precisa de `chave_2fa`) |
| `TT_EXPORT_TOKEN` | o `export_token` do mesmo `config.php`; sem ela, só os testes de export com token ficam pulados |

```bash
# terminal 1: servidor de desenvolvimento com SQLite novo
php -S localhost:8091 scripts/dev-router.php

# terminal 2
TT_API=http://localhost:8091/ TT_SETUP_TOKEN=... TT_EXPORT_TOKEN=... node --test tests/api.test.mjs
```

No PowerShell:

```powershell
$env:TT_API = 'http://localhost:8091/'; $env:TT_SETUP_TOKEN = '...'; $env:TT_EXPORT_TOKEN = '...'
node --test tests/api.test.mjs
```

Os testes rodam em ordem e dependem uns dos outros (o usuário criado no início é usado até o fim). Se o primeiro grupo (`setup`) falhar com `403`, o banco não estava vazio.

## Roteiro no navegador

`roteiro-mobile.md` é um checklist numerado para conferir a interface em três larguras. Os itens mensuráveis trazem um trecho de uma linha para colar no console.
