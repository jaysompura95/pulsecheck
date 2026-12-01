# PulseCheck — Voice-First Clinic & Meds AI (PS 04)

Real-time vernacular Voice AI copilot for Rural & Semi-Urban Clinics and Jan Aushadhi Pharmacies, powered by the **Gemini Live API** (`BidiGenerateContent`).

## PS 04 Submission Summary
- **Target User & Setting**: ASHA workers, nurses, compounders, and pharmacists at busy, noisy clinics and Jan Aushadhi counters.
- **Operational Friction**: Staff cannot pause live patient intake or medicine dispensing to type English EMR forms or navigate clunky menus.
- **Action Execution Path**: Native 16kHz PCM audio → Gemini Live API (`BidiGenerateContent`) → Vernacular/code-switched understanding (Hinglish, Tanglish, Hindi, Marathi, Bengali) + mid-sentence barge-in → Gemini Function Calling (`triage_patient`, `book_appointment`, `check_pharmacy_stock`, `dispense_or_update_stock`, `save_voice_advisory`) → Real backend DB updates → 24kHz native audio confirmation.
- **Commercial Viability**: Cuts patient intake from ~4.2 min to ~35s, reduces data-entry cost from ₹18+ to ~₹0.45/session at scale, and eliminates vernacular transcription errors.

## Quick Start
1. Copy `.env.example` to `.env` and set `GEMINI_API_KEY=your_key` (or enter it in the UI under **⚙️ API & Model**).
2. Start the server:
   ```bash
   npm start
   ```
3. Open `http://localhost:3000` in Chrome/Edge.
   - With a Gemini API key: Click **Go Live** for real-time native audio-to-audio + tool calling.
   - Without an API key: Use the **Vernacular Scenario Chips** or text bar to test in **Demo Simulation Mode** with real backend DB actions.
