# AGENTS.md

## Build, lint e testes

- Instalar dependências: `npm install`
- Desenvolvimento: `npm run dev` (Express + Vite em `http://localhost:3000`, porta via `PORT`)
- Build: `npm run build` (gera `dist/`; não faz typecheck)
- Produção: `$env:NODE_ENV="production"; npm start` (PowerShell) ou `NODE_ENV=production npm start` (bash)
- Lint/typecheck: `npm run lint` (equivale a `tsc --noEmit`)
- Testes: não há script `test` no `package.json`. Rodar com:
  `npx tsx --test "src/**/*.test.ts" firestore.rules.test.ts`
- Teste único: `npx tsx --test src/scene/gameplayMath.test.ts`
- `node --test` puro falha por causa dos imports sem extensão; sempre use `tsx`.
- O `eslint.config.mjs` cobre apenas `firestore.rules` (não há ESLint para TS/React).

## Fluxo de trabalho

- Antes de mudar algo: `git checkout main`, `git pull` e criar uma branch nova.
- Depois de mudar: rodar `npm run build` e dizer como testar.
- Só publicar quando o usuário disser "publica": commit, `git pull` na main, merge e push.
- Em erro ou conflito: parar e avisar.
