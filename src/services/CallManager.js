const Message = require('../models/Message');
const { getSocketManager } = require('../models/Notification');

/**
 * CallManager - Arama durumlarını yönetir
 * - call_accepted, call_rejected, call_missed durumlarını otomatik olarak yönetir
 * - 30 saniye timeout ile call_missed oluşturur
 * - Aktif aramaları takip eder
 */
class CallManager {
  constructor() {
    // Aktif aramaları takip etmek için Map kullanıyoruz
    // Key: messageId, Value: { timeout, callData }
    this.activeCalls = new Map();
    this.CALL_TIMEOUT = 30000; // 30 saniye
  }

  /**
   * Yeni bir arama başlat ve timeout kur
   * @param {string} messageId - Orijinal arama mesajının ID'si
   * @param {Object} callData - Arama bilgileri
   */
  startCall(messageId, callData) {


    // Eğer bu arama zaten takip ediliyorsa, önceki timeout'u iptal et
    if (this.activeCalls.has(messageId)) {
      this.cancelCall(messageId);
    }

    // 30 saniye sonra call_missed oluşturacak timeout kur
    const timeout = setTimeout(async () => {
      await this.handleCallMissed(messageId, callData);
    }, this.CALL_TIMEOUT);

    // Aktif aramalar listesine ekle
    this.activeCalls.set(messageId, {
      timeout,
      callData,
      startTime: new Date()
    });


  }

  /**
   * Arama kabul edildiğinde çağrılır
   * @param {string} originalMessageId - Orijinal arama mesajının ID'si
   * @param {Object} acceptData - Kabul mesajı bilgileri
   */
  handleCallAccepted(originalMessageId, acceptData) {


    // Timeout'u iptal et ve aktif aramalar listesinden çıkar
    this.cancelCall(originalMessageId);

    // call_accepted mesajı zaten kullanıcı tarafından gönderildiği için
    // burada ek bir işlem yapmamıza gerek yok
  }

  /**
   * Arama reddedildiğinde çağrılır
   * @param {string} originalMessageId - Orijinal arama mesajının ID'si
   * @param {Object} rejectData - Red mesajı bilgileri
   */
  handleCallRejected(originalMessageId, rejectData) {


    // Timeout'u iptal et ve aktif aramalar listesinden çıkar
    this.cancelCall(originalMessageId);

    // call_rejected mesajı zaten kullanıcı tarafından gönderildiği için
    // burada ek bir işlem yapmamıza gerek yok
  }

  /**
   * Arama kaçırıldığında otomatik olarak çağrılır (timeout sonrası)
   * @param {string} messageId - Orijinal arama mesajının ID'si
   * @param {Object} callData - Arama bilgileri
   */
  async handleCallMissed(messageId, callData) {
    try {
      const existingFinal = await Message.exists({
        matchId: callData.matchId,
        'metadata.originalMessageId': messageId,
        messageType: { $in: ['call_rejected', 'call_accepted', 'call_unreachable',"call_no_answer","call_busy"] }
      });

      if (existingFinal) {
        this.activeCalls.delete(messageId);
        return;
      }

      // call_missed mesajı oluştur
      const missedMessage = new Message({
        senderId: callData.senderId,
        receiverId: callData.receiverId,
        matchId: callData.matchId,
        content: 'Arama cevapsız kaldı',
        messageType: 'call_missed',
        metadata: {
          originalMessageId: messageId,
          callType: callData.callType || 'voice_call',
          missedAt: new Date(),
          reason: 'timeout'
        }
      });

      await missedMessage.save();


      // Aktif aramalar listesinden çıkar
      this.activeCalls.delete(messageId);

      // Socket ile message_created emit et
      try {
        const socketManager = getSocketManager();
        if (socketManager) {
          // Populate message with sender info for socket
          await missedMessage.populate('senderId');

          // Hem gönderen hem de alıcıya bildirim gönder
          socketManager.sendToUser(callData.receiverId.toString(), 'message_created', missedMessage);
          socketManager.sendToUser(callData.senderId.toString(), 'message_created', missedMessage);


        }
      } catch (socketError) {
        console.error('❌ Error sending socket notification for call_missed:', socketError);
      }



    } catch (error) {
      console.error(`❌ Error creating call_missed message for ${messageId}:`, error);
      // Hata durumunda da aktif aramalar listesinden çıkar
      this.activeCalls.delete(messageId);
    }
  }

  /**
   * Aramayı iptal et (timeout'u durdur)
   * @param {string} messageId - Arama mesajının ID'si
   */
  cancelCall(messageId) {
    const callInfo = this.activeCalls.get(messageId);
    if (callInfo) {
      clearTimeout(callInfo.timeout);
      this.activeCalls.delete(messageId);

    }
  }

  /**
   * Belirli bir arama aktif mi kontrol et
   * @param {string} messageId - Arama mesajının ID'si
   * @returns {boolean}
   */
  isCallActive(messageId) {
    return this.activeCalls.has(messageId);
  }

  /**
   * Aktif aramaları listele (debug için)
   * @returns {Array}
   */
  getActiveCalls() {
    const calls = [];
    for (const [messageId, callInfo] of this.activeCalls) {
      calls.push({
        messageId,
        startTime: callInfo.startTime,
        callData: callInfo.callData
      });
    }
    return calls;
  }

  /**
   * Tüm aktif aramaları temizle (server restart durumunda)
   */
  clearAllCalls() {
    for (const [messageId, callInfo] of this.activeCalls) {
      clearTimeout(callInfo.timeout);
    }
    this.activeCalls.clear();

  }

  /**
   * Arama türünü belirle (voice_call_dialed, video_call_dialed vs.)
   * @param {string} messageType - Mesaj türü
   * @returns {string}
   */
  getCallType(messageType) {
    if (messageType.includes('video')) {
      return 'video_call';
    }
    return 'voice_call';
  }
}

// Singleton instance
const callManager = new CallManager();

module.exports = callManager;
