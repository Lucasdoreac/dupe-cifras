// Cifra o que é guardado em endereço dividido (AES-GCM, chave derivada da senha por PBKDF2). Sem DOM, sem rede.
// A senha não é guardada nem enviada; a chave fica só na memória e não pode ser exportada.
// Protege o que está salvo contra quem só lê o armazenamento. Não protege contra código malicioso que rode
// nesta página ou em outra da mesma origem enquanto ela está destravada.
export const ITERACOES = 600_000;  // OWASP, PBKDF2-HMAC-SHA256
export const SENHA_MINIMA = 10;
const TETO = 5_000_000;
const texto = new TextEncoder();

const paraBase64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const deBase64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/** O cabeçalho entra na autenticação: trocar versão ou iterações invalida o conteúdo. */
const cabecalho = iteracoes => texto.encode(`cifras-cofre:1:PBKDF2-SHA-256:${iteracoes}`);

export function lerEnvelope(bruto) {
  let e;
  try { e = JSON.parse(bruto); } catch { e = null; }
  if (e?.formato !== 'cifras-cofre' || e.versao !== 1 || !Number.isInteger(e.iteracoes) || e.iteracoes < ITERACOES || e.iteracoes > TETO
    || [e.sal, e.iv, e.dados].some(v => typeof v !== 'string' || !v)) throw new Error('O que está guardado não é um catálogo protegido válido.');
  return e;
}

async function derivar(senha, sal, iteracoes) {
  const material = await crypto.subtle.importKey('raw', texto.encode(senha.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteracoes }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Cofre novo, com sal próprio. */
export async function criarCofre(senha) {
  if ([...senha].length < SENHA_MINIMA) throw new Error(`Use uma senha com pelo menos ${SENHA_MINIMA} caracteres.`);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return { sal: paraBase64(sal), iteracoes: ITERACOES, chave: await derivar(senha, sal, ITERACOES) };
}

/** Cifra com um IV novo a cada gravação. */
export async function selar(cofre, claro) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const dados = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: cabecalho(cofre.iteracoes) }, cofre.chave, texto.encode(claro));
  return JSON.stringify({ formato: 'cifras-cofre', versao: 1, iteracoes: cofre.iteracoes, sal: cofre.sal, iv: paraBase64(iv), dados: paraBase64(new Uint8Array(dados)) });
}

/** Decifra com a chave já derivada. Falha se o conteúdo foi alterado ou é de outra senha. */
export async function decifrar(cofre, bruto) {
  const e = lerEnvelope(bruto);
  try {
    if (e.sal !== cofre.sal) throw new Error();
    const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deBase64(e.iv), additionalData: cabecalho(e.iteracoes) }, cofre.chave, deBase64(e.dados));
    return new TextDecoder().decode(claro);
  } catch {
    throw new Error('Senha errada, ou o catálogo guardado foi alterado. Nada foi modificado.');
  }
}

/** Abre o que está guardado com a senha digitada. */
export async function abrirCofre(senha, bruto) {
  const e = lerEnvelope(bruto);
  const cofre = { sal: e.sal, iteracoes: e.iteracoes, chave: await derivar(senha, deBase64(e.sal), e.iteracoes) };
  return { cofre, claro: await decifrar(cofre, bruto) };
}
