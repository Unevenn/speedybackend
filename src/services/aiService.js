const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const http = require('http');
const { cleanMessageContent } = require('../utils/textCleaner');
const { getLocalizedText } = require('../utils/localization');

class AIService {
  constructor() {
    // Lazy loading - değerler ilk kullanımda yüklenecek
    this._apiUrl = null;
    this._apiKey = null;
    this._model = null;
    this._provider = null;
    this._replicateClient = null;
    this._togetherClient = null;
  }

  get apiUrl() {
    if (this._apiUrl === null) {
      this._apiUrl = process.env.AI_API_URL || 'https://router.huggingface.co/v1/chat/completions';
    }
    return this._apiUrl;
  }

  get apiKey() {
    if (this._apiKey === null) {
      this._apiKey = process.env.HF_TOKEN;
    }
    return this._apiKey;
  }

  get model() {
    if (this._model === null) {
      this._model = process.env.AI_MODEL || 'openai/gpt-oss-120b:together';
    }
    return this._model;
  }

  // Aktif sağlayıcıyı belirle (Together varsayılan, env ile override edilebilir)
  get provider() {
    if (this._provider === null) {
      const envProvider = process.env.AI_PROVIDER; // optional override: 'replicate' | 'huggingface'
      if (envProvider) {
        this._provider = envProvider;
      } else {
        // Varsayılan sağlayıcıyı Together yap
        this._provider = 'together';
      }
    }
    return this._provider;
  }

  get replicateToken() {
    return process.env.REPLICATE_API_TOKEN;
  }

  async getReplicateClient() {
    if (!this.replicateToken) {
      throw new Error('REPLICATE_API_TOKEN is not configured');
    }
    if (!this._replicateClient) {
      let ReplicateCtor;
      try {
        // Prefer ESM dynamic import
        const mod = await import('replicate');
        ReplicateCtor = mod.default || mod;
      } catch (esmErr) {
        try {
          // Fallback to CommonJS require if available
          ReplicateCtor = require('replicate');
        } catch (cjsErr) {
          throw new Error('Replicate library is not installed. Please run: npm install replicate');
        }
      }
      this._replicateClient = new ReplicateCtor({ auth: this.replicateToken });
    }
    return this._replicateClient;
  }

  get togetherApiKey() {
    return process.env.TOGETHER_API_KEY;
  }

  async getTogetherClient() {
    if (!this.togetherApiKey) {
      throw new Error('TOGETHER_API_KEY is not configured');
    }
    if (!this._togetherClient) {
      let TogetherCtor;
      try {
        const mod = await import('together-ai');
        TogetherCtor = mod.default || mod;
      } catch (esmErr) {
        try {
          TogetherCtor = require('together-ai');
        } catch (cjsErr) {
          throw new Error('Together AI library is not installed. Please run: npm install together-ai');
        }
      }
      this._togetherClient = new TogetherCtor({ apiKey: this.togetherApiKey });
    }
    return this._togetherClient;
  }

  get togetherMaxResponseChars() {
    return 1000;
  }

  get togetherMaxTokens() {
    const v = process.env.TOGETHER_MAX_TOKENS;
    const n = v ? parseInt(v, 10) : 256;
    return Number.isFinite(n) && n > 1 ? n : 256;
  }

  get togetherMaxRetries() {
    const v = process.env.TOGETHER_MAX_RETRIES;
    const n = v ? parseInt(v, 10) : 3;
    return Number.isFinite(n) && n > 0 ? n : 3;
  }

  get togetherRetryDelayMs() {
    const v = process.env.TOGETHER_RETRY_DELAY_MS;
    const n = v ? parseInt(v, 10) : 1500;
    return Number.isFinite(n) && n >= 0 ? n : 1500;
  }

  get togetherFallbackModels() {
    const raw = process.env.TOGETHER_FALLBACK_MODELS || '';
    return raw
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  }

