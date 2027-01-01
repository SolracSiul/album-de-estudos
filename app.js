{
const $ = id => document.getElementById(id);
const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const CHAVE = 'album-de-estudos';
const CORES = ['#d5301f', '#1d4ed0', '#0a7a4b', '#c22a6b', '#0b6c7e', '#6a3d2a'];
const POSTOS = [[0, 'Reserva'], [3, 'Titular'], [8, 'Camisa 10'], [15, 'Capitão'], [25, 'Craque'], [40, 'Lenda']];
const calmo = matchMedia('(prefers-reduced-motion:reduce)');

/* ---------- dados (no navegador e, se conectado, no servidor; sempre cifrados) ---------- */
const vazio = () => ({ n: 1, grupos: [], topicos: [] });
let d = vazio(), aberto = null;

/* As anotações são gravadas cifradas (AES-GCM). A chave sai da senha (PBKDF2) e só existe
   na memória enquanto o álbum está aberto; a senha não é guardada em lugar nenhum. */
const VOLTAS = 1_000_000;
let chave = null, cofre = null, fila = Promise.resolve();
const b64 = u => btoa(Array.from(u, x => String.fromCharCode(x)).join(''));
const bytes = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
const guardado = () => { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch { return null; } };
async function criaChave(pin, sal, voltas) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(sal), iterations: voltas }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const decifra = async (k, g) => JSON.parse(new TextDecoder().decode(
  await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(g.iv) }, k, bytes(g.dados))));
/* guarda no aparelho; o código do servidor vai junto, debaixo da mesma senha */
const persiste = () => {
  const texto = new TextEncoder().encode(JSON.stringify({ ...d, _sinc: sinc || undefined }));
  return fila = fila.then(async () => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const dados = b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, texto)));
    localStorage.setItem(CHAVE, JSON.stringify({ ...cofre, iv: b64(iv), dados }));
    return true;
  }).catch(() => { avisa('Não consegui salvar neste navegador.'); return false; });
};
const grava = () => { carimba(); agenda(); return persiste(); };
function recebe(o) {
  sinc = o._sinc || null;
  delete o._sinc;
  d = o;
  base = foto();
}

/* Cada mudança ganha a hora em que foi feita (m: qualquer mudança, mt: só o texto), comparando com
   a última foto. É isso que deixa dois aparelhos se juntarem sem um apagar o que o outro fez. */
let base;
const conteudo = t => JSON.stringify([t.nome, t.texto, t.feito]);
const ids = l => l.map(o => o.id).join();
const foto = () => ({
  t: new Map(d.topicos.map(t => [t.id, [conteudo(t), t.g]])), g: new Map(d.grupos.map(g => [g.id, g.titulo])),
  ot: ids(d.topicos), og: ids(d.grupos)
});
function carimba() {
  const nova = foto(), hora = x => Math.max(Date.now(), (x || 0) + 1);
  d.fora ??= {};
  for (const t of d.topicos) {
    const o = base.t.get(t.id);
    if (o?.[0] !== nova.t.get(t.id)[0]) t.mt = t.m = hora(t.m);
    else if (o[1] !== t.g) t.m = hora(t.m);
  }
  for (const g of d.grupos) if (base.g.get(g.id) !== g.titulo) g.m = hora(g.m);
  for (const k of ['t', 'g']) {
    for (const id of nova[k].keys()) delete d.fora[id];
    for (const id of base[k].keys()) if (!nova[k].has(id)) d.fora[id] = Date.now();
  }
  if (base.ot !== nova.ot) d.mot = hora(d.mot);
  if (base.og !== nova.og) d.mog = hora(d.mog);
  base = nova;
}
/* junta o que está aqui com o que está no servidor: em cada figurinha vale a mudança mais nova */
function junta(aqui, la) {
  const fora = { ...aqui.fora }, maior = (x, y, c) => (x[c] || 0) > (y[c] || 0) ? x : y;
  for (const [id, q] of Object.entries(la.fora || {})) fora[id] = Math.max(q, fora[id] || 0);
  const une = (lista, ordem, f) => {
    const [x, y] = (aqui[ordem] || 0) > (la[ordem] || 0) ? [aqui[lista], la[lista]] : [la[lista], aqui[lista]];
    const outro = new Map(y.map(o => [o.id, o])), tem = new Set(x.map(o => o.id));
    return [...y.filter(o => !tem.has(o.id)), ...x.map(o => outro.has(o.id) ? f(o, outro.get(o.id)) : o)]
      .filter(o => !(fora[o.id] >= (o.m || 0))).map(o => ({ ...o }));
  };
  const grupos = une('grupos', 'mog', (x, y) => maior(x, y, 'm'));
  const topicos = une('topicos', 'mot', (x, y) => {
    const { nome, texto, feito, mt } = maior(x, y, 'mt');
    return { ...maior(x, y, 'm'), nome, texto, feito, mt, v: Math.max(x.v || 0, y.v || 0), s: maior({ u: x.s?.u, s: x.s }, { u: y.s?.u, s: y.s }, 'u').s };
  });
  for (const t of topicos) if (t.g && !grupos.some(g => g.id === t.g)) t.g = '';
  for (const id in fora) if (topicos.some(t => t.id === id) || grupos.some(g => g.id === id)) delete fora[id];
  const anki = (aqui.anki?.m || 0) > (la.anki?.m || 0) ? aqui.anki : la.anki || aqui.anki;
  /* cada aparelho soma na sua linha do dia, então juntar é ficar com a maior contagem de cada linha */
  let diario;
  for (const [dia, linhas] of [...Object.entries(aqui.diario || {}), ...Object.entries(la.diario || {})]) {
    const x = ((diario ??= {})[dia] ??= {});
    for (const [ap, n] of Object.entries(linhas)) x[ap] = n.map((v, i) => Math.max(v, x[ap]?.[i] || 0));
  }
  const ritmo = [aqui.ritmo, la.ritmo].filter(Boolean).sort((x, y) => x.dia < y.dia ? 1 : x.dia > y.dia ? -1 : y.seq - x.seq)[0];
  return { n: Math.max(aqui.n, la.n), grupos, topicos, fora, mot: Math.max(aqui.mot || 0, la.mot || 0), mog: Math.max(aqui.mog || 0, la.mog || 0), ritmo, anki, diario };
}
/* mesma informação, sempre na mesma ordem de campos, para comparar e enviar */
const canon = o => JSON.stringify({
  n: o.n, mot: o.mot || 0, mog: o.mog || 0, ritmo: o.ritmo && { dia: o.ritmo.dia, seq: o.ritmo.seq },
  anki: o.anki && { novas: o.anki.novas, revisoes: o.anki.revisoes, maximo: o.anki.maximo, m: o.anki.m },
  diario: o.diario && Object.fromEntries(Object.entries(o.diario).sort().map(([k, x]) => [k, Object.fromEntries(Object.entries(x).sort())])),
  fora: Object.fromEntries(Object.entries(o.fora || {}).sort()),
  grupos: o.grupos.map(g => ({ id: g.id, titulo: g.titulo, m: g.m || 0 })),
  topicos: o.topicos.map(t => ({ id: t.id, n: t.n, nome: t.nome, texto: t.texto, feito: t.feito, g: t.g, m: t.m || 0, mt: t.mt || 0, v: t.v || 0, s: t.s && memoria(t.s) }))
});

/* ---------- servidor ---------- */
/* sinc = { host, segredo }. Do segredo saem duas coisas: o token que o servidor confere e a chave que
   cifra o álbum. O servidor nunca recebe o segredo nem a chave, então não consegue ler as anotações. */
