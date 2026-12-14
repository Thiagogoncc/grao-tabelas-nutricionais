// Gatilho de 10 em 10 minutos (opcional, grátis).
// O agendador do GitHub atrasa às vezes 15 a 30 minutos. Este Worker da Cloudflare acorda
// exatamente a cada 10 minutos e pede ao GitHub para rodar a atualização agora.
// Se uma rodada ainda estiver em andamento, o GitHub deixa a nova esperando (não rodam duas juntas).
//
// Configuração (painel da Cloudflare, tudo gratuito):
//   Variável  REPO          = Thiagogoncc/grao-tabelas-nutricionais
//   Segredo   GITHUB_TOKEN  = token do GitHub com permissão só de "Actions: leitura e escrita" neste repositório
//   Gatilho   Cron          = */10 * * * *

export default {
  async scheduled(_evento, env) {
    const resposta = await fetch(
      `https://api.github.com/repos/${env.REPO}/actions/workflows/sync.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'grao-tabelas-gatilho',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ ref: 'main' }),
      },
    );
    if (resposta.status !== 204) {
      // Aparece em "Logs" do Worker. 401/403 = token vencido ou sem permissão; 404 = nome do repositório errado.
      console.error('Falha ao pedir a atualização:', resposta.status, await resposta.text());
    }
  },
  // Abrir o endereço do Worker no navegador só mostra que ele existe (não dispara nada).
  async fetch() {
    return new Response('Gatilho das tabelas nutricionais ativo.', { status: 200 });
  },
};
