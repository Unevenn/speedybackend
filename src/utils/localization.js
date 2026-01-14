const translations = {
  en: {
    // Match notifications
    new_match_title: 'New Match! 💖',
    new_match_message: 'You matched with {name}! Start chatting now.',

    // Like notifications
    new_like_title: 'New Like! 💖',
    new_like_message: '{name} liked you!',

    // Message notifications
    new_message_title: 'New message from {name}',
    new_message_body: 'You have a new message',
    new_image_message_body: 'Sent you a photo',
    new_video_message_body: 'Sent you a video',
    new_voice_message_body: 'Sent you a voice message',
    // AI context (simplified)
    ai_context_image_message: 'Photo',
    ai_context_video_message: 'Video',
    ai_context_voice_message: 'Voice message',
    ai_context_call_dialed_video: 'Video call dialed',
    ai_context_call_dialed_voice: 'Voice call dialed',
    ai_context_call_accepted_video: 'Video call accepted',
    ai_context_call_accepted_voice: 'Voice call accepted',
    ai_context_call_rejected_video: 'Video call rejected',
    ai_context_call_rejected_voice: 'Voice call rejected',
    ai_context_call_missed_video: 'Missed video call',
    ai_context_call_missed_voice: 'Missed voice call',
    ai_context_call_no_answer_video: 'Video call no answer',
    ai_context_call_no_answer_voice: 'Voice call no answer',
    ai_context_call_busy_video: 'Video call busy',
    ai_context_call_busy_voice: 'Voice call busy',
    ai_context_call_unreachable_video: 'Video call unreachable',
    ai_context_call_unreachable_voice: 'Voice call unreachable',
    ai_context_call_talked_video: 'Video call talked',
    ai_context_call_talked_voice: 'Voice call talked',
    ai_context_calling_video: 'Video calling',
    ai_context_calling_voice: 'Voice calling',
    ai_context_image_sent: 'Photo sent',
    ai_context_video_sent: 'Video sent',
    ai_context_voice_sent: 'Voice message sent',
    ai_context_image_sent_view_once: 'View-once photo sent',
    ai_context_video_sent_view_once: 'View-once video sent',
    ai_context_voice_sent_view_once: 'View-once voice message sent',

    ai_credit_depleted_nudge_context: 'CONTEXT: The user has run out of credits and has not replied for a while. Your goal is to send a short, warm nudge that re-engages them in the conversation, without explicitly mentioning credits or payments.',
    ai_credit_depleted_nudge_system_instruction: `SYSTEM INSTRUCTION (URGENT):
The user stopped replying. You must send a casual "nudge" to re-engage them.
RULES:
1. DO NOT repeat your last message.
2. DO NOT just say "Hello" or "Hi".
3. Be natural, like a WhatsApp text. Short and sweet.
4. Examples of the vibe: "Where did you go? 👀", "Did I scare you off? 😅", "Still there?", "You went quiet!"`,

    // Call notifications
    new_video_call_title: 'Incoming video call from {name}',
    new_video_call_body: 'Incoming video call',
    new_voice_call_title: 'Incoming voice call from {name}',
    new_voice_call_body: 'Incoming voice call',

    // Socket messages
    match_listening_started: 'Match listening started',
    user_blocked_message: 'This user has blocked you',
    user_blocked_title: 'Blocked!',
    user_blocked_body_named: '{name} has blocked you',
    user_unblocked_title: 'Unblocked!',
    user_unblocked_body_named: '{name} has removed the block',

    // Common
    user_placeholder: 'Someone',
    privacy_redacted: 'REDACTED',

    // Welcome notification
    welcome_title: 'Welcome to Speedy! 🎉',
    welcome_message: 'Welcome to Speedy! Find your perfect match and start meaningful conversations.',

    // Low credit notification
    low_credit_title: 'Low Credit',
    low_credit_body: 'Your credit is low: {credit}. Please recharge.',
    match_removed_title: 'Match removed',
    match_removed_message: '{name} removed the match.',
    profile_photo_reminder_title: 'Add a Profile Photo',
    profile_photo_reminder_body: 'Add a profile photo to increase your match chance.',

    purchase_subscription_title: 'Premium Subscription',
    purchase_subscription_body: 'Thanks for purchasing premium. {credits} credits have been added.',
    purchase_onetime_title: 'Credits Added',
    purchase_onetime_body: '{credits} credits have been added to your account.',
    credit_depleted_push1_title: 'Missed a chat? Add a few credits',
    credit_depleted_push1_body: 'Someone reached out but you couldn’t reply. Want me to add credits?',
    credit_depleted_offer_title: 'Special offer opened just for you',
    credit_depleted_offer_body: 'Come back today with a small discount — limited time.',
    credit_depleted_fomo_title: 'Offer closes in 10 minutes',
    credit_depleted_fomo_body: 'Want me to open it now? Don’t miss out.',
    credit_depleted_bonus_title: 'I left {amount} free credits for you',
    credit_depleted_bonus_body: 'You missed one earlier — try them now.',
    segment_inactive_nearby_new_women_title: '3 new women joined near you',
    segment_inactive_nearby_new_women_body: 'Open the app and discover new members.',
    segment_inactive_today_active_women_title: 'Active women today may like you',
    segment_inactive_today_active_women_body: 'Check your profile and start a chat to boost your chances.',
    segment_inactive_premium_try_title: 'Premium users get 5× more matches — Try Premium',
    segment_inactive_premium_try_body: 'Get more visibility and more matches with Premium.',
    segment_inactive_activity_spike_title: 'Activity spiked — time to catch matches!',
    segment_inactive_activity_spike_body: 'Be active now and catch nearby matches.',
    segment_premium_upsell_5x_title: 'Premium users get 5× more matches — Try Premium',
    segment_premium_upsell_5x_body: 'Stand out and get more matches with Premium.',
    segment_premium_upsell_benefits_title: 'Enjoy Premium benefits',
    segment_premium_upsell_benefits_body: 'Try Premium today — unlock exclusive advantages.',
    segment_premium_upsell_verify_title: 'Verify your profile for more matches',
    segment_premium_upsell_verify_body: 'Verified profiles get more visibility. Boost with Premium.',
    segment_premium_upsell_activity40_title: 'Match activity is up 40% — be seen with Premium',
    segment_premium_upsell_activity40_body: 'Now is the time — stand out and catch more matches.',
    segment_premium_upsell_8women_title: '8 women are active now — Premium users stand out',
    segment_premium_upsell_8women_body: 'Try Premium and get prioritized in the feed.',
    segment_premium_upsell_boost_title: 'Boost your visibility 5× — Try Premium',
    segment_premium_upsell_boost_body: 'More impressions, more matches.',
    segment_premium_upsell_priority_title: 'Priority placement — start ahead in matching',
    segment_premium_upsell_priority_body: 'Appear higher in the feed with Premium.',

    // Super like notification
    super_like_title: 'Super Like! ⭐',
    super_like_message: '{name} super liked you! They really want to connect.',
    
    // Profile Image Moderation
    profile_image_rejected_title: 'Profile Photo Rejected',
    profile_image_rejected_body: 'Your photo was rejected: {reason}',
    // Face Verification Moderation
    face_verification_rejected_title: 'Face Verification Rejected',
    face_verification_rejected_body: 'Your face verification was rejected: {reason}',
    face_verification_approved_title: 'Face Verification Approved',
    face_verification_approved_body: 'Your profile has been verified successfully.',

    // Rosette Level Up
    rosette_level_up_title: 'Congrats! You Earned a New Rosette 🏆',
    rosette_level_up_message: 'Awesome! You reached the "{levelName}" rosette. Check it out on your profile.',

    // Rosette Names
    rosette_level_1: 'Beginner',
    rosette_level_2: 'Curious',
    rosette_level_3: 'Chat Master',
    rosette_level_4: 'Popular',
    rosette_level_5: 'Flirty',
    rosette_level_6: 'Favorite',
    rosette_level_7: 'Heart Thief',
    rosette_level_8: 'Love Guru',
    rosette_level_9: 'Speedy Star',

    // AI fallback responses
    ai_fallback_responses: [
      'I\'m having a moment here... give me a second to gather my thoughts! 😅',
      'Oops, my brain just went on a coffee break! Let\'s try that again in a bit ☕',
      'I\'m feeling a bit shy right now... maybe we can chat again soon? 🙈',
      'My circuits are doing a little dance! Can we reconnect in a moment? 💃',
      'I\'m taking a quick breather... but I\'ll be right back with you! 😊',
      'Hmm, let me see... I\'m confused 😅',
      'Oh, sorry, I didn\'t understand that a bit',
      'Hold on, let me get my shit together, I\'ll be right back',
      'Anyway, wait a second, I\'m a bit confused',
      'Wow, I think I missed that 😅',
      'Ah, can you ask me again?',
      'I\'m a little preoccupied, wait a minute',
      'Oh, sorry, I\'m a bit confused 😅',
      'Heh, I guess I didn\'t understand that',
      'I was off for a second, shall we say that again?'
    ]
  },

  tr: {
    // Match notifications
    new_match_title: 'Yeni Eşleşme! 💖',
    new_match_message: '{name} ile eşleştiniz! Hemen sohbete başlayın.',

    // Like notifications
    new_like_title: 'Yeni Beğeni! 💖',
    new_like_message: '{name} sizi beğendi!',

    // Message notifications
    new_message_title: '{name} adlı kişiden yeni mesaj',
    new_message_body: 'Yeni bir mesajınız var',
    new_image_message_body: 'Size bir fotoğraf gönderdi',
    new_video_message_body: 'Size bir video gönderdi',
    new_voice_message_body: 'Size bir sesli mesaj gönderdi',
    // AI context (simplified)
    ai_context_image_message: 'Fotoğraf',
    ai_context_video_message: 'Video',
    ai_context_voice_message: 'Sesli mesaj',
    ai_context_call_dialed_video: 'Görüntülü arama başlatıldı',
    ai_context_call_dialed_voice: 'Sesli arama başlatıldı',
    ai_context_call_accepted_video: 'Görüntülü arama kabul edildi',
    ai_context_call_accepted_voice: 'Sesli arama kabul edildi',
    ai_context_call_rejected_video: 'Görüntülü arama reddedildi',
    ai_context_call_rejected_voice: 'Sesli arama reddedildi',
    ai_context_call_missed_video: 'Cevapsız görüntülü arama',
    ai_context_call_missed_voice: 'Cevapsız sesli arama',
    ai_context_call_no_answer_video: 'Görüntülü arama yanıtsız',
    ai_context_call_no_answer_voice: 'Sesli arama yanıtsız',
    ai_context_call_busy_video: 'Görüntülü arama meşgul',
    ai_context_call_busy_voice: 'Sesli arama meşgul',
    ai_context_call_unreachable_video: 'Görüntülü arama ulaşılamıyor',
    ai_context_call_unreachable_voice: 'Sesli arama ulaşılamıyor',
    ai_context_call_talked_video: 'Görüntülü arama görüşmesi',
    ai_context_call_talked_voice: 'Sesli arama görüşmesi',
    ai_context_calling_video: 'Görüntülü arama',
    ai_context_calling_voice: 'Sesli arama',
    ai_context_image_sent: 'Fotoğraf gönderildi',
    ai_context_video_sent: 'Video gönderildi',
    ai_context_voice_sent: 'Sesli mesaj gönderildi',
    ai_context_image_sent_view_once: 'Tek gönderimlik fotoğraf gönderildi',
    ai_context_video_sent_view_once: 'Tek gönderimlik video gönderildi',
    ai_context_voice_sent_view_once: 'Tek gönderimlik sesli mesaj gönderildi',

    ai_credit_depleted_nudge_context: 'KONTEXT: Kullanıcının kredileri bittiği için bir süredir cevap yazmıyor. Amaç, kullanıcıyı sohbeti sürdürmeye motive eden, sıcak ve kısa bir mesaj yazmak. Mesaj, yeni bir soru veya davet içersin ve asla kredi ya da ödeme kelimelerini kullanmasın.',
    ai_credit_depleted_nudge_system_instruction: `SİSTEM TALİMATI (ACİL):
Kullanıcı cevap vermeyi kesti. Onu tekrar sohbete döndürmek için samimi bir "dürtme" mesajı at.
KURALLAR:
1. Asla son mesajını tekrar etme.
2. Sadece "Selam" veya "Merhaba" deme.
3. WhatsApp'tan yazıyor gibi doğal ve kısa ol.
4. Şunlar gibi şeyler yaz: "Nerelerdesin? 👀", "Küstük mü? 😅", "Nereye kayboldun?", "Sesin çıkmıyor?", "Orda mısın?"`,

    // Call notifications
    new_video_call_title: '{name} adlı kişiden görüntülü arama',
    new_video_call_body: 'Gelen görüntülü arama',
    new_voice_call_title: '{name} adlı kişiden sesli arama',
    new_voice_call_body: 'Gelen sesli arama',

    // Socket messages
    match_listening_started: 'Eşleşme dinleme başlatıldı',
    user_blocked_message: 'Bu kullanıcı sizi engelledi',
    user_blocked_title: 'Engellendin!',
    user_blocked_body_named: '{name} sizi engelledi',
    user_unblocked_title: 'Engelin kaldırıldı!',
    user_unblocked_body_named: '{name} engeli kaldırdı',

    // Common
    user_placeholder: 'Birisi',
    privacy_redacted: 'GİZLENDİ',

    // Welcome notification
    welcome_title: 'Speedy\'ye Hoş Geldiniz! 🎉',
    welcome_message: 'Speedy\'ye hoş geldiniz! Mükemmel eşinizi bulun ve anlamlı sohbetler başlatın.',

    // Low credit notification
    low_credit_title: 'Düşük Kredi',
    low_credit_body: 'Krediniz düşük: {credit}. Lütfen yükleme yapın.',
    match_removed_title: 'Eşleşme kaldırıldı',
    match_removed_message: '{name} eşleşmeyi kaldırdı.',
    profile_photo_reminder_title: 'Profil Fotoğrafı Ekle',
    profile_photo_reminder_body: 'Profil fotoğrafı yükleyerek eşleşme şansını artırabilirsin.',

    purchase_subscription_title: 'Premium Abonelik',
    purchase_subscription_body: 'Premium abonelik satın aldığınız için teşekkür ederiz. {credits} krediniz tanımlandı.',
    purchase_onetime_title: 'Kredi Yükleme',
    purchase_onetime_body: '{credits} krediniz tanımlandı.',
    credit_depleted_push1_title: 'Bir sohbeti kaçırdın mı? Birkaç kredi ekleyebilirim',
    credit_depleted_push1_body: 'Birileri sana yazdı ama cevaplayamadın. İstersen kredi ekleyebilirim.',
    credit_depleted_offer_title: 'Sadece senin için özel bir teklif açtım',
    credit_depleted_offer_body: 'Bugün küçük bir indirimle geri gel — sınırlı süre.',
    credit_depleted_fomo_title: 'Teklif 10 dakika içinde kapanıyor',
    credit_depleted_fomo_body: 'Hemen açayım mı? Kaçırma.',
    credit_depleted_bonus_title: 'Hesabına {amount} ücretsiz kredi bıraktım',
    credit_depleted_bonus_body: 'Birini kaçırmışsın — şimdi dene.',
    segment_inactive_nearby_new_women_title: 'Yakınlarında 3 yeni kadın üye katıldı',
    segment_inactive_nearby_new_women_body: 'Hemen uygulamaya gir ve yeni üyeleri keşfet.',
    segment_inactive_today_active_women_title: 'Bugün aktif olan kadınlar seni beğenebilir',
    segment_inactive_today_active_women_body: 'Profilini kontrol et ve şansını artırmak için sohbet başlat.',
    segment_inactive_premium_try_title: 'Premium kullanıcılar 5 kat daha fazla eşleşiyor — Premium’u dene',
    segment_inactive_premium_try_body: 'Premium ile daha fazla görünürlük ve daha fazla eşleşme elde et.',
    segment_inactive_activity_spike_title: 'Hareketlilik arttı, eşleşme yakalama zamanı!',
    segment_inactive_activity_spike_body: 'Şimdi aktif ol ve yakınlarda eşleşmeler yakala.',
    segment_premium_upsell_5x_title: 'Premium kullanıcılar 5 kat daha fazla eşleşiyor — Premium’u dene',
    segment_premium_upsell_5x_body: 'Premium ile öne çık ve daha çok eşleşme yakala.',
    segment_premium_upsell_benefits_title: 'Premium ayrıcalıklardan yararlanın',
    segment_premium_upsell_benefits_body: 'Bugün Premium’u deneyin — özel avantajları açın.',
    segment_premium_upsell_verify_title: 'Daha fazla eşleşme için profilini doğrula',
    segment_premium_upsell_verify_body: 'Doğrulanmış profiller daha görünür. Premium ile görünürlüğünü artır.',
    segment_premium_upsell_activity40_title: 'Bugün eşleşme yoğunluğu %40 arttı — Premium ile daha çok gözük',
    segment_premium_upsell_activity40_body: 'Fırsat zamanı — Premium ile öne çık ve daha fazla eşleş.',
    segment_premium_upsell_8women_title: 'Şu an 8 kadın aktif — Premium üyeler öne çıkar, hemen dene',
    segment_premium_upsell_8women_body: 'Hemen Premium’u dene ve akışta öncelikli görün.',
    segment_premium_upsell_boost_title: 'Görünürlüğünü 5× artır — Premium’u dene',
    segment_premium_upsell_boost_body: 'Daha çok gösterim, daha çok eşleşme.',
    segment_premium_upsell_priority_title: 'Öncelikli gösterim — eşleşmeye bir adım önde başla',
    segment_premium_upsell_priority_body: 'Premium ile akışta üst sıralarda görün.',

    // Super like notification
    super_like_title: 'Süper Beğeni! ⭐',
    super_like_message: '{name} sizi süper beğendi! Gerçekten bağlantı kurmak istiyor.',

    // Profile Image Moderation
    profile_image_rejected_title: 'Profil Fotoğrafı Reddedildi',
    profile_image_rejected_body: 'Fotoğrafınız reddedildi: {reason}',
    // Face Verification Moderation
    face_verification_rejected_title: 'Yüz Doğrulama Reddedildi',
    face_verification_rejected_body: 'Yüz doğrulamanız reddedildi: {reason}',
    face_verification_approved_title: 'Yüz Doğrulama Onaylandı',
    face_verification_approved_body: 'Profiliniz başarıyla doğrulandı.',

    // Rosette Level Up
    rosette_level_up_title: 'Tebrikler! Yeni Rozet Kazandın 🏆',
    rosette_level_up_message: 'Harika! "{levelName}" rozetine ulaştın. Profilinde yeni rozetini görebilirsin.',

    // Rosette Names
    rosette_level_1: 'Yeni Başlayan',
    rosette_level_2: 'Meraklı',
    rosette_level_3: 'Sohbet Ustası',
    rosette_level_4: 'Popüler',
    rosette_level_5: 'Flörtöz',
    rosette_level_6: 'Gözde',
    rosette_level_7: 'Kalp Hırsızı',
    rosette_level_8: 'Aşk Gurusu',
    rosette_level_9: 'Speedy Yıldızı',

    // AI fallback responses
    ai_fallback_responses: [
      'hmm bi bakayım… kafam karıştı 😅',
      'aa pardon bunu anlamadım biraz',
      'dur bi toparlayayım, hemen dönecem',
      'neyse bi saniye, kafamda karıştı biraz',
      'oha bunu kaçırdım galiba 😅',
      'ahh bi daha sorarmısın acaba',
      'kafam dolu biraz, bi bekle',
      'aa pardon bi karıştı kafam 😅',
      'heh bunu anlayamadım galiba',
      'bi saniye boş bulundum, tekrar diyelim mi'
    ]

  },

  es: {
    // Greeting messages
    welcome_title: '¡Bienvenido! 🎉',
    welcome_message: '¡Hola {name}! Bienvenido a Speedy. ¡Te esperan grandes coincidencias!',

    // Match notifications
    new_match_title: '¡Nueva Coincidencia! 🎉',
    new_match_message: '¡Coincidiste con {name}!',

    // Like notifications
    new_like_title: '¡Alguien te gustó! 💖',
    new_like_message: '¡A {name} le gustas!',

    // Super like notifications
    new_super_like_title: '¡Super Me Gusta! ⭐',
    new_super_like_message: '¡{name} te envió un super me gusta!',

    // Message notifications
    new_message_title: '{name}',
    new_message_body: 'Te envió un mensaje',
    new_image_message_body: 'Te envió una foto',
    new_video_message_body: 'Te envió un video',
    new_voice_message_body: 'Te envió un mensaje de voz',

    // System notifications
    system_notification: 'Notificación del Sistema',
    profile_updated: 'Tu perfil se ha actualizado correctamente',
    
    // Rosette Level Up
    rosette_level_up_title: '¡Felicidades! Ganaste una Nueva Insignia 🏆',
    rosette_level_up_message: '¡Genial! Alcanzaste la insignia "{levelName}". Mírala en tu perfil.',

    // General
    error: 'Error',
    success: 'Éxito',

    ai_credit_depleted_nudge_context: 'CONTEXTO: El usuario se ha quedado sin créditos y no ha respondido desde hace un rato. Tu objetivo es enviar un mensaje corto, cálido y natural que lo vuelva a enganchar a la conversación, sin mencionar explícitamente créditos ni pagos.',
    ai_credit_depleted_nudge_system_instruction: `INSTRUCCIÓN DEL SISTEMA (URGENTE):
El usuario dejó de responder. Envía un mensaje casual para retomarlo.
REGLAS:
1. NO repitas tu último mensaje.
2. NO digas solo "Hola".
3. Sé natural, como un mensaje de WhatsApp. Corto.
4. Ejemplos: "¿A dónde te fuiste? 👀", "¿Te asusté? 😅", "¿Sigues ahí?", "¿Te comieron los gatos?"`,

    // AI fallback responses
    ai_fallback_responses: [
      'Estoy teniendo un momento aquí... ¡dame un segundo para ordenar mis pensamientos! 😅',
      '¡Ups, mi cerebro se fue a tomar un café! Intentémoslo de nuevo en un rato ☕',
      'Me siento un poco tímido ahora... ¿tal vez podamos chatear pronto? 🙈',
      '¡Mis circuitos están bailando! ¿Podemos reconectarnos en un momento? 💃',
      'Estoy tomando un respiro rápido... ¡pero volveré contigo enseguida! 😊'
    ]
  },

  ru: {
    // Greeting messages
    welcome_title: 'Добро пожаловать! 🎉',
    welcome_message: 'Привет {name}! Добро пожаловать в Speedy. Отличные совпадения ждут вас!',

    // Match notifications
    new_match_title: 'Новое совпадение! 🎉',
    new_match_message: 'Вы совпали с {name}!',

    // Like notifications
    new_like_title: 'Кто-то лайкнул вас! 💖',
    new_like_message: '{name} лайкнул вас!',

    // Super like notifications
    new_super_like_title: 'Супер лайк! ⭐',
    new_super_like_message: '{name} отправил вам супер лайк!',

    // Message notifications
    new_message_title: '{name}',
    new_message_body: 'Отправил вам сообщение',
    new_image_message_body: 'Отправил вам фото',
    new_video_message_body: 'Отправил вам видео',
    new_voice_message_body: 'Отправил вам голосовое сообщение',

    // Rosette Level Up
    rosette_level_up_title: 'Поздравляем! Вы получили новый значок 🏆',
    rosette_level_up_message: 'Отлично! Вы достигли значка "{levelName}". Проверьте его в своем профиле.',

    // System notifications
    system_notification: 'Системное уведомление',
    profile_updated: 'Ваш профиль успешно обновлен',

    // General
    error: 'Ошибка',
    success: 'Успех',

    ai_credit_depleted_nudge_context: 'КОНТЕКСТ: У пользователя закончились кредиты, поэтому он уже какое-то время не отвечает. Твоя задача — отправить короткое, тёплое сообщение, которое мягко вовлечёт его обратно в диалог, не упоминая прямо кредиты или оплату.',

    // AI fallback responses
    ai_fallback_responses: [
      'У меня сейчас момент... дайте секунду собраться с мыслями! 😅',
      'Упс, мой мозг ушел на кофе-брейк! Попробуем еще раз через минутку ☕',
      'Я сейчас немного стесняюсь... может, поболтаем чуть позже? 🙈',
      'Мои схемы танцуют! Можем переподключиться через момент? 💃',
      'Делаю быстрый вдох... но сразу вернусь к вам! 😊'
    ]
  },

  de: {
    // Greeting messages
    welcome_title: 'Willkommen! 🎉',
    welcome_message: 'Hallo {name}! Willkommen bei Speedy. Tolle Matches warten auf dich!',

    // Match notifications
    new_match_title: 'Neues Match! 🎉',
    new_match_message: 'Du hast ein Match mit {name}!',

    // Like notifications
    new_like_title: 'Jemand mag dich! 💖',
    new_like_message: '{name} mag dich!',

    // Super like notifications
    new_super_like_title: 'Super Like! ⭐',
    new_super_like_message: '{name} hat dir einen Super Like gesendet!',

    // Message notifications
    new_message_title: '{name}',
    new_message_body: 'Hat dir eine Nachricht gesendet',
    new_image_message_body: 'Hat dir ein Foto gesendet',
    new_video_message_body: 'Hat dir ein Video gesendet',
    new_voice_message_body: 'Hat dir eine Sprachnachricht gesendet',

    // System notifications
    system_notification: 'System-Benachrichtigung',
    profile_updated: 'Dein Profil wurde erfolgreich aktualisiert',

    // Rosette Level Up
    rosette_level_up_title: 'Glückwunsch! Du hast eine neue Rosette verdient 🏆',
    rosette_level_up_message: 'Toll! Du hast die "{levelName}" Rosette erreicht. Schau sie dir in deinem Profil an.',

    // General
    error: 'Fehler',
    success: 'Erfolg',

    ai_credit_depleted_nudge_context: 'KONTEXT: Dem Nutzer sind die Credits ausgegangen und er hat seit einiger Zeit nicht geantwortet. Dein Ziel ist es, eine kurze, warme Nachricht zu schreiben, die ihn wieder ins Gespräch holt, ohne Credits oder Zahlungen direkt zu erwähnen.',
    ai_credit_depleted_nudge_system_instruction: `SYSTEMANWEISUNG (DRINGEND):
Der Nutzer antwortet nicht mehr. Sende eine lockere Nachricht, um ihn zurückzuholen.
REGELN:
1. Wiederhole NICHT deine letzte Nachricht.
2. Sag NICHT einfach nur "Hallo".
3. Sei natürlich, wie bei WhatsApp. Kurz.
4. Beispiele: "Wo bist du hin? 👀", "Hab ich dich verschreckt? 😅", "Bist du noch da?", "Alles klar?"`,

    // AI fallback responses
    ai_fallback_responses: [
      'Ich habe gerade einen Moment... gib mir eine Sekunde, um meine Gedanken zu sammeln! 😅',
      'Ups, mein Gehirn ist gerade in der Kaffeepause! Lass uns das gleich nochmal versuchen ☕',
      'Ich bin gerade etwas schüchtern... vielleicht können wir bald wieder chatten? 🙈',
      'Meine Schaltkreise tanzen gerade! Können wir uns gleich wieder verbinden? 💃',
      'Ich hole kurz Luft... aber bin gleich wieder bei dir! 😊'
    ]
  },

  fr: {
    // Greeting messages
    welcome_title: 'Bienvenue! 🎉',
    welcome_message: 'Salut {name}! Bienvenue sur Speedy. De superbes matchs vous attendent!',

    // Match notifications
    new_match_title: 'Nouveau Match! 🎉',
    new_match_message: 'Vous avez matché avec {name}!',

    // Like notifications
    new_like_title: 'Quelqu\'un vous aime! 💖',
    new_like_message: '{name} vous aime!',

    // Super like notifications
    new_super_like_title: 'Super Like! ⭐',
    new_super_like_message: '{name} vous a envoyé un super like!',

    // Message notifications
    new_message_title: '{name}',
    new_message_body: 'Vous a envoyé un message',
    new_image_message_body: 'Vous a envoyé une photo',
    new_video_message_body: 'Vous a envoyé une vidéo',
    new_voice_message_body: 'Vous a envoyé un message vocal',

    // System notifications
    system_notification: 'Notification Système',
    profile_updated: 'Votre profil a été mis à jour avec succès',

    // Rosette Level Up
    rosette_level_up_title: 'Félicitations! Vous avez gagné une nouvelle rosette 🏆',
    rosette_level_up_message: 'Génial! Vous avez atteint la rosette "{levelName}". Vérifiez-la sur votre profil.',

    // General
    error: 'Erreur',
    success: 'Succès',

    ai_credit_depleted_nudge_context: 'CONTEXTE : L’utilisateur n’a plus de crédits et n’a pas répondu depuis un moment. Ton objectif est d’envoyer un message court et chaleureux qui le réengage dans la conversation, sans mentionner directement les crédits ou les paiements.',
    ai_credit_depleted_nudge_system_instruction: `INSTRUCTION SYSTÈME (URGENT):
L'utilisateur a arrêté de répondre. Envoie un petit message pour le relancer.
RÈGLES:
1. NE répète PAS ton dernier message.
2. NE dis PAS juste "Salut".
3. Sois naturel, style WhatsApp. Court.
4. Exemples : "T'es passé où ? 👀", "Je t'ai fait peur ? 😅", "T'es là ?", "Tu boudes ?"`,

    // AI fallback responses
    ai_fallback_responses: [
      'J\'ai un petit moment là... laisse-moi une seconde pour rassembler mes pensées ! 😅',
      'Oups, mon cerveau est parti en pause café ! Essayons à nouveau dans un instant ☕',
      'Je me sens un peu timide maintenant... peut-être qu\'on peut discuter bientôt ? 🙈',
      'Mes circuits font une petite danse ! On peut se reconnecter dans un moment ? 💃',
      'Je prends une petite pause... mais je reviens tout de suite avec toi ! 😊'
    ]
  },

  it: {
    // Greeting messages
    welcome_title: 'Benvenuto! 🎉',
    welcome_message: 'Ciao {name}! Benvenuto su Speedy. Grandi match ti aspettano!',

    // Match notifications
    new_match_title: 'Nuovo Match! 🎉',
    new_match_message: 'Hai fatto match con {name}!',

    // Like notifications
    new_like_title: 'Qualcuno ti piace! 💖',
    new_like_message: 'Piaci a {name}!',

    // Super like notifications
    new_super_like_title: 'Super Like! ⭐',
    new_super_like_message: '{name} ti ha inviato un super like!',

    // Rosette Level Up
    rosette_level_up_title: 'Congratulazioni! Hai guadagnato una nuova rosetta 🏆',
    rosette_level_up_message: 'Fantastico! Hai raggiunto la rosetta "{levelName}". Controllala sul tuo profilo.',

    // Message notifications
    new_message_title: '{name}',
    new_message_body: 'Ti ha inviato un messaggio',
    new_image_message_body: 'Ti ha inviato una foto',
    new_video_message_body: 'Ti ha inviato un video',
    new_voice_message_body: 'Ti ha inviato un messaggio vocale',

    // System notifications
    system_notification: 'Notifica di Sistema',
    profile_updated: 'Il tuo profilo è stato aggiornato con successo',

    // General
    error: 'Errore',
    success: 'Successo',

    ai_credit_depleted_nudge_context: 'CONTESTO: L’utente ha esaurito i crediti e non risponde da un po’. Il tuo obiettivo è inviare un messaggio breve e caloroso che lo riporti nella conversazione, senza menzionare direttamente crediti o pagamenti.',
    ai_credit_depleted_nudge_system_instruction: `ISTRUZIONE DI SISTEMA (URGENTE):
L'utente non risponde più. Manda un messaggio per riagganciarlo.
REGOLE:
1. NON ripetere l'ultimo messaggio.
2. NON dire solo "Ciao".
3. Sii naturale, stile WhatsApp. Breve.
4. Esempi: "Dove sei finito? 👀", "Ti ho spaventato? 😅", "Ci sei ancora?", "Tutto bene?"`
  },

  ar: {
    // Greeting messages
    welcome_title: 'أهلاً وسهلاً! 🎉',
    welcome_message: 'مرحباً {name}! أهلاً بك في Speedy. مطابقات رائعة تنتظرك!',

    // Match notifications
    new_match_title: 'مطابقة جديدة! 🎉',
    new_match_message: 'لديك مطابقة مع {name}!',

    // Like notifications
    new_like_title: 'شخص ما أعجب بك! 💖',
    new_like_message: '{name} أعجب بك!',

    // Super like notifications
    new_super_like_title: 'إعجاب فائق! ⭐',
    new_super_like_message: '{name} أرسل لك إعجاباً فائقاً!',

    // Message notifications
    new_message_title: '{name}',
    new_message_body: 'أرسل لك رسالة',
    new_image_message_body: 'أرسل لك صورة',
    new_video_message_body: 'أرسل لك فيديو',
    new_voice_message_body: 'أرسل لك رسالة صوتية',

    // System notifications
    system_notification: 'إشعار النظام',
    profile_updated: 'تم تحديث ملفك الشخصي بنجاح',

    // General
    error: 'خطأ',
    success: 'نجاح',

    ai_credit_depleted_nudge_context: 'السياق: رصيد المستخدم نفد ولم يرد منذ فترة. هدفك هو إرسال رسالة قصيرة ودافئة تشجّعه على العودة إلى المحادثة، بدون ذكر الرصيد أو الدفع بشكل مباشر.',
    ai_credit_depleted_nudge_system_instruction: `تعليمات النظام (عاجل):
توقف المستخدم عن الرد. أرسل "تنبيهًا" عفويًا لإعادته.
القواعد:
1. لا تكرر رسالتك الأخيرة.
2. لا تقل فقط "مرحبا".
3. كن طبيعيًا، مثل رسائل الواتساب. قصير ولطيف.
4. أمثلة: "وين رحت؟ 👀"، "خوفتك شي؟ 😅"، "لساتك موجود؟"، "ليش هدوء؟"`
  },
  ka: {
    new_match_title: 'ახალი შეწყვილება! 💖',
    new_match_message: 'თქვენ შეწყვილდით {name}-თან! დაიწყეთ საუბარი ახლავე.',
    new_like_title: 'ახალი მოწონება! 💖',
    new_like_message: '{name}-ს მოეწონეთ!',
    new_message_title: '{name}-სგან ახალი შეტყობინება',
    new_message_body: 'თქვენ გაქვთ ახალი შეტყობინება',
    new_image_message_body: 'გამოგიგზავნათ ფოტო',
    new_video_message_body: 'გამოგიგზავნათ ვიდეო',
    new_voice_message_body: 'გამოგიგზავნათ ხმოვანი შეტყობინება',
    ai_context_image_message: 'ფოტო',
    ai_context_video_message: 'ვიდეო',
    ai_context_voice_message: 'ხმოვანი შეტყობინება',
    ai_context_call_dialed_video: 'ვიდეოზარი ინიცირდა',
    ai_context_call_dialed_voice: 'ხმოვანი ზარი ინიცირდა',
    ai_context_call_accepted_video: 'ვიდეოზარი მიიღეს',
    ai_context_call_accepted_voice: 'ხმოვანი ზარი მიიღეს',
    ai_context_call_rejected_video: 'ვიდეოზარი უარყვეს',
    ai_context_call_rejected_voice: 'ხმოვანი ზარი უარყვეს',
    ai_context_call_missed_video: 'გამოტოვებული ვიდეოზარი',
    ai_context_call_missed_voice: 'გამოტოვებული ხმოვანი ზარი',
    ai_context_call_no_answer_video: 'ვიდეოზარს არ უპასუხეს',
    ai_context_call_no_answer_voice: 'ხმოვან ზარს არ უპასუხეს',
    ai_context_call_busy_video: 'ვიდეოზარი დაკავებულია',
    ai_context_call_busy_voice: 'ხმოვანი ზარი დაკავებულია',
    ai_context_call_unreachable_video: 'ვიდეოზარი მიუწვდომელია',
    ai_context_call_unreachable_voice: 'ხმოვანი ზარი მიუწვდომელია',
    ai_context_call_talked_video: 'ვიდეოზარით ისაუბრეს',
    ai_context_call_talked_voice: 'ხმოვანი ზარით ისაუბრეს',
    ai_context_calling_video: 'ვიდეოზარი',
    ai_context_calling_voice: 'ხმოვანი ზარი',
    ai_context_image_sent: 'ფოტო გაგზავნილია',
    ai_context_video_sent: 'ვიდეო გაგზავნილია',
    ai_context_voice_sent: 'ხმოვანი შეტყობინება გაგზავნილია',
    ai_context_image_sent_view_once: 'ერთჯერადი ფოტოს გაგზავნა',
    ai_context_video_sent_view_once: 'ერთჯერადი ვიდეოს გაგზავნა',
    ai_context_voice_sent_view_once: 'ერთჯერადი ხმოვანი შეტყობინების გაგზავნა',
    new_video_call_title: 'შემომავალი ვიდეოზარი {name}-სგან',
    new_video_call_body: 'შემომავალი ვიდეოზარი',
    new_voice_call_title: 'შემომავალი ხმოვანი ზარი {name}-სგან',
    new_voice_call_body: 'შემომავალი ხმოვანი ზარი',
    match_listening_started: 'შეწყობის მოსმენა დაიწყო',
    user_blocked_message: 'ამ მომხმარებელმა დაგბლოკათ',
    user_blocked_title: 'დაბლოკილი!',
    user_blocked_body_named: '{name}-მა დაგბლოკათ',
    user_unblocked_title: 'ბლოკი მოხსნილია!',
    user_unblocked_body_named: '{name}-მა ბლოკი მოხსნა',
    user_placeholder: 'ვიღაც',
    privacy_redacted: 'დამალულია',
    welcome_title: 'კეთილი იყოს თქვენი მობრძანება Speedy-ში! 🎉',
    welcome_message: 'კეთილი იყოს თქვენი მობრძანება Speedy-ში! იპოვეთ იდეალური შეწყვილება და დაიწყეთ საინტერესო საუბრები.',
    low_credit_title: 'დაბალი კრედიტი',
    low_credit_body: 'თქვენი კრედიტი დაბალია: {credit}. გთხოვთ, შეავსოთ.',
    match_removed_title: 'შეწყობა წაიშალა',
    match_removed_message: '{name}-მა წაშალა შეწყობა.',
    profile_photo_reminder_title: 'პროფილის ფოტოს დამატება',
    profile_photo_reminder_body: 'პროფილის ფოტოს დამატება ზრდის შეწყვილების შანსს.',
    
    // Rosette Level Up
    rosette_level_up_title: 'გილოცავთ! ახალი როზეტი მიიღეთ 🏆',
    rosette_level_up_message: 'შესანიშნავია! თქვენ მიაღწიეთ "{levelName}" როზეტს. ნახეთ თქვენს პროფილზე.',

    // Face Verification Moderation
    face_verification_rejected_title: 'სახის ვერიფიკაცია უარყოფილია',
    face_verification_rejected_body: 'თქვენი სახის ვერიფიკაცია უარყოფილია: {reason}',
    purchase_subscription_title: 'პრემიუმ გამოწერა',
    purchase_subscription_body: 'მადლობა პრემიუმ გამოწერისთვის. დამატდა {credits} კრედიტი.',
    purchase_onetime_title: 'კრედიტები დამატებულია',
    purchase_onetime_body: '{credits} კრედიტი დაემატა თქვენს ანგარიშზე.',
    credit_depleted_push1_title: 'საუბარი გამოგრჩათ? დავამატო რამდენიმე კრედიტი',
    credit_depleted_push1_body: 'ვიღაცამ მოგწერა, მაგრამ ვერ უპასუხეთ. დავამატო კრედიტები?',
    ai_credit_depleted_nudge_system_instruction: `სისტემური ინსტრუქცია (სასწრაფო):
    მომხმარებელმა შეწყვიტა პასუხის გაცემა. მიწერე "შემახსენებელი" მესიჯი.
    წესები:
    1. არ გაიმეორო ბოლო მესიჯი.
    2. არ მიწერო მხოლოდ "გამარჯობა".
    3. იყავი ბუნებრივი, როგორც WhatsApp-ში. მოკლედ.
    4. მაგალითები: "სად გაქრი? 👀", "შეგაშინე? 😅", "მანდ ხარ?", "ხმა გამეცი"`,
    credit_depleted_fomo_body: 'ახლავე გავხსნა? ნუ დაკარგავ.',
    credit_depleted_bonus_title: '{amount} უფასო კრედიტი დაგიტოვე',
    credit_depleted_bonus_body: 'ერთს გადაიფარე — სცადე ახლა.',
    ai_credit_depleted_nudge_context: 'კონტექსტი: მომხმარებელს კრედიტი დაულაგდა და ცოტა ხანია, პასუხს აღარ გწერს. შენი მიზანია მოკლე, თბილი შეტყობინება, რომელიც ნაზად დააბრუნებს საუბარში, ისე რომ კრედიტებზე ან გადახდაზე პირდაპირ არ ისაუბრო.',
    segment_inactive_nearby_new_women_title: 'შენთან ახლოს 3 ახალი ქალი შემოუერთდა',
    segment_inactive_nearby_new_women_body: 'გახსენით აპი და აღმოაჩინეთ ახალი წევრები.',
    segment_inactive_today_active_women_title: 'დღეს აქტიური ქალები შეიძლება მოგიწონონ',
    segment_inactive_today_active_women_body: 'შეამოწმე პროფილი და დაიწყე საუბარი შანსის გასაზრდელად.',
    segment_inactive_premium_try_title: 'Premium მომხმარებლები 5× მეტ შეწყვილებას იღებენ — სცადე Premium',
    segment_inactive_premium_try_body: 'Premium-ით გაიზარდე ხილვადობა და მიიღე მეტი შეწყვილება.',
    segment_inactive_activity_spike_title: 'აქტივობა გაიზარდა — დროა შეწყვილებები დაიჭირო!',
    segment_inactive_activity_spike_body: 'ახლა იყავი აქტიური და დაიჭირე ახლომდებარე შეწყვილებები.',
    segment_premium_upsell_5x_title: 'Premium მომხმარებლები 5× მეტ შეწყვილებას იღებენ — სცადე Premium',
    segment_premium_upsell_5x_body: 'გამოირჩიე და მიიღე მეტი შეწყვილება Premium-ით.',
    segment_premium_upsell_benefits_title: 'ისარგებლე Premium-ის უპირატესობებით',
    segment_premium_upsell_benefits_body: 'სცადე Premium დღეს — გახსენი ექსკლუზიური უპირატესობები.',
    segment_premium_upsell_verify_title: 'დაამოწმე პროფილი მეტ შეწყვილებისთვის',
    segment_premium_upsell_verify_body: 'დამოწმებული პროფილები უფრო ჩანს. გაზარდე Premium-ით.',
    segment_premium_upsell_activity40_title: 'შეწყობების აქტივობა 40% გაიზარდა — გამოჩნდი Premium-ით',
    segment_premium_upsell_activity40_body: 'ახლა დროა — გამოირჩიე და მეტი შეწყვილება დაიჭირე.',
    segment_premium_upsell_8women_title: '8 ქალი ახლა აქტიურია — Premium მომხმარებლები გამოირჩევიან',
    segment_premium_upsell_8women_body: 'სცადე Premium და ფიდში პრიორიტეტულად გამოჩნდი.',
    segment_premium_upsell_boost_title: 'გაიზარდე ხილვადობა 5× — სცადე Premium',
    segment_premium_upsell_boost_body: 'უფრო მეტი ჩვენება, უფრო მეტი შეწყვილება.',
    segment_premium_upsell_priority_title: 'პრიორიტეტული გამოჩენა — დაიწყე წინასწარ',
    segment_premium_upsell_priority_body: 'გამოჩნდი ფიდში უფრო მაღლა Premium-ით.',
    super_like_title: 'სუპერ მოწონება! ⭐',
    super_like_message: '{name}-მა გაგიგზავნათ სუპერ მოწონება! ნამდვილად უნდა დაკავშირება.',
     face_verification_approved_title: 'სახის ვერიფიკაცია დადასტურდა',
    face_verification_approved_body: 'თქვენი პროფილი წარმატებით დამოწმებულია.',
    ai_fallback_responses: [
      'ჰმ, ერთი წამით... აზრებს ვალაგებ! 😅',
      'უუპს, ტვინი ყავაზე წავიდა! მალე ვცადოთ ☕',
      'ცოტა მრცხვენია ახლა... მალე ვილაპარაკოთ? 🙈',
      'ჩემი ელექტრონები ცეკვავენ! ერთ წამში დავბრუნდები 💃',
      'სწრაფად ამოვისუნთქავ... მალე დაგიბრუნდები! 😊',
      'ჰმ, შევამოწმო... დაბნეული ვარ 😅',
      'უი, ეს ვერ გავიგე ცოტათი',
      'ერთი წუთი, თავს ვალაგებ, მალე მოვბრუნდები',
      'დაიმარჯვე წამით, ცოტა რომ დავრეგულირდე',
      'უაუ, მგონი ეს გამეპარა 😅',
      'კიდევ ერთხელ მკითხავ?',
      'ცოტა დავიბენე, მოითმინე',
      'უკაცრავად, ცოტა დავიბენი 😅',
      'ჰეჰ, მგონი ვერ გავიგე ეს',
      'ერთი წამით გავითიშე, გავიმეოროთ?'
    ]
  }
};

