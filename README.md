# Smart FAQ

Smart FAQ turns a folder of Markdown or plain-text notes into a searchable handbook. Readers ask a question in the browser, get a short answer with numbered citations, and can check the source passages. If no passage matches, the app declines the question without calling the chat model.

## Run locally

You'll need Node.js 22.9 or later for the npm startup scripts, npm, and an [OpenRouter API key](https://openrouter.ai/keys).

1. From the project root, run `npm ci` to install dependencies.
2. Copy [`.env.example`](./.env.example) to `.env`. Set `OPENROUTER_API_KEY` to your key and replace `ACCESS_CODE` with a private code of at least eight characters. For a keyword-only setup, leave `EMBED_MODEL` empty.
3. Create a `notes` folder. No handbook is bundled, so add at least one note with text. For example, save this as `notes/club.md`:

   ```markdown
   # Club handbook

   ## Membership dues
   Membership dues are $25 per year.
   ```

4. Run `npm start`, open <http://127.0.0.1:3000>, and enter your access code. Ask **How much are membership dues?** Check the cited passage against `club.md`. Then try **Where do we park?** With only the example note, the app should decline rather than invent a parking policy.

## Add your own notes

Place `.md`, `.markdown`, or `.txt` files directly inside `notes/`. Use headings to separate topics: the app keeps the filename and section heading with each passage so readers can find the original. Restart the server after editing notes to rebuild the index.

Files starting with `_` are excluded from search. To suggest questions in the browser, add `notes/_suggestions.txt` with one question per line; the app displays the first four nonblank lines.

## How search and answers work

| Browser mode | How it finds passages |
| --- | --- |
| **Keywords** (default) | Searches a local word index. Best when the question uses terms from the notes. |
| **Meaning** (optional) | Uses an embedding model to find passages with similar meaning. Available once the embedding index is ready; keyword search remains available while it builds. |

For either mode, Smart FAQ sends up to four relevant passages and the question to the chat model. It declines if the model says the answer isn't in the notes or returns no valid passage number. A citation identifies a source; it doesn't independently verify the claim.

> [!IMPORTANT]
> Only use notes you can share with your model provider. Keyword **retrieval** is local, but answer generation sends matching text to OpenRouter. Enabling embeddings also sends note passages for indexing and questions for meaning search.

## Configuration

Edit `.env` and restart the server to apply changes.

| Setting | Purpose |
| --- | --- |
| `NOTES_DIR` | Folder to index; defaults to `notes`. |
| `APP_TITLE` | Browser app title; defaults to `Ask the handbook`. |
| `OPENROUTER_MODEL` | Chat model; defaults to `openai/gpt-4o-mini`. |
| `EMBED_MODEL` | Optional embedding model. The example uses `openai/text-embedding-3-small`; an empty value disables meaning search. |
| `MIN_SIMILARITY` | Minimum score for a meaning-search match; defaults to `0.3`. |
| `HOST` / `PORT` | Listening address and port; default to `127.0.0.1` and `3000`. |
| `AUTH_DISABLED` | Set to `true` to skip the access code for local use. The server requires a loopback host in this mode. |

## Development and evaluation

- `npm run dev` starts the server in Node's watch mode.
- `npm test` runs the automated test suite. It reads `notes/` directly and expects specific handbook content. Without that folder the suite cannot start; the one-note quickstart is not a full test fixture.
- `npm run eval` runs the questions in [`eval/cases.json`](./eval/cases.json) against your notes and configured model. The supplied cases expect a robotics club handbook, so adapt the questions and expected answers to your notes first. To evaluate meaning search, set `EMBED_MODEL` and run `npm run eval -- --mode embeddings`. Live evaluations can incur API charges.
