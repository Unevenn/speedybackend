const PRODUCTS = {
  "speedy_weekly": { credits: 100, boost: 0, type: 'subscription' },
  'speedy_weekly:p1w': { credits: 100, boost: 0, type: 'subscription' },
  'speedy_weekly_discount:p1w': { credits: 100, boost: 0, type: 'subscription' },
  'speedy_weekly_discount': { credits: 100, boost: 0, type: 'subscription' },
  "speedy_monthly": { credits: 200, boost: 0, type: 'subscription' },
  'speedy_monthly:p1m': { credits: 200, boost: 0, type: 'subscription' },
  '500_coin': { credits: 500, boost: 0, type: 'one_time' },
  '1000_coin': { credits: 1000, boost: 0, type: 'one_time' },
  '3000_coin': { credits: 3000, boost: 0, type: 'one_time' },
  '4000_diamond': { credits: 4000, boost: 0, type: 'one_time' },
  '5000_coin': { credits: 5000, boost: 0, type: 'one_time' },
  '8000_coin': { credits: 8000, boost: 0, type: 'one_time' },
  '20000_coin': { credits: 20000, boost: 0, type: 'one_time' },
  '50000_coin': { credits: 50000, boost: 0, type: 'one_time' },
  '100000_coin': { credits: 100000, boost: 0, type: 'one_time' }
};

function getProductInfo(productId) {
  if (!productId || typeof productId !== 'string') return null;
  if (PRODUCTS[productId]) return PRODUCTS[productId];
  const mCoin = /^(\d+)_coin$/.exec(productId);
  if (mCoin) return { credits: parseInt(mCoin[1], 10), boost: 0, type: 'one_time' };
  const m = /^speedy_onetime_(\d+)$/.exec(productId);
  if (m) return { credits: parseInt(m[1], 10), boost: 0, type: 'one_time' };
  return null;
}

module.exports = { PRODUCTS, getProductInfo };