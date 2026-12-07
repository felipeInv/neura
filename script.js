'use strict';
/* =====================================================
   NEURA — pontos fracos gamificados (HTML/CSS/JS puros)
   ===================================================== */

/* ---------- ARMAZENAMENTO (Supabase) ----------
   A chave abaixo é pública; quem protege os dados é o RLS da tabela neura_dados. */
const SUPABASE_URL = 'https://zvwjxvkwqxfwgnyushdx.supabase.co';
const SUPABASE_KEY = 'sb_publishable_M7_7lKwXVrtIQAHQUE9_PQ_kGlTBcN6';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const dadosVazios = () => ({ pontos: [], streak: { atual: 0, ultimoDia: null } });
let userId = null, carregado = false, timerSalvar = null;

/* Lê o objeto de dados do usuário logado */
async function carregar() {
  const { data, error } = await sb.from('neura_dados').select('dados').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const d = data && data.dados;
  return d && Array.isArray(d.pontos) ? d : dadosVazios();
}
/* Agenda o salvamento (agrupa várias alterações seguidas) */
function salvar() {
  if (!carregado) return;                 // nunca grava antes de carregar com sucesso
  clearTimeout(timerSalvar); timerSalvar = setTimeout(salvarAgora, 400);
}
async function salvarAgora() {
  clearTimeout(timerSalvar);
  if (!carregado || !userId) return;
  const { error } = await sb.from('neura_dados').upsert({ user_id: userId, dados, atualizado_em: new Date().toISOString() });
  if (error) aviso('Erro ao salvar: ' + error.message);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) salvarAgora(); });

/* ---------- ESTADO E UTILITÁRIOS ---------- */
let usuario = null, dados = null, pontoAberto = null, missaoPend = null;
const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const dia = d => { const x = d || new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const hoje = () => dia();
const ontem = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dia(d); };
const fmtData = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '';
const num = n => Number.isInteger(n) ? n : n.toFixed(1);

function aviso(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('vis');
  clearTimeout(aviso.t); aviso.t = setTimeout(() => t.classList.remove('vis'), 2600);
}

/* ---------- LOGIN (Supabase Auth) ---------- */
const ERROS_AUTH = {
  'Invalid login credentials': 'E-mail ou senha incorretos.',
  'User already registered': 'Esse e-mail já tem conta.',
  'Email not confirmed': 'Confirme seu e-mail antes de entrar.'
};

async function autenticar(modo) {
  const email = $('#lgUser').value.trim().toLowerCase(), s = $('#lgPass').value, msg = $('#lgMsg');
  msg.textContent = '';
  if (!email || !s) { msg.textContent = 'Preencha e-mail e senha.'; return; }
  if (modo === 'cadastro' && s.length < 6) { msg.textContent = 'A senha precisa ter ao menos 6 caracteres.'; return; }
  const botoes = document.querySelectorAll('#tela-login button'); botoes.forEach(b => b.disabled = true);
  const cred = { email, password: s };
  const { data, error } = modo === 'cadastro' ? await sb.auth.signUp(cred) : await sb.auth.signInWithPassword(cred);
  botoes.forEach(b => b.disabled = false);
  if (error) { msg.textContent = ERROS_AUTH[error.message] || error.message; return; }
  if (!data.session) { msg.textContent = 'Conta criada. Confirme o e-mail que você recebeu e depois entre.'; return; }
  await entrar(data.session.user);
}

async function entrar(user) {
  userId = user.id; usuario = user.email; carregado = false;
  try { dados = await carregar(); carregado = true; }
  catch (e) { aviso('Erro ao carregar dados: ' + e.message); await sb.auth.signOut(); usuario = userId = null; ir('login'); return; }
  $('#lgUser').value = $('#lgPass').value = '';
  ir('dashboard');
}
async function sair() {
  await salvarAgora(); await sb.auth.signOut();
  usuario = userId = dados = pontoAberto = null; carregado = false; ir('login');
}

