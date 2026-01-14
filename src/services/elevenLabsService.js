const { ElevenLabsClient } = require('@elevenlabs/elevenlabs-js');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const Prompt = require('../models/Prompt');

const execFileAsync = promisify(execFile);

class ElevenLabsService {
  constructor() {
    this.apiKey = process.env.ELEVENLABS_API_KEY || '';
    this.defaultModelId = process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';
    this.defaultVoiceId = process.env.ELEVENLABS_VOICE_ID || '';
    this.outputDir = path.join(__dirname, '../../uploads/chat/voices');
    this.client = null;
  }

  _parseOutputFormat(outputFormat) {
    if (!outputFormat || typeof outputFormat !== 'string') {
      return { container: 'mp3', sampleRateHz: 44100, bitrateKbps: 128 };
    }

    const m = /^([a-z0-9]+)_([0-9]+)_([0-9]+)$/i.exec(outputFormat.trim());
    if (!m) return { container: 'mp3', sampleRateHz: 44100, bitrateKbps: 128 };

    const container = String(m[1] || 'mp3').toLowerCase();
    const sampleRateHz = Number(m[2]);
    const bitrateKbps = Number(m[3]);

    return {
      container: container || 'mp3',
      sampleRateHz: Number.isFinite(sampleRateHz) ? sampleRateHz : 44100,
      bitrateKbps: Number.isFinite(bitrateKbps) ? bitrateKbps : 128,
    };
  }

  _estimateDurationSecondsFromBytes(bytes, bitrateKbps) {
    const b = Number(bytes);
    const kbps = Number(bitrateKbps);
    if (!Number.isFinite(b) || b <= 0) return null;
    if (!Number.isFinite(kbps) || kbps <= 0) return null;
    const seconds = (b * 8) / (kbps * 1000);
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    return Math.round(seconds * 1000) / 1000;
  }

  async _probeDurationSeconds(filePath) {
    if (!filePath || typeof filePath !== 'string') return null;

    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
        { timeout: 2500, maxBuffer: 1024 * 1024 }
      );

      const parsed = JSON.parse(stdout || '{}');
      const durationFromFormat = Number(parsed?.format?.duration);
      if (Number.isFinite(durationFromFormat) && durationFromFormat > 0) {
        return Math.round(durationFromFormat * 1000) / 1000;
      }

      const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
      for (let i = 0; i < streams.length; i++) {
        const d = Number(streams[i]?.duration);
        if (Number.isFinite(d) && d > 0) return Math.round(d * 1000) / 1000;
      }

