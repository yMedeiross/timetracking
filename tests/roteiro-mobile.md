# Roteiro de verificação no navegador

Roteiro manual (ou para um agente com navegador) da interface responsiva. Faça o roteiro inteiro em cada uma das três larguras:

| Sigla | Tamanho | Representa |
|---|---|---|
| **M** | 375 × 812 | celular |
| **T** | 768 × 1024 | tablet em pé |
| **D** | 1280 × 800 | desktop |

## Preparação

1. Suba o sistema com a API (`php -S localhost:8080 scripts/dev-router.php`) e, para a parte 9, também só os arquivos estáticos (`npm run dev`, sem PHP).
2. Use dados de exemplo, nunca dados reais. Crie o usuário de teste pelo `POST api/setup`.
3. No celular simulado, ligue a emulação de toque do navegador e recarregue a página depois de trocar o tamanho.
4. Os trechos em `código` são para colar no console. O resultado esperado vem depois da seta. Os seletores seguem o `public/index.html` de hoje (`#tbody`, `#fProc`, `#status`…); se a interface nova tiver trocado algum, ajuste o seletor e anote.
5. Anote cada item como **ok**, **falhou** (com largura, o que apareceu e uma captura) ou **não se aplica**.

Trechos usados em vários itens:

- **[A] sem rolagem horizontal** — `document.documentElement.scrollWidth <= innerWidth` → `true`
- **[B] quem estoura a largura** — `[...document.querySelectorAll('body *')].filter(e=>e.offsetParent&&e.getBoundingClientRect().right>innerWidth+1&&!e.closest('.table-scroll')).map(e=>e.tagName+'#'+e.id+'.'+e.className)` → `[]`
- **[C] alvos de toque menores que 44 px** — `[...document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,summary,[role=tab],[role=button],[role=option]')].filter(e=>e.offsetParent&&!e.closest('[hidden]')).map(e=>[e,e.getBoundingClientRect()]).filter(([,r])=>r.width<44||r.height<44).map(([e,r])=>(e.id||e.getAttribute('aria-label')||e.textContent.trim().slice(0,20)||e.tagName)+' '+Math.round(r.width)+'x'+Math.round(r.height))` → `[]`
- **[D] campos com fonte menor que 16 px** — `[...document.querySelectorAll('input,select,textarea,[contenteditable=true]')].filter(e=>e.offsetParent&&parseFloat(getComputedStyle(e).fontSize)<16).map(e=>(e.id||e.name||e.tagName)+' '+getComputedStyle(e).fontSize)` → `[]`

## 1. Estrutura e rolagem

1. A página abre sem erro no console. `document.querySelector('meta[name=viewport]').content` → contém `width=device-width` e não contém `user-scalable=no` nem `maximum-scale=1`.
2. Aba Lançar: sem rolagem horizontal. **[A]** → `true`; **[B]** → `[]`.
3. Aba Dashboard: sem rolagem horizontal. **[A]** → `true`; **[B]** → `[]`.
4. Repita **[A]** com a lista na visão Mês e com pelo menos um lançamento de processo e atividade bem longos (120 e 300 caracteres) → `true`. O texto longo quebra a linha ou é cortado com reticências; não empurra a tela.
5. Gire para paisagem (812 × 375 em **M**): **[A]** → `true`, e o formulário continua utilizável.
6. Nada fica escondido atrás da barra inferior: role até o fim de cada aba e confira que o último elemento (rodapé, último cartão) aparece inteiro.
7. Com o zoom do navegador em 200 % (**D**), **[A]** → `true`.

## 2. Navegação: barra de abas inferior e menu de ações