/* ---------- NAVEGAÇÃO ---------- */
function ir(tela, id) {
  if (!usuario) tela = 'login';              // sem login, nada interno abre
  if (id) pontoAberto = id;
  document.querySelectorAll('.tela').forEach(s => s.hidden = s.id !== 'tela-' + tela);
  $('#topo').hidden = !usuario;
  if (usuario) $('#nomeUsuario').textContent = usuario;
  document.querySelectorAll('#menu button').forEach(b => b.classList.toggle('ativo', b.dataset.ir === tela));
  ({ dashboard: renderDashboard, ponto: renderPonto, checkin: renderCheckin }[tela] || (() => {}))();
  window.scrollTo(0, 0);
}

/* ---------- REGRAS DE DADOS ---------- */
const nivelDe = (p, n) => p.niveis.find(x => x.numero === n);
const nivelAtualObj = p => nivelDe(p, p.nivelAtual);
const notaAtual = p => p.checkins && p.checkins.length ? p.checkins[p.checkins.length - 1].nota : p.notaInicial;
const xpDoNivel = n => n.missoes.reduce((a, m) => a + m.xp, 0);
const xpFeito = n => n.missoes.filter(m => m.status === 'feita').reduce((a, m) => a + m.xp, 0);
const pontoCompleto = p => !nivelAtualObj(p);
const streakAtual = () => (dados.streak.ultimoDia === hoje() || dados.streak.ultimoDia === ontem()) ? dados.streak.atual : 0;

function atualizarStreak() {
  const s = dados.streak;
  if (s.ultimoDia === hoje()) return;
  s.atual = s.ultimoDia === ontem() ? s.atual + 1 : 1;
  s.ultimoDia = hoje();
}

function concluirMissao(pid, mid, reflexao) {
  const p = dados.pontos.find(x => x.id === pid), n = p && nivelAtualObj(p);
  const m = n && n.missoes.find(x => x.id === mid);
  if (!m || m.status === 'feita') return;
  m.status = 'feita'; m.dataConclusao = hoje(); m.reflexao = reflexao;
  p.xp += m.xp; atualizarStreak();
  let subiu = null;
  if (n.missoes.every(x => x.status === 'feita')) {          // nível completo
    const prox = p.niveis.filter(x => x.numero > n.numero).sort((a, b) => a.numero - b.numero)[0];
    p.nivelAtual = prox ? prox.numero : n.numero + 1;
    subiu = prox ? `Nível ${prox.numero} desbloqueado` : 'Todos os níveis concluídos!';
  }
  salvar(); renderPonto();
  aviso(`+${m.xp} XP`);
  if (subiu) levelUp(subiu);
}

function levelUp(texto) {
  $('#luTexto').textContent = texto; $('#levelup').hidden = false;
  setTimeout(() => $('#levelup').hidden = true, 2400);
}

/* ---------- DASHBOARD ---------- */
function renderDashboard() {
  const xp = dados.pontos.reduce((a, p) => a + p.xp, 0);
  const pend = dados.pontos.reduce((a, p) => { const n = nivelAtualObj(p); return a + (n ? n.missoes.filter(m => m.status === 'pendente').length : 0); }, 0);
  const cards = dados.pontos.map(p => {
    const n = nivelAtualObj(p), pct = n ? Math.round(xpFeito(n) / xpDoNivel(n) * 100) : 100;
    return `<article class="card ponto" tabindex="0" data-ponto="${p.id}">
      <div class="topo"><h3>${esc(p.titulo)}</h3><span class="nivel-tag">${n ? 'Nível ' + n.numero : 'Concluído'}</span></div>
      <div class="barra" aria-label="XP do nível"><i style="width:${pct}%"></i></div>
      <div class="notas">Nota <b>${num(notaAtual(p))}</b> / meta <b>${num(p.meta)}</b> · ${p.xp} XP</div>
    </article>`;
  }).join('');
  $('#tela-dashboard').innerHTML = `<h2>Painel</h2>
    <div class="stats">
      <div class="card stat"><span class="num">${xp}</span><span>XP total</span></div>
      <div class="card stat"><span class="num">${streakAtual()}</span><span>dias seguidos</span></div>
      <div class="card stat"><span class="num">${pend}</span><span>missões pendentes</span></div>
    </div>
    ${cards ? `<div class="grade">${cards}</div>` : `<div class="card vazio">Nenhum ponto fraco ainda.<br><br><button data-ir="importar">Importar o primeiro</button></div>`}`;
}

