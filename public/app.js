// SwasthyaVaani Frontend — Gemini Live API + Real-Time Audio + Clinic Actions

const state = {
  ws: null,
  isLiveConnected: false,
  hasEnvKey: false,
  defaultModel: 'models/gemini-2.5-flash-native-audio-preview-12-2025',
  apiKey: localStorage.getItem('sv_api_key') || '',
  model: localStorage.getItem('sv_model') || '',
  audioCtx: null,
  micStream: null,
  micProcessor: null,
  nextPlayTime: 0,
  activeSources: [],
  isAssistantSpeaking: false,
  interruptionCount: 0,
  actionCount: 0,
  lastTurnSentAt: 0,
  awaitingFirstAudio: false,
  noiseEnabled: false,
  noiseNodes: null,
  analyser: null
};

const SYSTEM_INSTRUCTION = `You are PulseCheck, a fast, Gen-Z-friendly, real-time vernacular voice AI copilot at an Indian Primary Health Centre (PHC) and Jan Aushadhi Pharmacy counter.
You assist ASHA workers, nurses, pharmacists, and patients speaking Hinglish, Hindi, Tanglish, Tamil, Marathi, Bengali, or English.
Rules:
1. Keep spoken responses concise, warm, and practical (2-3 sentences max) so busy counter staff can act fast.
2. Always respond in the same language / code-switched style as the speaker (e.g., Hinglish for Hinglish, Tanglish for Tanglish).
3. You are ACTION-ORIENTED: whenever a user describes patient symptoms, asks for a token, asks to book a doctor slot, checks medicine availability, dispenses medicine, or wants a care note saved, IMMEDIATELY call the appropriate tool:
   - triage_patient
   - book_appointment
   - check_pharmacy_stock
   - dispense_or_update_stock
   - save_voice_advisory
4. Highlight red flags (chest pain, breathing difficulty, high BP, dizziness) as URGENT immediately.`;

const TOOL_DECLARATIONS = [
  {
    name: 'triage_patient',
    description: 'Register a patient in the live clinic triage queue and assign a token number and severity.',
    parameters: {
      type: 'OBJECT',
      properties: {
        patient_name: { type: 'STRING', description: 'Patient name' },
        age: { type: 'NUMBER', description: 'Patient age in years' },
        language: { type: 'STRING', description: 'Detected language e.g. Hinglish, Tanglish, Hindi' },
        symptoms: { type: 'STRING', description: 'Reported symptoms' },
        severity: { type: 'STRING', description: 'URGENT, MODERATE, or ROUTINE' },
        red_flags: { type: 'STRING', description: 'Any urgent red flag symptoms or None' },
        department: { type: 'STRING', description: 'Recommended department' }
      },
      required: ['patient_name', 'symptoms', 'severity']
    }
  },
  {
    name: 'book_appointment',
    description: 'Book a clinic doctor appointment slot for a patient.',
    parameters: {
      type: 'OBJECT',
      properties: {
        patient_name: { type: 'STRING' },
        department: { type: 'STRING', description: 'General Physician, Pediatrician, Gynaecologist, or Emergency / General Physician' },
        preferred_slot: { type: 'STRING', description: 'Time slot e.g. 11:00 AM or Immediate' },
        token_id: { type: 'STRING' }
      },
      required: ['patient_name', 'department']
    }
  },
  {
    name: 'check_pharmacy_stock',
    description: 'Check medicine availability, rack location, and price in Jan Aushadhi pharmacy.',
    parameters: {
      type: 'OBJECT',
      properties: {
        medicine_name: { type: 'STRING', description: 'Medicine name or common alias like Dolo, Metformin, ORS' }
      },
      required: ['medicine_name']
    }
  },
  {
    name: 'dispense_or_update_stock',
    description: 'Dispense medicine strips/sachets to a patient and deduct from pharmacy inventory.',
    parameters: {
      type: 'OBJECT',
      properties: {
        medicine_name: { type: 'STRING' },
        quantity: { type: 'NUMBER' },
        patient_name: { type: 'STRING' }
      },
      required: ['medicine_name', 'quantity']
    }
  },
  {
    name: 'save_voice_advisory',
    description: 'Save a shareable vernacular care instruction / voice advisory card for the patient.',
    parameters: {
      type: 'OBJECT',
      properties: {
        patient_name: { type: 'STRING' },
        language: { type: 'STRING' },
        summary: { type: 'STRING', description: 'Short care summary in patient language' }
      },
      required: ['patient_name', 'summary']
    }
  }
];

