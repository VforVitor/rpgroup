/**
 * Guarda do deploy (ADR-45): confere, antes das migrações, que a string de conexão
 * do ambiente aponta para o projeto Supabase daquele ambiente, pelo session pooler.
 *
 * Pega segredos trocados entre staging e produção: o projeto esperado vem do
 * workflow, e não de outra variável do mesmo GitHub Environment, que poderia
 * estar trocada junto com o segredo.
 *
 * Nunca imprime a string de conexão nem partes dela além do que já é público.
 *
 * Uso (variáveis de ambiente):
 *   SUPABASE_DB_URL        string de conexão do session pooler (segredo)
 *   EXPECTED_PROJECT_REF   ref do projeto Supabase daquele ambiente (público)
 *
 *   node scripts/check-db-url.ts
 */

const PROJECT_REF = /^[a-z0-9]{20}$/;
const POOLER_HOST = /^[a-z0-9-]+\.pooler\.supabase\.com$/;
/** Porta do session pooler. A 6543 é o transaction pooler, que não serve para migrações. */
const SESSION_PORT = '5432';

const SPECIAL_CHARACTERS_HINT =
  'Se a senha tem caracteres como @ # / ? : %, troque-a por uma só com letras e números ou codifique esses caracteres (percent-encoding).';

/**
 * Erros comuns ao montar a string à mão, olhando o texto cru: o parser de URL aceita
 * vários deles calado (um @ a mais, colchetes, espaços). As mensagens descrevem o
 * problema sem repetir nenhuma parte do valor.
 */
export function shapeProblems(dbUrl: string): string[] {
  const problems: string[] = [];
  if (/\s/.test(dbUrl)) problems.push('tem espaço ou quebra de linha; copie a string de novo, sem eles.');
  if (/^["']|["']$/.test(dbUrl)) problems.push('está entre aspas; salve o segredo sem elas.');
  if (/[[\]]/.test(dbUrl)) problems.push('tem colchetes; o [YOUR-PASSWORD] do Supabase foi trocado pela senha sem tirar os colchetes?');
  if ((dbUrl.match(/@/g) ?? []).length > 1) problems.push(`tem mais de um @. ${SPECIAL_CHARACTERS_HINT}`);
  if (/%(?![0-9a-fA-F]{2})/.test(dbUrl)) problems.push(`tem um % que não forma um código válido. ${SPECIAL_CHARACTERS_HINT}`);
  return problems;
}

/** Devolve a lista de problemas; vazia quando a string serve para o projeto esperado. */
export function checkDbUrl(dbUrl: string | undefined, expectedRef: string | undefined): string[] {
  if (!expectedRef || !PROJECT_REF.test(expectedRef)) return ['EXPECTED_PROJECT_REF ausente ou inválido.'];
  if (!dbUrl) return ['SUPABASE_DB_URL ausente.'];

  // Com a forma errada, as outras checagens dariam mensagens enganosas: para aqui.
  const shape = shapeProblems(dbUrl);
  if (shape.length > 0) return shape;

  let url: URL;
  try {
    url = new URL(dbUrl);
  } catch {
    return [`SUPABASE_DB_URL não é uma URL válida. ${SPECIAL_CHARACTERS_HINT}`];
  }

  const problems: string[] = [];
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') problems.push('o esquema não é postgresql://.');
  if (decodeURIComponent(url.username) !== `postgres.${expectedRef}`) {
    problems.push(`o usuário não é o do projeto esperado (postgres.${expectedRef}).`);
  }
  if (!url.password) problems.push('a senha está vazia.');
  if (!POOLER_HOST.test(url.hostname)) problems.push('o host não é o pooler do Supabase.');
  if (url.port !== SESSION_PORT) problems.push(`a porta não é a do session pooler (${SESSION_PORT}).`);
  if (url.pathname !== '/postgres') problems.push('o banco não é postgres.');
  return problems;
}

if (import.meta.main) {
  const problems = checkDbUrl(process.env.SUPABASE_DB_URL, process.env.EXPECTED_PROJECT_REF);
  if (problems.length > 0) {
    console.error('SUPABASE_DB_URL não confere com este ambiente:');
    for (const problem of problems) console.error(`- ${problem}`);
    process.exit(1);
  }
  console.log(`SUPABASE_DB_URL confere com o projeto ${process.env.EXPECTED_PROJECT_REF ?? ''}.`);
}
