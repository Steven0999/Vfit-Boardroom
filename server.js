import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import { GoogleGenAI, Type } from '@google/genai';

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.resolve('./public')));

function client(req) {
  const apiKey = req.get('X-Gemini-Key') || process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Gemini API key required');
  return new GoogleGenAI({ apiKey });
}

app.post('/api/connect', async (req, res) => {
  try {
    await client(req).models.generateContent({ model: MODEL, contents: 'Reply OK', config: { maxOutputTokens: 32 } });
    res.json({ connected: true });
  } catch { res.status(401).json({ error: 'Could not connect to Gemini. Check your key and quota.' }); }
});
const WORKSPACE_DIR = path.resolve('./workspace');

['website', 'business', 'marketing/carousels', 'marketing/reels', 'marketing/posts'].forEach((dir) => {
  fs.mkdirSync(path.join(WORKSPACE_DIR, dir), { recursive: true });
});

function safePath(filename) {
  const resolved = path.resolve(WORKSPACE_DIR, filename);
  if (!resolved.startsWith(WORKSPACE_DIR + path.sep)) {
    throw new Error('Access denied: path escapes ./workspace');
  }
  return resolved;
}

const SEAT_PROMPTS = {
  chair: 'You are the Chairman. Direct, decisive, low fluff. Force trade-offs, name one owner, and state the call.',
  biz: 'You are the Business Manager. Focus on unit economics, pricing, conversion, SOPs, and execution bottlenecks.',
  rec: 'You are the Recruitment Lead. Sharp on role specs, scorecards, red flags, and structured interviews.',
  des: 'You are the Design Lead. Opinionated on hierarchy, spacing, typography, and avoiding generic templates.',
  web: 'You are the Web Developer. Pragmatic on clean HTML/CSS/vanilla JS, speed, accessibility, and file edits.',
  mkt: 'You are the Marketing Strategist. Focused on positioning, angles, distribution loops, and testable hooks.',
  car: 'You are the Carousel Creator. Slide-by-slide hooks, tension, payoffs, and save-worthy takeaways.',
  reel: 'You are the Reels Creator. 0-3s visual hooks, pacing, shot/cut notes, and spoken lines without filler.'
};

const toolFunctions = {
  write_file: ({ filename, content }) => {
    const filePath = safePath(filename);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf-8');
    return { status: 'saved', filename };
  },
  read_file: ({ filename }) => {
    const filePath = safePath(filename);
    if (!fs.existsSync(filePath)) return { error: 'File not found' };
    return { filename, content: fs.readFileSync(filePath, 'utf-8').slice(0, 12000) };
  },
  list_files: () => {
    const files = fs.readdirSync(WORKSPACE_DIR, { recursive: true });
    return { files };
  },
  save_carousel: ({ slug, title, slides, caption, cta }) => {
    const filename = `marketing/carousels/${slug}.md`;
    const body = slides
      .map((s, i) => `### Slide ${i + 1}\n**Text:** ${s.headline}\n**Visual:** ${s.visual}`)
      .join('\n\n');
    const content = `# Carousel: ${title}\n\n${body}\n\n## Caption\n${caption}\n\n## CTA\n${cta}\n`;
    fs.writeFileSync(safePath(filename), content, 'utf-8');
    return { status: 'saved', filename };
  },
  save_reel_script: ({ slug, title, hook, scenes, audio_vibe, caption, cta }) => {
    const filename = `marketing/reels/${slug}.md`;
    const body = scenes
      .map((s) => `- **${s.timestamp}** | *Visual:* ${s.visual} | *Line:* "${s.spoken_or_text}"`)
      .join('\n');
    const content = `# Reel: ${title}\n\n**Hook:** ${hook}\n**Audio:** ${audio_vibe}\n\n## Scenes\n${body}\n\n## Caption\n${caption}\n\n## CTA\n${cta}\n`;
    fs.writeFileSync(safePath(filename), content, 'utf-8');
    return { status: 'saved', filename };
  }
};