let sinc = null, acesso = null, etag = null, remoto = null, estado = '', rodando = false, denovo = '', timer = 0;
const soma = async t => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const passa = async (dados, fluxo) => new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(fluxo)).arrayBuffer());
const leCodigo = t => {
  const m = t.replace(/\s/g, '').match(/((?:[a-z0-9-]+\.)+hstgr\.cloud)\/([\w-]{43})$/);
  return m && { host: m[1], segredo: m[2] };
};
async function prepara() {
  acesso = {
    token: Array.from(await soma('album-auth:' + sinc.segredo), x => x.toString(16).padStart(2, '0')).join(''),
    chave: await crypto.subtle.importKey('raw', await soma('album-dados:' + sinc.segredo), 'AES-GCM', false, ['encrypt', 'decrypt'])
  };
}
async function pede(method, headers, body) {
  const r = await fetch(`https://${sinc.host}/album`, {
    method, body, cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000),
    keepalive: !!body && body.length < 60000, headers: { ...headers, Authorization: 'Bearer ' + acesso.token }
  });
  if (r.status === 401) throw 'codigo';
  if (![200, 204, 304, 412].includes(r.status)) throw 'rede';
  return r;
}
const agenda = (ms = 1500, puxa = false) => { if (!sinc) return; clearTimeout(timer); timer = setTimeout(sincroniza, ms, puxa); };
/* puxa: pergunta ao servidor se há novidade. Sem isso, só envia; se outro aparelho gravou antes, o 412 avisa. */
async function sincroniza(puxa) {
  clearTimeout(timer); timer = 0;
  if (!sinc || !chave) return;
  if (a) return agenda(1000, puxa); /* arrastando: espera soltar */
  if (rodando) { denovo = denovo || (puxa === true ? 'puxa' : 'envia'); return; }
  rodando = true;
  try {
    if (!acesso) await prepara();
    for (let i = 0; i < 5; i++) {
      if (puxa === true || remoto === null || i) {
        const r = await pede('GET', etag ? { 'If-None-Match': etag } : {});
        if (r.status === 204) { etag = null; remoto = ''; }
        if (r.status === 200) {
          const u = new Uint8Array(await r.arrayBuffer());
          let la;
          try {
            la = JSON.parse(new TextDecoder().decode(await passa(
              await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, acesso.chave, u.slice(12)), new DecompressionStream('gzip'))));
          } catch { throw 'codigo'; }
          if (a) { denovo = 'puxa'; return; }
          etag = r.headers.get('ETag'); remoto = canon(la);
          const j = junta(d, la);
          if (canon(j) !== canon(d)) aplica(j);
        }
      }
      const envio = canon(d);
      if (envio === remoto) break;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cifrado = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, acesso.chave, await passa(envio, new CompressionStream('gzip')));
      const r = await pede('PUT', etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }, new Uint8Array([...iv, ...new Uint8Array(cifrado)]));
      if (r.status === 412) { etag = null; continue; }
      etag = r.headers.get('ETag'); remoto = envio;
      break;
    }
    estado = 'ok';
  } catch (e) { estado = e === 'codigo' ? 'codigo' : 'rede'; }
  finally {
    rodando = false;
    if (denovo) { agenda(300, denovo === 'puxa'); denovo = ''; }
    mostraEstado();
  }
}
/* troca o conteúdo pelo que veio do servidor sem atrapalhar quem está escrevendo */
function aplica(novo) {
  d = novo; base = foto();
  persiste();
  $('aviso').hidden = true;
  if (aberto) {
    aberto = d.topicos.find(t => t.id === aberto.id);
    if (!aberto) return $('janela').close();
    if ($('texto').value !== aberto.texto) $('texto').value = aberto.texto;
  }
  if (!document.activeElement?.closest('.pag header')) mostra();
}
function mostraEstado() {
  $('sincro').hidden = !sinc;
  $('sincro').classList.toggle('ruim', estado === 'codigo');
  $('sincro').textContent = { ok: 'Salvo no servidor', rede: 'Sem conexão com o servidor: salvo só neste aparelho por enquanto', codigo: 'O código deste aparelho não vale mais. Conecte de novo em Seus dados.' }[estado] || 'Conectando ao servidor...';
}
const mesmo = (x, y) => x && y && x.host === y.host && x.segredo === y.segredo;
async function conecta(cod) {
  if (mesmo(cod, sinc) && estado === 'ok') return true;
  while (rodando) await new Promise(ok => setTimeout(ok, 100));
  const antes = sinc;
  sinc = cod; acesso = null; etag = null; remoto = null; estado = '';
  mostraEstado();
  await sincroniza(true);
  if (estado === 'ok') { await persiste(); return true; }
  const falha = estado;
  sinc = antes; acesso = null; remoto = null; estado = antes ? 'rede' : '';
  mostraEstado();
  avisa(falha === 'codigo' ? 'O servidor não reconheceu este código.' : 'Não consegui falar com o servidor. Tente de novo em instantes.');
  return false;
}
addEventListener('online', () => sincroniza(true));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') sincroniza(true); else if (timer) sincroniza();
});
const feitas = () => d.topicos.filter(t => t.feito).length;
const nivel = q => POSTOS.findLastIndex(p => q >= p[0]);

/* ---------- desenho das figurinhas ---------- */
const TRIOS = [['#d5301f', '#ffc52e', '#fff'], ['#1d4ed0', '#ff8f6b', '#fff3c4'], ['#0a7a4b', '#ffd95a', '#e8442e'],
  ['#f08cb4', '#c22a6b', '#fff'], ['#0b6c7e', '#8fe0d2', '#ffc52e'], ['#ff8a1f', '#1d3f9e', '#fff']];
