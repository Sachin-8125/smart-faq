# Smart FAQ

Smart FAQ turns uploaded Markdown or plain-text notes into a temporary searchable handbook. Readers upload notes in the browser, ask questions, get short answers with numbered citations, and check the source passages. If no passage matches, the app declines the question without calling the chat model. Uploaded notes are held only for the browser session and are discarded after inactivity or when cleared.

## Run locally

You'll need Node.js 22.9 or later for the npm startup scripts, npm, and an [OpenRouter API key](https://openrouter.ai/keys).

1. From the project root, run `npm ci` to install dependencies.
2. Copy [`.env.example`](./.env.example) to `.env`. Set `OPENROUTER_API_KEY` to your key. For a keyword-only setup, leave `EMBED_MODEL` empty.
3. Run `npm start`, open <http://127.0.0.1:3000>, and upload one or more `.md`, `.markdown`, or `.txt` files. Ask a question, check the citations, and try a question outside the uploaded notes.

No sign-in or signup is required. A temporary session cookie isolates each workspace. Use **Clear notes** to remove uploaded files and their in-memory search index immediately.

## Temporary workspaces

Each browser gets an isolated workspace. Uploaded text and meaning-search embeddings stay in memory, are not written to the app's local cache, and are removed when cleared or after 30 minutes without activity. Notes are still sent to OpenRouter for embedding (when enabled) and answer generation, so only upload material you can share with your configured provider.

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
| `NOTES_DIR` | Folder used by the command-line evaluator; defaults to `notes`. The web app uses uploaded files. |
| `APP_TITLE` | Browser app title; defaults to `Ask the handbook`. |
| `OPENROUTER_MODEL` | Chat model; defaults to `openai/gpt-4o-mini`. |
| `EMBED_MODEL` | Optional embedding model. The example uses `openai/text-embedding-3-small`; an empty value disables meaning search. |
| `MIN_SIMILARITY` | Minimum score for a meaning-search match; defaults to `0.3`. |
| `HOST` / `PORT` | Listening address and port; default to `127.0.0.1` and `3000`. |

## Development and evaluation

- `npm run dev` starts the server in Node's watch mode.
- `npm test` runs the automated test suite using an inline handbook fixture.
- `npm run eval` runs the questions in [`eval/cases.json`](./eval/cases.json) against your notes and configured model. The supplied cases expect a robotics club handbook, so adapt the questions and expected answers to your notes first. To evaluate meaning search, set `EMBED_MODEL` and run `npm run eval -- --mode embeddings`. Live evaluations can incur API charges.