  getSegmentsJsonSchema(includeBlockFlag = false, includeVoiceFlag = false) {
    const base = {
      type: 'object',
      additionalProperties: false,
      properties: {
        segments: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              type: { type: 'string', enum: includeVoiceFlag ? ['text', 'voice'] : ['text'] },
              content: { type: 'string', minLength: 1 },
              delay_ms: { type: 'number', minimum: 150, maximum: 15000 }
            },
            required: ['type', 'content', 'delay_ms']
          }
        }
      },
      required: ['segments']
    };
    if (includeBlockFlag) {
      base.properties.block_user = { type: 'boolean' };
      base.required = ['segments', 'block_user'];
    }
    return base;
  }

  truncateString(value, maxLen = 800) {
    if (value === null || typeof value === 'undefined') return '';
    const s = typeof value === 'string' ? value : JSON.stringify(value);
    if (!s) return '';
    if (s.length <= maxLen) return s;
    return `${s.slice(0, maxLen)}…`;
  }

  extractSafeErrorDetails(err, extra = {}) {
    const status = err?.response?.status;
    const code = err?.code;
    const type = err?.error?.type || err?.response?.data?.error?.type || err?.type;
    const message = err?.error?.message || err?.response?.data?.error?.message || err?.message;
    const requestId =
      err?.response?.headers?.['x-request-id'] ||
      err?.response?.headers?.['x-together-request-id'] ||
      err?.response?.headers?.['cf-ray'] ||
      err?.response?.headers?.['x-amzn-requestid'];

    let responseDataPreview = '';
    try {
      const data = err?.response?.data;
      if (data) responseDataPreview = this.truncateString(data, 900);
    } catch (_) { }

    return {
      status: typeof status === 'number' ? status : undefined,
      code: code ? String(code) : undefined,
      type: type ? String(type) : undefined,
      message: message ? this.truncateString(String(message), 900) : undefined,
      requestId: requestId ? String(requestId) : undefined,
      responseDataPreview: responseDataPreview || undefined,
      ...extra,
    };
  }

  // Replicate için prompt oluşturma (system prompt + son 10 mesaj)
  buildReplicatePrompt(systemPrompt, messageHistory = []) {
    const parts = [];
    if (systemPrompt) {
      parts.push(`System: ${systemPrompt}`);
    }
    const recent = (messageHistory || []).slice(-10);
    for (const msg of recent) {
      const role = msg.senderId === 'ai' ? 'Assistant' : 'User';
      const content = (msg && msg.content) ? String(msg.content) : '';
      if (content) {
        parts.push(`${role}: ${content}`);
      }
    }
    // Assistant cevabı bekleniyor
    parts.push('Assistant:');
    return parts.join('\n');
  }

  async sendMessageViaReplicate(prompt, messageHistory = [], language = 'en') {
    const replicate = await this.getReplicateClient();

    // Replicate model ve input
    const replicateModel = process.env.REPLICATE_MODEL || 'qwen/qwen3-235b-a22b-instruct-2507';
    const combinedPrompt = this.buildReplicatePrompt(prompt, messageHistory);



    let outputText = '';
    try {
      for await (const event of replicate.stream(replicateModel, { input: { prompt: combinedPrompt } })) {
        if (typeof event === 'string') {
          outputText += event;
        } else if (event && typeof event === 'object') {
          // Bazı modeller event.delta veya event.output_text döndürebilir
          if (event.delta && typeof event.delta === 'string') {
            outputText += event.delta;
          } else if (event.output_text && typeof event.output_text === 'string') {
            outputText += event.output_text;
          } else if (event.data && typeof event.data === 'string') {
            outputText += event.data;
          } else if (event.toString) {
            outputText += String(event);
          }
        }
      }
    } catch (streamErr) {
      console.error('❌ Replicate stream error:', streamErr);
      throw streamErr;
    }

    const cleanedResponse = cleanMessageContent(outputText);
    return cleanedResponse || '';
  }

  async sendMessageViaTogether(prompt, messageHistory = [], language = 'en') {
    const client = await this.getTogetherClient();

    // Mesaj geçmişini Together için uygun formata çevir (OpenAI formatı ile uyumlu)
    const messages = [
      { role: 'system', content: prompt },
      ...messageHistory.map(msg => ({
        role: msg.senderId === 'ai' ? 'assistant' : 'user',
        content: msg.content
      }))
    ];

    const primaryModel = process.env.TOGETHER_MODEL || 'openai/gpt-oss-20b';
    const models = [primaryModel, ...this.togetherFallbackModels];

    const parseRetryAfterMs = (err) => {
      try {
        const h = err?.response?.headers || err?.headers;
        const val = h?.['retry-after'] || h?.get?.('retry-after');
        const s = val ? parseFloat(val) : NaN;
        if (Number.isFinite(s) && s > 0) return Math.round(s * 1000);
      } catch (_) { }
      return null;
    };

    for (const model of models) {
      for (let attempt = 0; attempt < this.togetherMaxRetries; attempt++) {
        const tryLabel = `model=${model} attempt=${attempt + 1}/${this.togetherMaxRetries}`;
        try {

          const chatCompletion = await client.chat.completions.create({
            messages,
            model,
            stream: false,
            max_tokens: this.togetherMaxTokens,
          });

          const aiResponse = chatCompletion?.choices?.[0]?.message?.content || '';
          console.log(aiResponse);
          const cleanedResponse = cleanMessageContent(aiResponse);
          if (cleanedResponse && cleanedResponse.length > 0) {
            if (cleanedResponse.length > this.togetherMaxResponseChars) {
              console.warn(`⚠️ Together AI response too long (${cleanedResponse.length} > ${this.togetherMaxResponseChars}), returning empty`);
              return '';
            }
            console.log(`✅ TogetherAI response (text): ${tryLabel}, chars=${cleanedResponse.length}, preview="${cleanedResponse.slice(0, 150)}"`);
            return cleanedResponse;
          }
        } catch (error) {
          const type = error?.error?.type || error?.response?.data?.error?.type || error?.type;
          const msg = (error?.error?.message || error?.message || '').toLowerCase();
          const isUnavailable = type === 'service_unavailable_error' || msg.includes('service unavailable');
          const headerDelayMs = parseRetryAfterMs(error);
          const baseDelay = headerDelayMs ?? this.togetherRetryDelayMs;
          const expDelay = Math.min(baseDelay * Math.max(1, 2 ** attempt), 10000);
          if (isUnavailable && attempt < this.togetherMaxRetries - 1) {
            console.warn(`⏳ Together AI unavailable (${tryLabel}), retry in ${expDelay}ms`);
            await new Promise(r => setTimeout(r, expDelay));
            continue;
          }
          console.error(`❌ Together AI error (${tryLabel}):`, error);
          break;
        }
      }
      console.warn(`↩️ Switching to next Together model after retries: ${model}`);
    }

    // Provider fallback: try Replicate before returning empty
    try {
      console.warn('🔁 Trying Replicate as fallback provider');
      const replicateResp = await this.sendMessageViaReplicate(prompt, messageHistory, language);
      if (replicateResp && replicateResp.trim().length > 0) {
        return replicateResp;
      }
    } catch (replicateErr) {
      console.error('❌ Replicate fallback error:', replicateErr);
    }

    // Final fallback: return empty so caller can handle gracefully (no random text)
    console.warn('⚠️ No AI response after retries and fallback provider');
    return '';
  }

  async sendStructuredMessageViaTogether(prompt, messageHistory = [], language = 'en', options = {}) {
    const client = await this.getTogetherClient();

    const messages = [
      { role: 'system', content: prompt },
      ...messageHistory.map(msg => ({
        role: msg.senderId === 'ai' ? 'assistant' : 'user',
        content: msg.content
      }))
    ];

    const primaryModel = process.env.TOGETHER_MODEL || 'openai/gpt-oss-20b';
    const models = [primaryModel, ...this.togetherFallbackModels];

    const parseRetryAfterMs = (err) => {
      try {
        const h = err?.response?.headers || err?.headers;
        const val = h?.['retry-after'] || h?.get?.('retry-after');
        const s = val ? parseFloat(val) : NaN;
        if (Number.isFinite(s) && s > 0) return Math.round(s * 1000);
      } catch (_) { }
      return null;
    };

    let lastError = null;

    for (const model of models) {
      for (let attempt = 0; attempt < this.togetherMaxRetries; attempt++) {
        try {

          const chatCompletion = await client.chat.completions.create({
            messages,
            model,
            stream: false,
            max_tokens: this.togetherMaxTokens,
            response_format: { type: 'json_object', schema: this.getSegmentsJsonSchema(!!options.includeBlockFlag, !!options.includeVoiceFlag) }
          });


          console.log(chatCompletion?.choices?.[0]);



          const content = chatCompletion?.choices?.[0]?.message?.content || '';
          if (typeof content === 'string' && content.trim() === '{}') {
            console.warn('⚠️ TogetherAI returned empty structured object');
            return {
              segments: [],
              typing: {},
              shouldBlock: false,
              _error: {
                type: 'empty_structured_object',
                provider: 'together',
                model,
              },
            };
          }
          let parsed;
          try {
            parsed = JSON.parse(content);
          } catch (_) {
            parsed = null;
          }
          if (parsed && typeof parsed === 'object') {
            const norm = this.normalizeStructuredResponse(parsed);
            console.log(`✅ TogetherAI parsed segments=${norm.segments.length}`)
            if (norm.segments.length > 0) return norm;
            console.warn('⚠️ TogetherAI parsed structured response but segments empty');
            return {
              segments: [],
              typing: norm.typing || {},
              shouldBlock: !!norm.shouldBlock,
              _error: {
                type: 'segments_empty',
                provider: 'together',
                model,
                parsedKeys: Object.keys(parsed || {}),
                contentPreview: this.truncateString(content, 900),
              },
            };
          }
        } catch (error) {
          const type = error?.error?.type || error?.response?.data?.error?.type || error?.type;
          const msg = (error?.error?.message || error?.message || '').toLowerCase();
          const isUnavailable = type === 'service_unavailable_error' || msg.includes('service unavailable');
          const headerDelayMs = parseRetryAfterMs(error);
          const baseDelay = headerDelayMs ?? this.togetherRetryDelayMs;
          const expDelay = Math.min(baseDelay * Math.max(1, 2 ** attempt), 10000);
          if (isUnavailable && attempt < this.togetherMaxRetries - 1) {
            lastError = this.extractSafeErrorDetails(error, { provider: 'together', model, attempt: attempt + 1, retrying: true });
            await new Promise(r => setTimeout(r, expDelay));
            continue;
          }
          lastError = this.extractSafeErrorDetails(error, { provider: 'together', model, attempt: attempt + 1, retrying: false });
          break;
        }
      }
    }

    console.warn('⚠️ TogetherAI structured response unavailable after retries');
    return {
      segments: [],
      typing: {},
      shouldBlock: false,
      _error: lastError || { type: 'unknown', provider: 'together' },
    };
  }

  normalizeStructuredResponse(obj) {
    const rawSegments = obj.segments || obj.messages || obj.chunks || [];
    const segments = Array.isArray(rawSegments) ? rawSegments : [];
    const normalized = segments.map(s => ({
      content: s.content || s.text || '',
      type: s.type || 'text',
      delayMs: Number(s.delay_ms ?? s.delayMs ?? s.delay ?? 0) || 0
    })).filter(s => s.content && typeof s.content === 'string');
    const typing = obj.typing || {};
    const shouldBlock = !!(obj.block_user ?? obj.should_block ?? obj.shouldBlock);
    console.log(`🔎 normalizeStructuredResponse: inputSegments=${segments.length}, normalized=${normalized.length}`)
    return { segments: normalized, typing, shouldBlock };
  }

  fallbackSegmentsFromText(text) {
    const cleaned = cleanMessageContent(text || '');
    if (!cleaned) return { segments: [] };
    const parts = cleaned
      .split(/([.!?])\s+/)
      .reduce((acc, cur, idx, arr) => {
        if (idx % 2 === 0) {
          const sentence = cur + (arr[idx + 1] || '');
          if (sentence.trim()) acc.push(sentence.trim());
        }
        return acc;
      }, []);
    const segments = (parts.length ? parts : [cleaned]).map((p, i) => ({
      content: p,
      type: 'text',
      delayMs: Math.min((i === 0 ? 400 : 2500) + p.length * 60, 9000)
    }));
    console.log(`🔁 fallbackSegmentsFromText: parts=${parts.length}, segments=${segments.length}`)
    return { segments };
  }

  async sendMessageStructured(prompt, messageHistory = [], language = 'en', options = {}) {
    if (this.provider === 'together') {
      const res = await this.sendStructuredMessageViaTogether(prompt, messageHistory, language, options);

      return res;
    }
    const text = await this.sendMessage(prompt, messageHistory, language);
    return this.fallbackSegmentsFromText(text);
  }

  /**
   * AI'ya mesaj gönderir ve yanıt alır
   * @param {string} prompt - AI'ya gönderilecek prompt
   * @param {Array} messageHistory - Mesaj geçmişi
   * @returns {Promise<string>} AI'dan gelen yanıt
   */
  async sendMessage(prompt, messageHistory = [], language = 'en') {
    try {
      // Sağlayıcıya göre yönlendir
      if (this.provider === 'together') {
        return await this.sendMessageViaTogether(prompt, messageHistory, language);
      } else if (this.provider === 'replicate') {
        return await this.sendMessageViaReplicate(prompt, messageHistory, language);
      }

      // Hugging Face (router) yolunu kullan
      if (!this.apiKey) {
        throw new Error('AI API key is not configured');
      }

      // Mesaj geçmişini OpenAI formatına çevir
      const messages = [
        {
          role: 'system',
          content: prompt
        },
        ...messageHistory.map(msg => ({
          role: msg.senderId === 'ai' ? 'assistant' : 'user',
          content: msg.content
        }))
      ];

      // Debug: Gönderilen data
      const requestData = {
        model: this.model,
        messages: messages,
        stream: false
      };

      const response = await axios.post(
        this.apiUrl,
        requestData,
        {
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 90000 // 30 saniye timeout
        }
      );

      if (response.data && response.data.choices && response.data.choices[0]) {
        const aiResponse = response.data.choices[0].message.content;


        const cleanedResponse = cleanMessageContent(aiResponse);


        return cleanedResponse;
      } else {
        console.error('❌ Invalid AI API response structure:', response.data);
        throw new Error('Invalid response from AI API');
      }
    } catch (error) {
      console.error('AI Service Error:', error);

      // Get localized fallback responses
      const fallbackResponses = getLocalizedText('ai_fallback_responses', language);

      // Select a random fallback response
      const randomIndex = Math.floor(Math.random() * fallbackResponses.length);
      const randomFallback = fallbackResponses[randomIndex];

      return randomFallback;
    }
  }

  /**
   * URL'den ses dosyasını indirir
   * @param {string} audioUrl - Ses dosyası URL'si
   * @returns {Promise<string>} İndirilen dosyanın geçici yolu
   */
  async downloadAudioFile(audioUrl) {
    return new Promise((resolve, reject) => {
      const tempDir = os.tmpdir();
      const tempFileName = `audio_${Date.now()}_${Math.random().toString(36).substring(7)}.mp3`;
      const tempFilePath = path.join(tempDir, tempFileName);
      const file = fs.createWriteStream(tempFilePath);

      const protocol = audioUrl.startsWith('https') ? https : http;

      protocol.get(audioUrl, (response) => {
        // Handle redirects
        if (response.statusCode === 301 || response.statusCode === 302) {
          const redirectUrl = response.headers.location;
          file.close();
          fs.unlinkSync(tempFilePath);
          return this.downloadAudioFile(redirectUrl).then(resolve).catch(reject);
        }

        if (response.statusCode !== 200) {
          file.close();
          fs.unlinkSync(tempFilePath);
          return reject(new Error(`Failed to download audio: HTTP ${response.statusCode}`));
        }

        response.pipe(file);

        file.on('finish', () => {
          file.close();
          resolve(tempFilePath);
        });
      }).on('error', (err) => {
        file.close();
        if (fs.existsSync(tempFilePath)) {
          fs.unlinkSync(tempFilePath);
        }
        reject(err);
      });
    });
  }

  /**
   * Ses dosyasını metne çevirir (Speech-to-Text) - Together AI Whisper API
   * @param {string} audioUrl - Ses dosyası URL'si
   * @param {string} language - Ses dilini belirtir (varsayılan: 'tr')
   * @returns {Promise<string|null>} Transkribe edilmiş metin veya null
   */
  async speechToText(audioUrl, language = 'tr') {
    if (!this.togetherApiKey) {
      console.error('❌ TOGETHER_API_KEY is not configured for speech-to-text');
      return null;
    }

    let tempFilePath = null;

    try {
      console.log(`🎤 Starting speech-to-text for: ${audioUrl.substring(0, 50)}...`);

      // Ses dosyasını indir
      tempFilePath = await this.downloadAudioFile(audioUrl);
      console.log(`📥 Audio downloaded to: ${tempFilePath}`);

      // FormData oluştur
      const formData = new FormData();
      formData.append('file', fs.createReadStream(tempFilePath));
      formData.append('model', 'openai/whisper-large-v3');
      formData.append('language', language);

      // Together AI Whisper API'ye istek gönder
      const response = await axios.post(
        'https://api.together.xyz/v1/audio/transcriptions',
        formData,
        {
          headers: {
            'Authorization': `Bearer ${this.togetherApiKey}`,
            ...formData.getHeaders()
          },
          timeout: 60000 // 60 saniye timeout
        }
      );

      // Geçici dosyayı temizle
      if (tempFilePath && fs.existsSync(tempFilePath)) {
        fs.unlinkSync(tempFilePath);
      }

      if (response.data && response.data.text) {
        const transcribedText = response.data.text.trim();
        console.log(`✅ Speech-to-text successful: "${transcribedText.substring(0, 50)}..."`);
        return transcribedText;
      }

      console.warn('⚠️ Speech-to-text returned no text');
      return null;
    } catch (error) {
      console.error('❌ Speech-to-text error:', error.message);

      // Geçici dosyayı temizle
      if (tempFilePath && fs.existsSync(tempFilePath)) {
        try {
          fs.unlinkSync(tempFilePath);
        } catch (cleanupError) {
          console.error('Error cleaning up temp file:', cleanupError);
        }
      }

      return null;
    }
  }

  /**
   * AI botunun aktif olup olmadığını kontrol eder
   * @returns {boolean}
   */
  isEnabled() {
    // Sağlayıcıya göre enable kontrolü
    if (this.provider === 'together') {
      return !!this.togetherApiKey;
    } else if (this.provider === 'replicate') {
      return !!this.replicateToken;
    }
    return !!(this.apiKey && this.apiUrl);
  }

  /**
   * Mesaj geçmişini AI için uygun formata çevirir
   * @param {Array} messages - Mesaj listesi
   * @returns {Array} Formatlanmış mesaj listesi
   */
  formatMessageHistory(botId, messages, locale = 'en') {
    const describe = (msg) => {
      const type = String(msg.messageType || '').toLowerCase();
      const md = msg.metadata || {};
      if (type === 'text') {
        return String(msg.content || '');
      }
      if (type === 'image') {
        // const key = md.viewOnce === true ? 'ai_context_image_sent_view_once' : 'ai_context_image_sent';
        // const label = getLocalizedText(key, locale);
        const label = "";
        const extra = String(md.text ?? md.caption ?? msg.content ?? '').trim();
        return extra ? `${label} - ${extra}` : label;
      }
      if (type === 'video') {
        // const key = md.viewOnce === true ? 'ai_context_video_sent_view_once' : 'ai_context_video_sent';
        // const label = getLocalizedText(key, locale);
        const label = "";
        const extra = String(md.text ?? md.caption ?? msg.content ?? '').trim();
        return extra ? `${label} - ${extra}` : label;
      }
      if (type === 'voice') {
        // const key = md.viewOnce === true ? 'ai_context_voice_sent_view_once' : 'ai_context_voice_sent';
        // const label = getLocalizedText(key, locale);

        const label = "";
        const extra = String(md.text ?? md.transcript ?? msg.content ?? '').trim();
        return extra ? `${label} - ${extra}` : label;
      }
      if (type.startsWith('call_') || type === 'calling') {
        const isVideo = String(md.callType || '').toLowerCase().includes('video');
        const suffix = isVideo ? 'video' : 'voice';
        if (type === 'call_dialed') return getLocalizedText(`ai_context_call_dialed_${suffix}`, locale);
        if (type === 'call_accepted') return getLocalizedText(`ai_context_call_accepted_${suffix}`, locale);
        if (type === 'call_rejected') return getLocalizedText(`ai_context_call_rejected_${suffix}`, locale);
        if (type === 'call_missed') return getLocalizedText(`ai_context_call_missed_${suffix}`, locale);
        if (type === 'call_no_answer') return getLocalizedText(`ai_context_call_no_answer_${suffix}`, locale);
        if (type === 'call_busy') return getLocalizedText(`ai_context_call_busy_${suffix}`, locale);
        if (type === 'call_unreachable') return getLocalizedText(`ai_context_call_unreachable_${suffix}`, locale);
        if (type === 'call_talked') return getLocalizedText(`ai_context_call_talked_${suffix}`, locale);
        if (type === 'calling') return getLocalizedText(`ai_context_calling_${suffix}`, locale);
        return getLocalizedText(`ai_context_calling_${suffix}`, locale);
      }
      return String(msg.content || '');
    };

    return (messages || [])

      .map(msg => ({
        senderId: msg.senderId == botId ? 'ai' : msg.senderId,
        content: cleanMessageContent(describe(msg)),
        createdAt: msg.createdAt
      }));
  }
}

module.exports = new AIService();
