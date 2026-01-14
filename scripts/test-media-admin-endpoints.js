const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

// Configuration
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123456';

let adminToken = null;
let createdMediaId = null;

// Helper function to log test results
function logTest(testName, success, message, data = null) {
    const status = success ? '✅ PASS' : '❌ FAIL';
    console.log(`${status} ${testName}: ${message}`);
    if (data) {
        console.log('   Data:', JSON.stringify(data, null, 2));
    }
    console.log('');
}

// Helper function to create a test file
function createTestFile() {
    const testContent = 'This is a test media file for admin endpoints testing';
    const testFilePath = path.join(__dirname, 'test-media.txt');
    fs.writeFileSync(testFilePath, testContent);
    return testFilePath;
}

// Helper function to clean up test file
function cleanupTestFile(filePath) {
    if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
    }
}

// Test admin login
async function testAdminLogin() {
    try {
        const response = await axios.post(`${BASE_URL}/api/admin/auth/login`, {
            email: ADMIN_EMAIL,
            password: ADMIN_PASSWORD
        });

        if (response.data.success && response.data.token) {
            adminToken = response.data.token;
            logTest('Admin Login', true, 'Successfully logged in as admin', {
                token: adminToken.substring(0, 20) + '...'
            });
            return true;
        } else {
            logTest('Admin Login', false, 'Login failed - no token received');
            return false;
        }
    } catch (error) {
        logTest('Admin Login', false, `Login failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Test media upload endpoint
async function testMediaUpload() {
    try {
        const testFilePath = createTestFile();
        const form = new FormData();
        form.append('media', fs.createReadStream(testFilePath));

        const response = await axios.post(`${BASE_URL}/api/upload/media`, form, {
            headers: {
                ...form.getHeaders(),
                'Authorization': `Bearer ${adminToken}`
            }
        });

        cleanupTestFile(testFilePath);

        if (response.data.success) {
            logTest('Media Upload', true, 'Successfully uploaded media file', {
                filename: response.data.data.filename,
                url: response.data.data.url,
                type: response.data.data.type
            });
            return response.data.data;
        } else {
            logTest('Media Upload', false, 'Upload failed - no success flag');
            return null;
        }
    } catch (error) {
        logTest('Media Upload', false, `Upload failed: ${error.response?.data?.message || error.message}`);
        return null;
    }
}

// Test media statistics endpoint
async function testMediaStatistics() {
    try {
        const response = await axios.get(`${BASE_URL}/api/admin/media/statistics`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        if (response.data.success) {
            logTest('Media Statistics', true, 'Successfully retrieved media statistics', response.data.data);
            return true;
        } else {
            logTest('Media Statistics', false, 'Failed to retrieve statistics');
            return false;
        }
    } catch (error) {
        logTest('Media Statistics', false, `Statistics failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Test create media endpoint
async function testCreateMedia() {
    try {
        const mediaData = {
            type: 'video',
            url: '/uploads/media/test-video.mp4',
            title: 'Test Video',
            description: 'This is a test video for admin endpoints',
            isActive: true,
            metadata: {
                duration: 120,
                resolution: '1920x1080'
            }
        };

        const response = await axios.post(`${BASE_URL}/api/admin/media`, mediaData, {
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            }
        });

        if (response.data.success) {
            createdMediaId = response.data.data._id;
            logTest('Create Media', true, 'Successfully created media record', {
                id: createdMediaId,
                title: response.data.data.title,
                type: response.data.data.type
            });
            return true;
        } else {
            logTest('Create Media', false, 'Failed to create media record');
            return false;
        }
    } catch (error) {
        logTest('Create Media', false, `Create failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Test list media endpoint
async function testListMedia() {
    try {
        const response = await axios.get(`${BASE_URL}/api/admin/media?page=1&limit=10`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        if (response.data.success) {
            logTest('List Media', true, 'Successfully retrieved media list', {
                total: response.data.data.pagination.total,
                count: response.data.data.media.length
            });
            return true;
        } else {
            logTest('List Media', false, 'Failed to retrieve media list');
            return false;
        }
    } catch (error) {
        logTest('List Media', false, `List failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Test get media by ID endpoint
async function testGetMediaById() {
    if (!createdMediaId) {
        logTest('Get Media by ID', false, 'No media ID available for testing');
        return false;
    }

    try {
        const response = await axios.get(`${BASE_URL}/api/admin/media/${createdMediaId}`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        if (response.data.success) {
            logTest('Get Media by ID', true, 'Successfully retrieved media by ID', {
                id: response.data.data._id,
                title: response.data.data.title
            });
            return true;
        } else {
            logTest('Get Media by ID', false, 'Failed to retrieve media by ID');
            return false;
        }
    } catch (error) {
        logTest('Get Media by ID', false, `Get by ID failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Test update media endpoint
async function testUpdateMedia() {
    if (!createdMediaId) {
        logTest('Update Media', false, 'No media ID available for testing');
        return false;
    }

    try {
        const updateData = {
            title: 'Updated Test Video',
            description: 'This is an updated test video',
            metadata: {
                duration: 150,
                resolution: '1920x1080',
                updated: true
            }
        };

        const response = await axios.put(`${BASE_URL}/api/admin/media/${createdMediaId}`, updateData, {
            headers: {
                'Authorization': `Bearer ${adminToken}`,
                'Content-Type': 'application/json'
            }
        });

        if (response.data.success) {
            logTest('Update Media', true, 'Successfully updated media record', {
                id: response.data.data._id,
                title: response.data.data.title
            });
            return true;
        } else {
            logTest('Update Media', false, 'Failed to update media record');
            return false;
        }
    } catch (error) {
        logTest('Update Media', false, `Update failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Test toggle media status endpoint
async function testToggleMediaStatus() {
    if (!createdMediaId) {
        logTest('Toggle Media Status', false, 'No media ID available for testing');
        return false;
    }

    try {
        const response = await axios.patch(`${BASE_URL}/api/admin/media/${createdMediaId}/toggle-status`, {}, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        if (response.data.success) {
            logTest('Toggle Media Status', true, 'Successfully toggled media status', {
                id: response.data.data._id,
                isActive: response.data.data.isActive
            });
            return true;
        } else {
            logTest('Toggle Media Status', false, 'Failed to toggle media status');
            return false;
        }
    } catch (error) {
        logTest('Toggle Media Status', false, `Toggle failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Test random media endpoint
async function testRandomMedia() {
    try {
        const response = await axios.get(`${BASE_URL}/api/admin/media/random?type=video`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        if (response.data.success) {
            logTest('Random Media', true, 'Successfully retrieved random media', {
                type: response.data.data?.type || 'No media found',
                title: response.data.data?.title || 'N/A'
            });
            return true;
        } else {
            logTest('Random Media', false, 'Failed to retrieve random media');
            return false;
        }
    } catch (error) {
        logTest('Random Media', false, `Random media failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Test delete media endpoint
async function testDeleteMedia() {
    if (!createdMediaId) {
        logTest('Delete Media', false, 'No media ID available for testing');
        return false;
    }

    try {
        const response = await axios.delete(`${BASE_URL}/api/admin/media/${createdMediaId}`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        if (response.data.success) {
            logTest('Delete Media', true, 'Successfully deleted media record');
            return true;
        } else {
            logTest('Delete Media', false, 'Failed to delete media record');
            return false;
        }
    } catch (error) {
        logTest('Delete Media', false, `Delete failed: ${error.response?.data?.message || error.message}`);
        return false;
    }
}

// Main test runner
async function runTests() {
    console.log('🚀 Starting Media Admin Endpoints Tests\n');
    console.log(`Base URL: ${BASE_URL}`);
    console.log(`Admin Email: ${ADMIN_EMAIL}\n`);

    let passedTests = 0;
    let totalTests = 0;

    const tests = [
        { name: 'Admin Login', fn: testAdminLogin },
        { name: 'Media Upload', fn: testMediaUpload },
        { name: 'Media Statistics', fn: testMediaStatistics },
        { name: 'Create Media', fn: testCreateMedia },
        { name: 'List Media', fn: testListMedia },
        { name: 'Get Media by ID', fn: testGetMediaById },
        { name: 'Update Media', fn: testUpdateMedia },
        { name: 'Toggle Media Status', fn: testToggleMediaStatus },
        { name: 'Random Media', fn: testRandomMedia },
        { name: 'Delete Media', fn: testDeleteMedia }
    ];

    for (const test of tests) {
        totalTests++;
        try {
            const result = await test.fn();
            if (result) passedTests++;
        } catch (error) {
            logTest(test.name, false, `Unexpected error: ${error.message}`);
        }
        
        // Add delay between tests
        await new Promise(resolve => setTimeout(resolve, 500));
    }

    console.log('📊 Test Results Summary');
    console.log('========================');
    console.log(`Total Tests: ${totalTests}`);
    console.log(`Passed: ${passedTests}`);
    console.log(`Failed: ${totalTests - passedTests}`);
    console.log(`Success Rate: ${((passedTests / totalTests) * 100).toFixed(2)}%`);

    if (passedTests === totalTests) {
        console.log('\n🎉 All tests passed! Media admin endpoints are working correctly.');
    } else {
        console.log('\n⚠️  Some tests failed. Please check the error messages above.');
    }
}

// Run tests if this file is executed directly
if (require.main === module) {
    runTests().catch(error => {
        console.error('❌ Test runner failed:', error.message);
        process.exit(1);
    });
}

module.exports = {
    runTests,
    testAdminLogin,
    testMediaUpload,
    testMediaStatistics,
    testCreateMedia,
    testListMedia,
    testGetMediaById,
    testUpdateMedia,
    testToggleMediaStatus,
    testRandomMedia,
    testDeleteMedia
};