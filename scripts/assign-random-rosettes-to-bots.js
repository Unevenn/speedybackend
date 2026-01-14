require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../src/models/User');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/speedy';

const LEVEL_DEFINITIONS = [
  { level: 1, threshold: 100, name: 'Yeni Başlayan' },
  { level: 2, threshold: 500, name: 'Meraklı' },
  { level: 3, threshold: 1500, name: 'Sohbet Ustası' },
  { level: 4, threshold: 5000, name: 'Popüler' },
  { level: 5, threshold: 12500, name: 'Flörtöz' },
  { level: 6, threshold: 25000, name: 'Gözde' },
  { level: 7, threshold: 50000, name: 'Kalp Hırsızı' },
  { level: 8, threshold: 125000, name: 'Aşk Gurusu' },
  { level: 9, threshold: 250000, name: 'Speedy Yıldızı' }
];

const ROSETTE_PROBABILITY = 0.2;
const LEVEL_GROUP_WEIGHTS = [
  { min: 1, max: 3, weight: 0.6 },
  { min: 4, max: 6, weight: 0.3 },
  { min: 7, max: 9, weight: 0.1 },
];

const pickWeighted = (items) => {
  const total = items.reduce((sum, i) => sum + (i.weight || 0), 0);
  if (total <= 0) return items[0];
  let r = Math.random() * total;
  for (const item of items) {
    r -= (item.weight || 0);
    if (r <= 0) return item;
  }
  return items[items.length - 1];
};

const pickRosetteLevel = () => {
  const group = pickWeighted(LEVEL_GROUP_WEIGHTS);
  const span = group.max - group.min + 1;
  return group.min + Math.floor(Math.random() * span);
};

const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/speedy', {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      dbName: "speedy"
    });
    console.log('MongoDB Connected');
  } catch (err) {
    console.error('MongoDB Connection Error:', err);
    process.exit(1);
  }
};

const assignRandomRosettes = async () => {
  await connectDB();

  try {
    // Find all bot users (other: true)
    const bots = await User.find({ other: true });
    console.log(`Found ${bots.length} bot users.`);

    let updatedCount = 0;
    let rosetteCount = 0;
    let noRosetteCount = 0;
    const levelCounts = LEVEL_DEFINITIONS.reduce((acc, def) => {
      acc[def.level] = 0;
      return acc;
    }, {});

    for (const bot of bots) {
      // 20% chance to have a rosette
      if (Math.random() < ROSETTE_PROBABILITY) {
        const targetLevel = pickRosetteLevel();

        // Get the threshold for this level
        const levelDef = LEVEL_DEFINITIONS.find(l => l.level === targetLevel);

        // Add a random amount above the threshold but below the next level's threshold
        // to make totalSpentCoin look natural
        const nextLevelDef = LEVEL_DEFINITIONS.find(l => l.level === targetLevel + 1);
        const nextThreshold = nextLevelDef ? nextLevelDef.threshold : levelDef.threshold * 1.5;

        const randomExtra = Math.floor(Math.random() * (nextThreshold - levelDef.threshold) * 0.5);
        const newTotalSpent = levelDef.threshold + randomExtra;

        bot.highestLevel = targetLevel;
        bot.totalSpentCoin = newTotalSpent;

        await bot.save({ validateBeforeSave: false });
        updatedCount++;
        rosetteCount++;
        levelCounts[targetLevel] = (levelCounts[targetLevel] || 0) + 1;

        // Log progress every 100 bots
        if (updatedCount % 100 === 0) {
          console.log(`Updated ${updatedCount} bots...`);
        }
      } else {
        bot.highestLevel = 0;
        bot.totalSpentCoin = 0;
        await bot.save({ validateBeforeSave: false });
        updatedCount++;
        noRosetteCount++;
      }
    }

    console.log(`Successfully updated ${updatedCount} bots.`);
    console.log(`Rosette: ${rosetteCount} / ${bots.length} (${((rosetteCount / Math.max(1, bots.length)) * 100).toFixed(1)}%)`);
    console.log(`No rosette: ${noRosetteCount} / ${bots.length} (${((noRosetteCount / Math.max(1, bots.length)) * 100).toFixed(1)}%)`);
    console.log('Rosette level distribution:');
    for (const def of LEVEL_DEFINITIONS) {
      const count = levelCounts[def.level] || 0;
      const pct = (count / Math.max(1, rosetteCount)) * 100;
      console.log(`  L${def.level} (${def.name}): ${count} (${pct.toFixed(1)}%)`);
    }
  } catch (error) {
    console.error('Error assigning rosettes:', error);
  } finally {
    await mongoose.disconnect();
    console.log('MongoDB Disconnected');
    process.exit(0);
  }
};

assignRandomRosettes();