1. **M**: existe uma barra de abas fixa no rodapé com Lançar e Dashboard. `(e=>getComputedStyle(e).position+' '+Math.round(innerHeight-e.getBoundingClientRect().bottom))(document.querySelector('[role=tablist]'))` → `fixed 0` (ou `sticky 0`).
2. **M**: a barra continua no lugar ao rolar a página até o fim e ao abrir o teclado virtual não cobre o campo em foco.
3. **M**: tocar em cada aba troca a página e marca a aba ativa. `document.querySelectorAll('[role=tab][aria-selected=true], [role=tab].active').length` → `1`.
4. **M**: Salvar Arquivos, Juntar planilhas (e Sair, se houver) ficam num menu de ações, não soltos na barra. O menu abre com um toque, fecha tocando fora e com Esc, e cada item responde.
5. **M**: com o menu aberto, **[A]** → `true` e o menu cabe inteiro na tela.
6. **T** e **D**: as abas e os botões de ação aparecem na barra superior, sem barra inferior. Em **T**, nada da barra superior quebra em duas linhas nem é cortado.
7. Recarregar a página mantém os dados e não deixa a navegação num estado quebrado (menu aberto, duas abas ativas).
8. Navegação por teclado (**D**): Tab percorre abas, formulário e lista em ordem lógica, com foco visível.

## 3. Lançar, editar, remover e "Subiu"

1. Lançar: preencha data, início 09:00, fim 10:30, processo e atividade e salve. O lançamento aparece na lista com `1h30`, o aviso de salvo aparece e o formulário fica pronto para o próximo (início = fim anterior, se esse for o comportamento atual).
2. O total do dia no título da lista e o mini KPI "Hoje" somam o novo lançamento.
3. Validação: salvar com fim menor ou igual ao início, ou com processo ou atividade vazios, não cria lançamento e mostra a mensagem junto do campo, visível sem rolar na horizontal.
4. Editar: toque no lançamento (ou no botão de editar). O formulário é preenchido, o título vira "Editar atividade" e, em **M**, a tela rola até o formulário. Salve: a lista mostra o valor novo e não cria duplicata. `document.querySelectorAll('#tbody tr, [data-id]').length` não muda antes e depois de editar.
5. Cancelar a edição devolve o formulário ao estado de "Nova atividade".
6. Remover: o botão pede confirmação (ou oferece desfazer); depois de confirmar, o lançamento some e os totais baixam.
7. "Subiu": marcar e desmarcar funciona com um toque, o estado continua depois de recarregar e, em **M**, o controle tem área de toque de pelo menos 44 px (ver parte 11).
8. Trocar entre Dia e Mês e escolher outro dia ou mês pelo título da lista funciona nas três larguras; o seletor nativo de data abre.
9. Expandir: aparecem Total, a busca de processo e as datas De/Até. Buscar ou preencher uma data passa para Total; **Limpar filtros** volta ao período anterior. Em **M**, tocar em "3× no mês" mostra só aquele processo.

## 4. Atalhos de duração e Minuto rápido

1. Com início 09:00 e fim vazio: `+15 min` → fim 09:15; `+30 min` → 09:45; `+45 min` → 10:30; `+1h` → 11:30 (cada toque soma ao fim). A duração ao lado de "Fim" acompanha.
2. Os quatro atalhos cabem na tela em **M** (quebram em linhas, sem rolagem lateral). `[...document.querySelectorAll('[data-add]')].every(b=>b.getBoundingClientRect().right<=innerWidth)` → `true`.
3. Minuto rápido: digite `00:45` → fim = início + 45 min. Repita com `1:20`, `1h20`, `0h45`, `90` e `24` (número sozinho é minuto).
4. Minuto rápido com `abc` ou vazio: não muda o fim e avisa.
5. Em **M**, o campo do Minuto rápido abre o teclado numérico: `document.querySelector('#fQuick').inputMode` → `numeric` (ou `decimal`/`tel`).
6. Enter no campo do Minuto rápido aplica a duração sem enviar o formulário.

## 5. Autocomplete de atividade