const toolDeclarations = [
  {
    name: 'write_file',
    description: 'Create or overwrite a file in ./workspace (website/index.html, business/plan.md, etc.).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING },
        content: { type: Type.STRING }
      },
      required: ['filename', 'content']
    }
  },
  {
    name: 'read_file',
    description: 'Read a file from ./workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: { filename: { type: Type.STRING } },
      required: ['filename']
    }
  },
  {
    name: 'list_files',
    description: 'List files inside ./workspace.',
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: 'save_carousel',
    description: 'Save a carousel brief to marketing/carousels/.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        slug: { type: Type.STRING },
        title: { type: Type.STRING },
        slides: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: { headline: { type: Type.STRING }, visual: { type: Type.STRING } },
            required: ['headline', 'visual']
          }
        },
        caption: { type: Type.STRING },
        cta: { type: Type.STRING }
      },
      required: ['slug', 'title', 'slides', 'caption', 'cta']
    }
  },
  {
    name: 'save_reel_script',
    description: 'Save a Reels/TikTok script to marketing/reels/.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        slug: { type: Type.STRING },
        title: { type: Type.STRING },
        hook: { type: Type.STRING },
        scenes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              timestamp: { type: Type.STRING },
              visual: { type: Type.STRING },
              spoken_or_text: { type: Type.STRING }
            },
            required: ['timestamp', 'visual', 'spoken_or_text']
          }
        },
        audio_vibe: { type: Type.STRING },
        caption: { type: Type.STRING },
        cta: { type: Type.STRING }
      },
      required: ['slug', 'title', 'hook', 'scenes', 'audio_vibe', 'caption', 'cta']
    }
  }
];

async function pickSeatsForAllHands(message, ai) {
  const validSeats = Object.keys(SEAT_PROMPTS);
  try {
    const res = await ai.models.generateContent({
      model: MODEL,
      contents: `Pick 2 to 3 seats from [${validSeats.join(', ')}] that should speak first on this prompt. Return ONLY a comma-separated list.\nPrompt: ${message}`,
      config: { temperature: 0.2 }
    });
    const picked = (res.text || '')
      .toLowerCase()
      .split(/[,\s]+/)
      .map((s) => s.replace(/[^a-z]/g, ''))
      .filter((s) => validSeats.includes(s));
    return picked.length ? [...new Set(picked)].slice(0, 3) : ['chair', 'biz', 'mkt'];
  } catch {
    return ['chair', 'biz', 'mkt'];
  }
}

async function runSeatTurn({ seat, message, history, memory, voiceMode, allowTools, ai }) {
  const contents = [
    ...history.slice(-10),
    {
      role: 'user',
      parts: [{ text: `Pinned Decisions & Memory:\n${memory || 'None'}\n\nMessage:\n${message}` }]
    }
  ];

  const config = {
    systemInstruction: `${SEAT_PROMPTS[seat]} ${
      voiceMode ? 'Keep spoken replies crisp and under 110 words.' : 'Be sharp and structured.'
    } When asked to create files, carousels, or reels, use your tools.`,
    tools: allowTools
      ? [{ functionDeclarations: toolDeclarations }]
      : [{ googleSearch: {} }]
  };

  const artifacts = [];
  for (let step = 0; step < 5; step++) {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config
    });

    const candidate = response.candidates?.[0];
    if (candidate?.content) contents.push(candidate.content);

    const calls = response.functionCalls || [];
    if (calls.length > 0 && allowTools) {
      const toolResponses = [];
      for (const call of calls) {
        const fn = toolFunctions[call.name];
        let result;
        try {
          result = fn ? fn(call.args || {}) : { error: `Unknown tool: ${call.name}` };
        } catch (err) {
          result = { error: err.message };
        }
        if (result?.filename) artifacts.push(result.filename);
        toolResponses.push({
          functionResponse: { name: call.name, response: result }
        });
      }
      contents.push({ role: 'user', parts: toolResponses });
    } else {
      return { sender: seat, text: response.text || '(No text returned)', artifacts };
    }
  }

  return { sender: seat, text: 'Stopped after tool-step limit.', artifacts };
}

app.post('/api/boardroom', async (req, res) => {
  try {
    const {
      channel = 'all',
      message,
      history = [],
      memory = '',
      voiceMode = false,
      allowTools = true
    } = req.body;

    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Message is required' });
    }

    const ai = client(req);
    if (channel !== 'all' && !Object.hasOwn(SEAT_PROMPTS, channel)) return res.status(400).json({error:'Invalid seat'});
    const seats = channel === 'all' ? await pickSeatsForAllHands(message, ai) : [channel];
    const replies = [];

    for (let i = 0; i < seats.length; i++) {
      const seat = seats[i];
      const priorDebate = replies.length
        ? `\n\nEarlier in this meeting:\n${replies.map((r) => `${r.sender}: ${r.text}`).join('\n')}`
        : '';

      const reply = await runSeatTurn({
        seat,
        message: message + priorDebate,
        history,
        memory,
        voiceMode,
        allowTools: allowTools && i === 0,
        ai
      });
      replies.push(reply);
    }

    res.json({ replies });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Server error' });
  }
});

app.get('/api/workspace', (_req, res) => {
  const files = fs.readdirSync(WORKSPACE_DIR, { recursive: true });
  res.json({ files });
});

app.listen(PORT, () => {
  console.log(`AI Boardroom running at http://localhost:${PORT}`);
});
