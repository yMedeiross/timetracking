/**
 * Time Tracking — backup diário no Google Drive.
 *
 * Roda na conta Google do dono, uma vez por dia:
 *  1. chama GET <url>/api/export com o cabeçalho X-Export-Token;
 *  2. grava backup_AAAA-MM-DD.json numa pasta do Drive (mantém os 60 mais recentes);
 *  3. atualiza a planilha "Time Tracking — espelho" (abas Lancamentos, Folgas e Config),
 *     no formato que o botão "Usar Arquivo" do sistema lê depois de baixada como .xlsx;
 *  4. avisa o dono por e-mail se a chamada falhar ou vier vazia.
 *
 * A URL e o token ficam nas Propriedades do script, nunca neste código.
 * Instalação: veja o README.md desta pasta.
 *
 * Propriedades do script:
 *   TT_URL    endereço do sistema, ex.: https://seudominio.com.br/horas   (obrigatória)
 *   TT_TOKEN  o export_token do config.php do servidor                   (obrigatória)
 *   TT_PASTA  nome da pasta no Drive (opcional; padrão "Time Tracking — backups")
 *   TT_EMAIL  quem recebe os avisos (opcional; padrão: o dono do script)
 */

var TT_PASTA_PADRAO = 'Time Tracking — backups';
var TT_PLANILHA = 'Time Tracking — espelho';
var TT_MANTER = 60;
var TT_FUSO = 'America/Sao_Paulo';

/** Função principal: é ela que o gatilho diário chama. */
function executarBackup() {
  try {
    var cfg = lerConfiguracao_();
    var dados = buscarExport_(cfg);
    var pasta = obterPasta_(cfg.pasta);
    var nome = gravarJson_(pasta, dados.texto);
    for (var i = 0; i < dados.json.usuarios.length; i++) {
      atualizarEspelho_(pasta, dados.json.usuarios[i], dados.json.usuarios.length > 1);
    }
    limparAntigos_(pasta);
    console.log('Backup concluído: ' + nome);
  } catch (e) {
    console.error(e);
    avisar_(e);
    throw e; // também aparece como falha na lista de execuções
  }
}

/** Rode uma vez, à mão, para criar o gatilho diário (entre 21h e 22h). */
function instalarGatilho() {
  lerConfiguracao_(); // falha cedo se faltar URL ou token
  var gatilhos = ScriptApp.getProjectTriggers();
  for (var i = 0; i < gatilhos.length; i++) {
    if (gatilhos[i].getHandlerFunction() === 'executarBackup') ScriptApp.deleteTrigger(gatilhos[i]);
  }
  ScriptApp.newTrigger('executarBackup').timeBased().everyDays(1).atHour(21).inTimezone(TT_FUSO).create();
  console.log('Gatilho diário instalado. O backup roda todo dia entre 21h e 22h.');
}

/** Remove o gatilho diário. */
function removerGatilho() {
  var gatilhos = ScriptApp.getProjectTriggers();
  for (var i = 0; i < gatilhos.length; i++) {
    if (gatilhos[i].getHandlerFunction() === 'executarBackup') ScriptApp.deleteTrigger(gatilhos[i]);
  }
  console.log('Gatilho removido.');
}

/* ---------- internas ---------- */

function lerConfiguracao_() {
  var p = PropertiesService.getScriptProperties();
  var url = (p.getProperty('TT_URL') || '').trim().replace(/\/+$/, '').replace(/\/api$/, '');
  var token = (p.getProperty('TT_TOKEN') || '').trim();
  if (!url || !token) {
    throw new Error('Faltam as propriedades TT_URL e/ou TT_TOKEN (Configurações do projeto > Propriedades do script).');
  }
  if (!/^https:\/\//i.test(url)) {
    throw new Error('TT_URL precisa começar com https:// para o token não trafegar sem criptografia.');
  }
  return { url: url, token: token, pasta: (p.getProperty('TT_PASTA') || '').trim() || TT_PASTA_PADRAO };
}

function buscarExport_(cfg) {
  var resp = UrlFetchApp.fetch(cfg.url + '/api/export', {
    method: 'get',
    headers: { 'X-Export-Token': cfg.token },
    muteHttpExceptions: true,
    followRedirects: false
  });
  var status = resp.getResponseCode();
  if (status !== 200) {
    throw new Error('O servidor respondeu ' + status + ' em /api/export' +
      (status === 403 ? ' (token recusado: confira TT_TOKEN e o export_token do config.php).' : '.'));
  }
  var texto = resp.getContentText('UTF-8');
  var json;
  try {
    json = JSON.parse(texto);
  } catch (e) {
    throw new Error('A resposta de /api/export não é JSON. Confira a TT_URL.');
  }
  if (!json || !Array.isArray(json.usuarios) || json.usuarios.length === 0) {
    throw new Error('O backup veio vazio (nenhum usuário). Nada foi gravado.');
  }
  for (var i = 0; i < json.usuarios.length; i++) {
    var u = json.usuarios[i];
    if (!u || !Array.isArray(u.entries) || !Array.isArray(u.folgas)) {
      throw new Error('O backup veio em formato inesperado. Nada foi gravado.');
    }
  }
  return { texto: texto, json: json };
}

function obterPasta_(nome) {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('TT_PASTA_ID');
  if (id) {
    try {
      var pasta = DriveApp.getFolderById(id);
      if (!pasta.isTrashed()) return pasta;
    } catch (e) { /* pasta apagada: cria outra */ }
  }
  var achadas = DriveApp.getFoldersByName(nome);
  var nova = achadas.hasNext() ? achadas.next() : DriveApp.createFolder(nome);
  p.setProperty('TT_PASTA_ID', nova.getId());
  return nova;
}