1. Digitar `pet` em "Atividade desenvolvida" abre a lista com "Peticionamento". `document.querySelector('#fAtiv').getAttribute('aria-expanded')` → `"true"`.
2. A lista de sugestões fica dentro da tela e não é cortada pelo cartão nem coberta pelo teclado ou pela barra inferior. `(r=>r.left>=0&&r.right<=innerWidth)(document.querySelector('#sug').getBoundingClientRect())` → `true`.
3. Tocar numa sugestão preenche o campo e fecha a lista. Em **D**, setas e Enter também escolhem; Esc fecha.
4. Cada sugestão tem altura de toque de pelo menos 44 px em **M**: `[...document.querySelectorAll('#sug li')].every(l=>l.getBoundingClientRect().height>=44)` → `true`.
5. Atividades já usadas e as da instância (`instancia.atividades`) aparecem como sugestão. O campo aceita texto livre.
6. O campo de processo sugere os números já usados.

## 6. Lista em cartões no mobile

1. **M**: a lista aparece em cartões empilhados, um por lançamento, sem tabela com rolagem lateral. `getComputedStyle(document.querySelector('#tbody').closest('table')?.querySelector('thead') ?? document.body).display` → `none` quando a tabela foi mantida e restilizada (ou não existe tabela).
2. **M**: cada cartão mostra horário, horas, processo, atividade, "Subiu" e as ações de editar e remover, sem cortar o número do processo.
3. **M**: nenhum cartão passa da largura da tela. `[...document.querySelectorAll('#tbody tr, .entry-card, [data-id]')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)` → `true`.
4. **M**, visão Mês: os cartões mostram a data (ou vêm agrupados por dia) e a lista com 100 ou mais lançamentos rola sem travar.
5. **T** e **D**: a lista aparece como tabela com as colunas Data, Horário, Horas, Processo, Atividade, Subiu.
6. Lista vazia: aparece uma mensagem de "nenhum lançamento", não um cartão ou tabela em branco.

## 7. Destaque de processo repetido

Regra: um processo é repetido quando aparece 2 ou mais vezes **no mesmo dia**. Formatações diferentes do mesmo número contam como o mesmo processo.

