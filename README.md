# c-analyst

An interactive portfolio website for Holly Krambeck's application to the Anthropic Institute's Member of Analytical Staff position. Features a RAG (Retrieval Augmented Generation) chatbot that answers questions about the candidate using her actual application materials (CV, cover letter, performance reviews, etc.).

---

## File Structure

```
c-analyst/
├── index.html                  # Main webpage
├── styles.css                  # All styling
├── animations.js               # Scroll and intersection animations
├── chatbot-main.js             # Chatbot entry point (module)
├── chatbot-core.js             # Chatbot class and orchestration
├── chatbot-responses.js        # RAG logic and OpenAI API calls
├── chatbot-utils.js            # Shared UI and math utilities
├── server.js                   # Node.js HTTP server
├── generate-embeddings.js      # CLI: extract text and generate embeddings
├── merge-embeddings.js         # CLI: merge embedding files into knowledge base
├── knowledge-base.json         # Pre-computed embeddings for RAG
├── package.json                # Project metadata and dependencies
├── favicon.ico
└── img/                        # Static images
```

---

## File Descriptions

### `index.html`
The main webpage. Includes a navigation bar, hero section, about section, chat interface, vision cards, timeline-based experience section, skills section, and current programs section. Loads `animations.js` as a regular script and `chatbot-main.js` as an ES module. The server injects the OpenAI API key into this file at runtime as `window.ENV_OPENAI_API_KEY`.

### `styles.css`
All styling for the application. Defines CSS variables for colors and typography (Lora serif body, Open Sans headings), and styles every component: navbar, hero, chat messages, typing indicator, vision cards, experience timeline, skills section, and responsive breakpoints at 768px. Includes keyframe animations: `fadeInUp`, `fadeIn`, `pulse`, and `typing`.

### `animations.js`
Client-side scroll and entrance animations. Handles:
- Navbar background change on scroll past 100px
- Smooth scrolling for all anchor links
- `IntersectionObserver`-based entrance animations for timeline items, skill grids, and vision cards (staggered 200ms delay)

### `chatbot-main.js`
ES module entry point. Waits for `DOMContentLoaded`, then instantiates `HollyChatbot` from `chatbot-core.js` and calls `bot.init()`.

### `chatbot-core.js`
The `HollyChatbot` class. Manages password state (stored in memory, never persisted), DOM references, and conversation history. Key methods:
- `init()` — attaches event listeners to the send button and input field
- `handleSend()` — validates input, checks for stored password, displays messages, calls `generateResponse()`; handles 401 re-auth
- `requestPassword(input)` — stores pending query, prompts for password; on second call, POSTs to `/unlock` and stores the password in `this.password` on success
- `generateResponse(message)` — calls `getServerResponse()` with the stored password; falls back to static message on non-auth errors
- `typeOutResponse(response)` — character-by-character animation with live markdown rendering; appends sources block on completion
- `addMessage(text, sender)` — creates and appends a chat message div with markdown-to-HTML conversion

### `chatbot-responses.js`
Thin client module — all RAG logic has moved to `server.js`.
- `getServerResponse(prompt, history, password)` — POSTs `{ message, history, password }` to `/chat`; throws with `err.status = 401` on auth failure so the caller can re-prompt
- `getStaticResponse()` — fallback string shown when the server is unreachable

### `chatbot-utils.js`
Shared utility functions:
- `showTypingIndicator(container, healthy)` — inserts animated typing indicator
- `hideTypingIndicator()` — removes it by id
- `scrollToBottom(container)` — scrolls chat to latest message
- `markdownToHtml(text)` — converts `**bold**`, `*italic*`, `` `code` ``, and newlines to HTML
- `cosineSimilarity(vecA, vecB)` — dot product divided by product of magnitudes; used for embedding search

### `server.js`
Node.js HTTP server (no framework). Listens on `PORT` (default 8000). Both API keys and the RAG pipeline live entirely here — keys are never sent to the browser. OpenAI is used for embeddings only; Anthropic Claude handles chat completions. Routes:
- `POST /unlock` — validates the user's password against `CHATBOT_PASSWORD`; returns 200 or 401. Used for the login step only.
- `POST /chat` — validates password, then runs the full RAG pipeline (embed query via OpenAI → cosine search → Claude `claude-sonnet-4-6`) and returns `{ answer, sources }`. Returns 401 if password is wrong, 503 if either API key is not configured.
- `GET *` — serves static files

