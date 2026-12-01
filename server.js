require('dotenv').config();
const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const { WebSocketServer, WebSocket } = require('ws');
const clinicStore = require('./clinicStore');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const DEFAULT_MODEL =
  process.env.GEMINI_LIVE_MODEL || 'models/gemini-2.5-flash-native-audio-preview-12-2025';

function executeToolCall(name, args) {
  switch (name) {
    case 'triage_patient':
      return clinicStore.triagePatient(args);
    case 'book_appointment':
      return clinicStore.bookAppointment(args);
    case 'check_pharmacy_stock':
      return clinicStore.checkPharmacyStock(args);
    case 'dispense_or_update_stock':
      return clinicStore.dispenseOrUpdateStock(args);
    case 'save_voice_advisory':
      return clinicStore.saveVoiceAdvisory(args);
    default:
      return { success: false, message: `Unknown tool: ${name}` };
  }
}

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    hasEnvKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    defaultModel: DEFAULT_MODEL
  });
});

app.get('/api/clinic/state', (req, res) => {
  res.json(clinicStore.readDb());
});

app.post('/api/clinic/reset', (req, res) => {
  res.json(clinicStore.resetDb());
});

app.post('/api/clinic/action', (req, res) => {
  const { name, args } = req.body || {};
  if (!name) {
    return res.status(400).json({ error: 'Missing action name' });
  }
  const result = executeToolCall(name, args || {});
  res.json({
    result,
    state: clinicStore.readDb()
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws/gemini-live' });

wss.on('connection', (clientWs, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const apiKey = (url.searchParams.get('apiKey') || process.env.GEMINI_API_KEY || '').trim();
  const model = (url.searchParams.get('model') || DEFAULT_MODEL).trim();

  if (!apiKey) {
    clientWs.send(
      JSON.stringify({
        proxyEvent: 'error',
        message: 'No GEMINI_API_KEY configured. Add it in .env or paste it in the Settings drawer.'
      })
    );
    clientWs.close(1008, 'Missing API Key');
    return;
  }

  const geminiUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const upstreamWs = new WebSocket(geminiUrl, {
    headers: { 'Content-Type': 'application/json' }
  });

  const pendingClientMessages = [];

  upstreamWs.on('open', () => {
    clientWs.send(
      JSON.stringify({
        proxyEvent: 'connected',
        model
      })
    );
    while (pendingClientMessages.length > 0) {
      const msg = pendingClientMessages.shift();
      upstreamWs.send(msg);
    }
  });

  upstreamWs.on('message', (raw) => {
    const text = raw.toString();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      clientWs.send(text);
      return;
    }

    // Intercept Gemini Live tool calls, execute against local clinic DB, and reply upstream
    if (parsed.toolCall && Array.isArray(parsed.toolCall.functionCalls)) {
      const functionResponses = parsed.toolCall.functionCalls.map((fc) => {
        const result = executeToolCall(fc.name, fc.args || {});
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({
              proxyEvent: 'toolExecuted',
              toolName: fc.name,
              args: fc.args || {},
              result,
              state: clinicStore.readDb()
            })
          );
        }
        return {
          id: fc.id,
          name: fc.name,
          response: { result }
        };
      });

      if (upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.send(
          JSON.stringify({
            toolResponse: {
              functionResponses
            }
          })
        );
      }
    }

    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(text);
    }
  });

  upstreamWs.on('close', (code, reason) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          proxyEvent: 'upstreamClosed',
          code,
          reason: reason ? reason.toString() : ''
        })
      );
      clientWs.close();
    }
  });

  upstreamWs.on('error', (err) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          proxyEvent: 'error',
          message: err.message || 'Upstream Gemini Live WebSocket error'
        })
      );
    }
  });

  clientWs.on('message', (data) => {
    const text = data.toString();
    if (upstreamWs.readyState === WebSocket.OPEN) {
      upstreamWs.send(text);
    } else if (upstreamWs.readyState === WebSocket.CONNECTING) {
      pendingClientMessages.push(text);
    }
  });

  clientWs.on('close', () => {
    if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
      upstreamWs.close();
    }
  });
});

server.listen(PORT, () => {
  console.log(`SwasthyaVaani Clinic Copilot running at http://localhost:${PORT}`);
});
