const axios = require('axios');
const crypto = require('crypto');

class FacebookService {
    constructor() {
        this.appId = process.env.FACEBOOK_APP_ID;
        this.appSecret = process.env.FACEBOOK_APP_SECRET;
        this.decryptionKey = process.env.FACEBOOK_INSTALL_REFERRER_DECRYPTION_KEY;
        this.accessToken = process.env.FACEBOOK_MARKETING_API_ACCESS_TOKEN;
        this.adAccountId = process.env.FACEBOOK_AD_ACCOUNT_ID;
        this.apiVersion = 'v18.0';
        this.debug = process.env.FACEBOOK_DEBUG === 'true';
    }

    logDebug(...args) {
        if (this.debug) {
            console.log('[FacebookService]', ...args);
        }
    }

    /**
     * Safely parse JSON that might contain large integers (like Facebook IDs)
     * by converting them to strings before parsing.
     * @param {string} jsonStr - JSON string to parse
     * @returns {object} Parsed object with large integers as strings
     */
    safeJSONParse(jsonStr) {
        if (!jsonStr) return null;
        try {
            // Regex to find large integers (15+ digits) and quote them
            // Pattern: looks for : followed by whitespace and 15+ digits, 
            // ensuring it's not already quoted or part of a string.
            // This is a heuristic and assumes standard JSON formatting.
            const safeStr = jsonStr.replace(/:\s*([0-9]{15,})/g, ': "$1"');
            return JSON.parse(safeStr);
        } catch (error) {
            console.error('Error in safeJSONParse:', error);
            // Fallback to standard parse if replacement fails (though unlikely)
            return JSON.parse(jsonStr);
        }
    }

    /**
     * Parse install referrer string and extract Facebook attribution data
     * @param {string} referrerString - Raw install referrer string
     * @returns {object} Parsed referrer data
     */
    parseInstallReferrer(referrerString) {
        try {
            const params = new URLSearchParams(referrerString);
            const utmSource = params.get('utm_source');
            const utmCampaign = params.get('utm_campaign');
            const utmContent = params.get('utm_content');

            if (!utmContent) {
                return {
                    success: false,
                    error: 'No utm_content found in referrer',
                    raw: referrerString,
                };
            }

            // Parse the JSON content safely
            const contentData = this.safeJSONParse(decodeURIComponent(utmContent));

            return {
                success: true,
                utmSource,
                utmCampaign,
                appId: contentData.app,
                timestamp: contentData.t,
                encryptedData: contentData.source?.data,
                nonce: contentData.source?.nonce,
                raw: referrerString,
            };
        } catch (error) {
            console.error('Error parsing install referrer:', error);
            return {
                success: false,
                error: error.message,
                raw: referrerString,
            };
        }
    }