/**
 * Get localized text based on user's device locale
 * @param {string} key - Translation key
 * @param {string} locale - User's device locale (e.g., 'en', 'tr', 'es')
 * @param {Object} params - Parameters to replace in the text (e.g., {name: 'John'})
 * @returns {string} Localized text
 */
const getLocalizedText = (key, locale = 'en', params = {}) => {
  // Normalize locale (e.g., 'en-US' -> 'en', 'tr-TR' -> 'tr')
  const normalizedLocale = locale.split('-')[0].toLowerCase();

  // Get translation for the locale, fallback to English if not found
  const translation = translations[normalizedLocale] || translations['en'];

  // Get the text for the key, fallback to English if not found
  let text = translation[key] || translations['en'][key] || key;

  // Replace parameters in the text
  Object.keys(params).forEach(param => {
    const regex = new RegExp(`\\{${param}\\}`, 'g');
    text = text.replace(regex, params[param]);
  });

  return text;
};

/**
 * Get user's preferred locale from user object
 * @param {Object} user - User object
 * @returns {string} User's locale or default 'en'
 */
const getUserLocale = (user) => {

  if (!user) return 'en';

  // Check various possible locale fields
  return user.deviceLocale ||
    'en';
};

/**
 * Get available locales
 * @returns {Array} Array of available locale codes
 */
const getAvailableLocales = () => {
  return Object.keys(translations);
};

module.exports = {
  getLocalizedText,
  getUserLocale,
  getAvailableLocales,
  translations
};
