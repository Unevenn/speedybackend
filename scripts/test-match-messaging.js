const mongoose = require('mongoose');
const User = require('../src/models/User');
const Match = require('../src/models/Match');
const Message = require('../src/models/Message');
const Conversation = require('./src/models/Conversation');
require('dotenv').config();

// Test mesajları
const testMessages = [
  "Merhaba! Nasılsın?",
  "Selam, tanışmak güzel!",
  "Hey! Profilini çok beğendim",
  "Merhaba, nasıl gidiyor?",
  "Selam! Bugün nasıl geçiyor?",
  "Hey! Kahve içmeye ne dersin?",
  "Merhaba, müzik zevkin harika!",
  "Selam! Fotoğrafların çok güzel",
  "Hey! Ortak hobilerimiz var galiba",
  "Merhaba! Seni tanımak isterim"
];

const responseMessages = [
  "Merhaba! Ben de iyiyim, teşekkürler 😊",
  "Selam! Evet, ben de öyle düşünüyorum",
  "Teşekkür ederim! Sen de çok tatlısın",
  "İyi gidiyor, sen nasılsın?",
  "Güzel geçiyor, ya sen?",
  "Harika fikir! Tabii ki 😊",
  "Teşekkürler! Sen de güzel müzikler dinliyorsun",
  "Çok naziksin, teşekkür ederim!",
  "Evet! Bu çok güzel bir tesadüf",
  "Ben de seni tanımak isterim! 💕"
];

async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ MongoDB bağlantısı başarılı');
  } catch (error) {
    console.error('❌ MongoDB bağlantı hatası:', error);
    process.exit(1);
  }
}

async function getRandomUsers(count = 10) {
  try {
    const users = await User.aggregate([
      { $sample: { size: count } },
      { $project: { _id: 1, name: 1, email: 1 } }
    ]);
    return users;
  } catch (error) {
    console.error('❌ Kullanıcı getirme hatası:', error);
    return [];
  }
}

async function createOneWayMatch(userId1, userId2) {
  try {
    const existingMatch = await Match.findOne({
      $or: [
        { senderId: userId1, receiverId: userId2 },
        { senderId: userId2, receiverId: userId1 }
      ]
    });

    if (existingMatch) {
      console.log(`⚠️  Match zaten mevcut: ${userId1} <-> ${userId2}`);
      return existingMatch;
    }

    const match = new Match({
      senderId: userId1,
      receiverId: userId2,
      status: 'pending',
      isMatched: false,
      interactions: {
        sender: {
          liked: true,
          likedAt: new Date()
        },
        receiver: {
          liked: false
        }
      }
    });

    await match.save();
    console.log(`💛 Tek taraflı beğeni oluşturuldu: ${userId1} -> ${userId2}`);
    return match;
  } catch (error) {
    console.error('❌ Tek taraflı match oluşturma hatası:', error);
    return null;
  }
}

async function createMutualMatch(userId1, userId2) {
  try {
    // Önce tek taraflı match var mı kontrol et
    let match = await Match.findOne({
      $or: [
        { senderId: userId1, receiverId: userId2 },
        { senderId: userId2, receiverId: userId1 }
      ]
    });

    if (match && match.isMatched) {
      console.log(`✅ Karşılıklı match zaten mevcut: ${userId1} <-> ${userId2}`);
      return match;
    }

    if (match && !match.isMatched) {
      // Tek taraflı match'i karşılıklı yap
      match.isMatched = true;
      match.status = 'matched';
      match.matchedAt = new Date();
      match.interactions.receiver.liked = true;
      match.interactions.receiver.likedAt = new Date();
      
      // Chat lifetime ayarla (24 saat)
      const chatDuration = 24;
      match.chatLifetime = new Date(Date.now() + (chatDuration * 60 * 60 * 1000));
      match.chatStartedAt = new Date();
      
      await match.save();
      console.log(`💕 Karşılıklı match oluşturuldu: ${userId1} <-> ${userId2}`);
    } else {
      // Yeni karşılıklı match oluştur
      match = new Match({
        senderId: userId1,
        receiverId: userId2,
        status: 'matched',
        isMatched: true,
        matchedAt: new Date(),
        chatStartedAt: new Date(),
        chatLifetime: new Date(Date.now() + (24 * 60 * 60 * 1000)),
        interactions: {
          sender: {
            liked: true,
            likedAt: new Date()
          },
          receiver: {
            liked: true,
            likedAt: new Date()
          }
        }
      });
      await match.save();
      console.log(`💕 Yeni karşılıklı match oluşturuldu: ${userId1} <-> ${userId2}`);
    }

    // Conversation oluştur
    const conversation = new Conversation({
      matchId: match._id,
      user1: userId1,
      user2: userId2,
      lastMessage: {
        content: null,
        senderId: null,
        sentAt: new Date()
      },
      isActive: true
    });
    await conversation.save();
    console.log(`💬 Konuşma oluşturuldu: ${match._id}`);

    return match;
  } catch (error) {
    console.error('❌ Karşılıklı match oluşturma hatası:', error);
    return null;
  }
}

