#!/usr/bin/env node

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

console.log('🔧 Installing missing dependencies...');

try {
  // Check if package.json exists
  const packageJsonPath = path.join(__dirname, 'package.json');
  if (!fs.existsSync(packageJsonPath)) {
    console.error('❌ package.json not found!');
    process.exit(1);
  }

  // Install the missing dependencies
  console.log('📦 Installing missing dependencies...');
  const missingDeps = [
    'multer-storage-cloudinary@^4.0.0',
    'ffprobe@^1.1.2',
    'ffprobe-static@^3.1.0'
  ];
  
  for (const dep of missingDeps) {
    console.log(`   Installing ${dep}...`);
    execSync(`npm install ${dep}`, { 
      stdio: 'inherit',
      cwd: __dirname 
    });
  }

  console.log('✅ Dependencies installed successfully!');
  console.log('🚀 You can now start the server with: npm start');

} catch (error) {
  console.error('❌ Error installing dependencies:', error.message);
  process.exit(1);
}