/**
 * RevenueCat Transaction Controller
 * Handles RevenueCat transaction-related operations
 */

const RevenueCatTransactionService = require('../services/revenueCatTransactionService');
const Purchase = require('../models/Purchase');

/**
 * Fetch transactions from RevenueCat and store them in the database
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */

exports.syncTransactions = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const fetchAll = req.query.fetchAll === 'true'; // Check if fetchAll is true
    let start_from = req.query.start_from;

    const transactionData = await fetchAndProcessTransactions(limit, fetchAll, start_from);

    if (!transactionData) {
      return res.status(400).json({ error: 'No transaction data received from RevenueCat' });
    }

    // Return results
    res.json({
      success: true,
      message: 'Transactions synced successfully'
    });
  } catch (error) {
    console.error('Error syncing RevenueCat transactions:', error);
    res.status(500).json({ 
      error: 'Error syncing RevenueCat transactions', 
      message: error.message 
    });
  }
};

async function fetchAndProcessTransactions(limit, fetchAll, start_from) {
  let transactionData;
  if (fetchAll) {
    do {
      // Fetch transactions from RevenueCat
      transactionData = await RevenueCatTransactionService.fetchTransactions({
        limit,
        start_from
      });


      if (!transactionData || !transactionData.transactions) {
        return null;
      }

      // Process each transaction and save to database
      await processTransactions(transactionData.transactions);

      // Update start_from for the next iteration
      start_from = transactionData.last_purchase_ms;
    } while (transactionData.transactions.length > 0);
  } else {
    // Fetch transactions from RevenueCat without looping
    transactionData = await RevenueCatTransactionService.fetchTransactions({
      limit,
      start_from
    });

    if (!transactionData || !transactionData.transactions) {
      return null;
    }

    // Process each transaction and save to database
    await processTransactions(transactionData.transactions);
  }
  return transactionData;
}


exports.fetchAndProcessTransactions = async function fetchAndProcessTransactions(limit, fetchAll, start_from) {
  let transactionData;
  if (fetchAll) {
    do {
      // Fetch transactions from RevenueCat
      transactionData = await RevenueCatTransactionService.fetchTransactions({
        limit,
        start_from
      });

      if (!transactionData || !transactionData.transactions) {
        return null;
      }

      // Process each transaction and save to database
      await processTransactions(transactionData.transactions);

      // Update start_from for the next iteration
      start_from = transactionData.last_purchase_ms;
    } while (transactionData.transactions.length > 0);
  } else {
    // Fetch transactions from RevenueCat without looping
    transactionData = await RevenueCatTransactionService.fetchTransactions({
      limit,
      start_from
    });

    if (!transactionData || !transactionData.transactions) {
      return null;
    }

    // Process each transaction and save to database
    await processTransactions(transactionData.transactions);
  }
  return transactionData;
}

async function processTransactions(transactions) {
  for (const transaction of transactions) {
    try {
      // Skip transactions that were refunded and have zero revenue
      if (transaction.app.id == process.env.REVENUECAT_PROJECT_ID) {
        await Purchase.createFromRevenueCatTransaction(transaction);
      }
    } catch (error) {
      console.error(`Error processing transaction ${transaction.store_transaction_identifier}:`, error);
    }
  }
}

/**
 * Get transaction statistics
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
exports.getTransactionStats = async (req, res) => {
  try {
    // Get date range from query parameters
    const startDate = req.query.startDate ? new Date(req.query.startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // Default to last 30 days
    const endDate = req.query.endDate ? new Date(req.query.endDate) : new Date();
    
    // Get total revenue
    const totalRevenue = await Purchase.aggregate([
      {
        $match: {
          purchaseDate: { $gte: startDate, $lte: endDate },
          wasRefunded: { $ne: true }
        }
      },
      {
        $group: {
          _id: null,
          total: { $sum: '$revenue' }
        }
      }
    ]);
    
    // Get revenue by product
    const revenueByProduct = await Purchase.aggregate([
      {
        $match: {
          purchaseDate: { $gte: startDate, $lte: endDate },
          wasRefunded: { $ne: true }
        }
      },
      {
        $group: {
          _id: '$productId',
          total: { $sum: '$revenue' },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { total: -1 }
      }
    ]);
    
    // Get revenue by app
    const revenueByApp = await Purchase.aggregate([
      {
        $match: {
          purchaseDate: { $gte: startDate, $lte: endDate },
          wasRefunded: { $ne: true }
        }
      },
      {
        $group: {
          _id: { appId: '$appId', appName: '$appName' },
          total: { $sum: '$revenue' },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { total: -1 }
      }
    ]);
    
    // Get revenue by country
    const revenueByCountry = await Purchase.aggregate([
      {
        $match: {
          purchaseDate: { $gte: startDate, $lte: endDate },
          wasRefunded: { $ne: true }
        }
      },
      {
        $group: {
          _id: '$subscriberCountryCode',
          total: { $sum: '$revenue' },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { total: -1 }
      }
    ]);
    
    // Get daily revenue
    const dailyRevenue = await Purchase.aggregate([
      {
        $match: {
          purchaseDate: { $gte: startDate, $lte: endDate },
          wasRefunded: { $ne: true }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$purchaseDate' },
            month: { $month: '$purchaseDate' },
            day: { $dayOfMonth: '$purchaseDate' }
          },
          total: { $sum: '$revenue' },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 }
      }
    ]);
    
    // Format daily revenue for chart display
    const formattedDailyRevenue = dailyRevenue.map(item => ({
      date: new Date(item._id.year, item._id.month - 1, item._id.day).toISOString().split('T')[0],
      revenue: item.total,
      count: item.count
    }));
    
    res.json({
      totalRevenue: totalRevenue.length > 0 ? totalRevenue[0].total : 0,
      revenueByProduct,
      revenueByApp: revenueByApp.map(item => ({
        appId: item._id.appId,
        appName: item._id.appName,
        total: item.total,
        count: item.count
      })),
      revenueByCountry,
      dailyRevenue: formattedDailyRevenue,
      dateRange: {
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString()
      }
    });
  } catch (error) {
    console.error('Error getting transaction stats:', error);
    res.status(500).json({ 
      error: 'Error getting transaction stats', 
      message: error.message 
    });
  }
};

/**
 * Get recent transactions
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
exports.getRecentTransactions = async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    
    const transactions = await Purchase.find({ wasRefunded: { $ne: true } })
      .sort({ purchaseDate: -1 })
      .limit(limit);
    
    res.json(transactions);
  } catch (error) {
    console.error('Error getting recent transactions:', error);
    res.status(500).json({ 
      error: 'Error getting recent transactions', 
      message: error.message 
    });
  }
}; 