/* ---------- PONTO FRACO ---------- */
function renderPonto() {
  const p = dados.pontos.find(x => x.id === pontoAberto), el = $('#tela-ponto');
  if (!p) { ir('dashboard'); return; }
  const niveis = [...p.niveis].sort((a, b) => a.numero - b.numero).map(n => {
    const est = n.numero < p.nivelAtual ? 'concluido' : n.numero === p.nivelAtual ? 'atual' : 'bloqueado';
    const rotulo = { concluido: 'concluído', atual: 'em andamento', bloqueado: 'bloqueado' }[est];
    let corpo = `<p class="mudo">Critério: ${esc(n.criterio)}</p>`;
    if (est !== 'bloqueado') corpo += n.missoes.map(m => `
      <details class="missao ${m.status === 'feita' ? 'feita' : ''}" ${est === 'atual' && m.status === 'pendente' ? '' : ''}>
        <summary><span>${esc(m.titulo)}</span><span class="xp">+${m.xp} XP</span></summary>
        <p>${esc(m.descricao)}</p>
        <p class="dica">${esc(m.dica)}</p>
        ${m.status === 'feita'
          ? `<p class="xp">Concluída em ${fmtData(m.dataConclusao)}</p>${m.reflexao ? `<p class="refl">“${esc(m.reflexao)}”</p>` : ''}`
          : est === 'atual' ? `<button data-concluir="${m.id}">Concluir missão</button>` : ''}
      </details>`).join('');
    return `<section class="card nivel ${est}"><header><h3>Nível ${n.numero} · ${esc(n.titulo)}</h3><span class="status">${rotulo}</span></header>${corpo}</section>`;
  }).join('');
  const n = nivelAtualObj(p), pct = n ? Math.round(xpFeito(n) / xpDoNivel(n) * 100) : 100;
  el.innerHTML = `<button class="sec voltar" data-ir="dashboard">Voltar</button>
    <h2>${esc(p.titulo)}</h2><p class="mudo">${esc(p.descricao)}</p>
    <div class="card"><div class="barra"><i style="width:${pct}%"></i></div>
      <p class="notas">Nota <b>${num(notaAtual(p))}</b> / meta <b>${num(p.meta)}</b> · ${p.xp} XP${pontoCompleto(p) ? ' · todos os níveis concluídos' : ''}</p></div>
    ${niveis}
    <p><button class="sec perigo" data-excluir="${p.id}">Excluir ponto fraco</button></p>`;
}

function abrirReflexao(mid) {
  const p = dados.pontos.find(x => x.id === pontoAberto), m = nivelAtualObj(p).missoes.find(x => x.id === mid);
  missaoPend = mid; $('#dlgTitulo').textContent = m.titulo; $('#txtReflexao').value = '';
  $('#dlgReflexao').showModal();
}