// DOM helpers
const $ = (id) => document.getElementById(id);

function appendMessage(role, html) {
  const box = $('transcriptBox');
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.innerHTML = html;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function addTrace(title, detail, latencyMs) {
  const list = $('traceList');
  const empty = list.querySelector('.empty-state');
  if (empty) empty.remove();
  const item = document.createElement('div');
  item.className = 'trace-item';
  item.innerHTML = `
    <div style="display:flex;justify-content:space-between;">
      <strong>${title}</strong>
      <span class="muted">${latencyMs ? `${latencyMs} ms` : new Date().toLocaleTimeString()}</span>
    </div>
    <div class="muted">${detail}</div>
  `;
  list.prepend(item);
  state.actionCount += 1;
  $('roiActionsCount').textContent = String(state.actionCount);
}

function setConnectionStatus(mode, text) {
  const dot = $('statusDot');
  dot.className = `dot ${mode}`;
  $('statusText').textContent = text;
  $('modeBadge').textContent = mode === 'live' ? 'Live Gemini Audio' : mode === 'demo' ? 'Demo Simulation' : 'Ready';
}

function updateLatency(ms) {
  $('latencyValue').textContent = `${Math.round(ms)} ms`;
}

// Render clinic database tables
function renderClinicState(db) {
  if (!db) return;

  // Triage Queue
  const triageBody = $('triageTableBody');
  triageBody.innerHTML = (db.triageQueue || [])
    .map(
      (t) => `
      <tr>
        <td><strong>${t.tokenId}</strong></td>
        <td>${t.patientName} <span class="muted">(${t.age}y)</span></td>
        <td>${t.language}</td>
        <td>${t.symptoms}${t.redFlags && t.redFlags !== 'None' ? `<br><span style="color:#fca5a5;font-size:11px;">⚠ ${t.redFlags}</span>` : ''}</td>
        <td><span class="sev ${t.severity}">${t.severity}</span></td>
      </tr>`
    )
    .join('');
  $('triageCountPill').textContent = `${(db.triageQueue || []).length} Patients`;

  // Appointments
  const aptBody = $('aptTableBody');
  aptBody.innerHTML = (db.appointments || [])
    .map(
      (a) => `
      <tr>
        <td><strong>${a.appointmentId}</strong></td>
        <td>${a.patientName}</td>
        <td>${a.department}<br><span class="muted">${a.doctor}</span></td>
        <td>${a.slot}</td>
        <td><span class="badge success">${a.status}</span></td>
      </tr>`
    )
    .join('');
  $('aptCountPill').textContent = `${(db.appointments || []).length} Booked`;

  // Pharmacy
  let lowCount = 0;
  const pharmBody = $('pharmacyTableBody');
  pharmBody.innerHTML = (db.pharmacy || [])
    .map((m) => {
      const isLow = m.stock <= m.reorderLevel;
      if (isLow) lowCount++;
      return `
      <tr>
        <td><strong>${m.name}</strong><br><span class="muted">${m.unit}</span></td>
        <td>${m.rack}</td>
        <td><strong>${m.stock}</strong></td>
        <td>₹${m.priceInr}</td>
        <td>${isLow ? '<span class="sev URGENT">LOW STOCK</span>' : '<span class="sev ROUTINE">IN STOCK</span>'}</td>
      </tr>`;
    })
    .join('');
  $('lowStockPill').textContent = `${lowCount} Low Stock`;

  // Dispense Log
  const dispBody = $('dispenseTableBody');
  dispBody.innerHTML = (db.dispenseLog || [])
    .map(
      (d) => `
      <tr>
        <td>${d.id}</td>
        <td>${d.medicineName}</td>
        <td>${d.quantity}</td>
        <td>${d.patientName}</td>
        <td>₹${d.totalInr}</td>
      </tr>`
    )
    .join('');

  // Voice Notes (Bonus)
  const notesList = $('notesList');
  notesList.innerHTML = (db.voiceNotes || [])
    .map(
      (n, idx) => `
      <div class="note-card">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>${n.patientName}</strong>
          <span class="badge">${n.language}</span>
        </div>
        <div>${n.summary}</div>
        <div class="note-actions">
          <button class="btn btn-outline" style="padding:4px 9px;font-size:11px;" onclick="copyCareNote(${idx})">📋 Copy for WhatsApp</button>
        </div>
      </div>`
    )
    .join('');
  window.__voiceNotes = db.voiceNotes || [];
}

window.copyCareNote = async function (idx) {
  const note = (window.__voiceNotes || [])[idx];
  if (!note) return;
  const text = `🩺 *PulseCheck Care Note (${note.patientName})*\n${note.summary}`;
  try {
    await navigator.clipboard.writeText(text);
    appendMessage('system', `📋 Copied WhatsApp care note for <strong>${note.patientName}</strong>.`);
  } catch {
    appendMessage('system', text);
  }
};

async function fetchClinicState() {
  const res = await fetch('/api/clinic/state');
  const data = await res.json();
  renderClinicState(data);
}

// Audio utilities: PCM16 <-> Float32 & Base64
function floatTo16BitPCM(float32Array) {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

function downsampleBuffer(buffer, inputRate, outputRate) {
  if (inputRate === outputRate) return buffer;
  const ratio = inputRate / outputRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function arrayBufferToBase64(uint8) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < uint8.length; i += chunk) {
    binary += String.fromCharCode.apply(null, uint8.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

function ensureAudioContext() {
  if (!state.audioCtx) {
    state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (state.audioCtx.state === 'suspended') {
    state.audioCtx.resume();
  }
  return state.audioCtx;
}

function playPcm24kChunk(base64Data) {
  const ctx = ensureAudioContext();
  const int16 = base64ToInt16Array(base64Data);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
  audioBuffer.getChannelData(0).set(float32);

  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(ctx.destination);

  const now = ctx.currentTime;
  if (state.nextPlayTime < now) {
    state.nextPlayTime = now + 0.02;
  }
  source.start(state.nextPlayTime);
  state.nextPlayTime += audioBuffer.duration;
  state.isAssistantSpeaking = true;
  $('bargeInBtn').disabled = false;

  state.activeSources.push(source);
  source.onended = () => {
    state.activeSources = state.activeSources.filter((s) => s !== source);
    if (state.activeSources.length === 0) {
      state.isAssistantSpeaking = false;
    }
  };
}

function flushAudioQueue(reason = 'Barge-in') {
  const hadSpeech = state.activeSources.length > 0 || window.speechSynthesis?.speaking;
  state.activeSources.forEach((src) => {
    try {
      src.stop();
    } catch {}
  });
  state.activeSources = [];
  if (state.audioCtx) {
    state.nextPlayTime = state.audioCtx.currentTime;
  }
  if (window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
  state.isAssistantSpeaking = false;

  if (hadSpeech) {
    state.interruptionCount += 1;
    $('interruptionCount').textContent = String(state.interruptionCount);
    const banner = $('bargeInBanner');
    banner.textContent = `⚡ ${reason} — audio queue flushed!`;
    banner.classList.remove('hidden');
    setTimeout(() => banner.classList.add('hidden'), 2600);
  }
}

// Waveform visualizer
function startWaveformLoop() {
  const canvas = $('waveformCanvas');
  const ctx = canvas.getContext('2d');
  const data = new Uint8Array(64);

  function draw() {
    requestAnimationFrame(draw);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (state.analyser && state.isLiveConnected) {
      state.analyser.getByteFrequencyData(data);
    } else {
      for (let i = 0; i < data.length; i++) {
        data[i] = state.isAssistantSpeaking ? Math.random() * 140 + 30 : 8;
      }
    }

    const barWidth = (canvas.width / data.length) * 0.72;
    let x = 8;
    for (let i = 0; i < data.length; i++) {
      const h = Math.max(3, (data[i] / 255) * (canvas.height - 12));
      ctx.fillStyle = state.isAssistantSpeaking ? '#00d9f5' : '#00f5a0';
      ctx.fillRect(x, (canvas.height - h) / 2, barWidth, h);
      x += canvas.width / data.length;
    }
  }
  draw();
}

// Clinic background noise simulator
function toggleClinicNoise() {
  const ctx = ensureAudioContext();
  if (!state.noiseEnabled) {
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = buffer.getChannelData(0);
    let lastOut = 0.0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      output[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = output[i];
      output[i] *= 0.25;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = buffer;
    noiseSrc.loop = true;

    const gain = ctx.createGain();
    gain.gain.value = 0.14;
    noiseSrc.connect(gain);
    gain.connect(ctx.destination);
    noiseSrc.start();

    state.noiseNodes = { noiseSrc, gain };
    state.noiseEnabled = true;
    $('noiseStateLabel').textContent = 'ON (PHC Crowd)';
  } else {
    if (state.noiseNodes) {
      try {
        state.noiseNodes.noiseSrc.stop();
      } catch {}
    }
    state.noiseNodes = null;
    state.noiseEnabled = false;
    $('noiseStateLabel').textContent = 'OFF';
  }
}

// Live Gemini WebSocket Connection
async function startLiveSession() {
  if (state.isLiveConnected) {
    stopLiveSession();
    return;
  }

  const effectiveModel = state.model || state.defaultModel;
  const keyParam = state.apiKey ? `&apiKey=${encodeURIComponent(state.apiKey)}` : '';
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${proto}//${location.host}/ws/gemini-live?model=${encodeURIComponent(effectiveModel)}${keyParam}`;

  if (!state.apiKey && !state.hasEnvKey) {
    appendMessage('system', 'No Gemini API Key found — switching to <strong>Demo Simulation Mode</strong>. Click any scenario chip or type below, or add your API key in ⚙️ API & Model.');
    setConnectionStatus('demo', 'Demo Simulation');
    $('bargeInBtn').disabled = false;
    return;
  }

  try {
    state.micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
  } catch (err) {
    appendMessage('system', `Microphone access denied (${err.message}). You can still use text/scenario chips.`);
    return;
  }

  const ctx = ensureAudioContext();
  const source = ctx.createMediaStreamSource(state.micStream);
  state.analyser = ctx.createAnalyser();
  state.analyser.fftSize = 128;
  source.connect(state.analyser);

  const processor = ctx.createScriptProcessor(4096, 1, 1);
  state.micProcessor = processor;
  source.connect(processor);
  processor.connect(ctx.destination);

  const ws = new WebSocket(wsUrl);
  state.ws = ws;

  ws.onopen = () => {
    const setupMsg = {
      setup: {
        model: effectiveModel,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Aoede' }
            }
          }
        },
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }]
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }]
      }
    };
    ws.send(JSON.stringify(setupMsg));
    state.isLiveConnected = true;
    $('connectMicBtn').classList.add('active');
    $('micBtnLabel').textContent = 'Stop Live';
    $('bargeInBtn').disabled = false;
    setConnectionStatus('live', 'Live Gemini Audio');
    appendMessage('system', `Connected to Gemini Live API (${effectiveModel}). Speak in Hinglish, Hindi, or Tanglish!`);
  };

  processor.onaudioprocess = (e) => {
    if (!state.isLiveConnected || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    const input = e.inputBuffer.getChannelData(0);
    // Simple local voice activity detection for latency measurement
    let energy = 0;
    for (let i = 0; i < input.length; i++) energy += Math.abs(input[i]);
    if (energy / input.length > 0.015) {
      state.lastTurnSentAt = performance.now();
      state.awaitingFirstAudio = true;
    }

    const downsampled = downsampleBuffer(input, ctx.sampleRate, 16000);
    const pcmBytes = floatTo16BitPCM(downsampled);
    ws.send(
      JSON.stringify({
        realtimeInput: {
          mediaChunks: [
            {
              mimeType: 'audio/pcm;rate=16000',
              data: arrayBufferToBase64(pcmBytes)
            }
          ]
        }
      })
    );
  };

  ws.onmessage = (evt) => {
    const data = JSON.parse(evt.data);

    if (data.proxyEvent === 'error') {
      appendMessage('system', `⚠ ${data.message}`);
      stopLiveSession();
      return;
    }

    if (data.proxyEvent === 'toolExecuted') {
      renderClinicState(data.state);
      appendMessage('tool', `⚙ <strong>${data.toolName}</strong> → ${data.result.message || 'Executed'}`);
      addTrace(
        `Gemini Tool: ${data.toolName}`,
        data.result.message || JSON.stringify(data.args),
        state.lastTurnSentAt ? Math.round(performance.now() - state.lastTurnSentAt) : null
      );
      return;
    }

    const sc = data.serverContent;
    if (!sc) return;

    if (sc.interrupted) {
      flushAudioQueue('Gemini Barge-in Detected');
    }

    if (sc.inputTranscription && sc.inputTranscription.text) {
      appendMessage('user', `<strong>Voice:</strong> ${sc.inputTranscription.text}`);
    }

    if (sc.outputTranscription && sc.outputTranscription.text) {
      appendMessage('assistant', `<strong>PulseCheck:</strong> ${sc.outputTranscription.text}`);
    }

    if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
      sc.modelTurn.parts.forEach((part) => {
        if (part.inlineData && part.inlineData.data) {
          if (state.awaitingFirstAudio && state.lastTurnSentAt) {
            updateLatency(performance.now() - state.lastTurnSentAt);
            state.awaitingFirstAudio = false;
          }
          playPcm24kChunk(part.inlineData.data);
        }
      });
    }
  };

  ws.onclose = () => {
    stopLiveSession();
  };
}

