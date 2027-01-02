# Scratchwork

A notebook for competition math tricks and mistakes. It runs as a claude.ai artifact or as a plain website.

## On Vercel

1. Import this repository. There is no build step.
2. In the project's environment variables, add:
   - `ANTHROPIC_API_KEY`: a key from the [Claude Console](https://platform.claude.com). Marking is billed to it, so set a spend limit there.
   - `NOTEBOOK_PASSCODE`: 10 or more characters of your own. The site asks for it before the first marking in each browser.
3. Redeploy so the new values take effect.

Pages and photos are saved in the visitor's own browser. They are not shared between devices; use **Notebook > Backup** to copy them. Photos pass through `api/ask.js` to Claude when marked, and the site keeps no copy on the server.

`home-browser.js` handles storage and marking on a website, and `home-claude.js` does the same inside claude.ai.
