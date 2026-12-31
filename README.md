<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-fundo-escuro.svg">
    <img src="docs/images/logo-fundo-claro.svg" alt="Time Tracking" width="420">
  </picture>
</h1>

<p><b>Controle de horas para profissionais PJ, com metas mensais, dashboard e sincronização entre aparelhos.</b><br>
Projeto full stack em PHP, MySQL e JavaScript puro, da interface à publicação em cPanel.</p>

<p>
  <img alt="PHP" src="https://img.shields.io/badge/PHP-777BB4?style=flat-square&logo=php&logoColor=white">
  <img alt="MySQL" src="https://img.shields.io/badge/MySQL-4479A1?style=flat-square&logo=mysql&logoColor=white">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black">
  <img alt="HTML5" src="https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white">
  <img alt="CSS3" src="https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css&logoColor=white">
  <img alt="cPanel" src="https://img.shields.io/badge/cPanel-FF6C2C?style=flat-square&logo=cpanel&logoColor=white">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white">
</p>

<p>
  <img alt="Testes automatizados" src="https://img.shields.io/badge/testes-automatizados-2EA44F?style=flat-square">
  <img alt="Login com 2FA obrigatório" src="https://img.shields.io/badge/login-2FA%20obrigat%C3%B3rio-F05D32?style=flat-square">
  <img alt="Status: publicado" src="https://img.shields.io/badge/status-publicado-2EA44F?style=flat-square">
</p>

<p>
  <a href="#-sobre-o-projeto">Sobre</a> ·
  <a href="#-funcionalidades">Funcionalidades</a> ·
  <a href="#-arquitetura">Arquitetura</a> ·
  <a href="#-segurança">Segurança</a> ·
  <a href="#-publicação">Publicação</a> ·
  <a href="#-como-usar">Como usar</a>
</p>

<p><a href="https://ymedeiross.github.io/timetracking/"><b>▶️ Testar a demonstração online</b></a><br>
<sub>Sem login, com dados fictícios guardados só no seu navegador.</sub></p>

</div>

<p align="center"><a href="https://ymedeiross.github.io/timetracking/"><img src="docs/images/dashboard.png" alt="Dashboard do Time Tracking, com horas do mês, metas, calendário e gráfico da semana" width="100%"></a></p>

<details>
<summary><b>📑 Índice</b></summary>