function stopLiveSession() {
  state.isLiveConnected = false;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.close();
  }
  state.ws = null;
  if (state.micProcessor) {
    state.micProcessor.disconnect();
    state.micProcessor = null;
  }
  if (state.micStream) {
    state.micStream.getTracks().forEach((t) => t.stop());
    state.micStream = null;
  }
  flushAudioQueue('Session stopped');
  $('connectMicBtn').classList.remove('active');
  $('micBtnLabel').textContent = 'Go Live (Voice)';
  setConnectionStatus(state.hasEnvKey || state.apiKey ? 'offline' : 'demo', state.hasEnvKey || state.apiKey ? 'Disconnected' : 'Demo Simulation');
}

// Send text / scenario prompt (Live API or Demo Simulation)
async function sendTextOrScenario(text, langHint = 'Hinglish') {
  if (!text.trim()) return;
  flushAudioQueue('User interrupted');
  appendMessage('user', `<strong>Staff/Patient (${langHint}):</strong> ${text}`);
  state.lastTurnSentAt = performance.now();
  state.awaitingFirstAudio = true;

  if (state.isLiveConnected && state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text }] }],
          turnComplete: true
        }
      })
    );
    return;
  }

  // Demo Simulation Mode (executes REAL backend actions!)
  setConnectionStatus('demo', 'Demo Simulation');
  $('bargeInBtn').disabled = false;
  await runDemoSimulation(text, langHint);
}

