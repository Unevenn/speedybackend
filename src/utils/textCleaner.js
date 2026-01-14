/**
 * Text temizleme utility fonksiyonları
 */

/**
 * <think> etiketlerini ve içeriğini tamamen kaldırır
 * @param {string} text - Temizlenecek metin
 * @returns {string} Temizlenmiş metin
 */
function removeThinkTags(text) {
  if (!text || typeof text !== 'string') {
    return '';
  }

  // Split by </think> and take only the part after it
  const parts = text.split('</think>');
  
  // If there's no </think> tag, return the original text
  if (parts.length < 2) {
    return text.trim();
  }
  
  // Take the part after </think> and trim it
  let result = parts[1];
  if (result) {
    result = result.trim();
  } else {
    result = '';
  }

  return result;
}

/**
 * Mesaj içeriğini temizler
 * @param {string} content - Mesaj içeriği
 * @returns {string} Temizlenmiş içerik
 */
function cleanMessageContent(content) {


  if (!content) {

    return '';
  }

  // Think etiketlerini temizle
  let cleaned = removeThinkTags(content);

  // Başta ve sonda boşlukları temizle
  cleaned = cleaned.trim().replace(/"/g, '');

  // Satır sonlarını noktalama ile uygun şekilde birleştir
  cleaned = mergeLinesWithPunctuation(cleaned);

  return cleaned;
}

module.exports = {
  removeThinkTags,
  cleanMessageContent
};

/**
 * Satırları uygun noktalama ile birleştirir.
 * AI cevapları bazen satır satır bölünmüş olabiliyor; bu fonksiyon
 * satır sonlarını birleştirirken cümle sonu noktalaması eklemeye çalışır.
 *
 * Kurallar:
 * - Önce trim ve boş satırları at
 * - Önceki satır noktalama ile bitiyorsa direkt birleştir
 * - Önceki satır noktalama ile bitmiyorsa ve sonraki satır yeni cümle gibi başlıyorsa (. ) ekle
 * - Aksi halde sadece boşluk ile birleştir
 * - Liste satırları (-, *, •, 1., 1) korunur ve başına • eklenir
 * - Sonuçta birden fazla boşluk temizlenir ve sonda noktalama yoksa nokta eklenir
 */
function mergeLinesWithPunctuation(text) {
  if (!text || typeof text !== 'string') return '';

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length <= 1) return text.trim();

  const endsWithPunct = (s) => /[\.!?…:;\)\]\"\']$/.test(s);
  const startsWithBullet = (s) => /^[-*•]\s+/.test(s) || /^\d+[.)]\s+/.test(s);
  const startsLikeSentence = (s) => /^[A-ZÇĞİÖŞÜ0-9\"'\(]/.test(s);

  const merged = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0) {
      merged.push(line);
      continue;
    }

    const prev = merged[merged.length - 1];

    if (startsWithBullet(line)) {
      // Liste satırları: • ile işaretleyip boşlukla ekle
      const bullet = line.replace(/^[-*•]\s+/, '• ');
      merged.push(bullet);
    } else if (endsWithPunct(prev)) {
      merged.push(line);
    } else if (startsLikeSentence(line)) {
      merged[merged.length - 1] = prev + '. ' + line;
    } else {
      merged[merged.length - 1] = prev + ' ' + line;
    }
  }

  let result = merged.join(' ');
  result = result.replace(/\s{2,}/g, ' ').trim();

  if (!/[\.!?…]$/.test(result)) {
    result += '.';
  }

  return result;
}