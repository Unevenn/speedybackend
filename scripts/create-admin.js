const mongoose = require('mongoose');
const Admin = require('../src/models/Admin');
require('dotenv').config();

/**
 * Script to create an admin user
 * Usage: node scripts/create-admin.js
 */

async function createAdmin() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
      dbName: 'speedy'
    });
    
    console.log('Connected to MongoDB');

    // Check if admin already exists
    const existingAdmin = await Admin.findOne({ email: 'admin@speedy.com' });
    
    if (existingAdmin) {
      console.log('Admin user already exists!');
      console.log('Email:', existingAdmin.email);
      console.log('Name:', existingAdmin.name);
      console.log('Role:', existingAdmin.role);
      console.log('Created:', existingAdmin.createdAt);
      return;
    }

    // Create admin user
    const adminData = {
      email: 'admin@speedy.com',
      password: 'Admin123!', // This will be hashed automatically
      name: 'Super Admin',
      role: 'super_admin',
      isActive: true,
      permissions: {
        users: {
          view: true,
          edit: true,
          delete: true
        },
        reports: {
          view: true,
          resolve: true
        },
        analytics: {
          view: true
        },
        system: {
          settings: true,
          logs: true
        }
      }
    };

    const admin = await Admin.createAdmin(adminData);
    
    console.log('✅ Admin user created successfully!');
    console.log('📧 Email:', admin.email);
    console.log('🔑 Password: Admin123!');
    console.log('👤 Name:', admin.name);
    console.log('🛡️  Role:', admin.role);
    console.log('📅 Created:', admin.createdAt);
    console.log('');

    console.log('📝 Use the above credentials to login');
    
  } catch (error) {
    console.error('❌ Error creating admin user:', error.message);
    
    if (error.code === 11000) {
      console.log('Admin user with this email already exists!');
    }
  } finally {
    // Close database connection
    await mongoose.connection.close();
    console.log('Database connection closed');
    process.exit(0);
  }
}

// Handle script arguments for custom admin creation
if (process.argv.length > 2) {
  const args = process.argv.slice(2);
  
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node scripts/create-admin.js [options]');
    console.log('');
    console.log('Options:');
    console.log('  --email <email>     Admin email (default: admin@speedy.com)');
    console.log('  --password <pass>   Admin password (default: Admin123!)');
    console.log('  --name <name>       Admin name (default: Super Admin)');
    console.log('  --role <role>       Admin role (default: super_admin)');
    console.log('  --help, -h          Show this help message');
    console.log('');
    console.log('Example:');
    console.log('  node scripts/create-admin.js --email admin@example.com --password MyPassword123 --name "John Doe"');
    process.exit(0);
  }
}

// Run the script
createAdmin();

// Handle process termination
process.on('SIGINT', async () => {
  console.log('\n🛑 Process interrupted');
  await mongoose.connection.close();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🛑 Process terminated');
  await mongoose.connection.close();
  process.exit(0);
});