<div align="center">

<a href="https://rcn.sh"><img src="public/favicon.svg" width="160" alt="rcn.sh logo"></a>

# [rcn.sh](https://rcn.sh)

My personal site. Astro on Cloudflare Workers.

[Architecture](ARCHITECTURE.md) · [Design](DESIGN.md) · [Decisions](docs/adr) · [License](LICENSE)

</div>

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npx wrangler login
npm run dev
```