### `generate-embeddings.js`
CLI script for the knowledge-base build pipeline. Prompts for a file path, extracts text (supports `.txt`, `.docx`, `.pdf`, `.json`), chunks it, tags chunks with semantic labels (`technical`, `leadership`, `collaboration`, `innovation`), generates OpenAI embeddings for each chunk, and saves results to `embeddings/{filename}.json`. CV files use section-aware chunking (`chunkByCVSections`); other files use paragraph-based chunking (`chunkText`, max 1000 chars).

### `merge-embeddings.js`
CLI script that reads all `.json` files from the `./embeddings/` directory and merges them into a single `knowledge-base.json` file. Run this after processing all source documents with `generate-embeddings.js`.

### `knowledge-base.json`
The pre-computed knowledge base consumed by the RAG system at runtime. An array of chunk objects:
```json
{
  "source": "filename.pdf",
  "type": "cv | review | jd | feedback | cover letter",
  "tags": ["technical", "leadership", "collaboration", "innovation"],
  "text": "chunk text content",
  "embedding": [/* 1536-dimensional float array */],
  "weight": 1.0
}
```

---

## Architecture

```
index.html
├── animations.js               (scroll/intersection effects)
└── chatbot-main.js             (module entry point)
    └── chatbot-core.js         (HollyChatbot class)
        ├── chatbot-utils.js        (UI helpers)
        └── chatbot-responses.js    (thin client → POST /chat)

server.js                           (API keys never leave here)
├── Serves static files
├── POST /unlock    (password validation)
├── POST /chat      (password check + full RAG pipeline)
│   ├── OpenAI Embeddings API  (text-embedding-3-small)
│   ├── cosine similarity search (knowledge-base.json)
│   └── Anthropic API          (claude-sonnet-4-6)
└── knowledge-base.json        (loaded at startup, server-side only)

Build-time pipeline (run manually):
  generate-embeddings.js → embeddings/*.json
  merge-embeddings.js    → knowledge-base.json
```

---

## Data Flow

**Knowledge base build (run once per document update):**
1. Run `generate-embeddings.js` for each source document
2. Run `merge-embeddings.js` to produce `knowledge-base.json`

**Runtime chatbot flow:**
1. User submits a message
2. `chatbot-core.js` checks authentication; if needed, POSTs password to `/chat`
3. `chatbot-responses.js` loads the knowledge base (cached after first load)
4. Query is embedded via OpenAI `text-embedding-3-small`
5. Top 5 most similar chunks are retrieved via cosine similarity (with tag boosting)
6. A RAG prompt is constructed and sent to GPT-4o
7. The response is typed out character-by-character with sources appended

---

## Dependencies

| Package | Version | Purpose |
|---|---|---|
| `openai` | ^5.10.1 | OpenAI SDK — embeddings only |
| `@anthropic-ai/sdk` | ^0.80.0 | Anthropic SDK — Claude chat completions |
| `node-fetch` | ^3.3.2 | HTTP requests from Node |
| `mammoth` | ^1.9.1 | DOCX text extraction |
| `pdfjs-dist` | ^3.11.174 | PDF text extraction |
| `pdf-lib` | ^1.17.1 | PDF manipulation |
| `pdf2pic` | ^3.2.0 | PDF to image conversion |
| `tesseract.js` | ^6.0.1 | OCR for image-based documents |
| `csv-parser` | ^3.2.0 | CSV file parsing |
| `fs-extra` | ^11.3.0 | Enhanced file system operations |
| `cheerio` | ^1.1.0 | HTML parsing (installed, unused at runtime) |
| `@anthropic-ai/claude-code` | ^2.1.84 | Claude Code CLI (dev tooling) |

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | Yes | OpenAI API key; used server-side for embeddings only |
| `ANTHROPIC_API_KEY` | Yes | Anthropic API key; used server-side for Claude chat completions |
| `CHATBOT_PASSWORD` | Yes | Password users must enter to activate the chatbot |
| `PORT` | No | HTTP server port (default: 8000) |

---

## Running the App

```bash
# Install dependencies
npm install

# Start the server
npm start
# or: node server.js
```

The app will be available at `http://localhost:8000`.

**To rebuild the knowledge base after adding new documents:**
```bash
node generate-embeddings.js   # repeat for each document
node merge-embeddings.js      # merges all into knowledge-base.json
```