async function sendMessage(matchId, senderId, receiverId, content, isReply = false, replyToId = null) {
  try {
    const message = new Message({
      matchId: matchId,
      senderId: senderId,
      receiverId: receiverId,
      content: content,
      messageType: 'text',
      replyTo: replyToId,
      isRead: false,
      isDelivered: true
    });

    await message.save();

    // Conversation güncelle
    await Conversation.findOneAndUpdate(
      { matchId: matchId },
      {
        lastMessage: message._id,
        lastMessageAt: new Date(),
        $inc: { messageCount: 1 }
      }
    );

    const replyText = isReply ? ' (yanıt)' : '';
    console.log(`📨 Mesaj gönderildi${replyText}: ${senderId} -> ${receiverId}: "${content}"`);
    return message;
  } catch (error) {
    console.error('❌ Mesaj gönderme hatası:', error);
    return null;
  }
}

async function simulateConversation(match, messageCount = 5) {
  try {
    const user1 = match.senderId;
    const user2 = match.receiverId;
    let lastMessage = null;

    console.log(`\n🗣️  ${messageCount} mesajlık konuşma simülasyonu başlıyor...`);

    for (let i = 0; i < messageCount; i++) {
      const isUser1Turn = i % 2 === 0;
      const sender = isUser1Turn ? user1 : user2;
      const receiver = isUser1Turn ? user2 : user1;
      
      let content;
      let isReply = false;
      let replyToId = null;

      if (i === 0) {
        // İlk mesaj
        content = testMessages[Math.floor(Math.random() * testMessages.length)];
      } else if (i === 1) {
        // İlk yanıt
        content = responseMessages[Math.floor(Math.random() * responseMessages.length)];
        isReply = true;
        replyToId = lastMessage._id;
      } else {
        // Rastgele mesaj veya yanıt
        const shouldReply = Math.random() > 0.7; // %30 ihtimalle yanıt
        if (shouldReply && lastMessage) {
          content = responseMessages[Math.floor(Math.random() * responseMessages.length)];
          isReply = true;
          replyToId = lastMessage._id;
        } else {
          content = testMessages[Math.floor(Math.random() * testMessages.length)];
        }
      }

      lastMessage = await sendMessage(match._id, sender, receiver, content, isReply, replyToId);
      
      // Mesajlar arası kısa bekleme
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    console.log(`✅ Konuşma simülasyonu tamamlandı!`);
  } catch (error) {
    console.error('❌ Konuşma simülasyonu hatası:', error);
  }
}

async function runTestScenario() {
  console.log('🚀 Match ve mesajlaşma test senaryosu başlıyor...\n');

  try {
    // Rastgele kullanıcılar al
    const users = await getRandomUsers(8);
    if (users.length < 4) {
      console.error('❌ Yeterli kullanıcı bulunamadı. En az 4 kullanıcı gerekli.');
      return;
    }

    console.log(`👥 ${users.length} kullanıcı bulundu\n`);

    // Senaryo 1: Tek taraflı beğeniler oluştur
    console.log('📝 Senaryo 1: Tek taraflı beğeniler oluşturuluyor...');
    for (let i = 0; i < 3; i++) {
      const user1 = users[i];
      const user2 = users[i + 1];
      await createOneWayMatch(user1._id, user2._id);
    }

    // Senaryo 2: Karşılıklı match'ler oluştur
    console.log('\n📝 Senaryo 2: Karşılıklı match\'ler oluşturuluyor...');
    const matches = [];
    for (let i = 0; i < 3; i++) {
      const user1 = users[i * 2];
      const user2 = users[i * 2 + 1];
      const match = await createMutualMatch(user1._id, user2._id);
      if (match) {
        matches.push(match);
      }
    }

    // Senaryo 3: Mesajlaşma simülasyonu
    console.log('\n📝 Senaryo 3: Mesajlaşma simülasyonları başlıyor...');
    for (const match of matches) {
      if (match.isMatched) {
        await simulateConversation(match, Math.floor(Math.random() * 8) + 3); // 3-10 mesaj
        console.log('---');
      }
    }

    // İstatistikler
    console.log('\n📊 Test İstatistikleri:');
    const totalMatches = await Match.countDocuments();
    const mutualMatches = await Match.countDocuments({ isMatched: true });
    const oneWayMatches = await Match.countDocuments({ isMatched: false });
    const totalMessages = await Message.countDocuments();
    const totalConversations = await Conversation.countDocuments();

    console.log(`• Toplam Match: ${totalMatches}`);
    console.log(`• Karşılıklı Match: ${mutualMatches}`);
    console.log(`• Tek Taraflı Beğeni: ${oneWayMatches}`);
    console.log(`• Toplam Mesaj: ${totalMessages}`);
    console.log(`• Aktif Konuşma: ${totalConversations}`);

    console.log('\n✅ Test senaryosu başarıyla tamamlandı!');

  } catch (error) {
    console.error('❌ Test senaryosu hatası:', error);
  }
}

async function main() {
  await connectDB();
  await runTestScenario();
  await mongoose.disconnect();
  console.log('\n👋 Bağlantı kapatıldı');
}

// Script'i çalıştır
if (require.main === module) {
  main().catch(console.error);
}

module.exports = {
  createOneWayMatch,
  createMutualMatch,
  sendMessage,
  simulateConversation
};