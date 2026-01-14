/**
 * Purchase Controller
 * Handles purchase-related API endpoints
 */

const Purchase = require('../models/Purchase');

/**
 * Get all purchases with pagination
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
exports.getAllPurchases = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 20;
        const offset = parseInt(req.query.offset) || 0;
        const sortBy = req.query.sortBy || 'purchaseDate';
        const order = req.query.order === 'asc' ? 1 : -1;
        
        // Build filter object based on query parameters
        const filter = {};
        
        // Add filters if provided
        if (req.query.deviceId) {
            filter.deviceId = req.query.deviceId;
        }
        
        if (req.query.productId) {
            filter.productId = req.query.productId;
        }
        
        if (req.query.type) {
            filter.type = req.query.type;
        }
        
        // if (req.query.isRenewable !== undefined) {
        //     filter.isRenewable = req.query.isRenewable === 'true';
        // }
        
        // Date range filter
        if (req.query.startDate || req.query.endDate) {
            filter.purchaseDate = {};
            
            if (req.query.startDate) {
                filter.purchaseDate.$gte = new Date(req.query.startDate);
            }
            
            if (req.query.endDate) {
                filter.purchaseDate.$lte = new Date(req.query.endDate);
            }
        }
        
        // Get purchases with pagination
        const purchases = await Purchase.find(filter)
            .sort({ [sortBy]: order })
            .skip(offset)
            .limit(limit);
            
        // Get total count for pagination
        const totalCount = await Purchase.countDocuments(filter);
    
        res.json({
            purchases,
            totalCount,
            pagination: {
                limit,
                offset,
                hasMore: offset + purchases.length < totalCount
            }
        });
    } catch (error) {
        console.error('Error fetching purchases:', error);
        res.status(500).json({ error: 'Error fetching purchases' });
    }
};

/**
 * Get purchase by ID
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
exports.getPurchaseById = async (req, res) => {
    try {
        const purchase = await Purchase.findById(req.params.id);
        
        if (!purchase) {
            return res.status(404).json({ error: 'Purchase not found' });
        }
        
        res.json(purchase);
    } catch (error) {
        console.error('Error fetching purchase:', error);
        res.status(500).json({ error: 'Error fetching purchase' });
    }
};

/**
 * Search purchases
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
exports.searchPurchases = async (req, res) => {
    try {
        const { query } = req.query;
        
        if (!query) {
            return res.status(400).json({ error: 'Search query is required' });
        }
        
        const purchases = await Purchase.find({
            $or: [
                { deviceId: { $regex: query, $options: 'i' } },
                { productId: { $regex: query, $options: 'i' } },
                { transactionId: { $regex: query, $options: 'i' } }
            ]
        }).sort({ purchaseDate: -1 });
        
        res.json(purchases);
    } catch (error) {
        console.error('Error searching purchases:', error);
        res.status(500).json({ error: 'Error searching purchases' });
    }
}; 