const gira = (q, f) => Array.from({ length: q }, (_, i) => `<g transform="rotate(${i * 360 / q} 50 50)">${f}</g>`).join('');
const MOTIVOS = [
  (b, c) => gira(12, `<path d="M50 50L42-30H58Z" fill="${b}"/>`) + `<circle cx="50" cy="50" r="21" fill="${c}"/><circle cx="50" cy="50" r="11" fill="${b}"/>`,
  (b, c) => [0, 1, 2, 3].map(i => `<path d="M-10 ${42 + i * 17}q15-16 30 0t30 0 30 0 30 0V110H-10Z" fill="${i % 2 ? c : b}"/>`).join('') + `<circle cx="68" cy="22" r="12" fill="${c}"/>`,
  (b, c) => gira(8, `<ellipse cx="50" cy="25" rx="11" ry="21" fill="${b}"/>`) + `<circle cx="50" cy="50" r="13" fill="${c}"/>`,
  (b, c) => `<path d="M50 14L84 26V52Q82 78 50 92Q18 78 16 52V26Z" fill="${b}"/><path d="M50 14V92Q18 78 16 52V26Z" fill="${c}"/><circle cx="50" cy="50" r="13" fill="${b}"/><path d="M50 37A13 13 0 0 1 50 63Z" fill="${c}"/>`,
  (b, c) => [44, 33, 22, 11].map((r, i) => `<circle cx="50" cy="100" r="${r * 2}" fill="${i % 2 ? c : b}"/>`).join('') + `<circle cx="22" cy="17" r="7" fill="${c}"/>`,
  (b, c) => `<path d="M50 10L61 38L91 39L67 57L76 87L50 69L24 87L33 57L9 39L39 38Z" fill="${b}"/><path d="M50 10L61 38L91 39L67 57L76 87L50 69Z" fill="${c}"/>`,
  (b, c) => `<path d="M0 100L34 30L68 100Z" fill="${b}"/><path d="M34 30L68 100H34Z" fill="${c}"/><path d="M46 100L72 50L104 100Z" fill="${b}"/><circle cx="74" cy="24" r="12" fill="${c}"/>`
];
const arte = n => {
  const [a, b, c] = TRIOS[n % TRIOS.length];
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="${a}"/>${MOTIVOS[n % MOTIVOS.length](b, c)}</svg><span class="num">${n}</span>`;
};

/* ---------- tela ---------- */
const fig = t => `<button class="fig${t.feito ? ' ok' : ''}" data-id="${esc(t.id)}" aria-label="${esc(t.nome)}, ${t.feito ? 'explicado' : 'falta explicar'}"><span class="arte">${arte(t.n)}</span><b>${esc(t.nome)}</b></button>`;
const da = g => d.topicos.filter(t => t.g === g);

function mostra(nova) {
  const soltas = da('');
  $('soltas').innerHTML = soltas.map(fig).join('');
  $('dica').hidden = soltas.length > 0;
  $('dica').textContent = d.topicos.length
    ? 'Tudo organizado. O próximo tópico que você adicionar aparece aqui.'
    : 'Adicione um tópico ali em cima e ele vira uma figurinha. Clique nela para escrever a sua explicação: quando você salva, ela ganha cor.';
  $('paginas').innerHTML = d.grupos.map(g => {
    const ts = da(g.id), ok = ts.filter(t => t.feito).length, cheia = ts.length && ok === ts.length;
    return `<section class="pag${cheia ? ' cheia' : ''}" data-lista="${esc(g.id)}">
      <header><input value="${esc(g.titulo)}" aria-label="Título do grupo" placeholder="Título do grupo" maxlength="60">
      <span class="conta">${cheia ? 'Completa!' : `${ok} de ${ts.length}`}</span>
      <button class="x" data-apaga="${esc(g.id)}" aria-label="Excluir grupo ${esc(g.titulo)}"><svg viewBox="0 0 18 18"><path d="M3 3l12 12M15 3L3 15"/></svg></button></header>
      <div class="grade">${ts.map(fig).join('')}<div class="vaga">Arraste uma figurinha para cá</div></div></section>`;
  }).join('') || `<div class="nada"><div class="leque">${[3, 6, 1].map(n => `<div class="arte">${arte(n)}</div>`).join('')}</div><h2>O álbum ainda não tem páginas</h2><p>Cada grupo é uma página com título. Crie uma e arraste as figurinhas para dentro.</p><button class="b" data-cria>Criar primeiro grupo</button></div>`;

  const q = feitas(), i = nivel(q), prox = POSTOS[i + 1];
  $('posto').textContent = POSTOS[i][1];
  $('total').textContent = `${q} de ${d.topicos.length} explicadas`;
  $('barra').style.width = prox ? `${(q - POSTOS[i][0]) / (prox[0] - POSTOS[i][0]) * 100}%` : '100%';
  $('falta').textContent = prox ? `${prox[0] - q === 1 ? 'Falta 1 explicação' : `Faltam ${prox[0] - q} explicações`} para virar ${prox[1]}` : 'Você chegou ao topo do álbum.';
  mostraStories();
  mostraAnki();
  if (nova) document.querySelector(`.fig[data-id="${nova}"]`)?.classList.add('nova');
}

/* ---------- avisos e festa ---------- */
let relogio;
function avisa(txt, antes) {
  const a = $('aviso');
  a.firstElementChild.textContent = txt;
  a.lastElementChild.hidden = !antes;
  a.lastElementChild.onclick = () => { d = JSON.parse(antes); grava(); mostra(); a.hidden = true; };
  a.hidden = false;
  clearTimeout(relogio);
  relogio = setTimeout(() => a.hidden = true, antes ? 8000 : 4000);
}
function festa(qtd, onde = document.body) {
  if (calmo.matches) return;
  for (let i = 0; i < qtd; i++) {
    const p = document.createElement('i');
    p.className = 'conf';
    p.style.cssText = `left:${Math.random() * 100}vw;top:-20px;background:${[...CORES, '#fff'][i % 7]}`;
    onde.append(p);
    p.animate([{ transform: 'none' }, { transform: `translate(${Math.random() * 160 - 80}px,110vh) rotate(${Math.random() * 900}deg)` }],
      { duration: 1500 + Math.random() * 1300, delay: Math.random() * 300, easing: 'cubic-bezier(.3,.2,.7,1)', fill: 'both' }).onfinish = () => p.remove();
  }
}

/* nada é excluído sem passar por aqui; o foco começa em Cancelar */
function confirma(titulo, texto, sim, rotulo = 'Excluir') {
  $('confTitulo').textContent = titulo;
  $('confTexto').textContent = texto;
  $('confSim').textContent = rotulo;
  $('confSim').classList.toggle('perigo', rotulo === 'Excluir');
  $('confSim').onclick = () => { $('confirma').close(); sim(); };
  $('confirma').showModal();
  $('confNao').focus();
}
$('confNao').onclick = () => $('confirma').close();

/* ---------- tópicos e grupos ---------- */
$('novo').onsubmit = e => {
  e.preventDefault();
  const nome = $('topico').value.trim();
  if (!nome) return;
  const t = { id: crypto.randomUUID(), n: d.n++, nome, texto: '', feito: false, g: '' };
  d.topicos.unshift(t);
  $('topico').value = '';
  grava(); mostra(t.id);
};
function criaGrupo() {
  const g = { id: crypto.randomUUID(), titulo: '' };
  d.grupos.unshift(g);
  grava(); mostra();
  document.querySelector(`[data-lista="${g.id}"] input`).focus();
}
$('novoGrupo').onclick = criaGrupo;
$('paginas').addEventListener('input', e => {
  const g = d.grupos.find(g => g.id === e.target.closest('.pag').dataset.lista);
  if (g) { g.titulo = e.target.value; grava(); }
});
$('paginas').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
$('paginas').addEventListener('click', e => {
  if (e.target.closest('[data-cria]')) return criaGrupo();
  const id = e.target.closest('[data-apaga]')?.dataset.apaga;
  if (!id) return;
  const g = d.grupos.find(g => g.id === id), q = da(id).length;
  if (!g) return mostra();
  confirma(`Excluir o grupo ${g.titulo || 'sem título'}?`,
    q ? `${q === 1 ? 'A figurinha dele volta' : `As ${q} figurinhas dele voltam`} para as soltas, com as explicações.` : 'Ele está vazio.', () => {
      const antes = JSON.stringify(d);
      d.grupos = d.grupos.filter(o => o.id !== id);
      d.topicos.forEach(t => { if (t.g === id) t.g = ''; });
      grava(); mostra();
      avisa('Grupo excluído.', antes);
    });
});

/* ---------- janela da explicação ---------- */
function abre(id) {
  const t = aberto = d.topicos.find(t => t.id === id);
  if (!t) return mostra();
  $('arte').innerHTML = arte(t.n);
  $('arte').classList.toggle('opaca', !t.feito);
  $('estado').textContent = t.feito ? 'Explicada. Releia e melhore quando quiser.' : 'Escreva a sua explicação para dar cor a esta figurinha.';
  $('nome').value = t.nome;
  $('texto').value = t.texto;
  $('grupo').innerHTML = '<option value="">Figurinhas soltas</option>' + d.grupos.map(g => `<option value="${esc(g.id)}">${esc(g.titulo || 'Grupo sem título')}</option>`).join('');
  $('grupo').value = t.g;
  $('texto').style.height = '';
  $('janela').showModal();
  cresce();
  $('janela').scrollTop = 0;
  /* no celular, abrir para reler não levanta o teclado */
  if (t.texto && matchMedia('(pointer:coarse)').matches) $('janela').firstElementChild.focus(); else $('texto').focus();
}
/* no celular o campo cresce com o texto, para ler tudo rolando a tela */
const cresce = () => { const x = $('texto'); if (innerWidth <= 620 && x.scrollHeight > x.clientHeight) x.style.height = x.scrollHeight + 4 + 'px'; };
/* o que foi digitado é guardado na hora: fechar nunca perde texto */
$('texto').oninput = () => { cresce(); aberto.texto = $('texto').value; if (!aberto.texto.trim()) aberto.feito = false; grava(); };
$('nome').oninput = () => { aberto.nome = $('nome').value.replace(/\s+/g, ' ').trim() || aberto.nome; grava(); };
$('nome').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('texto').focus(); } };
$('grupo').onchange = () => { aberto.g = $('grupo').value; grava(); };
$('texto').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('salva').click(); };
$('salva').onclick = () => {
  const t = aberto;
  if (!t.texto.trim()) { $('estado').textContent = 'Escreva pelo menos uma frase antes de salvar.'; return $('texto').focus(); }
  const primeira = !t.feito, antes = nivel(feitas());
  t.feito = true;
  grava(); $('janela').close();
  if (!primeira) return;
  const agora = nivel(feitas()), g = d.grupos.find(g => g.id === t.g);
  if (agora > antes) { festa(90); avisa(`Subiu de posto: agora você é ${POSTOS[agora][1]}!`); }
  else if (g && da(g.id).every(t => t.feito)) { festa(90); avisa(`Página completa: ${g.titulo || 'grupo sem título'}!`); }
  else festa(24);
};
$('fecha').onclick = $('fechaX').onclick = () => $('janela').close();
$('janela').onmousedown = e => { if (e.target === $('janela')) $('janela').close(); };
$('janela').onclose = () => {
  const id = aberto?.id;
  aberto = null;
  mostra(id);
  if (es) return es.atual ? cartao() : es.tela();
  document.querySelector(`.fig[data-id="${id}"]`)?.focus();
};
$('exclui').onclick = () => confirma(`Excluir ${aberto.nome}?`, 'A figurinha e a explicação dela serão apagadas.', () => {
  const antes = JSON.stringify(d);
  d.topicos = d.topicos.filter(t => t !== aberto);
  grava(); $('janela').close();
  avisa('Figurinha excluída.', antes);
});

/* ---------- arrastar e soltar (mouse: arraste; toque: segure e arraste) ---------- */
let a = null, ignoraClique = false;
const lugar = document.createElement('div');
lugar.className = 'lugar';

function comeca() {
  const r = a.el.getBoundingClientRect();
  a.voa = a.el.cloneNode(true);
  a.voa.classList.remove('nova');
  a.voa.classList.add('voa');
  a.voa.style.width = r.width + 'px';
  a.dx = a.x - r.left; a.dy = a.y - r.top;
  document.body.append(a.voa);
  document.body.classList.add('arrasta');
  a.el.after(lugar);
  a.el.classList.add('sai');
  navigator.vibrate?.(15);
  move(); a.raf = requestAnimationFrame(rola);
}
function move() {
  a.voa.style.left = a.x - a.dx + 'px';
  a.voa.style.top = a.y - a.dy + 'px';
  const lista = document.elementFromPoint(a.x, a.y)?.closest('[data-lista]');
  if (lista !== a.lista) { a.lista?.classList.remove('alvo'); lista?.classList.add('alvo'); a.lista = lista; }
  if (!lista) return lugar.remove();
  const grade = lista.querySelector('.grade');
  const antes = [...grade.querySelectorAll('.fig')].find(f => {
    if (f === a.el) return false;
    const r = f.getBoundingClientRect();
    return a.y < r.top || (a.y < r.bottom && a.x < r.left + r.width / 2);
  }) || grade.querySelector('.vaga');
  a.antes = antes?.dataset.id;
  if (lugar.parentNode !== grade || lugar.nextSibling !== (antes || null)) grade.insertBefore(lugar, antes || null);
}
/* perto da borda da tela, a página rola sozinha */
function rola() {
  if (!a?.voa) return;
  const v = a.y < 70 ? a.y - 70 : a.y > innerHeight - 70 ? a.y - innerHeight + 70 : 0;
  if (v) { scrollBy(0, v / 5); move(); }
  a.raf = requestAnimationFrame(rola);
}
function solta(vale) {
  if (!a) return;
  clearTimeout(a.espera);
  const { el, voa, lista, antes, raf } = a;
  a = null;
  if (!voa) return;
  cancelAnimationFrame(raf);
  voa.remove(); lugar.remove();
  document.body.classList.remove('arrasta');
  lista?.classList.remove('alvo');
  el.classList.remove('sai');
  ignoraClique = true;
  setTimeout(() => ignoraClique = false, 50);
  if (!vale || !lista) return;
  const t = d.topicos.find(t => t.id === el.dataset.id);
  d.topicos = d.topicos.filter(o => o !== t);
  const mudou = t.g !== lista.dataset.lista;
  t.g = lista.dataset.lista;
  const i = d.topicos.findIndex(o => o.id === antes);
  d.topicos.splice(i < 0 ? d.topicos.length : i, 0, t);
  grava(); mostra(t.id);
  if (mudou && t.g && t.feito && da(t.g).length > 1 && da(t.g).every(t => t.feito)) festa(50);
}
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('.fig');
  if (!el || e.button || a) return;
  a = { el, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, id: e.pointerId, toque: e.pointerType === 'touch' };
  if (a.toque) a.espera = setTimeout(comeca, 260);
});
document.addEventListener('pointermove', e => {
  if (!a || e.pointerId !== a.id) return;
  a.x = e.clientX; a.y = e.clientY;
  if (a.voa) return move();
  if (Math.hypot(a.x - a.x0, a.y - a.y0) < 7) return;
  if (a.toque) solta(false); else comeca();
});
document.addEventListener('pointerup', e => { if (e.pointerId === a?.id) solta(true); });
document.addEventListener('pointercancel', e => { if (e.pointerId === a?.id) solta(false); });
document.addEventListener('touchmove', e => { if (a?.voa) e.preventDefault(); }, { passive: false });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && a) solta(false); });
document.addEventListener('contextmenu', e => { if (e.target.closest('.fig') && a) e.preventDefault(); });
document.addEventListener('dragstart', e => e.preventDefault());
document.addEventListener('click', e => {
  const f = e.target.closest('.fig');
  if (f && !ignoraClique) abre(f.dataset.id);
});

/* ---------- senha ---------- */
const TENTATIVAS = CHAVE + '-tentativas';
let primeiro = '', ocupado = false;
const recado = t => $('recado').textContent = t;
function tranca() {
  const novo = !guardado()?.dados;
  $('leque').innerHTML = [3, 6, 1].map(n => `<div class="arte">${arte(n)}</div>`).join('');
  $('trancaTitulo').textContent = novo ? 'Crie sua senha' : 'Álbum trancado';
  $('trancaTexto').textContent = novo
    ? 'Escolha 4 dígitos. Não dá para recuperar a senha: se você esquecer, as anotações se perdem.'
    : 'Digite seus 4 dígitos para abrir.';
  $('esqueci').hidden = novo;
  $('tenho').hidden = !novo || !!convite;
  $('pin').focus();
}
async function entra() {
  const pin = $('pin').value, g = guardado();
  if (ocupado || !/^\d{4}$/.test(pin)) return;
  $('pin').value = '';
  if (g?.dados) {
    const t = JSON.parse(localStorage.getItem(TENTATIVAS) || '{"erros":0,"ate":0}');
    const espera = Math.ceil((t.ate - Date.now()) / 1000);
    if (espera > 0) return recado(`Muitas tentativas. Espere ${espera} s.`);
    ocupado = true; recado('Abrindo...');
    try {
      const k = await criaChave(pin, g.sal, g.voltas);
      recebe(await decifra(k, g));
      chave = k; cofre = { v: 2, sal: g.sal, voltas: g.voltas };
    } catch {
      t.erros++;
      /* a cada 5 erros, uma espera maior: 30 s, 60 s, 120 s... até 1 h */
      if (t.erros % 5 === 0) t.ate = Date.now() + Math.min(3600, 30 * 2 ** (t.erros / 5 - 1)) * 1000;
      localStorage.setItem(TENTATIVAS, JSON.stringify(t));
      return recado('Senha errada. Tente de novo.');
    } finally { ocupado = false; }
    localStorage.removeItem(TENTATIVAS);
  } else {
    if (!primeiro) { primeiro = pin; $('trancaTitulo').textContent = 'Repita a senha'; return recado(''); }
    if (primeiro !== pin) { primeiro = ''; tranca(); return recado('As senhas não bateram. Comece de novo.'); }
    ocupado = true; recado('Trancando suas anotações...');
    recebe(g?.topicos ? g : vazio()); /* o que já existia sem senha é mantido e passa a ficar cifrado */
    cofre = { v: 2, sal: b64(crypto.getRandomValues(new Uint8Array(16))), voltas: VOLTAS };
    chave = await criaChave(pin, cofre.sal, VOLTAS);
    if (!await grava()) { chave = null; primeiro = ''; ocupado = false; return recado('Este navegador não deixou salvar.'); }
    ocupado = false;
  }
  $('tranca').hidden = true;
  document.querySelector('.tudo').hidden = false;
  mostra();
  mexeu();
  mostraEstado();
  if (convite) { if (await conecta(convite)) avisa('Conectado. Este aparelho agora salva no servidor.'); convite = null; }
  else sincroniza(true);
}
$('pin').oninput = () => { $('pin').value = $('pin').value.replace(/\D/g, ''); entra(); };
$('entra').onsubmit = e => { e.preventDefault(); entra(); };
$('esqueci').onclick = () => {
  $('trancaTexto').textContent = 'Sem a senha não dá para ler as anotações. O único jeito é apagar todos os tópicos e grupos e começar um álbum novo.';
  $('esqueci').hidden = true; $('apaga').hidden = false;
};
$('apaga').onclick = () => confirma('Apagar o álbum inteiro?', 'Todos os tópicos, grupos e explicações serão apagados. Isso não tem volta.',
  () => { localStorage.removeItem(CHAVE); localStorage.removeItem(TENTATIVAS); location.reload(); });

/* tranca no botão ou depois de 10 minutos parado; recarregar limpa a chave e os textos da memória */
const fecha = async () => {
  if (timer) await Promise.race([sincroniza(), new Promise(ok => setTimeout(ok, 3000))]);
  await fila; location.reload();
};
let ultimo = 0;
const mexeu = () => { ultimo = Date.now(); };
$('bloqueia').onclick = fecha;
const confere = () => { if (chave && Date.now() - ultimo > 600000) { chave && fecha(); return true; } };
for (const ev of ['pointerdown', 'keydown', 'scroll']) addEventListener(ev, () => confere() || mexeu(), { passive: true, capture: true });
document.addEventListener('visibilitychange', confere);
setInterval(confere, 15000);

/* outra aba aberta: acompanha as mudanças */
addEventListener('storage', async e => {
  if (e.key !== CHAVE) return;
  if (!chave) return location.reload();
  if (aberto || a) return;
  try { recebe(await decifra(chave, guardado())); mostra(); } catch { location.reload(); }
});

/* ---------- modo Anki ---------- */
/* t.s guarda a memória de cada figurinha: e estado (n nova, a aprendendo, r revisão, l reaprendendo), p passo,
   q quando volta (hora em a/l, dia em r), iv intervalo em dias, ef facilidade, rep respostas, err erros,
   lap esquecimentos, u última mudança (vale a mais nova entre aparelhos), sus suspensa, ent dia em que foi adiada */
const memoria = s => ({ e: s.e, p: s.p, q: s.q, iv: s.iv, ef: s.ef, rep: s.rep, err: s.err, lap: s.lap, u: s.u, sus: s.sus, ent: s.ent });
const virgem = () => ({ e: 'n', p: 0, q: 0, iv: 0, ef: 2.5, rep: 0, err: 0, lap: 0, u: 0, sus: 0, ent: 0 });
const MIN = 60000, PASSOS = [1, 10], ADIANTA = 20 * MIN;
/* número do dia; como no Anki, o dia vira às 4h da manhã */
const diaN = (ms = Date.now()) => { const x = new Date(ms - 4 * 36e5); return Math.floor(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5); };
const opcoes = () => ({ novas: 10, revisoes: 200, maximo: 45, ...d.anki });
/* as regras clássicas do Anki (SM-2). nota: 1 errei, 2 difícil, 3 bom, 4 fácil */
function responde(s, nota, chaveId, agora = Date.now(), maximo = opcoes().maximo) {
  const x = { ...virgem(), ...s, rep: (s?.rep || 0) + 1, u: Math.max(agora, (s?.u || 0) + 1), ent: 0 }, hj = diaN(agora);
  if (nota === 1) x.err++;
  const espera = (e, p, min) => Object.assign(x, { e, p, q: agora + min * MIN });
  const revisa = iv => Object.assign(x, { e: 'r', p: 0, iv: Math.min(maximo, iv), q: hj + Math.min(maximo, iv) });
  if (x.e === 'n' || x.e === 'a') {
    if (nota === 1) return espera('a', 0, PASSOS[0]);
    if (nota === 2) return espera('a', x.p, x.p ? PASSOS[1] : 6);
    if (nota === 3) return x.p + 1 < PASSOS.length ? espera('a', x.p + 1, PASSOS[x.p + 1]) : revisa(1);
    return revisa(4);
  }
  if (x.e === 'l') {
    if (nota < 3) return espera('l', 0, nota === 1 ? 10 : 15);
    return revisa(nota === 3 ? x.iv : x.iv + 1);
  }
  const atraso = Math.max(0, hj - x.q), { iv, ef } = x;
  if (nota === 1) { x.lap++; x.ef = Math.max(1.3, +(ef - .2).toFixed(2)); x.iv = 1; return espera('l', 0, 10); }
  /* pequena variação fixa por cartão, para os que entraram juntos não voltarem sempre no mesmo dia */
  let h = x.rep; for (const c of chaveId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const varia = n => Math.round(n < 7 ? n : n * (.95 + (h % 101) / 1000));
  const dificil = Math.max(iv + 1, varia(iv * 1.2)), bom = Math.max(dificil + 1, varia((iv + atraso / 2) * ef)), facil = Math.max(bom + 1, varia((iv + atraso) * ef * 1.3));
  x.ef = Math.max(1.3, +(ef + [-.15, 0, .15][nota - 2]).toFixed(2));
  return revisa([dificil, bom, facil][nota - 2]);
}
const emQuanto = (x, agora = Date.now()) => {
  if (x.e !== 'r') return `${Math.max(1, Math.round((x.q - agora) / MIN))} min`;
  return x.iv < 31 ? `${x.iv} ${x.iv === 1 ? 'dia' : 'dias'}` : `${(x.iv / 30).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${x.iv < 45 ? 'mês' : 'meses'}`;
};

/* contagem do dia: [respostas, erros, novas, revisões], uma linha por aparelho */
const aparelho = () => { let x = localStorage.getItem(CHAVE + '-aparelho'); if (!x) localStorage.setItem(CHAVE + '-aparelho', x = crypto.randomUUID().slice(0, 8)); return x; };
const doDiario = (de, ate = de) => {
  const r = [0, 0, 0, 0];
  for (const [dia, linhas] of Object.entries(d.diario || {})) if (+dia >= de && +dia <= ate) for (const n of Object.values(linhas)) n.forEach((v, i) => r[i] += v);
  return r;
};
function anota(ns) {
  const hj = diaN(), linhas = (d.diario ??= {})[hj] ??= {}, ap = aparelho();
  linhas[ap] = (linhas[ap] || [0, 0, 0, 0]).map((v, i) => Math.max(0, v + ns[i]));
  for (const dia in d.diario) if (+dia < hj - 365) delete d.diario[dia];
}

const TODAS = '*';
const doBaralho = k => d.topicos.filter(t => t.feito && (k === TODAS || t.g === k));
/* separa o que há para hoje, respeitando os limites por dia */
function paraHoje(k) {
  const hj = diaN(), o = opcoes(), [, , nv, rv] = doDiario(hj), ts = doBaralho(k).filter(t => !t.s?.sus && t.s?.ent !== hj);
  return {
    novas: ts.filter(t => !t.s || t.s.e === 'n').slice(0, Math.max(0, o.novas - nv)),
    aprendendo: ts.filter(t => t.s && 'al'.includes(t.s.e)).sort((x, y) => x.s.q - y.s.q),
    revisar: ts.filter(t => t.s?.e === 'r' && t.s.q <= hj).sort((x, y) => x.s.q - y.s.q || x.s.iv - y.s.iv).slice(0, Math.max(0, o.revisoes - rv))
  };
}
const total = f => f.novas.length + f.aprendendo.length + f.revisar.length;
function mostraAnki() {
  const tem = doBaralho(TODAS).length;
  $('anki').hidden = !tem;
  if (!tem) return;
  const q = total(paraHoje(TODAS));
  $('ankiQuantas').textContent = q ? `${q} ${q === 1 ? 'cartão' : 'cartões'} para agora` : 'Em dia por hoje';
}

/* lacunas: {{trecho}}, e também a forma do Anki {{c1::trecho::dica}} */
const LACUNA = /\{\{(?:c\d+::)?([\s\S]+?)(?:::([\s\S]+?))?\}\}/g;
const semLacuna = t => t.replace(LACUNA, '$1');
const comLacuna = (t, aberta) => {
  let r = '', i = 0;
  for (const m of t.matchAll(LACUNA)) { r += esc(t.slice(i, m.index)) + `<mark>${aberta ? esc(m[1]) : esc(m[2] || '...')}</mark>`; i = m.index + m[0].length; }
  return r + esc(t.slice(i));
};

let es = null; /* { k, tela, atual, virado, treino, lista, desfaz, feitas } */
const nomeBaralho = k => k === TODAS ? 'Todas as figurinhas' : k === '' ? 'Figurinhas soltas' : nomeDo(k);
const pinta = (titulo, html, volta = 'baralhos') => {
  $('esTitulo').textContent = titulo;
  $('esVolta').hidden = !volta; $('esVolta').dataset.ac = volta || '';
  $('esCorpo').innerHTML = html; $('esPe').innerHTML = ''; $('esConta').innerHTML = '';
  $('esCorpo').scrollTop = 0;
};
const conta = (f, atual) => [['novas', 'nv'], ['aprendendo', 'ap'], ['revisar', 'rv']]
  .map(([c, cls]) => `<span class="${cls}${f[c].some(t => t.id === atual) ? ' este' : ''}" title="${c}">${f[c].length}</span>`).join('');
const TELAS = {
  baralhos() {
    es.atual = null; es.treino = false; es.tela = TELAS.baralhos;
    const ks = [TODAS, ...d.grupos.map(g => g.id), ''].filter(k => doBaralho(k).length);
    pinta('Modo Anki', `<div class="bar cabeca"><b></b><span>Novas</span><span>Aprender</span><span>Revisar</span></div>`
      + ks.map(k => `<button class="bar${k === TODAS ? ' todas' : ''}" data-ac="estuda" data-k="${esc(k)}"><b>${esc(nomeBaralho(k))}</b>${conta(paraHoje(k))}</button>`).join('')
      + `<p class="nota">Só entram figurinhas já explicadas. Tente lembrar antes de ver a resposta e diga como foi: o álbum decide quando cada uma volta.</p>`, '');
    $('esPe').innerHTML = '<button class="b claro" data-ac="numeros">Estatísticas</button><button class="b claro" data-ac="ajustes">Opções</button>';
  },
  numeros() {
    es.tela = TELAS.numeros;
    const hj = diaN(), [r, e, n] = doDiario(hj), [r30, e30] = doDiario(hj - 29, hj), ts = doBaralho(TODAS), pc = (x, y) => x ? `${Math.round((x - y) / x * 100)}%` : 'sem dados';
    const ativas = ts.filter(t => !t.s?.sus), sus = ts.filter(t => t.s?.sus);
    const linha = (a, b) => `<div><dt>${a}</dt><dd>${b}</dd></div>`, q = f => ativas.filter(f).length;
    const nomes = i => i === 1 ? 'Amanhã' : new Date(Date.now() + i * 864e5).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric' });
    const duras = ativas.filter(t => t.s?.err).sort((x, y) => y.s.lap - x.s.lap || y.s.err - x.s.err || x.s.ef - y.s.ef).slice(0, 5);
    pinta('Estatísticas', `<h3>Hoje</h3><dl>${linha('Respostas', r)}${linha('Acertos', pc(r, e))}${linha('Novas vistas', n)}</dl>
      <h3>Últimos 30 dias</h3><dl>${linha('Respostas', r30)}${linha('Acertos', pc(r30, e30))}</dl>
      <h3>Seus cartões</h3><dl>${linha('Novos', q(t => !t.s || t.s.e === 'n'))}${linha('Aprendendo', q(t => t.s && 'al'.includes(t.s.e)))}${linha('Recentes, até 20 dias', q(t => t.s?.e === 'r' && t.s.iv < 21))}${linha('Firmes, 21 dias ou mais', q(t => t.s?.e === 'r' && t.s.iv >= 21))}</dl>
      <h3>Revisões que vêm aí</h3><dl>${[1, 2, 3, 4, 5, 6, 7].map(i => linha(nomes(i), q(t => t.s?.e === 'r' && t.s.q === hj + i))).join('')}</dl>
      <h3>As que mais te derrubam</h3>${duras.length ? duras.map(t => `<button class="bar" data-ac="edita" data-id="${esc(t.id)}"><b>${esc(t.nome)}</b><em>${t.s.err} ${t.s.err === 1 ? 'erro' : 'erros'}</em></button>`).join('') : '<p class="nota">Nenhum erro até agora.</p>'}
      ${sus.length ? `<h3>Suspensas</h3>${sus.map(t => `<div class="bar"><b>${esc(t.nome)}</b><button data-ac="reativa" data-id="${esc(t.id)}">Reativar</button></div>`).join('')}` : ''}`);
  },
  ajustes() {
    es.tela = TELAS.ajustes;
    const o = opcoes(), campo = (id, nome, v, min, max, nota) => `<label>${nome}<input type="number" inputmode="numeric" id="${id}" min="${min}" max="${max}" value="${v}" required><small>${nota}</small></label>`;
    pinta('Opções', `<form id="opcoes">${campo('oNovas', 'Novas por dia', o.novas, 0, 200, 'Cada nova vira várias revisões depois. Comece com poucas.')}
      ${campo('oRevisoes', 'Máximo de revisões por dia', o.revisoes, 1, 999, 'Se passar disso, o resto fica para o dia seguinte.')}
      ${campo('oMaximo', 'Intervalo máximo, em dias', o.maximo, 1, 365, 'Nenhum cartão fica mais tempo que isso sem aparecer.')}
      <button class="b">Salvar opções</button></form>`);
  }
};
function estuda(k, treino) {
  Object.assign(es, { k, treino: !!treino, feitas: 0, atual: null, tela: () => estuda(k, treino) });
  if (treino) es.lista = doBaralho(k).filter(t => !t.s?.sus).map(t => [Math.random(), t.id]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  proximo();
}
/* ordem: o que errou e já venceu, revisões, novas; por fim adianta em até 20 minutos o que está aprendendo */
function proximo() {
  es.virado = false;
  if (es.treino) es.atual = es.lista.find(id => d.topicos.some(t => t.id === id));
  else {
    const f = paraHoje(es.k), ja = Date.now(), ap = f.aprendendo, outra = ap.find(t => t.id !== es.ultima) || ap[0];
    es.atual = (ap.find(t => t.s.q <= ja) || f.revisar[0] || f.novas[0] || (outra && outra.s.q <= ja + ADIANTA ? outra : null))?.id;
  }
  if (es.atual) cartao(); else acabouBaralho();
}
function cartao() {
  const t = d.topicos.find(t => t.id === es.atual);
  if (!t || !t.feito) return proximo();
  pinta(nomeBaralho(es.k), '');
  $('esConta').innerHTML = es.treino ? `<span>${es.lista.length}</span>` : conta(paraHoje(es.k), t.id);
  const lac = semLacuna(t.texto) !== t.texto;
  $('esCorpo').innerHTML = `<article class="cartao${es.virado ? ' virado' : ''}"><div class="arte">${arte(t.n)}</div>
    <div class="frente"><small>${esc(t.g ? nomeDo(t.g) : 'Figurinhas soltas')}</small><h3>${esc(t.nome)}</h3></div>
    ${es.virado || lac ? `<p class="resp">${comLacuna(t.texto, es.virado)}</p>` : '<p class="nota">O que você lembra sobre isso?</p>'}</article>`;
  $('esPe').innerHTML = (es.virado
    ? `<div class="notas">${(es.treino ? [[1, 'Errei'], [3, 'Acertei']] : [[1, 'Errei'], [2, 'Difícil'], [3, 'Bom'], [4, 'Fácil']]).map(([n, nome]) => `<button class="n${n}" data-ac="nota" data-n="${n}"><small>${es.treino ? (n === 1 ? 'de novo' : 'próxima') : emQuanto(responde(t.s, n, t.id))}</small>${nome}</button>`).join('')}</div>`
    : '<button class="b vira" data-ac="vira">Mostrar resposta</button>')
    + `<div class="extras"><button data-ac="desfaz"${es.desfaz.length && !es.treino ? '' : ' disabled'}>Desfazer</button><button data-ac="edita" data-id="${esc(t.id)}">Editar</button>${es.treino ? '' : '<button data-ac="adia">Adiar</button><button data-ac="suspende">Suspender</button>'}</div>`;
}
function acabouBaralho() {
  const [r, e] = doDiario(diaN()), tem = doBaralho(es.k).some(t => !t.s?.sus), sobra = doBaralho(es.k).filter(t => !t.s?.sus && (!t.s || t.s.e === 'n')).length;
  pinta(nomeBaralho(es.k), `<div class="acabou"><h3>${es.treino ? 'Treino concluído!' : 'Em dia por hoje!'}</h3>
    <p>${es.treino ? 'O treino não muda a data das revisões.' : r ? `Hoje você respondeu ${r} ${r === 1 ? 'vez' : 'vezes'}, com ${Math.round((r - e) / r * 100)}% de acerto.` : 'Nada para revisar agora.'}${!es.treino && sobra ? ` Ainda há ${sobra} ${sobra === 1 ? 'nova' : 'novas'} para os próximos dias.` : ''}</p>
    ${tem ? '<button class="b" data-ac="treina">Treinar mesmo assim</button>' : ''}<button class="b claro" data-ac="baralhos">Ver baralhos</button></div>`);
  if (es.feitas) festa(50, $('estudo'));
  if (es.desfaz.length && !es.treino) $('esPe').innerHTML = '<div class="extras"><button data-ac="desfaz">Desfazer última resposta</button></div>';
}
/* guarda no aparelho na hora; para o servidor, junta várias respostas num envio só */
const guardaMemoria = () => { persiste(); agenda(8000); mexeu(); };
const muda = (t, campos) => { t.s = { ...virgem(), ...t.s, ...campos, u: Math.max(Date.now(), (t.s?.u || 0) + 1) }; };
const ACOES = {
  baralhos: () => TELAS.baralhos(), numeros: () => TELAS.numeros(), ajustes: () => TELAS.ajustes(),
  estuda: b => estuda(b.dataset.k), treina: () => estuda(es.k, true),
  vira() { es.virado = true; cartao(); },
  nota(b) {
    const n = +b.dataset.n, t = d.topicos.find(t => t.id === es.atual);
    es.feitas++;
    if (es.treino) { es.lista = es.lista.filter(id => id !== es.atual); if (n === 1) es.lista.push(es.atual); return proximo(); }
    if (!t) return proximo();
    const era = t.s?.e || 'n', ns = [1, n === 1 ? 1 : 0, era === 'n' ? 1 : 0, era === 'r' ? 1 : 0];
    es.desfaz = [...es.desfaz.slice(-29), { id: t.id, s: t.s, ns }];
    t.s = responde(t.s, n, t.id);
    es.ultima = t.id;
    anota(ns); guardaMemoria();
    if (n === 1 && t.s.lap >= 8 && t.s.lap % 4 === 0 && era === 'r') recadoAnki(`Você já esqueceu "${t.nome}" ${t.s.lap} vezes. Vale editar e deixar a explicação mais curta.`);
    proximo();
  },
  desfaz() {
    const x = es.desfaz.pop(), t = x && d.topicos.find(t => t.id === x.id);
    if (!t) return;
    const u = t.s.u;
    t.s = x.s; muda(t, {}); t.s.u = Math.max(t.s.u, u + 1);
    if (x.ns) anota(x.ns.map(v => -v));
    guardaMemoria();
    es.atual = t.id; es.virado = false; cartao();
  },
  edita: b => abre(b.dataset.id),
  adia() { const t = d.topicos.find(t => t.id === es.atual); es.desfaz.push({ id: t.id, s: t.s }); muda(t, { ent: diaN() }); guardaMemoria(); recadoAnki('Adiada para amanhã.'); proximo(); },
  suspende() { const t = d.topicos.find(t => t.id === es.atual); es.desfaz.push({ id: t.id, s: t.s }); muda(t, { sus: 1 }); guardaMemoria(); recadoAnki('Suspensa. Para voltar, abra Estatísticas.'); proximo(); },
  reativa(b) { muda(d.topicos.find(t => t.id === b.dataset.id), { sus: 0 }); guardaMemoria(); TELAS.numeros(); }
};
let recadoTempo = 0;
function recadoAnki(t) {
  $('esRecado').textContent = t; $('esRecado').hidden = false;
  clearTimeout(recadoTempo); recadoTempo = setTimeout(() => $('esRecado').hidden = true, 4500);
}
$('abreAnki').onclick = () => { es = { desfaz: [] }; $('estudo').showModal(); TELAS.baralhos(); };
$('esFecha').onclick = () => $('estudo').close();
$('estudo').onclose = () => { es = null; $('esRecado').hidden = true; if (timer) sincroniza(); mostra(); };
$('estudo').addEventListener('click', e => {
  const b = e.target.closest('[data-ac]');
  if (b && !b.disabled) return ACOES[b.dataset.ac]?.(b);
  if (es?.atual && !es.virado && e.target.closest('.cartao')) ACOES.vira();
});
$('estudo').addEventListener('submit', e => {
  e.preventDefault();
  const n = (id, min, max) => Math.min(max, Math.max(min, Math.round(+$(id).value) || 0));
  d.anki = { novas: n('oNovas', 0, 200), revisoes: n('oRevisoes', 1, 999), maximo: n('oMaximo', 1, 365), m: Date.now() };
  guardaMemoria(); TELAS.baralhos(); recadoAnki('Opções salvas.');
});
/* teclado, como no Anki: espaço mostra e depois vale Bom; 1 a 4 avaliam; Z desfaz */
document.addEventListener('keydown', e => {
  if (!es?.atual || aberto || $('confirma').open || e.ctrlKey || e.metaKey || e.repeat) return;
  const nota = n => $('esPe').querySelector(`[data-n="${n}"]`);
  if (e.key === ' ' || e.key === 'Enter') { if (e.key === 'Enter' && e.target.closest('button')) return; e.preventDefault(); es.virado ? ACOES.nota(nota(3)) : ACOES.vira(); }
  else if (es.virado && /^[1-4]$/.test(e.key) && nota(e.key)) ACOES.nota(nota(e.key));
  else if (e.key.toLowerCase() === 'z' && es.desfaz.length && !es.treino) ACOES.desfaz();
});
/* no editor: transforma o trecho selecionado em lacuna */
$('lacuna').onpointerdown = e => e.preventDefault();
$('lacuna').onclick = () => {
  const x = $('texto'), i = x.selectionStart, f = x.selectionEnd, s = x.value.slice(i, f);
  if (!s.trim()) { $('estado').textContent = 'Selecione uma palavra da explicação e toque em Esconder trecho.'; return; }
  x.setRangeText(/^\{\{[\s\S]+\}\}$/.test(s) ? semLacuna(s) : `{{${s}}}`, i, f, 'select');
  x.oninput();
};

/* ---------- versão nova ---------- */
/* o app da Tela de Início volta da memória sem recarregar; ao abrir, confere se o site mudou e recarrega sozinho */
const versoes = t => (t.match(/[\w-]+\.(js|css)\?v=\d+/g) || []).sort().join();
const atual = versoes([...document.querySelectorAll('script[src],link[href]')].map(x => x.getAttribute('src') || x.getAttribute('href')).join(' '));
let conferido = 0;
async function atualiza() {
  if (top !== self || Date.now() - conferido < 60000) return;
  conferido = Date.now();
  try {
    const r = await fetch(location.pathname, { cache: 'reload', signal: AbortSignal.timeout(10000) });
    const nova = r.ok && versoes(await r.text());
    /* uma tentativa por versão, para nunca ficar recarregando em círculo */
    if (!nova || nova === atual || sessionStorage.getItem('versao') === nova) return;
    /* no meio de uma leitura, escrita ou senha, espera a próxima abertura */
    if (document.querySelector('dialog[open]') || a || ocupado || $('pin').value || primeiro && !chave || convite || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && document.activeElement.value) { conferido = 0; return; }
    sessionStorage.setItem('versao', nova);
    await fecha();
  } catch { /* sem internet: fica com a versão que tem */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') atualiza(); });
addEventListener('pageshow', atualiza);

/* ---------- conectar aparelhos ---------- */
const linkDoAlbum = c => `${location.origin}${location.pathname}#conectar=${c.host}/${c.segredo}`;
const copia = async (botao, texto) => {
  try { await navigator.clipboard.writeText(texto); botao.textContent = 'Copiado'; } catch { prompt('Copie:', texto); }
};
let convite = leCodigo(location.hash);
/* o código não fica no endereço; só no passo a passo do iPhone, para a página abrir igual ao passar da câmera para o Safari */
const passos = !!convite && navigator.standalone === false && !guardado();
const limpaEndereco = () => history.replaceState(null, '', location.pathname);
if (convite && !passos) limpaEndereco();
addEventListener('hashchange', () => { if (leCodigo(location.hash)) location.reload(); });

$('tenho').onclick = () => { $('tenho').hidden = true; $('entra').hidden = true; $('recebeCodigo').hidden = false; $('codigo').focus(); };
$('recebeCodigo').onsubmit = e => {
  e.preventDefault();
  convite = leCodigo($('codigo').value);
  if (!convite) return recado('Esse código não parece completo. Copie de novo no outro aparelho.');
  $('recebeCodigo').hidden = true; $('entra').hidden = false;
  tranca(); recado('Código recebido. Agora crie a senha deste aparelho.');
};
$('conecta').onclick = async () => {
  const ligado = sinc && estado !== 'codigo';
  $('comCodigo').hidden = !ligado; $('semCodigo').hidden = ligado;
  $('conexao').showModal();
  if (!ligado) return;
  const link = linkDoAlbum(sinc);
  $('copiaLink').textContent = 'Copiar link';
  $('copiaLink').onclick = () => copia($('copiaLink'), link);
  if (!window.qrcode) await new Promise((ok, erro) => { const x = document.createElement('script'); x.src = 'qrcode.js'; x.onload = ok; x.onerror = erro; document.head.append(x); }).catch(() => {});
  if (!window.qrcode) return;
  const q = qrcode(0, 'M');
  q.addData(link); q.make();
  let p = '';
  for (let y = 0; y < q.getModuleCount(); y++) for (let x = 0; x < q.getModuleCount(); x++) if (q.isDark(y, x)) p += `M${x + 4} ${y + 4}h1v1h-1z`;
  const t = q.getModuleCount() + 8;
  $('qr').innerHTML = `<svg viewBox="0 0 ${t} ${t}" role="img" aria-label="QR code para abrir o álbum em outro aparelho" shape-rendering="crispEdges"><path d="${p}"/></svg>`;
};
$('conexao').onclose = () => { $('qr').textContent = ''; };
$('semCodigo').onsubmit = async e => {
  e.preventDefault();
  const c = leCodigo($('codigo2').value);
  if (!c) return $('erroCodigo').textContent = 'Esse código não parece completo.';
  $('erroCodigo').textContent = 'Conectando...';
  const ok = await conecta(c);
  $('erroCodigo').textContent = ok ? '' : 'Não conectou. Confira o código e tente de novo.';
  if (ok) { $('codigo2').value = ''; $('conexao').close(); avisa('Conectado. Este aparelho agora salva no servidor.'); }
};
$('fechaConexao').onclick = () => $('conexao').close();

/* ---------- exportar e importar ---------- */
$('exporta').onclick = async () => {
  const f = t => ({
    id: t.id, numero: t.n, topico: t.nome, explicacao: t.texto, explicada: t.feito,
    revisao: t.s?.rep ? { vezes: t.s.rep, erros: t.s.err, esquecimentos: t.s.lap, facilidade: t.s.ef, intervaloDias: t.s.iv, suspensa: !!t.s.sus } : undefined
  });
  const arq = {
    formato: 'album-de-estudos', versao: 1, exportadoEm: new Date().toISOString(),
    instrucoes: 'Para atualizar: corrija topico e explicacao e mantenha os id. revisao é só informação do modo Anki (muitos erros = difícil) e é ignorada ao importar. Trechos {{assim}} viram lacuna no modo Anki. Figurinha ou grupo sem id entra como novo. O que não estiver no arquivo continua no álbum.',
    grupos: d.grupos.map(g => ({ id: g.id, titulo: g.titulo, figurinhas: da(g.id).map(f) })),
    soltas: da('').map(f)
  };
  const arquivo = new File([JSON.stringify(arq, null, 2)], `album-de-estudos-${hoje()}.json`, { type: 'application/json' });
  /* no iPhone abre o menu de compartilhar: dá para salvar em Arquivos ou mandar direto para outro app */
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [arquivo] })) {
    try { return await navigator.share({ files: [arquivo] }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const l = document.createElement('a');
  l.href = URL.createObjectURL(arquivo); l.download = arquivo.name;
  document.body.append(l); l.click(); l.remove();
  setTimeout(() => URL.revokeObjectURL(l.href), 60000);
};
const junto = (t, q) => typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, q) : '';
const igual = (x, y) => x.toLocaleLowerCase() === y.toLocaleLowerCase();
/* monta o álbum atualizado numa cópia; nada muda antes da confirmação */
function planeja(arq) {
  if (arq?.formato !== 'album-de-estudos' || !Array.isArray(arq.grupos)) throw 0;
  const novo = structuredClone(d), c = { mudou: 0, nova: 0, mantida: 0, grupo: 0 }, vistos = new Set();
  const quando = Date.parse(arq.exportadoEm) || Infinity;
  const acha = (lista, o, campo, nome) => {
    const x = lista.find(i => i.id === o.id) || (!o.id && nome && lista.find(i => igual(i[campo], nome)));
    return x && !vistos.has(x.id) ? x : null;
  };
  const novoId = (o, lista) => typeof o.id === 'string' && /^[\w-]{1,64}$/.test(o.id) && !lista.some(i => i.id === o.id) ? o.id : crypto.randomUUID();
  const figurinhas = (lista, g) => {
    for (const f of Array.isArray(lista) ? lista : []) {
      const nome = junto(f?.topico, 140), texto = typeof f?.explicacao === 'string' ? f.explicacao.slice(0, 50000) : '';
      if (!nome) continue;
      const feito = !!texto.trim() && f.explicada !== false;
      const t = acha(novo.topicos, f, 'nome', nome);
      if (!t) {
        const n = { id: novoId(f, novo.topicos), n: novo.n++, nome, texto, feito, g };
        novo.topicos.push(n); vistos.add(n.id); c.nova++;
        continue;
      }
      vistos.add(t.id);
      const antes = conteudo(t) + t.g;
      /* o que você mexeu no álbum depois de exportar não é sobrescrito */
      if ((t.mt || 0) <= quando) Object.assign(t, { nome, texto, feito });
      else if (conteudo(t) !== conteudo({ nome, texto, feito })) c.mantida++;
      if ((t.m || 0) <= quando) t.g = g;
      if (antes !== conteudo(t) + t.g) c.mudou++;
    }
  };
  for (const x of arq.grupos) {
    const titulo = junto(x?.titulo, 60);
    let g = acha(novo.grupos, x || {}, 'titulo', titulo);
    if (!g) { g = { id: novoId(x || {}, novo.grupos), titulo }; novo.grupos.push(g); c.grupo++; }
    else if ((g.m || 0) <= quando && g.titulo !== titulo) { g.titulo = titulo; c.grupo++; }
    vistos.add(g.id);
    figurinhas(x?.figurinhas, g.id);
  }
  figurinhas(arq.soltas, '');
  return { novo, c };
}
$('importa').onclick = () => $('arquivo').click();
$('arquivo').onchange = async () => {
  const arq = $('arquivo').files[0];
  $('arquivo').value = '';
  if (!arq) return;
  let p;
  try { if (arq.size > 5e6) throw 0; p = planeja(JSON.parse(await arq.text())); }
  catch { return avisa('Este arquivo não é um álbum exportado por aqui.'); }
  const { mudou, nova, mantida, grupo } = p.c, um = (q, s, pl) => q && `${q} ${q === 1 ? s : pl}`;
  const partes = [um(mudou, 'figurinha atualizada', 'figurinhas atualizadas'), um(nova, 'figurinha nova', 'figurinhas novas'), um(grupo, 'grupo novo ou renomeado', 'grupos novos ou renomeados')].filter(Boolean);
  const nota = mantida ? ` ${mantida === 1 ? '1 figurinha fica' : `${mantida} figurinhas ficam`} com o texto do álbum, porque você editou depois de exportar.` : '';
  if (!partes.length) return avisa('Nada para atualizar: o álbum já está igual ao arquivo.' + nota);
  const texto = JSON.stringify(d);
  confirma('Atualizar o álbum?', `${partes.join(', ')}.${nota} Nada é apagado.`, () => {
    if (JSON.stringify(d) !== texto) return avisa('O álbum mudou enquanto isso. Importe de novo.');
    d = p.novo;
    grava(); mostra(); festa(40);
    avisa('Álbum atualizado.', texto);
  }, 'Atualizar');
};

/* ---------- stories ---------- */
const POR_DIA = 10;
const hoje = (q = Date.now()) => new Date(q).toLocaleDateString('sv');
const vistaHoje = t => !!t.v && hoje(t.v) === hoje();
const explicadas = () => d.topicos.filter(t => t.feito);
/* as do dia: as que você não vê há mais tempo, até completar 10 */
function doDia() {
  const todas = explicadas(), vistas = todas.filter(vistaHoje), meta = Math.min(POR_DIA, todas.length);
  const resto = todas.filter(t => !vistaHoje(t)).sort((x, y) => (x.v || 0) - (y.v || 0)).slice(0, Math.max(0, meta - vistas.length));
  return { resto, vistas };
}
function mostraStories() {
  const { resto, vistas } = doDia();
  const anel = (chave, nome, t, visto) => `<button class="anel${visto ? ' visto' : ''}" data-story="${esc(chave)}"><span>${arte(t.n)}</span>${esc(nome)}</button>`;
  $('aneis').innerHTML = (resto.length || vistas.length ? anel('hoje', 'Hoje', resto[0] || vistas[0], !resto.length) : '')
    + d.grupos.map(g => [g, da(g.id).filter(t => t.feito)]).filter(([, ts]) => ts.length)
      .map(([g, ts]) => anel(g.id, g.titulo || 'Sem título', ts[0], ts.every(vistaHoje))).join('');
  $('aneis').hidden = !$('aneis').innerHTML;
  const r = d.ritmo, vale = r && (r.dia === hoje() || r.dia === hoje(Date.now() - 864e5));
  $('ritmo').hidden = !vale;
  $('ritmo').textContent = vale ? `${r.seq} ${r.seq === 1 ? 'dia' : 'dias seguidos'} de revisão` : '';
}
let st = null; /* { k, ids, i, anim, parado, faltava } */
$('aneis').onclick = e => {
  const k = e.target.closest('[data-story]')?.dataset.story;
  if (k && !abreAnel(k)) mostra();
};
/* abre um círculo; sem posição, começa na primeira ainda não vista hoje */
function abreAnel(k, onde) {
  const { resto, vistas } = doDia();
  const ts = k === 'hoje' ? (resto.length ? resto : vistas) : da(k).filter(t => t.feito);
  if (!ts.length) return false;
  st?.anim?.cancel();
  st = { k, ids: ts.map(t => t.id), i: 0, faltava: resto.length > 0 };
  $('stNome').textContent = k === 'hoje' ? 'Hoje' : nomeDo(k);
  $('segs').innerHTML = ts.map(() => '<i><b></b></i>').join('');
  if (!$('stories').open) $('stories').showModal();
  passaPara(onde === 'fim' ? ts.length - 1 : Math.max(0, ts.findIndex(t => !vistaHoje(t))));
  return true;
}
const nomeDo = k => d.grupos.find(g => g.id === k)?.titulo || 'Sem título';
/* vizinho na ordem do álbum; depois de "Hoje" vem o primeiro grupo com figurinha não vista ou, se já viu tudo, o primeiro do álbum */
function vizinho(q) {
  const gs = d.grupos.map(g => g.id).filter(id => da(id).some(t => t.feito));
  if (st.k === 'hoje') return q > 0 ? gs.find(id => da(id).some(t => t.feito && !vistaHoje(t))) || gs[0] : undefined;
  const i = gs.indexOf(st.k) + q;
  return i < 0 ? 'hoje' : gs[i];
}
function passaPara(i) {
  if (!st) return;
  st.anim?.cancel();
  const fim = i >= st.ids.length;
  st.i = i = Math.max(0, i);
  [...$('segs').children].forEach((s, k) => s.classList.toggle('cheio', k < i));
  if (fim) return acabou();
  $('stArte').hidden = $('stEdita').hidden = $('stPausa').hidden = false;
  $('stCarta').classList.remove('fim');
  const t = d.topicos.find(t => t.id === st.ids[i]);
  if (!t) return passaPara(i + 1);
  $('stArte').innerHTML = arte(t.n);
  $('stArte').firstElementChild.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  $('stTitulo').textContent = t.nome;
  $('stTexto').textContent = semLacuna(t.texto);
  $('stCarta').scrollTop = 0;
  t.v = Date.now();
  mexeu();
  /* tempo de leitura: perto de 160 palavras por minuto */
  const dura = Math.min(90000, Math.max(6000, 2500 + t.texto.split(/\s+/).length * 375));
  st.anim = $('segs').children[i].firstElementChild.animate([{ width: '0%' }, { width: '100%' }], { duration: dura });
  st.anim.onfinish = () => { $('segs').children[i].classList.add('cheio'); passaPara(i + 1); };
  para(calmo.matches);
}
function para(sim) {
  if (!st?.anim) return;
  st.parado = sim;
  if (sim) st.anim.pause(); else st.anim.play();
  $('stPausa').textContent = sim ? 'Continuar' : 'Pausar';
}
/* fim de um grupo: segue direto para o próximo; só para na festa do dia e depois do último */
function acabou() {
  const completou = st.faltava && !doDia().resto.length, r = d.ritmo, k = vizinho(1);
  st.faltava = false; st.anim = null;
  if (!completou && k) return abreAnel(k);
  if (completou && r?.dia !== hoje()) d.ritmo = { dia: hoje(), seq: r?.dia === hoje(Date.now() - 864e5) ? r.seq + 1 : 1 };
  const seq = d.ritmo?.seq || 1;
  $('stArte').hidden = $('stEdita').hidden = $('stPausa').hidden = true;
  $('stCarta').classList.add('fim');
  $('stCarta').scrollTop = 0;
  $('stTitulo').textContent = completou ? 'Revisão de hoje feita!' : 'Você viu todas!';
  $('stTexto').textContent = (completou ? (seq === 1 ? 'Primeiro dia da sequência.' : `${seq} dias seguidos.`) + (k ? ` A seguir: ${nomeDo(k)}.` : ' Amanhã tem mais.') : 'Toque para voltar ao álbum.');
  if (completou) festa(70, $('stories'));
  if (!k) return;
  st.anim = $('stCarta').animate([{ opacity: 1 }, { opacity: 1 }], { duration: 3500 });
  st.anim.onfinish = () => anda(1);
  para(calmo.matches);
}
function anda(q) {
  if (!st || st.troca) return;
  const i = st.i + q, k = vizinho(q);
  if (i < 0 && k) return void abreAnel(k, 'fim');
  if (i > st.ids.length && !(k && abreAnel(k))) return $('stories').close();
  if (i <= st.ids.length) passaPara(i);
}
$('stories').onclose = () => {
  st?.anim?.cancel(); st = null;
  persiste(); agenda(); mostra();
};
$('stX').onclick = () => $('stories').close();
$('stAnt').onclick = () => anda(-1);
$('stProx').onclick = () => anda(1);
$('stPausa').onclick = () => para(!st.parado);
$('stEdita').onclick = () => { const id = st.ids[st.i]; $('stories').close(); abre(id); };
$('stories').onkeydown = e => {
  if (e.key === 'ArrowRight') anda(1);
  if (e.key === 'ArrowLeft') anda(-1);
};
/* toque na direita avança, na esquerda volta; arrastar para o lado troca de grupo; segurar pausa; puxar para baixo fecha; rolar o texto pausa */
let dedo = null, toque = false;
$('stCarta').onpointerdown = e => { if (!e.button && st && !st.troca) { dedo = { x: e.clientX, y: e.clientY, h: Date.now(), topo: $('stCarta').scrollTop, parado: st.parado }; st.anim?.pause(); } };
const palco = document.querySelector('.st');
$('stCarta').onpointermove = e => {
  if (!dedo || !st) return;
  const dx = e.clientX - dedo.x, dy = e.clientY - dedo.y;
  if (!dedo.lado) {
    if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    dedo.lado = true; puxao = null;
    $('stCarta').setPointerCapture(e.pointerId);
  }
  /* sem grupo antes, a tela resiste ao dedo */
  palco.style.transform = `translateX(${dx < 0 || vizinho(-1) ? dx : dx * .25}px)`;
};
/* termina o gesto: a tela sai por um lado e o outro grupo entra pelo outro */
async function desliza(q) {
  const s = st, k = vizinho(q), dura = calmo.matches ? 0 : 170, largo = innerWidth, de = palco.style.transform || 'none';
  palco.style.transform = '';
  if (!k && q < 0) { palco.animate([{ transform: de }, { transform: 'none' }], { duration: dura, easing: 'ease-out' }); return false; }
  s.troca = true;
  await palco.animate([{ transform: de }, { transform: `translateX(${-q * largo}px)` }], { duration: dura, easing: 'ease-in' }).finished;
  if (st !== s) return true;
  if (!k || !abreAnel(k)) { $('stories').close(); return true; }
  palco.animate([{ transform: `translateX(${q * largo}px)` }, { transform: 'none' }], { duration: dura * 1.3, easing: 'ease-out' });
  return true;
}
$('stCarta').onpointerup = async e => {
  if (!dedo || !st) return;
  const { x, y, h, parado, lado } = dedo;
  dedo = null;
  if (lado) {
    const dx = e.clientX - x, vai = Math.abs(dx) > innerWidth * .25 || (Math.abs(dx) > 40 && Math.abs(dx) / (Date.now() - h) > .4);
    if (vai && await desliza(dx < 0 ? 1 : -1)) return;
    palco.style.transform = '';
    return para(parado);
  }
  toque = Date.now() - h < 300 && Math.hypot(e.clientX - x, e.clientY - y) < 10;
  para(parado);
};
/* no toque, resolve no touchend e cancela o clique, para ele não cair no que está embaixo quando a tela fecha */
const toca = (e, x) => {
  if (!toque || !st) return;
  toque = false;
  e.preventDefault();
  const r = $('stCarta').getBoundingClientRect();
  anda(x < r.left + r.width * .3 ? -1 : 1);
};
$('stCarta').addEventListener('touchend', e => toca(e, e.changedTouches[0].clientX), { passive: false });
$('stCarta').onclick = e => toca(e, e.clientX);
$('stCarta').onpointercancel = () => { const p = dedo?.parado; dedo = null; palco.style.transform = ''; if (st) para(p); };
$('stCarta').onscroll = () => { if ($('stCarta').scrollTop > 4 && st && !st.parado) para(true); };
let puxao = null;
$('stories').addEventListener('touchstart', e => { puxao = $('stCarta').scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
$('stories').addEventListener('touchend', e => { if (puxao !== null && e.changedTouches[0].clientY - puxao > 110) { dedo = null; $('stories').close(); } }, { passive: true });

/* não abre dentro de outro site (evita cliques enganados) */
if (top !== self) document.body.replaceChildren();
/* no Safari do iPhone, o app da Tela de Início tem memória própria: o código precisa ser colado lá dentro */
else if (passos) {
  const c = convite;
  $('tranca').hidden = true; $('iphone').hidden = false;
  $('copiaCodigo').onclick = () => copia($('copiaCodigo'), `${c.host}/${c.segredo}`);
  $('aquiMesmo').onclick = () => { limpaEndereco(); $('iphone').hidden = true; $('tranca').hidden = false; tranca(); };
} else tranca();
}
