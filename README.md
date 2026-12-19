# VFit Boardroom

AI-powered executive boardroom using Node.js, Express and Google Gemini. Includes eight specialist seats, automatic seat selection, meeting context and workspace tools for business, website and marketing content.

## Local setup

Use Node.js 22 or later.

```sh
npm install
cp .env.example .env
```

Set your Gemini API key in `.env`, then run `npm start`.

The server listens on http://localhost:3000 by default. A frontend has not yet been supplied; `public/` is reserved for it. Workspace directories are created at startup.

## API

- `POST /api/boardroom`: accepts `message`, optional `channel`, `history`, `memory`, `voiceMode`, and `allowTools`.
- `GET /api/workspace`: lists workspace files.

## Security

Never commit `.env`. The server is intended for trusted local use; authentication, rate limits, restricted CORS and further filesystem hardening are required before public deployment. Source code is public, but generated workspace files are ignored by Git.

The workspace path prefix check was tightened to reject sibling directories. Runtime integration has not yet been tested.