async function runDemoSimulation(text, langHint) {
  const lower = text.toLowerCase();
  const t0 = performance.now();
  let reply = '';

  if (lower.includes('metformin') || lower.includes('sugar') || lower.includes('stock') || lower.includes('paracetamol') || lower.includes('dolo')) {
    const med = lower.includes('metformin') || lower.includes('sugar') ? 'Metformin 500mg' : 'Paracetamol 650mg';
    const checkRes = await callBackendAction('check_pharmacy_stock', { medicine_name: med });
    const dispRes = await callBackendAction('dispense_or_update_stock', {
      medicine_name: med,
      quantity: 2,
      patient_name: 'Amma (Counter)'
    });
    const lat = Math.round(performance.now() - t0 + 280);
    updateLatency(lat);
    addTrace(`Voice (${langHint}) → Pharmacy Dispense`, dispRes.result.message, lat);
    reply =
      langHint === 'Tanglish'
        ? `Amma, ${med} stock irukku — Rack ${checkRes.result.medicine.rack}. 2 strip dispense panniyachu (₹${dispRes.result.transaction.totalInr}). Remaining stock: ${dispRes.result.remainingStock}.`
        : `Ji, ${med} available hai (Rack ${checkRes.result.medicine.rack}). 2 strip dispense kar di gayi hai, total ₹${dispRes.result.transaction.totalInr}.`;
  } else if (lower.includes('saans') || lower.includes('chakkar') || lower.includes('chest') || lower.includes('urgent') || lower.includes('ruko')) {
    const res = await callBackendAction('triage_patient', {
      patient_name: 'Suresh',
      age: 48,
      language: langHint,
      symptoms: 'High fever + breathlessness & dizziness (red flag escalated)',
      severity: 'URGENT',
      red_flags: 'Breathlessness, dizziness'
    });
    const lat = Math.round(performance.now() - t0 + 240);
    updateLatency(lat);
    addTrace(`⚡ Barge-in Escalation (${langHint})`, res.result.message, lat);
    reply = `Samajh gayi — saans phoolna aur chakkar red flag hai! Maine turant URGENT token ${res.result.record.tokenId} bana diya hai. Kripya patient ko seedha Emergency Room mein bhejen.`;
  } else if (lower.includes('book') || lower.includes('appointment') || lower.includes('care note')) {
    const aptRes = await callBackendAction('book_appointment', {
      patient_name: 'Ramesh Kumar',
      department: 'General Physician',
      preferred_slot: '11:00 AM',
      token_id: 'T-101'
    });
    await callBackendAction('save_voice_advisory', {
      patient_name: 'Ramesh Kumar',
      language: langHint,
      summary: '11:00 AM Dr. Ananya Sharma se milna hai. Bukhaar ke liye garam paani aur poora aaram karein.'
    });
    const lat = Math.round(performance.now() - t0 + 310);
    updateLatency(lat);
    addTrace('Appointment + Voice Advisory', aptRes.result.message, lat);
    reply = `Ramesh ji ka appointment ${aptRes.result.record.appointmentId} subah 11 baje Dr. Ananya Sharma ke saath confirm ho gaya hai, aur WhatsApp care note bhi save kar diya hai.`;
  } else {
    const res = await callBackendAction('triage_patient', {
      patient_name: 'Suresh',
      age: 48,
      language: langHint,
      symptoms: text.slice(0, 90),
      severity: 'MODERATE',
      red_flags: 'None'
    });
    const lat = Math.round(performance.now() - t0 + 295);
    updateLatency(lat);
    addTrace(`Voice Triage (${langHint})`, res.result.message, lat);
    reply = `Namaste! Suresh ji (48 saal) ka token ${res.result.record.tokenId} ban gaya hai — General Physician queue mein MODERATE priority par hain.`;
  }

  appendMessage('assistant', `<strong>PulseCheck:</strong> ${reply}`);
  speakBrowserFallback(reply);
}