1. Lance o processo `0001234-56.2026.8.26.0100` duas vezes no mesmo dia. Na visão **Dia**, as duas linhas (ou cartões) ficam com fundo vermelho claro.
2. Conferência pelo console (o nome da classe pode ser outro; ajuste): `document.querySelectorAll('#tbody .repetido, .entry-card.repetido, [data-repetido]').length` → `2`.
3. Conferência pela regra, sem depender da classe: `(r=>(r instanceof Map?[...r]:Object.entries(r)).filter(([,n])=>n>=2))(repetidos(state.entries.filter(e=>!e.deleted)))` → uma entrada `["<data>|00012345620268260100", 2]`.
4. Lance uma terceira vez no mesmo dia, digitando `00012345620268260100` (sem pontuação): as três ficam destacadas.
5. O destaque não depende só da cor: há um texto, ícone ou `title`/`aria-label` do tipo "processo repetido neste dia". O contraste do texto sobre o vermelho claro continua legível.
6. Lance o mesmo processo uma vez em **outro dia**: nesse dia ele **não** fica destacado, nem na visão Dia nem na visão Mês.
7. Visão **Mês**: só as linhas dos dias em que o processo se repete ficam destacadas; a ocorrência única do outro dia fica normal.
8. Um processo diferente no mesmo dia não fica destacado.
9. Remova lançamentos até sobrar um só daquele processo no dia: o destaque some na hora, sem recarregar.
10. Edite um lançamento trocando o processo para um que já existe no dia: o destaque aparece nos dois.
11. O destaque é visível nas três larguras (linha da tabela em **T**/**D**, cartão em **M**) e continua depois de recarregar.

## 8. Dashboard

1. Medidor: mostra as horas do mês, com as marcas de mínimo e meta, e cabe na tela. `(r=>r.width<=innerWidth&&r.width>0)(document.querySelector('#gauge').getBoundingClientRect())` → `true`.
2. O valor do medidor é igual ao "feito" dos KPIs e ao mini KPI "No mês" da aba Lançar.
3. KPIs: os cartões (média por dia, média necessária, horas para repor, faltam no mês) ficam em 1 coluna em **M**, 2 em **T**, 4 em **D**, sem texto cortado. `new Set([...document.querySelectorAll('#kpis > *')].map(e=>Math.round(e.getBoundingClientRect().left))).size` → `1` em **M**.
4. Mês já encerrado: "média necessária" mostra `—`. Meta batida: "faltam" mostra `0h`.
5. Folgas: adicionar uma folga com data e motivo coloca o item na lista, tira o dia dos dias úteis e recalcula os KPIs; remover desfaz. Em **M**, os campos de data, motivo e o botão cabem na largura (podem empilhar).
6. A lista de feriados e folgas do mês mostra os feriados do mês escolhido (teste com 11/2026: Finados e Consciência Negra).
7. Calendário: os 7 dias da semana cabem na largura em **M**, sem rolagem lateral, com as horas de cada dia legíveis. `(r=>r.right<=innerWidth+1)(document.querySelector('#cal').getBoundingClientRect())` → `true`.
8. Tocar num dia do calendário leva o gráfico da semana para a semana daquele dia.
9. Gráfico da semana: 7 colunas visíveis, linha de meta por dia, total e meta da semana no subtítulo; os botões de semana anterior e próxima funcionam, inclusive na virada de mês e de ano (29/12/2026 → 04/01/2027).
10. Em toque, o valor de cada coluna do gráfico aparece sem depender de passar o mouse.
11. Trocar o mês no seletor atualiza medidor, KPIs, folgas, calendário e gráfico.
12. **[A]** → `true` com o mês mais cheio de dados.

## 9. Arquivos e modo demonstração

1. Salvar Arquivos: baixa um `.xlsx` com todos os lançamentos, folgas e configuração. Abra o arquivo e confira a contagem de linhas.
2. Não existe "Usar Arquivo" nem outra ação que troque ou apague o histórico inteiro.
3. Juntar planilhas: escolha uma planilha com parte dos lançamentos repetidos. Os novos entram, os de ID repetido não duplicam, e o aviso informa quantos entraram.
4. Arquivo errado (um `.txt` renomeado, uma planilha sem as colunas): aparece mensagem de erro e os dados atuais não mudam.
5. Baixar Planilha (aba Dashboard): baixa `horas_AAAA-MM.xlsx` só com o mês escolhido; abre no Excel com acentos certos e o número do processo inteiro.
6. Em **M**, os três comandos de arquivo são alcançáveis pelo menu de ações e o seletor de arquivo do aparelho abre.
7. Modo demonstração: abra o sistema servido sem PHP (`npm run dev`). `fetch('api/session').then(r=>r.status+' '+r.headers.get('content-type'))` → `404` com conteúdo que não é JSON.
8. No modo demonstração: não aparece tela de login, aparecem dados de exemplo, o selo de status indica demonstração (ou dados só neste aparelho) e nada tenta sincronizar. Depois de usar, a aba Rede do navegador não mostra nenhum `POST api/sync`.
9. No modo demonstração, lançar, editar, remover, folgas, arquivos e CSV funcionam, e os dados continuam depois de recarregar. `Object.keys(localStorage)` → mostra a chave de estado do sistema.
10. Os dados de exemplo não trazem nome de escritório, cliente ou número de processo real.

## 10. Login, selo de status e offline

1. Com a API no ar e sem sessão, o sistema mostra a tela de login, sem dados por trás. `fetch('api/session').then(r=>r.status)` → `401`.
2. A tela de login cabe em **M** sem rolagem lateral (**[A]** → `true`), os campos têm `autocomplete` (`username` e `current-password`) e o teclado não cobre o botão Entrar.
3. Login errado: mensagem clara, sem dizer se o erro foi no login ou na senha; o campo de senha é limpo.
4. Depois de 5 erros seguidos, aparece o aviso de muitas tentativas (resposta 429), não um erro genérico. Faça este item por último ou reinicie o servidor de desenvolvimento depois.
5. Login certo: entra, abre a tela Lançar (sem saudação) e o selo de status indica sincronizado.
6. Recarregar a página mantém a sessão. Sair volta à tela de login, e o botão Voltar do navegador não mostra os dados.
7. Selo de status: visível nas três larguras (em **M**, na barra superior ou junto do título, sem ser cortado), com texto além da cor. `(e=>e.offsetParent!==null&&e.textContent.trim().length>0)(document.querySelector('#status'))` → `true`.
8. Offline: desligue a rede (DevTools → Rede → Offline). `navigator.onLine` → `false`. O selo muda para offline.
9. Ainda offline, lance 2 atividades, edite 1 e remova 1. Tudo aparece na lista e o selo mostra pendências (com a quantidade, se houver contador).
10. Recarregue ainda offline: os lançamentos pendentes continuam lá.
11. Religue a rede: em poucos segundos, sem recarregar, o selo passa por "sincronizando" e chega a sincronizado, sem pendências. A aba Rede mostra um `POST api/sync` com status 200.
12. Abra o sistema em outra janela (ou outro navegador) com o mesmo login: os lançamentos feitos offline aparecem, o editado tem o valor novo e o removido não aparece.
13. Sessão expirada no meio do uso (apague o cookie de sessão e faça um lançamento): o sistema pede login de novo e não perde o lançamento pendente.
14. Servidor fora do ar (pare o PHP com a sessão aberta): o sistema continua aceitando lançamentos, indica erro ou offline no selo e sincroniza quando o servidor volta.

## 11. Toque e zoom no iOS

Faça em **M** e em **T**, nas abas Lançar e Dashboard, na tela de login e com o menu de ações aberto.

1. Alvos de toque com pelo menos 44 × 44 px: **[C]** → `[]`. Vale a área clicável: um ícone pequeno dentro de um botão de 44 px passa. Links dentro de texto corrido (rodapé) podem ser exceção; anote.
2. Alvos vizinhos (editar e remover no cartão, abas, atalhos de duração) têm pelo menos 8 px entre si ou não se encostam a ponto de causar toque errado.
3. Campos com fonte de pelo menos 16 px, para o Safari do iOS não dar zoom ao focar: **[D]** → `[]`.
4. Tocar em cada campo do formulário não dá zoom na página e, ao sair do campo, a largura continua normal (**[A]** → `true`).
5. Os campos usam o teclado certo: data e hora com seletor nativo, Minuto rápido numérico, senha com `type=password`. `[...document.querySelectorAll('#form input')].map(e=>e.id+':'+e.type+'/'+(e.inputMode||'-'))`.
6. Nada depende de passar o mouse: as dicas (`data-tip`) têm equivalente em texto visível, `title` ou `aria-label`.
7. Áreas seguras do iPhone: a barra inferior respeita `env(safe-area-inset-bottom)` e não fica sob a barra de gestos. `getComputedStyle(document.querySelector('[role=tablist]')).paddingBottom` e confira no CSS o uso de `safe-area-inset-bottom`.
8. Com "reduzir movimento" ligado no sistema, as animações de entrada não atrapalham: `matchMedia('(prefers-reduced-motion: reduce)').matches` → `true` e a página abre sem animações longas.

## Registro

| Parte | M 375 | T 768 | D 1280 | Observações |
|---|---|---|---|---|
| 1. Estrutura e rolagem | | | | |
| 2. Navegação | | | | |
| 3. Lançar, editar, remover, Subiu | | | | |
| 4. Atalhos e Minuto rápido | | | | |
| 5. Autocomplete | | | | |
| 6. Cartões | | | | |
| 7. Processo repetido | | | | |
| 8. Dashboard | | | | |
| 9. Arquivos e demonstração | | | | |
| 10. Login, status, offline | | | | |
| 11. Toque e zoom | | | | |