function gravarJson_(pasta, texto) {
  var nome = 'backup_' + Utilities.formatDate(new Date(), TT_FUSO, 'yyyy-MM-dd') + '.json';
  var existentes = pasta.getFilesByName(nome);
  if (existentes.hasNext()) {
    existentes.next().setContent(texto); // segunda execução no mesmo dia: atualiza o arquivo
  } else {
    pasta.createFile(nome, texto, 'application/json');
  }
  return nome;
}

/** Mantém só os TT_MANTER arquivos backup_*.json mais recentes (os demais vão para a lixeira). */
function limparAntigos_(pasta) {
  var arquivos = [];
  var it = pasta.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (/^backup_\d{4}-\d{2}-\d{2}\.json$/.test(f.getName())) arquivos.push(f);
  }
  arquivos.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
  for (var i = TT_MANTER; i < arquivos.length; i++) arquivos[i].setTrashed(true);
}

function obterPlanilha_(pasta, nome, chave) {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty(chave);
  if (id) {
    try {
      if (!DriveApp.getFileById(id).isTrashed()) return SpreadsheetApp.openById(id);
    } catch (e) { /* planilha apagada: cria outra */ }
  }
  var achadas = pasta.getFilesByName(nome);
  var ss;
  if (achadas.hasNext()) {
    ss = SpreadsheetApp.openById(achadas.next().getId());
  } else {
    ss = SpreadsheetApp.create(nome);
    DriveApp.getFileById(ss.getId()).moveTo(pasta);
  }
  p.setProperty(chave, ss.getId());
  return ss;
}

function dataBr_(iso) {
  var p = String(iso).split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}

/**
 * Regrava as três abas com o estado atual.
 * Tudo vai como texto (menos Horas, Minimo e Meta) para o Google não converter
 * datas, horas nem números de processo.
 */
function atualizarEspelho_(pasta, usuario, varios) {
  var nome = varios ? TT_PLANILHA + ' — ' + usuario.login : TT_PLANILHA;
  var ss = obterPlanilha_(pasta, nome, 'TT_PLANILHA_ID_' + usuario.login);

  var abaL = ss.getSheetByName('Lancamentos');
  var tinha = abaL ? Math.max(0, abaL.getLastRow() - 1) : 0;
  if (usuario.entries.length === 0 && tinha > 0) {
    throw new Error('O backup de "' + usuario.login + '" veio sem lançamentos, mas a planilha espelho tem ' + tinha +
      '. A planilha NÃO foi alterada. Confira o sistema antes de qualquer coisa.');
  }

  var lanc = usuario.entries.map(function (e) {
    return [dataBr_(e.data), e.inicio, e.fim, Number(e.horas), e.processo, e.atividade, e.subiu ? 'Sim' : 'Não', e.id];
  });
  escreverAba_(ss, 'Lancamentos', ['Data', 'Início', 'Fim', 'Horas', 'Processo', 'Atividade', 'Subiu', 'ID'], lanc, [4]);

  var folgas = usuario.folgas.map(function (f) { return [dataBr_(f.data), f.motivo]; });
  escreverAba_(ss, 'Folgas', ['Data', 'Motivo'], folgas, []);

  var c = usuario.config || {};
  escreverAba_(ss, 'Config', ['Minimo', 'Meta'], [[Number(c.minimo) || 120, Number(c.meta) || 140]], [1, 2]);

  // remove a aba vazia criada junto com a planilha
  var abas = ss.getSheets();
  for (var i = 0; i < abas.length; i++) {
    var n = abas[i].getName();
    if (n !== 'Lancamentos' && n !== 'Folgas' && n !== 'Config' && abas[i].getLastRow() === 0 && ss.getSheets().length > 3) {
      ss.deleteSheet(abas[i]);
    }
  }
  SpreadsheetApp.flush();
}

/** colunasNumero: posições (1 = primeira) que ficam como número; o resto é texto puro. */
function escreverAba_(ss, nome, cabecalho, linhas, colunasNumero) {
  var aba = ss.getSheetByName(nome) || ss.insertSheet(nome);
  aba.clearContents();
  var total = linhas.length + 1;
  var largura = cabecalho.length;
  if (aba.getMaxRows() < total) aba.insertRowsAfter(aba.getMaxRows(), total - aba.getMaxRows());
  if (aba.getMaxColumns() < largura) aba.insertColumnsAfter(aba.getMaxColumns(), largura - aba.getMaxColumns());

  aba.getRange(1, 1, aba.getMaxRows(), largura).setNumberFormat('@');
  for (var i = 0; i < colunasNumero.length; i++) {
    aba.getRange(2, colunasNumero[i], Math.max(1, aba.getMaxRows() - 1), 1).setNumberFormat('0.00');
  }
  aba.getRange(1, 1, 1, largura).setValues([cabecalho]).setFontWeight('bold');
  if (linhas.length) aba.getRange(2, 1, linhas.length, largura).setValues(linhas);
  aba.setFrozenRows(1);
}

function avisar_(erro) {
  try {
    var p = PropertiesService.getScriptProperties();
    var para = (p.getProperty('TT_EMAIL') || '').trim() || Session.getEffectiveUser().getEmail();
    if (!para) return;
    MailApp.sendEmail(
      para,
      'Time Tracking — o backup de hoje no Drive falhou',
      'O backup diário do Time Tracking no Google Drive não foi concluído.\n\n' +
      'Motivo: ' + (erro && erro.message ? erro.message : String(erro)) + '\n\n' +
      'Os backups anteriores continuam na pasta do Drive. ' +
      'Para tentar de novo, abra o projeto no Apps Script e execute a função executarBackup.'
    );
  } catch (e) {
    console.error('Não foi possível enviar o aviso por e-mail: ' + e);
  }
}