/* ---------- CHECK-IN + GRÁFICO ---------- */
function renderCheckin() {
  const el = $('#tela-checkin');
  if (!dados.pontos.length) { el.innerHTML = `<h2>Check-in semanal</h2><div class="card vazio">Importe um ponto fraco para começar.</div>`; return; }
  if (!dados.pontos.some(p => p.id === pontoAberto)) pontoAberto = dados.pontos[0].id;
  const p = dados.pontos.find(x => x.id === pontoAberto);
  const hist = [...(p.checkins || [])].reverse().map(c => `<li><b class="num">${num(c.nota)}</b> · ${fmtData(c.data)}${c.obs ? ' · ' + esc(c.obs) : ''}</li>`).join('');
  el.innerHTML = `<h2>Check-in semanal</h2>
    <div class="card">
      <label for="ckPonto">Ponto fraco</label>
      <select id="ckPonto">${dados.pontos.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.titulo)}</option>`).join('')}</select>
      <label for="ckNota">Nota atual (0 a 10)</label>
      <input id="ckNota" type="number" min="0" max="10" step="0.5" value="${notaAtual(p)}">
      <label for="ckObs">Observação (opcional)</label>
      <input id="ckObs">
      <p id="ckErro" class="erro"></p>
      <button id="btnCheckin">Registrar check-in</button>
    </div>
    <div class="card" style="margin-top:.75rem">${graficoSVG(p)}<ul class="hist">${hist || '<li>Sem check-ins ainda.</li>'}</ul></div>`;
}

function registrarCheckin() {
  const p = dados.pontos.find(x => x.id === pontoAberto), v = $('#ckNota').value;
  const nota = Number(v);
  if (v === '' || isNaN(nota) || nota < 0 || nota > 10) { $('#ckErro').textContent = 'Informe uma nota entre 0 e 10.'; return; }
  (p.checkins = p.checkins || []).push({ data: hoje(), nota, obs: $('#ckObs').value.trim() });
  salvar(); renderCheckin(); aviso('Check-in registrado');
}

/* Gráfico de linha em SVG (sem bibliotecas): início + check-ins, com linha da meta */
function graficoSVG(p) {
  const pts = [{ data: '', nota: p.notaInicial }, ...(p.checkins || [])];
  const W = 600, H = 220, L = 28, R = 12, T = 12, B = 26;
  const x = i => pts.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (pts.length - 1);
  const y = v => T + (10 - v) * (H - T - B) / 10;
  const grade = [0, 5, 10].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#1f2c24"/><text x="4" y="${y(v) + 3}">${v}</text>`).join('');
  const linha = pts.map((q, i) => `${x(i)},${y(q.nota)}`).join(' ');
  const bolas = pts.map((q, i) => `<circle cx="${x(i)}" cy="${y(q.nota)}" r="4" fill="#00FF88"/><text x="${x(i)}" y="${H - 8}" text-anchor="middle">${q.data ? fmtData(q.data) : 'início'}</text>`).join('');
  return `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução da nota">${grade}
    <line x1="${L}" x2="${W - R}" y1="${y(p.meta)}" y2="${y(p.meta)}" stroke="#00FF88" stroke-dasharray="5 4" opacity=".6"/>
    <text x="${W - R}" y="${y(p.meta) - 4}" text-anchor="end" style="fill:#00FF88">meta ${num(p.meta)}</text>
    <polyline points="${linha}" fill="none" stroke="#00FF88" stroke-width="2" style="filter:drop-shadow(0 0 4px #00FF88)"/>${bolas}</svg>`;
}

/* ---------- IMPORTAÇÃO ---------- */
const EXEMPLO = {
  ponto_fraco: 'Falar em público',
  descricao: 'Perder o medo de apresentar ideias para grupos.',
  nota_inicial: 3, meta: 8,
  niveis: [
    { numero: 1, titulo: 'Quebrar o gelo', criterio_sucesso: 'Falar 2 minutos diante de 3 pessoas sem travar.',
      missoes: [
        { titulo: 'Gravar um vídeo de 1 minuto', descricao: 'Apresente-se em vídeo e assista depois.', dica: 'Foque no conteúdo, não na aparência.', xp: 10 },
        { titulo: 'Falar em uma reunião', descricao: 'Dê uma opinião em uma conversa de grupo.', dica: 'Prepare uma frase de abertura.', xp: 20 } ] },
    { numero: 2, titulo: 'Ganhar fluidez', criterio_sucesso: 'Apresentar um tema por 5 minutos.',
      missoes: [ { titulo: 'Apresentar um tema', descricao: 'Escolha um assunto e apresente a um amigo.', dica: 'Use no máximo 3 tópicos.', xp: 30 } ] }
  ]
};

/* Valida o JSON e devolve lista de erros (vazia = válido) */
function validarImport(o) {
  const e = [], txt = (v, c) => { if (typeof v !== 'string' || !v.trim()) e.push(`${c}: texto obrigatório.`); };
  const nota = (v, c) => { if (typeof v !== 'number' || v < 0 || v > 10) e.push(`${c}: número entre 0 e 10.`); };
  if (!o || typeof o !== 'object' || Array.isArray(o)) return ['O JSON deve ser um objeto { ... }.'];
  txt(o.ponto_fraco, 'ponto_fraco'); txt(o.descricao, 'descricao');
  nota(o.nota_inicial, 'nota_inicial'); nota(o.meta, 'meta');
  if (!Array.isArray(o.niveis) || !o.niveis.length) { e.push('niveis: lista com ao menos 1 nível.'); return e; }
  const vistos = new Set();
  o.niveis.forEach((n, i) => {
    const c = `niveis[${i}]`;
    if (!Number.isInteger(n && n.numero) || n.numero < 1) e.push(`${c}.numero: inteiro a partir de 1.`);
    else if (vistos.has(n.numero)) e.push(`${c}.numero: ${n.numero} repetido.`); else vistos.add(n.numero);
    txt(n && n.titulo, c + '.titulo'); txt(n && n.criterio_sucesso, c + '.criterio_sucesso');
    if (!n || !Array.isArray(n.missoes) || !n.missoes.length) { e.push(`${c}.missoes: lista com ao menos 1 missão.`); return; }
    n.missoes.forEach((m, j) => {
      const d = `${c}.missoes[${j}]`;
      txt(m && m.titulo, d + '.titulo'); txt(m && m.descricao, d + '.descricao'); txt(m && m.dica, d + '.dica');
      if (typeof (m && m.xp) !== 'number' || m.xp <= 0) e.push(`${d}.xp: número maior que 0.`);
    });
  });
  return e;
}

