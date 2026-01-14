const express = require('express');
const admin = require('firebase-admin');
const router = express.Router();

/**
 * Firebase Remote Config yönetimi için endpoint'ler
 */

/**
 * GET /getRemoteConfig
 * Firebase Remote Config template'ini getirir
 */
router.get('/getRemoteConfig', async (req, res, next) => {
    try {
        const remoteConfig = admin.remoteConfig();
        const template = await remoteConfig.getTemplate();
        
        return res.status(200).json({ 
            success: true, 
            data: template.parameters 
        });
    } catch (err) {
        console.error('Unable to get template');
        console.error(err);
        
        return res.status(500).json({ 
            success: false, 
            error: 'Remote Config template alınamadı',
            details: err.message 
        });
    }
});

/**
 * POST /postRemoteConfig
 * Firebase Remote Config template'ini günceller
 * Body: { data: { parameterName: { defaultValue: { value: "..." } } } }
 */
router.post('/postRemoteConfig', async (req, res, next) => {
    try {
        const remoteConfig = admin.remoteConfig();
        
        // Mevcut template'i al
        const template = await remoteConfig.getTemplate();
        
        // Template'i kopyala ve yeni parametreleri ekle
        const templateData = JSON.parse(JSON.stringify(template));
        templateData.parameters = req.body.data;
        
        // Template'i yayınla
        const updatedTemplate = await remoteConfig.publishTemplate(templateData);
        
  
        
        return res.status(200).json({ 
            success: true, 
            data: updatedTemplate.parameters 
        });
        
    } catch (err) {
        console.error('Unable to publish template.');
        console.error(err);
        
        return res.status(500).json({ 
            success: false, 
            error: 'Remote Config template yayınlanamadı',
            details: err.message 
        });
    }
});

/**
 * GET /getRemoteConfigVersion
 * Mevcut Remote Config versiyonunu getirir
 */
router.get('/getRemoteConfigVersion', async (req, res, next) => {
    try {
        const remoteConfig = admin.remoteConfig();
        const template = await remoteConfig.getTemplate();
        
        return res.status(200).json({ 
            success: true, 
            data: {
                version: template.version,
                etag: template.etag,
                updateTime: template.updateTime,
                updateUser: template.updateUser
            }
        });
    } catch (err) {
        console.error('Unable to get template version');
        console.error(err);
        
        return res.status(500).json({ 
            success: false, 
            error: 'Remote Config versiyon bilgisi alınamadı',
            details: err.message 
        });
    }
});

module.exports = router;