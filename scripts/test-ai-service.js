const aiService = require('../src/services/aiService');
const User = require('../src/models/User');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function testAIService() {
  try {
    console.log('🤖 AI Service Test Started...');
    
    // MongoDB bağlantısı
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ MongoDB connected');
    
    // AI servisinin aktif olup olmadığını kontrol et
    console.log('AI Service Enabled:', aiService.isEnabled());
    console.log('AI API URL:', process.env.AI_API_URL);
    console.log('AI Model:', process.env.AI_MODEL);
    console.log('HF Token Set:', !!process.env.HF_TOKEN);
    console.log('HF Token Value:', process.env.HF_TOKEN ? 'EXISTS' : 'NOT_SET');
    console.log('AI Service apiKey:', aiService.apiKey ? 'EXISTS' : 'NOT_SET');
    console.log('AI Service apiUrl:', aiService.apiUrl);
    
    if (!aiService.isEnabled()) {
      console.log('❌ AI Service is not enabled. Please set HF_TOKEN in .env file');
      return;
    }
    
    // Test mesaj geçmişi
    const testMessageHistory = [
      {
        senderId: 'user123',
        content: 'Merhaba, nasılsın?',
        createdAt: new Date()
      },
      {
        senderId: 'ai',
        content: 'Merhaba! Ben iyiyim, teşekkür ederim. Sen nasılsın?',
        createdAt: new Date()
      }
    ];
    
    // AI'ya test mesajı gönder
    console.log('\n🚀 Sending test message to AI...');
    const prompt = 'Sen yardımcı ve arkadaş canlısı bir sohbet botusun. Kullanıcıyla doğal bir şekilde sohbet et. Kısa ve samimi yanıtlar ver.';
    const response = await aiService.sendMessage(prompt, testMessageHistory);
    
    console.log('\n📨 AI Response:');
    console.log(response);
    
    // Bot kullanıcıları kontrol et
    console.log('\n🔍 Checking for bot users (other: true)...');
    const botUsers = await User.find({ other: true }).limit(5);
    console.log(`Found ${botUsers.length} bot users:`);
    botUsers.forEach(bot => {
      console.log(`- ${bot.name} (${bot._id})`);
    });
    
    console.log('\n✅ AI Service test completed successfully!');
    
  } catch (error) {
    console.error('❌ AI Service test failed:', error.message);
    if (error.response) {
      console.error('API Error Details:', error.response.data);
    }
  } finally {
    await mongoose.disconnect();
    console.log('🔌 MongoDB disconnected');
  }
}

// Test'i çalıştır
testAIService();