function importar() {
  const box = $('#impErros'); box.textContent = '';
  let o;
  try { o = JSON.parse($('#jsonEntrada').value); }
  catch (err) { box.textContent = 'JSON inválido: ' + err.message; return; }
  const erros = validarImport(o);
  if (erros.length) { box.textContent = erros.join('\n'); return; }
  const niveis = o.niveis.map(n => ({
    numero: n.numero, titulo: n.titulo.trim(), criterio: n.criterio_sucesso.trim(),
    missoes: n.missoes.map(m => ({ id: uid(), titulo: m.titulo.trim(), descricao: m.descricao.trim(), dica: m.dica.trim(),
      xp: m.xp, status: 'pendente', dataConclusao: null, reflexao: '' }))
  })).sort((a, b) => a.numero - b.numero);
  const p = { id: uid(), titulo: o.ponto_fraco.trim(), descricao: o.descricao.trim(), notaInicial: o.nota_inicial, meta: o.meta,
    nivelAtual: niveis[0].numero, xp: 0, niveis, checkins: [] };
  dados.pontos.push(p); salvar();
  $('#jsonEntrada').value = ''; aviso('Ponto fraco importado');
  ir('ponto', p.id);
}

async function copiarExemplo() {
  const t = JSON.stringify(EXEMPLO, null, 2);
  try { await navigator.clipboard.writeText(t); aviso('Exemplo copiado'); }
  catch (e) { $('#jsonEntrada').value = t; $('#jsonEntrada').select(); aviso('Exemplo colocado na caixa de texto'); }
}

/* ---------- EVENTOS ---------- */
document.addEventListener('click', e => {
  const t = e.target;
  const nav = t.closest('[data-ir]'); if (nav) return ir(nav.dataset.ir);
  const card = t.closest('[data-ponto]'); if (card) return ir('ponto', card.dataset.ponto);
  const conc = t.closest('[data-concluir]'); if (conc) return abrirReflexao(conc.dataset.concluir);
  const exc = t.closest('[data-excluir]');
  if (exc && confirm('Excluir este ponto fraco e todo o progresso dele?')) {
    dados.pontos = dados.pontos.filter(p => p.id !== exc.dataset.excluir); salvar(); ir('dashboard');
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('[data-ponto]')) ir('ponto', e.target.dataset.ponto);
  if (e.key === 'Enter' && e.target.matches('#lgUser,#lgPass')) autenticar('login');
});
document.addEventListener('change', e => { if (e.target.id === 'ckPonto') { pontoAberto = e.target.value; renderCheckin(); } });
$('#btnEntrar').onclick = () => autenticar('login');
$('#btnCadastrar').onclick = () => autenticar('cadastro');
$('#btnSair').onclick = sair;
$('#btnImportar').onclick = importar;
$('#btnExemplo').onclick = copiarExemplo;
$('#btnCancelar').onclick = () => $('#dlgReflexao').close();
$('#btnConfirmar').onclick = () => {
  const r = $('#txtReflexao').value.trim(); $('#dlgReflexao').close();
  concluirMissao(pontoAberto, missaoPend, r);
};
document.addEventListener('click', e => { if (e.target.id === 'btnCheckin') registrarCheckin(); });

/* ---------- INÍCIO: retoma a sessão se existir ---------- */
(async function iniciar() {
  const { data } = await sb.auth.getSession();
  if (data.session) await entrar(data.session.user); else ir('login');
})();
