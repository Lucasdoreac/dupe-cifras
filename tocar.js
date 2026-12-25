// Desenho do acorde ao passar o mouse ou tocar, e rolagem automática. Usado no site e na página local.
(() => {
  const pop = document.createElement('div'); pop.id = 'pop'; pop.hidden = true; document.body.append(pop);
  const acorde = e => e.target.closest?.('.cifra b, #vista b');
  function mostrar(b) {
    const desenho = window.DESENHOS?.[b.textContent.replace('?', '').split('/')[0]];
    if (!desenho) return esconder();
    pop.innerHTML = desenho; pop.hidden = false;
    const r = b.getBoundingClientRect(), p = pop.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(r.left + r.width / 2 - p.width / 2, innerWidth - p.width - 8)) + 'px';
    pop.style.top = (r.top - p.height - 8 > 0 ? r.top - p.height - 8 : r.bottom + 8) + 'px';
  }
  const esconder = () => { pop.hidden = true };
  addEventListener('mouseover', e => { const b = acorde(e); b ? mostrar(b) : esconder() });
  addEventListener('click', e => { const b = acorde(e); b ? mostrar(b) : esconder() });

  const barra = document.createElement('div'); barra.id = 'rolagem';
  barra.innerHTML = '<button type="button">Rolar</button><label>Velocidade <input type="range" min="4" max="60" step="2"></label>';
  document.body.append(barra);
  const botao = barra.querySelector('button'), vel = barra.querySelector('input');
  try { vel.value = localStorage.getItem('velocidade') || 16 } catch { vel.value = 16 }
  vel.oninput = () => { try { localStorage.setItem('velocidade', vel.value) } catch {} };
  let quadro, antes, y;
  const parar = () => { cancelAnimationFrame(quadro); quadro = null; botao.textContent = 'Rolar' };
  function passo(agora) {
    if (Math.abs(scrollY - y) > 40) y = scrollY;  // o leitor rolou com o dedo: segue de onde ele está
    y += vel.value * Math.min(agora - antes, 100) / 1000; antes = agora;
    scrollTo(0, y); esconder();
    if (y + innerHeight >= document.documentElement.scrollHeight) return parar();
    quadro = requestAnimationFrame(passo);
  }
  botao.onclick = () => {
    if (quadro) return parar();
    antes = performance.now(); y = scrollY; botao.textContent = 'Parar'; quadro = requestAnimationFrame(passo);
  };
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { esconder(); parar() }
  });
})();