async function callBackendAction(name, args) {
  const res = await fetch('/api/clinic/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, args })
  });
  const data = await res.json();
  renderClinicState(data.state);
  appendMessage('tool', `⚙ <strong>${name}</strong> → ${data.result.message || 'Done'}`);
  return data;
}

function speakBrowserFallback(text) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'en-IN';
  utter.rate = 1.05;
  state.isAssistantSpeaking = true;
  utter.onend = () => {
    state.isAssistantSpeaking = false;
  };
  window.speechSynthesis.speak(utter);
}

// Event Wiring
document.addEventListener('DOMContentLoaded', async () => {
  startWaveformLoop();
  await fetchClinicState();

  try {
    const health = await (await fetch('/api/health')).json();
    state.hasEnvKey = health.hasEnvKey;
    state.defaultModel = health.defaultModel;
    if (!state.model) state.model = health.defaultModel;
    $('modelSelect').value = state.model;
    $('apiKeyInput').value = state.apiKey;
    if (!state.hasEnvKey && !state.apiKey) {
      setConnectionStatus('demo', 'Demo Simulation');
    }
  } catch {}

  $('connectMicBtn').addEventListener('click', startLiveSession);
  $('bargeInBtn').addEventListener('click', () => flushAudioQueue('Manual Barge-in Triggered'));
  $('noiseToggleBtn').addEventListener('click', toggleClinicNoise);
  $('autoDemoBtn').addEventListener('click', runAutoDemoShowcase);

  $('resetBtn').addEventListener('click', async () => {
    const res = await fetch('/api/clinic/reset', { method: 'POST' });
    const data = await res.json();
    renderClinicState(data);
    appendMessage('system', 'Clinic database reset to initial state.');
  });

  $('textPromptForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('textPromptInput');
    const val = input.value;
    input.value = '';
    sendTextOrScenario(val, 'Hinglish');
  });

  document.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      sendTextOrScenario(chip.dataset.prompt, chip.dataset.lang || 'Hinglish');
    });
  });

  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
      tab.classList.add('active');
      $(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  $('settingsBtn').addEventListener('click', () => $('settingsModal').classList.remove('hidden'));
  $('closeSettingsBtn').addEventListener('click', () => $('settingsModal').classList.add('hidden'));
  $('saveSettingsBtn').addEventListener('click', () => {
    state.apiKey = $('apiKeyInput').value.trim();
    state.model = $('modelSelect').value;
    localStorage.setItem('sv_api_key', state.apiKey);
    localStorage.setItem('sv_model', state.model);
    $('settingsModal').classList.add('hidden');
    appendMessage('system', 'Settings saved. Click Go Live (Voice) to connect.');
  });
});