    /**
     * Decrypt Facebook install referrer data using AES-GCM-256
     * Accepts payloads encoded as hex or base64 (URL-safe supported)
     * @param {string} encrypted - Encrypted data as hex or base64 string
     * @param {string} nonce - Nonce as hex or base64 string
     * @param {string} keyInput - Decryption key as hex or base64 string (optional, uses env var if not provided)
     * @returns {object} Decrypted attribution data
     */
    decryptInstallReferrer(encrypted, nonce, keyInput = null) {
        try {
            const keyStr = (keyInput || this.decryptionKey || '').trim();

            if (!keyStr) {
                throw new Error('Decryption key not configured');
            }

            const isHex = (s) => /^[0-9a-fA-F]+$/.test(s);
            const toBuffer = (s) => {
                const val = (s || '').trim();
                if (!val) return Buffer.alloc(0);
                if (isHex(val)) return Buffer.from(val, 'hex');
                const b64 = val.replace(/-/g, '+').replace(/_/g, '/');
                const pad = b64.length % 4;
                const padded = pad ? b64 + '='.repeat(4 - pad) : b64;
                return Buffer.from(padded, 'base64');
            };

            // Normalize key: prefer hex (including sanitized hex-only), then fall back to base64
            let keyBuf;
            const hexOnly = keyStr.replace(/[^0-9a-fA-F]/g, '');
            if (hexOnly.length >= 64 && hexOnly.length % 2 === 0) {
                keyBuf = Buffer.from(hexOnly.slice(0, 64), 'hex');
            } else if (isHex(keyStr)) {
                keyBuf = Buffer.from(keyStr, 'hex');
            } else {
                // Try base64 as a last resort
                try {
                    keyBuf = toBuffer(keyStr);
                } catch (_) {
                    throw new Error('Invalid decryption key format');
                }
            }

            if (keyBuf.length !== 32) {
                throw new Error('Decryption key must be 32 bytes for AES-256-GCM');
            }

            // Normalize encrypted payload and nonce
            const encryptedBuf = toBuffer(encrypted);
            const nonceBuf = toBuffer(nonce);

            if (encryptedBuf.length < 17) {
                throw new Error('Encrypted payload too short');
            }
            if (![12, 16].includes(nonceBuf.length)) {
                // Facebook typically uses 12-byte nonce for GCM; allow 16 for safety
                throw new Error('Invalid nonce length');
            }

            // AES-GCM uses the last 16 bytes as the auth tag
            const authTagLength = 16;
            const ciphertext = encryptedBuf.slice(0, encryptedBuf.length - authTagLength);
            const authTag = encryptedBuf.slice(encryptedBuf.length - authTagLength);

            const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, nonceBuf);
            decipher.setAuthTag(authTag);

            let decrypted = decipher.update(ciphertext);
            decrypted = Buffer.concat([decrypted, decipher.final()]);

            const result = this.safeJSONParse(decrypted.toString('utf8'));

            return { success: true, data: result };
        } catch (error) {
            console.error('Error decrypting install referrer:', error);
            return { success: false, error: error.message };
        }
    }

    /**
     * Process complete install referrer: parse and decrypt
     * @param {string} referrerString - Raw install referrer string
     * @returns {object} Complete attribution data
     */
    async processInstallReferrer(referrerString) {
        console.log('DEBUG: processInstallReferrer called');
        // Parse the referrer
        const parsed = this.parseInstallReferrer(referrerString);

        if (!parsed.success) {
            return parsed;
        }

        // If no encrypted data, return parsed data
        if (!parsed.encryptedData || !parsed.nonce) {
            return {
                success: true,
                parsed,
                decrypted: null,
                message: 'No encrypted attribution data found',
            };
        }

        // Decrypt the attribution data
        let decrypted = this.decryptInstallReferrer(
            parsed.encryptedData,
            parsed.nonce
        );

        // Check for nested encryption (Facebook sometimes wraps the encrypted data inside another source object)
        console.log('DEBUG: Checking for nested encryption...');
        console.log('DEBUG: decrypted.success:', decrypted.success);
        console.log('DEBUG: decrypted.data type:', typeof decrypted.data);
        if (decrypted.data) {
             console.log('DEBUG: decrypted.data keys:', Object.keys(decrypted.data));
             if (decrypted.data.source) {
                 console.log('DEBUG: decrypted.data.source keys:', Object.keys(decrypted.data.source));
             }
        }

        if (decrypted.success && decrypted.data && decrypted.data.source && decrypted.data.source.data && decrypted.data.source.nonce) {
            console.log('DEBUG: Entering nested decryption block');
            this.logDebug('Nested encryption detected, attempting to decrypt...');
            const nestedDecrypted = this.decryptInstallReferrer(
                decrypted.data.source.data,
                decrypted.data.source.nonce
            );

            if (nestedDecrypted.success) {
                this.logDebug('Nested decryption successful');
                decrypted = nestedDecrypted;
            } else {
                this.logDebug('Nested decryption failed', nestedDecrypted.error);
                console.error('Nested decryption failed:', nestedDecrypted.error);
            }
        }

        return {
            success: decrypted.success,
            parsed,
            decrypted: decrypted.data,
            error: decrypted.error,
        };
    }

    /**
     * Fetch campaigns from Facebook Marketing API
     * @param {string} adAccountId - Ad account ID (optional, uses env var if not provided)
     * @returns {array} Array of campaign objects
     */
    async fetchCampaigns(adAccountId = null) {
        try {
            const accountId = adAccountId || this.adAccountId;

            if (!accountId) {
                throw new Error('Ad account ID not configured');
            }

            if (!this.accessToken) {
                throw new Error('Facebook access token not configured');
            }

            const url = `https://graph.facebook.com/${this.apiVersion}/${accountId}/campaigns`;
            this.logDebug('fetchCampaigns GET', url, {
                fields: 'id,name,status,effective_status,objective,account_id',
                limit: 100,
                filtering: [{ field: 'effective_status', operator: 'IN', value: ['ACTIVE'] }],
            });

            const response = await axios.get(url, {
                params: {
                    access_token: this.accessToken,
                    fields: 'id,name,status,effective_status,objective,account_id',
                    limit: 100,
                    filtering: JSON.stringify([
                        { field: 'effective_status', operator: 'IN', value: ['ACTIVE'] }
                    ]),
                },
            });

            this.logDebug('fetchCampaigns response count', response.data?.data?.length || 0);
            if (response.data?.data?.length) {
                this.logDebug('fetchCampaigns sample', response.data.data[0]);
            }

            return {
                success: true,
                campaigns: response.data.data || [],
                paging: response.data.paging,
            };
        } catch (error) {
            this.logDebug('fetchCampaigns error', error.response?.data || error.message);
            console.error('Error fetching campaigns from Facebook:', error.response?.data || error.message);
            return {
                success: false,
                error: error.response?.data?.error?.message || error.message,
            };
        }
    }

    /**
     * Get campaign insights for a specific date range
     * @param {string} campaignId
     * @param {string} startDate - YYYY-MM-DD
     * @param {string} endDate - YYYY-MM-DD
     */
    async getCampaignInsightsForPeriod(campaignId, startDate, endDate) {
        try {
            const timeRange = JSON.stringify({
                since: startDate,
                until: endDate,
            });

            const fields = 'spend,impressions,clicks,reach,cpc,cpm,ctr,inline_link_clicks,unique_clicks,actions,action_values,outbound_clicks,unique_outbound_clicks';
            const url = `https://graph.facebook.com/${this.apiVersion}/${campaignId}/insights`;

            const response = await axios.get(url, {
                params: {
                    access_token: this.accessToken,
                    time_range: timeRange,
                    fields,
                    action_breakdowns: 'action_type',
                    filtering: JSON.stringify([
                        {
                            field: 'action_type',
                            operator: 'IN',
                            value: ['omni_purchase', 'purchase', 'mobile_app_install', 'app_install', 'install']
                        }
                    ]),
                },
            });

            const insights = response.data.data?.[0];
            if (!insights) {
                return {
                    success: true,
                    insights: {
                        spend: 0,
                        impressions: 0,
                        clicks: 0,
                        reach: 0,
                        ctr: 0,
                        fb_purchases: 0,
                        fb_installs: 0,
                    }
                };
            }

            const actions = Array.isArray(insights.actions) ? insights.actions : [];
            const purchaseAction = actions.find(a => a.action_type === 'offsite_conversion.purchase' || a.action_type === 'purchase');
            const installAction = actions.find(a => a.action_type === 'mobile_app_install' || a.action_type === 'app_install' || a.action_type === 'install');

            return {
                success: true,
                insights: {
                    spend: parseFloat(insights.spend || 0),
                    impressions: parseInt(insights.impressions || 0),
                    clicks: parseInt(insights.clicks || 0),
                    reach: parseInt(insights.reach || 0),
                    ctr: parseFloat(insights.ctr || 0),
                    fb_purchases: purchaseAction ? parseInt(purchaseAction.value || 0) : 0,
                    fb_installs: installAction ? parseInt(installAction.value || 0) : 0,
                },
            };
        } catch (error) {
            console.error(`Error fetching insights for campaign ${campaignId}:`, error.message);
            return {
                success: false,
                error: error.message,
            };
        }
    }

    /**
     * Fetch insights for a specific campaign (internal/sync use)
     * @param {string} campaignId - Campaign ID
     * @param {object} options - Options for date range and metrics
     * @returns {object} Campaign insights data
     */
    async fetchCampaignInsights(campaignId, options = {}) {
        try {
            if (!this.accessToken) {
                throw new Error('Facebook access token not configured');
            }

            const {
                datePresets = ['last_30d', 'last_90d', 'last_year'],
                fields = 'spend,impressions,clicks,reach,cpc,cpm,ctr,actions,action_values,inline_link_clicks,unique_clicks,outbound_clicks,unique_outbound_clicks',
            } = options;

            const url = `https://graph.facebook.com/${this.apiVersion}/${campaignId}/insights`;

            let lastError = null;
            this.logDebug('fetchCampaignInsights start', { campaignId, fields, datePresets });

            for (const preset of datePresets) {
                try {
                    this.logDebug('fetchCampaignInsights try preset', preset);
                    const response = await axios.get(url, {
                        params: {
                            access_token: this.accessToken,
                            date_preset: preset,
                            fields,
                            action_breakdowns: 'action_type',
                            filtering: JSON.stringify([
                                {
                                    field: 'action_type',
                                    operator: 'IN',
                                    value: ['omni_purchase','purchase','mobile_app_install','app_install','install']
                                }
                            ]),
                        },
                    });

                    const insights = response.data.data?.[0];
                    this.logDebug('fetchCampaignInsights preset response', preset, insights || response.data);
                    if (insights) {
                        const actions = Array.isArray(insights.actions) ? insights.actions : [];
                        const actionValues = Array.isArray(insights.action_values) ? insights.action_values : [];
                        const purchaseAction = actions.find(a => a.action_type === 'offsite_conversion.purchase' || a.action_type === 'purchase');
                        const installAction = actions.find(a => a.action_type === 'mobile_app_install' || a.action_type === 'app_install' || a.action_type === 'install');
                        const purchaseValueRow = actionValues.find(a => a.action_type === 'offsite_conversion.purchase' || a.action_type === 'purchase');
                        const outboundClicksRow = Array.isArray(insights.outbound_clicks)
                            ? insights.outbound_clicks.find(o => o.action_type === 'outbound_click')
                            : null;
                        const uniqueOutboundClicksRow = Array.isArray(insights.unique_outbound_clicks)
                            ? insights.unique_outbound_clicks.find(o => o.action_type === 'outbound_click')
                            : null;
                        return {
                            success: true,
                            insights: {
                                spend: parseFloat(insights.spend || 0),
                                impressions: parseInt(insights.impressions || 0),
                                clicks: parseInt(insights.clicks || 0),
                                reach: parseInt(insights.reach || 0),
                                cpc: parseFloat(insights.cpc || 0),
                                cpm: parseFloat(insights.cpm || 0),
                                ctr: parseFloat(insights.ctr || 0),
                                inline_link_clicks: parseInt(insights.inline_link_clicks || 0),
                                unique_clicks: parseInt(insights.unique_clicks || 0),
                                outbound_clicks: parseInt(outboundClicksRow?.value || insights.outbound_clicks || 0),
                                unique_outbound_clicks: parseInt(uniqueOutboundClicksRow?.value || insights.unique_outbound_clicks || 0),
                                fb_purchases: purchaseAction ? parseInt(purchaseAction.value || 0) : 0,
                                fb_purchase_value: purchaseValueRow ? parseFloat(purchaseValueRow.value || 0) : 0,
                                fb_installs: installAction ? parseInt(installAction.value || 0) : 0,
                                date_start: insights.date_start,
                                date_stop: insights.date_stop,
                            },
                        };
                    }
                } catch (err) {
                    lastError = err.response?.data?.error?.message || err.message;
                    this.logDebug('fetchCampaignInsights preset error', preset, lastError);
                }
            }

            try {
                const until = new Date();
                const since = new Date();
                since.setDate(until.getDate() - 365);
                const timeRange = JSON.stringify({
                    since: since.toISOString().slice(0, 10),
                    until: until.toISOString().slice(0, 10),
                });

                this.logDebug('fetchCampaignInsights fallback time_range', timeRange);
                const response = await axios.get(url, {
                    params: {
                        access_token: this.accessToken,
                        time_range: timeRange,
                        fields,
                        action_breakdowns: 'action_type',
                        filtering: JSON.stringify([
                            {
                                field: 'action_type',
                                operator: 'IN',
                                value: ['omni_purchase','purchase','mobile_app_install','app_install','install']
                            }
                        ]),
                    },
                });

                const insights = response.data.data?.[0] || {};
                this.logDebug('fetchCampaignInsights time_range response', insights || response.data);
                const actions = Array.isArray(insights.actions) ? insights.actions : [];
                const actionValues = Array.isArray(insights.action_values) ? insights.action_values : [];
                const purchaseAction = actions.find(a => a.action_type === 'offsite_conversion.purchase' || a.action_type === 'purchase');
                const installAction = actions.find(a => a.action_type === 'mobile_app_install' || a.action_type === 'app_install' || a.action_type === 'install');
                const purchaseValueRow = actionValues.find(a => a.action_type === 'offsite_conversion.purchase' || a.action_type === 'purchase');
                const outboundClicksRow = Array.isArray(insights.outbound_clicks)
                    ? insights.outbound_clicks.find(o => o.action_type === 'outbound_click')
                    : null;
                const uniqueOutboundClicksRow = Array.isArray(insights.unique_outbound_clicks)
                    ? insights.unique_outbound_clicks.find(o => o.action_type === 'outbound_click')
                    : null;
                return {
                    success: true,
                    insights: {
                        spend: parseFloat(insights.spend || 0),
                        impressions: parseInt(insights.impressions || 0),
                        clicks: parseInt(insights.clicks || 0),
                        reach: parseInt(insights.reach || 0),
                        cpc: parseFloat(insights.cpc || 0),
                        cpm: parseFloat(insights.cpm || 0),
                        ctr: parseFloat(insights.ctr || 0),
                        inline_link_clicks: parseInt(insights.inline_link_clicks || 0),
                        unique_clicks: parseInt(insights.unique_clicks || 0),
                        outbound_clicks: parseInt(outboundClicksRow?.value || insights.outbound_clicks || 0),
                        unique_outbound_clicks: parseInt(uniqueOutboundClicksRow?.value || insights.unique_outbound_clicks || 0),
                        fb_purchases: purchaseAction ? parseInt(purchaseAction.value || 0) : 0,
                        fb_purchase_value: purchaseValueRow ? parseFloat(purchaseValueRow.value || 0) : 0,
                        fb_installs: installAction ? parseInt(installAction.value || 0) : 0,
                        date_start: insights.date_start,
                        date_stop: insights.date_stop,
                    },
                };
            } catch (err) {
                this.logDebug('fetchCampaignInsights time_range error', err.response?.data || err.message);
                return {
                    success: false,
                    error: lastError || err.response?.data?.error?.message || err.message,
                };
            }
        } catch (error) {
            this.logDebug('fetchCampaignInsights fatal error', error.message);
            return {
                success: false,
                error: error.message,
            };
        }
    }



    /**
     * Fetch Ad Sets for a campaign
     * @param {string} campaignId
     * @returns {Promise<Array>} Array of ad sets
     */
    async fetchAdSets(campaignId) {
        try {
            const url = `https://graph.facebook.com/${this.apiVersion}/${campaignId}/adsets`;
            const fields = 'id,name,status,start_time,end_time,updated_time';
            
            const response = await axios.get(url, {
                params: {
                    access_token: this.accessToken,
                    fields,
                    limit: 50,
                },
            });

            return response.data.data?.map(adSet => ({
                id: adSet.id,
                name: adSet.name,
                status: adSet.status,
                startTime: adSet.start_time ? new Date(adSet.start_time) : null,
                endTime: adSet.end_time ? new Date(adSet.end_time) : null,
                updatedTime: adSet.updated_time ? new Date(adSet.updated_time) : null,
            })) || [];
        } catch (error) {
            console.error(`Error fetching ad sets for campaign ${campaignId}:`, error.message);
            return [];
        }
    }

    /**
     * Fetch Ads for a campaign
     * @param {string} campaignId
     * @returns {Promise<Array>} Array of ads
     */
    async fetchAds(campaignId) {
        try {
            const url = `https://graph.facebook.com/${this.apiVersion}/${campaignId}/ads`;
            const fields = 'id,name,adset_id,status,created_time,updated_time';
            
            const response = await axios.get(url, {
                params: {
                    access_token: this.accessToken,
                    fields,
                    limit: 100,
                },
            });

            return response.data.data?.map(ad => ({
                id: ad.id,
                name: ad.name,
                adSetId: ad.adset_id,
                status: ad.status,
                createdTime: ad.created_time ? new Date(ad.created_time) : null,
                updatedTime: ad.updated_time ? new Date(ad.updated_time) : null,
            })) || [];
        } catch (error) {
            console.error(`Error fetching ads for campaign ${campaignId}:`, error.message);
            return [];
        }
    }

    /**
     * Sync all campaigns from Facebook API to database
     * @returns {object} Sync results
     */
    async syncCampaigns() {
        try {
            const FacebookCampaign = require('../models/FacebookCampaign');

            // Fetch campaigns from Facebook
            const campaignsResult = await this.fetchCampaigns();

            if (!campaignsResult.success) {
                return {
                    success: false,
                    error: campaignsResult.error,
                };
            }

            let campaigns = campaignsResult.campaigns;
            const activeCampaigns = campaigns.filter(c => c.status === 'ACTIVE' || c.effective_status === 'ACTIVE');
            this.logDebug('syncCampaigns campaigns count', campaigns.length, 'active', activeCampaigns.length);
            const syncedCampaigns = [];
            const errors = [];

            // Process each campaign
            for (const campaign of activeCampaigns) {
                try {
                    this.logDebug('syncCampaigns processing campaign', campaign.id, campaign.name);
                    
                    // Fetch details in parallel
                    const [insightsResult, adSets, ads] = await Promise.all([
                        this.fetchCampaignInsights(campaign.id),
                        this.fetchAdSets(campaign.id),
                        this.fetchAds(campaign.id)
                    ]);
                    
                    this.logDebug('syncCampaigns insights result', campaign.id, insightsResult);

                    const campaignData = {
                        ...campaign,
                        ...(insightsResult.success ? insightsResult.insights : {}),
                        adSets,
                        ads
                    };

                    // Create or update in database
                    const dbCampaign = await FacebookCampaign.createOrUpdateFromFacebook(
                        campaignData
                    );

                    // Update attribution metrics from our database
                    await FacebookCampaign.updateCampaignMetrics(campaign.id);

                    syncedCampaigns.push(dbCampaign);
                } catch (error) {
                    this.logDebug('syncCampaigns error for campaign', campaign.id, error.message);
                    console.error(`Error syncing campaign ${campaign.id}:`, error);
                    errors.push({
                        campaignId: campaign.id,
                        error: error.message,
                    });
                }
            }

            // Process attribution for users
            // This matches users with referrers to the synced campaigns
            try {
                this.logDebug('syncCampaigns starting attribution processing');
                const attributionResult = await FacebookCampaign.processUnattributedUsers();
                this.logDebug('syncCampaigns attribution result', attributionResult);
            } catch (attrError) {
                this.logDebug('syncCampaigns attribution error', attrError.message || attrError);
                console.error('Error processing attribution:', attrError);
                // Don't fail the whole sync if attribution fails
            }

            return {
                success: true,
                syncedCount: syncedCampaigns.length,
                errorCount: errors.length,
                campaigns: syncedCampaigns,
                errors,
            };
        } catch (error) {
            console.error('Error in syncCampaigns:', error);
            return {
                success: false,
                error: error.message,
            };
        }
    }
}

module.exports = new FacebookService();