- [💡 Sobre o projeto](#-sobre-o-projeto)
- [🌟 Funcionalidades](#-funcionalidades)
- [🧰 Tecnologias](#-tecnologias)
- [🔎 Arquitetura](#-arquitetura)
- [🔒 Segurança](#-segurança)
- [🚀 Publicação](#-publicação)
- [⚡ Otimização](#-otimização)
- [🧠 Decisões técnicas](#-decisões-técnicas)
- [📍 Próximos passos](#-próximos-passos)
- [🏠 Como usar](#-como-usar)
- [👤 Autor](#-autor)

</details>

## 💡 Sobre o projeto

Quem trabalha por hora precisa registrar cada atividade e saber, a qualquer momento, quanto falta para fechar o mês. Em planilha, isso funciona até o mês apertar: fica difícil saber se o ritmo está bom, quanto repor depois de uma folga ou se o mesmo processo foi lançado duas vezes.

O **Time Tracking** nasceu dessa necessidade real e responde a essas perguntas na hora, no computador e no celular.

> [!NOTE]
> **Situação atual:** sistema funcional e publicado em hospedagem real, com login em duas etapas e testes de segurança. Novas melhorias estão em desenvolvimento.

## 🌟 Funcionalidades

| | |
|---|---|
| **⏰ Registro rápido**<br>Data, horário, processo e atividade, com atalhos de duração e sugestões do que já foi usado. | **🎯 Meta que se ajusta**<br>Calcula feriados, aceita folgas e redistribui as horas pelos dias úteis restantes. |
| **📊 Dashboard**<br>Horas feitas contra o mínimo e a meta, média necessária, horas a repor, calendário e gráfico da semana. | **🔔 Menos erros**<br>Avisa quando horários se sobrepõem e destaca processos repetidos no dia e no mês, com filtros por processo e período. |
| **📱 Celular e computador**<br>O layout se adapta à tela. Com o sistema já aberto, dá para lançar sem internet e enviar depois. | **📗 Dados portáteis**<br>Baixa o mês em Excel e junta planilhas sem duplicar, com um resumo antes de confirmar. |

### 🎬 Telas do sistema

<p align="center"><img src="docs/images/lancar.png" alt="Tela de lançamento de horas, com o formulário e a lista do dia" width="100%"></p>

<p align="center">
  <img src="docs/images/celular-lancar.png" alt="Lançamento de horas no celular" width="38%">
  &nbsp;&nbsp;
  <img src="docs/images/celular-dashboard.png" alt="Dashboard no celular" width="38%">
</p>

<p align="center"><sub>Imagens com dados fictícios.</sub></p>

## 🧰 Tecnologias

| Camada | O que foi usado |
|---|---|
| 🎨 **Front-end** | HTML5, CSS3 e JavaScript, sem framework |
| 🔧 **Back-end** | PHP 7.3+, API em JSON, PDO |
| 💾 **Banco de dados** | MySQL / MariaDB em produção, SQLite em desenvolvimento |
| 🌐 **Infraestrutura** | Apache, cPanel, FTPS, cron |
| 🧪 **Ferramentas** | Node.js (testes e publicação), Google Apps Script (backup), Git |

## 🔎 Arquitetura

```mermaid
flowchart LR
    A["Navegador<br/>HTML, CSS, JS"] <-->|"JSON por HTTPS"| B["API PHP"]
    A --- C[("Cache local<br/>e fila de envio")]
    B <-->|PDO| D[("MySQL")]
    E["Cron diário"] --> D
    E --> F["Backup por e-mail"]
    G["Google Apps Script"] --> B
    G --> H["Backup no Google Drive"]
```

1. Cada alteração é gravada primeiro no navegador, então a tela responde sem esperar o servidor.
2. As alterações entram em uma fila e seguem em lotes para a API.
3. O servidor valida tudo, grava em uma única transação e devolve só o que mudou desde a última sincronização.
4. Se o mesmo registro foi alterado em dois aparelhos, vale a versão mais recente.

O contrato entre a interface e o servidor está documentado em [docs/api.md](docs/api.md).

## 🔒 Segurança

O sistema guarda números de processo e descrições de trabalho, por isso a segurança foi tratada como requisito e não como etapa final.

| Risco | Como o sistema se protege |
|---|---|
| 💉 **SQL Injection** | Consultas preparadas com PDO, sem emulação, e validação rígida de cada campo |
| 🧩 **XSS** | Textos escapados antes de ir para a tela e Content Security Policy que só aceita scripts do próprio site |
| 🍪 **Roubo de sessão** | Cookies `HttpOnly`, `Secure` e `SameSite=Strict`, com troca do identificador a cada etapa do login |
| 🔁 **CSRF** | Cabeçalho próprio obrigatório em toda requisição de escrita, somado ao `SameSite` |
| 🔑 **Vazamento de senhas** | Hash com bcrypt; a senha nunca é guardada |
| 📱 **Senha descoberta** | 2FA obrigatório por aplicativo autenticador (TOTP), com bloqueio de reuso do código |
| 🚫 **Força bruta** | Limite de tentativas com bloqueio temporário, na senha e no 2FA |
| 👥 **Descoberta de usuários** | A mesma mensagem de erro e o mesmo cálculo de hash, exista ou não o login |
| 💾 **Vazamento do banco** | Segredo do 2FA cifrado com AES-256-GCM e códigos de recuperação guardados só como hash |
| 📂 **Exposição de arquivos** | Configuração, código interno e arquivos ocultos bloqueados no Apache; credenciais fora do Git |
| 📄 **Fórmulas em planilhas** | Textos exportados nunca são executados como fórmula |

### 🧪 Testes de ataque

Antes da publicação, o sistema passou por uma revisão de segurança própria, com ataques simulados contra a aplicação em PHP real e banco de teste:

| Teste | Resultado |
|---|---|
| Comandos SQL no login e nos lançamentos | ✅ Login recusado; nos lançamentos, o comando é guardado como texto comum |
| HTML e scripts em processo, atividade, folga e nome | ✅ Aparecem como texto, nada é executado |
| Acesso aos dados só com a senha, sem o segundo fator | ✅ Recusado |
| Reuso de um código 2FA ou de recuperação | ✅ Recusado |
| Cookie anterior ao segundo fator, usado depois do login | ✅ Recusado |
| Um usuário tentando acessar os dados de outro | ✅ Sem acesso |
| Tentativas seguidas de senha | ✅ Bloqueio temporário |
| Requisição de escrita sem o cabeçalho exigido | ✅ Recusada |

O gerador de códigos do 2FA também foi conferido com vetores oficiais da RFC 6238. A suíte tem mais de 160 testes automatizados, entre regras de negócio, API e segurança.

## 🚀 Publicação

O sistema foi publicado em uma hospedagem compartilhada real, sem acesso root nem Docker, que é o cenário de muitas pequenas empresas.

- 🧭 **cPanel:** subdomínio, conta FTP restrita à pasta do sistema, banco MySQL e suporte a tarefas agendadas.
- 🐬 **MySQL:** estrutura em [database/schema.sql](database/schema.sql), com índices, `utf8mb4` e migrações versionadas, importada pelo phpMyAdmin.
- 📤 **FTP automatizado:** o [script de publicação](scripts/deploy.mjs) usa conexão criptografada (FTPS), compara o SHA-256 de cada arquivo e envia só o que mudou. Tem modo de simulação e nunca toca na configuração do servidor.
- 🪶 **Apache:** HTTPS forçado, cabeçalhos de segurança, regras de cache e bloqueio de arquivos sensíveis por `.htaccess`.
- 📦 **Backups:** cópia diária no banco por 90 dias, envio por e-mail e uma rotina opcional que copia tudo para o Google Drive a cada 3 dias.

## ⚡ Otimização

A primeira versão era um único arquivo HTML com estilos, scripts e fontes embutidos. Era prática para abrir com dois cliques, mas o navegador baixava tudo de novo a cada mudança.

| | Primeira versão | Versão atual |
|---|---|---|
| Arquivo HTML | 172,7 KB | **17,2 KB (90% menor)** |
| Fontes | embutidas em Base64 | WOFF2 separadas, com cache de 1 ano |
| CSS e JavaScript | dentro do HTML | arquivos por responsabilidade, revalidados a cada visita |

CSS, scripts e fontes agora são carregados à parte e aproveitados pelo cache. A sincronização também trafega só as diferenças, e não a base inteira.

## 🧠 Decisões técnicas

- **Sem framework:** o escopo cabe em PHP e JavaScript puros. Isso elimina a etapa de build e roda em qualquer hospedagem com PHP.
- **Local primeiro:** gravar no navegador antes do servidor evita perder lançamentos quando a internet cai.
- **Exclusão lógica:** registros removidos continuam marcados no banco, para que a remoção chegue aos outros aparelhos.
- **Regras de negócio isoladas:** cálculos de feriados, metas e sincronização são funções puras, testadas sem navegador.

## 📍 Próximos passos

- [ ] Minificar CSS e JavaScript e ativar a compressão no servidor
- [ ] Tela para editar metas, feriados e atividades
- [ ] Adicionar vídeo de demonstração

## 🏠 Como usar

### 👀 Ver a demonstração

**[Abrir a demonstração online](https://ymedeiross.github.io/timetracking/)**: não exige instalação nem login. O sistema abre com dados fictícios, guardados só no navegador.

Para rodar a mesma demonstração no seu computador, com Python 3:

```bash
git clone https://github.com/yMedeiross/timetracking.git
cd timetracking
python -m http.server 8080 --directory public
```

Acesse `http://localhost:8080`.

### 🔧 Instalação completa

<details>
<summary><b>Rodar com login e banco de dados</b></summary>

Precisa de PHP 7.3 ou mais novo, com as extensões `pdo_sqlite`, `openssl` e `mbstring`.

1. Copie `public/api/config.example.php` para `public/api/config.php`.
2. Em `db`, troque `driver` para `sqlite` e informe em `arquivo` um caminho fora da pasta `public`.
3. Preencha `setup_token` e `chave_2fa` com valores diferentes, gerados assim:

   ```bash
   php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
   ```

4. Inicie o servidor:

   ```bash
   php -S localhost:8080 scripts/dev-router.php
   ```

5. Em outro terminal, crie o primeiro usuário (precisa de Node.js; o login e a senha são pedidos na tela):

   ```bash
   node scripts/criar-usuario.mjs http://localhost:8080 public/api/config.php
   ```

6. Acesse `http://localhost:8080`, entre e leia o QR code com o aplicativo autenticador.

</details>

<details>
<summary><b>Rodar os testes</b></summary>

Precisa de Node.js 22 ou mais novo.

```bash
npm test
```

Os testes de segurança precisam do PHP instalado, e os da API, de um servidor local no ar. Sem isso, são pulados. O passo a passo está em [tests/README.md](tests/README.md).

</details>

<details>
<summary><b>Estrutura do projeto</b></summary>

```
public/            o que vai para o servidor
  index.html       interface
  assets/          estilos, scripts, fontes e bibliotecas
  api/             API em PHP
database/          estrutura do banco e migrações
scripts/           publicação por FTP, servidor local e backup
tests/             testes automatizados e roteiro para celular
docs/              contrato da API
```

</details>

## 👤 Autor

Desenvolvido por **Vinicius Medeiros**.

<a href="https://www.linkedin.com/in/vinimmedeiros/"><img alt="LinkedIn de Vinicius Medeiros" src="https://img.shields.io/badge/LinkedIn-0A66C2?style=flat-square"></a>
<a href="https://github.com/yMedeiross"><img alt="GitHub de Vinicius Medeiros" src="https://img.shields.io/badge/GitHub-181717?style=flat-square&logo=github&logoColor=white"></a>