      return null;
    } catch (_) {
      return null;
    }
  }

  async _toBuffer(audio) {
    try {
      if (!audio) throw new Error('Empty audio payload');
      if (Buffer.isBuffer(audio)) return audio;
      if (audio?.buffer) return Buffer.from(audio.buffer);
      if (audio?.data && (Buffer.isBuffer(audio.data) || audio.data?.byteLength)) {
        return Buffer.isBuffer(audio.data) ? audio.data : Buffer.from(audio.data);
      }
      if (audio?.byteLength) return Buffer.from(audio);
      // Web ReadableStream
      if (typeof audio?.getReader === 'function') {
        const reader = audio.getReader();
        const chunks = [];
        // Read until done
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(Buffer.isBuffer(value) ? value : Buffer.from(value));
        }
        return Buffer.concat(chunks);
      }
      // Node Readable stream
      if (typeof audio?.on === 'function' && typeof audio?.pipe === 'function') {
        const chunks = [];
        await new Promise((resolve, reject) => {
          audio.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          audio.on('end', resolve);
          audio.on('error', reject);
        });
        return Buffer.concat(chunks);
      }
      throw new Error('Unsupported audio type');
    } catch (err) {
      console.error('❌ ElevenLabs audio toBuffer error', err);
      throw err;
    }
  }

  ensureClient() {
    if (!this.apiKey) throw new Error('ELEVENLABS_API_KEY is not configured');
    if (!this.client) {
      this.client = new ElevenLabsClient({ apiKey: this.apiKey });
      console.log('🔑 ElevenLabs client initialized');
    }
    return this.client;
  }

  async listVoices(query = {}, requestOptions = {}) {
    const client = this.ensureClient();
    const res = await client.voices.search(query, requestOptions);
    return res;
  }

  setDefaultVoice(voiceId) {
    if (typeof voiceId !== 'string' || voiceId.length === 0) throw new Error('Invalid voiceId');
    this.defaultVoiceId = voiceId;
  }

  setDefaultModel(modelId) {
    if (typeof modelId !== 'string' || modelId.length === 0) throw new Error('Invalid modelId');
    this.defaultModelId = modelId;
  }

  async textToSpeech(text, options = {}, requestOptions = {}) {
    const client = this.ensureClient();
    const voiceId = options.voiceId || this.defaultVoiceId || 'Xb7hH8MSUJpSbSDYk0k2';
    const modelId = options.modelId || this.defaultModelId;
    const outputFormat = options.outputFormat || 'mp3_44100_128';
    if (!text || typeof text !== 'string') throw new Error('Text is required');
    console.log(`🔊 ElevenLabs TTS convert start voiceId=${voiceId} modelId=${modelId} textLen=${text.length}`);
    const audio = await client.textToSpeech.convert(voiceId, { text, modelId, output_format: outputFormat }, requestOptions);
    console.log('🔊 ElevenLabs TTS convert type', {
      isBuffer: Buffer.isBuffer(audio),
      hasBufferProp: !!audio?.buffer,
      isReadableStream: typeof audio?.getReader === 'function' || (typeof audio?.on === 'function' && typeof audio?.pipe === 'function'),
    });
    const buf = await this._toBuffer(audio);
    console.log(`🔊 ElevenLabs TTS convert done bytes=${buf.length}`);
    return buf;
  }

  async textToSpeechStream(text, options = {}, requestOptions = {}) {
    const client = this.ensureClient();
    const voiceId = options.voiceId || this.defaultVoiceId || 'Xb7hH8MSUJpSbSDYk0k2';
    const modelId = options.modelId || this.defaultModelId;
    if (!text || typeof text !== 'string') throw new Error('Text is required');
    const stream = await client.textToSpeech.stream(voiceId, { text, modelId }, requestOptions);
    return stream;
  }

  ensureOutputDir() {
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  async textToSpeechToFile(text, options = {}, requestOptions = {}) {
    this.ensureOutputDir();
    const fileName = options.fileName || `tts_${Date.now()}.mp3`;
    const filePath = path.join(this.outputDir, fileName);

    const voiceId = options.voiceId || this.defaultVoiceId || 'Xb7hH8MSUJpSbSDYk0k2';
    const modelId = options.modelId || this.defaultModelId;
    const outputFormat = options.outputFormat || 'mp3_44100_128';
    const { container, sampleRateHz, bitrateKbps } = this._parseOutputFormat(outputFormat);

    const buf = await this.textToSpeech(text, { voiceId, modelId, outputFormat }, requestOptions);
    await fs.promises.writeFile(filePath, buf);
    const url = `/uploads/chat/voices/${fileName}`;
    console.log(`💾 ElevenLabs TTS file saved path=${filePath} bytes=${buf.length} url=${url}`);

    let durationSeconds = await this._probeDurationSeconds(filePath);
    let durationSource = durationSeconds ? 'ffprobe' : null;
    if (!durationSeconds) {
      durationSeconds = this._estimateDurationSecondsFromBytes(buf.length, bitrateKbps);
      durationSource = durationSeconds ? 'bitrate_estimate' : null;
    }

    return {
      filePath,
      url,
      bytes: buf.length,
      durationSeconds,
      durationSource,
      voiceId,
      modelId,
      outputFormat,
      container,
      sampleRateHz,
      bitrateKbps,
    };
  }

  async textToSpeechAndUpload(text, options = {}, requestOptions = {}) {
    const temp = await this.textToSpeechToFile(text, options, requestOptions);
    console.log('📁 ElevenLabs TTS saved locally', { path: temp.filePath, url: temp.url, bytes: temp.bytes });
    return {
      local: temp,
      tts: {
        provider: 'elevenlabs',
        voiceId: temp.voiceId,
        modelId: temp.modelId,
        outputFormat: temp.outputFormat,
        durationSeconds: temp.durationSeconds,
        durationSource: temp.durationSource,
        container: temp.container,
        sampleRateHz: temp.sampleRateHz,
        bitrateKbps: temp.bitrateKbps,
      },
    };
  }

  async textToSpeechForPrompt(promptOrId, textOverride = null, options = {}, requestOptions = {}) {
    let promptDoc = null;
    if (typeof promptOrId === 'string') {
      try { promptDoc = await Prompt.findById(promptOrId).lean(); } catch (_) { promptDoc = null; }
    } else if (promptOrId && typeof promptOrId === 'object') {
      promptDoc = promptOrId;
    }
    const text = textOverride || (promptDoc && promptDoc.text) || '';
    const voiceId = options.voiceId || (promptDoc && promptDoc.voiceId) || this.defaultVoiceId || 'Xb7hH8MSUJpSbSDYk0k2';
    const modelId = options.modelId || (promptDoc && promptDoc.voiceModelId) || this.defaultModelId;
    if (!text) throw new Error('Prompt text is empty');
    return this.textToSpeech(text, { voiceId, modelId }, requestOptions);
  }
}

module.exports = new ElevenLabsService();
