{
const $ = id => document.getElementById(id);
const esc = s => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const CHAVE = 'album-de-estudos';
const CORES = ['#d5301f', '#1d4ed0', '#0a7a4b', '#c22a6b', '#0b6c7e', '#6a3d2a'];
const POSTOS = [[0, 'Reserva'], [3, 'Titular'], [8, 'Camisa 10'], [15, 'Capitão'], [25, 'Craque'], [40, 'Lenda']];
const calmo = matchMedia('(prefers-reduced-motion:reduce)');

/* ---------- dados (ficam no navegador) ---------- */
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
const grava = () => {
  const texto = new TextEncoder().encode(JSON.stringify(d));
  return fila = fila.then(async () => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const dados = b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, texto)));
    localStorage.setItem(CHAVE, JSON.stringify({ ...cofre, iv: b64(iv), dados }));
    return true;
  }).catch(() => { avisa('Não consegui salvar neste navegador.'); return false; });
};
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
function festa(qtd) {
  if (calmo.matches) return;
  for (let i = 0; i < qtd; i++) {
    const p = document.createElement('i');
    p.className = 'conf';
    p.style.cssText = `left:${Math.random() * 100}vw;top:-20px;background:${[...CORES, '#fff'][i % 7]}`;
    document.body.append(p);
    p.animate([{ transform: 'none' }, { transform: `translate(${Math.random() * 160 - 80}px,110vh) rotate(${Math.random() * 900}deg)` }],
      { duration: 1500 + Math.random() * 1300, delay: Math.random() * 300, easing: 'cubic-bezier(.3,.2,.7,1)', fill: 'both' }).onfinish = () => p.remove();
  }
}

/* nada é excluído sem passar por aqui; o foco começa em Cancelar */
function confirma(titulo, texto, sim) {
  $('confTitulo').textContent = titulo;
  $('confTexto').textContent = texto;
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
  d.grupos.find(g => g.id === e.target.closest('.pag').dataset.lista).titulo = e.target.value;
  grava();
});
$('paginas').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
$('paginas').addEventListener('click', e => {
  if (e.target.closest('[data-cria]')) return criaGrupo();
  const id = e.target.closest('[data-apaga]')?.dataset.apaga;
  if (!id) return;
  const g = d.grupos.find(g => g.id === id), q = da(id).length;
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
  $('arte').innerHTML = arte(t.n);
  $('arte').classList.toggle('opaca', !t.feito);
  $('estado').textContent = t.feito ? 'Explicada. Releia e melhore quando quiser.' : 'Escreva a sua explicação para dar cor a esta figurinha.';
  $('nome').value = t.nome;
  $('texto').value = t.texto;
  $('grupo').innerHTML = '<option value="">Figurinhas soltas</option>' + d.grupos.map(g => `<option value="${esc(g.id)}">${esc(g.titulo || 'Grupo sem título')}</option>`).join('');
  $('grupo').value = t.g;
  $('janela').showModal();
  $('texto').focus();
}
/* o que foi digitado é guardado na hora: fechar nunca perde texto */
$('texto').oninput = () => { aberto.texto = $('texto').value; if (!aberto.texto.trim()) aberto.feito = false; grava(); };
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
      d = await decifra(k, g);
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
    d = g?.topicos ? g : vazio(); /* o que já existia sem senha é mantido e passa a ficar cifrado */
    cofre = { v: 2, sal: b64(crypto.getRandomValues(new Uint8Array(16))), voltas: VOLTAS };
    chave = await criaChave(pin, cofre.sal, VOLTAS);
    if (!await grava()) { chave = null; primeiro = ''; ocupado = false; return recado('Este navegador não deixou salvar.'); }
    ocupado = false;
  }
  $('tranca').hidden = true;
  document.querySelector('.tudo').hidden = false;
  mostra();
  mexeu();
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
const fecha = async () => { await fila; location.reload(); };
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
  try { d = await decifra(chave, guardado()); mostra(); } catch { location.reload(); }
});
/* não abre dentro de outro site (evita cliques enganados) */
if (top === self) tranca(); else document.body.replaceChildren();
}