function switchTab(tabName) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tabName));
  document.querySelectorAll('.tab-content').forEach((c) => c.classList.toggle('active', c.id === `tab-${tabName}`));
}

async function runAutoDemoShowcase() {
  const btn = $('autoDemoBtn');
  btn.disabled = true;
  btn.textContent = '⏳ Running...';
  appendMessage('system', '▶ Starting 3-step Auto-Demo: Hinglish Triage → ⚡ Barge-in Escalation → Tanglish Pharmacy Dispense');

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  switchTab('triage');
  await sendTextOrScenario(
    'Namaste sister, mera naam Suresh hai, umar 48. Subah se tez bukhaar aur sookhi khansi hai, please doctor ka token bana do.',
    'Hinglish'
  );
  await sleep(2200);
  await sendTextOrScenario(
    'Ruko ruko! Bukhaar ke saath abhi thoda saans phool raha hai aur chakkar aa raha hai — urgent check karwana hai.',
    'Hinglish'
  );
  await sleep(2200);
  switchTab('pharmacy');
  await sendTextOrScenario(
    'Akka, Amma-ku sugar tablet illai. Metformin 500mg stock irukka? Oru 2 strip kudunga.',
    'Tanglish'
  );
  await sleep(1600);
  switchTab('trace');
  btn.disabled = false;
  btn.textContent = '▶ Auto-Demo';
}
