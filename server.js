// server.js (ESM version)
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';

// Setup __dirname in ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 8000;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const CHATBOT_PASSWORD = process.env.CHATBOT_PASSWORD;

// OpenAI used for embeddings only (Anthropic has no embeddings API)
const openai = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY }) : null;
const anthropic = ANTHROPIC_API_KEY ? new Anthropic({ apiKey: ANTHROPIC_API_KEY }) : null;

// Load knowledge base once at startup
let knowledgeBase = [];
try {
  const raw = fs.readFileSync(path.join(__dirname, 'knowledge-base.json'), 'utf-8');
  knowledgeBase = JSON.parse(raw);
  console.log(`📚 Knowledge base loaded: ${knowledgeBase.length} chunks`);
} catch (err) {
  console.warn('⚠️  Could not load knowledge base:', err.message);
}

function cosineSimilarity(a, b) {
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function findRelevantChunks(queryEmbedding, topN = 5, preferredTags = []) {
  const scored = knowledgeBase.map(entry => {
    const sim = cosineSimilarity(entry.embedding, queryEmbedding);
    const tagBoost = preferredTags.some(tag => entry.tags?.includes(tag)) ? 0.1 : 0;
    const weight = entry.weight ?? 1.0;
    return { ...entry, similarity: (sim + tagBoost) * weight };
  });
  return scored.sort((a, b) => b.similarity - a.similarity).slice(0, topN);
}

function chunkLabel(type) {
  if (type === 'cv') return 'CV';
  if (type === 'review') return 'Performance Review';
  if (type === 'jd') return 'Job Description';
  if (type === 'feedback') return 'OPE and DAIS Feedback';
  if (type === 'cover letter') return 'Cover Letter';
  return 'Other';
}

async function runRAG(message, history) {
  const embeddingRes = await openai?.embeddings.create({
    model: 'text-embedding-3-small',
    input: message
  });
  const queryEmbedding = embeddingRes.data[0].embedding;

  const topChunks = findRelevantChunks(queryEmbedding, 5, ['leadership', 'innovation']);
  const context = topChunks
    .map(c => `(${chunkLabel(c.type)}):\n${c.text}`)
    .join('\n\n');

  const systemPrompt = `You are Holly Krambeck's AI research assistant, helping her apply for the Member of Analytical Staff role at the Anthropic Institute.

Use ONLY the context provided below — which includes her CV, performance reviews, and the job description — to answer user queries.

⚠️ If the information is NOT found in the context, you MUST respond: "Sorry, Holly's application materials do not include that information. Please try another question."
⚠️ Do not include inline citations like "(Source: ...)". A list of sources will be automatically added after your response.

✅ Your responses must be:
- Factual and directly supported by the context
- Specific and grounded
- Include at least one concrete example when possible
- Clear and concise
- Completely free of speculation or guesswork

Context:
${context}`;

  const completion = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    temperature: 0.3,
    system: systemPrompt,
    messages: [
      ...history,
      { role: 'user', content: message }
    ]
  });

  const answer = completion.content[0].text.trim();
  const sources = topChunks.map(chunk => ({
    label: chunkLabel(chunk.type),
    source: chunk.source,
    snippet: chunk.text.slice(0, 200).trim() + '…'
  }));

  return { answer, sources };
}

// ─── Helper: read and parse request body ────────────────────────────────────
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try { resolve(JSON.parse(body)); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

const mimeTypes = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {

  // 🔐 Password-only validation (used during login step)
  if (req.method === 'POST' && req.url === '/unlock') {
    try {
      const data = await readBody(req);
      if (!CHATBOT_PASSWORD || data.password !== CHATBOT_PASSWORD) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Unauthorized: Invalid password' }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(400);
      return res.end('Invalid JSON');
    }
  }

  // 💬 Chat endpoint — password check + full RAG pipeline (API key stays server-side)
  if (req.method === 'POST' && req.url === '/chat') {
    try {
      const data = await readBody(req);

      if (!CHATBOT_PASSWORD || data.password !== CHATBOT_PASSWORD) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Unauthorized: Invalid password' }));
      }

      if (!data.message) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Missing message' }));
      }

      if (!OPENAI_API_KEY || !ANTHROPIC_API_KEY) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'API keys not configured on server' }));
      }

      const result = await runRAG(data.message, data.history || []);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(result));

    } catch (err) {
      console.error('RAG error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Internal server error' }));
    }
  }

  // 📁 Static file serving
  let filePath = req.url === '/' ? './index.html' : '.' + req.url;
  const extname = path.extname(filePath).toLowerCase();
  const mimeType = mimeTypes[extname] || 'application/octet-stream';
  const fullPath = path.join(__dirname, filePath);

  fs.readFile(fullPath, (err, content) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500);
      res.end(err.code === 'ENOENT' ? 'File not found' : 'Server error: ' + err.code);
    } else {
      res.writeHead(200, { 'Content-Type': mimeType });
      res.end(content);
    }
  });
});

server.listen(PORT, () => {
  console.log('🚀 Server');
  console.log('==========================================');
  console.log(`📡 Running on http://localhost:${PORT}`);
  console.log(`🔑 OpenAI API Key (embeddings): ${OPENAI_API_KEY ? 'Found ✅' : 'Not set ⚠️'}`);
  console.log(`🤖 Anthropic API Key (Claude): ${ANTHROPIC_API_KEY ? 'Found ✅' : 'Not set ⚠️'}`);
  console.log(`🔐 Chatbot Password: ${CHATBOT_PASSWORD ? 'Set ✅' : 'Not set ⚠️'}`);
  console.log('\n⏹️  Press Ctrl+C to stop the server');
});
