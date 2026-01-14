const express = require('express');
const axios = require('axios');
const User = require('../models/User');
const devPortal = require('../services/spotifyDeveloperPortalService');
const { auth } = require('../middleware/auth');

const router = express.Router();

// Spotify callback endpoint - serves HTML page
router.get('/callback', async (req, res) => {
  try {
    const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta http-equiv="Content-Security-Policy" content="script-src 'self'; object-src 'none';">
        <title>Spotify Connection</title>
        <style>
            body { font-family: Arial, sans-serif; text-align: center; padding: 50px; background: linear-gradient(135deg, #1db954, #191414); color: white; }
            .container { max-width: 600px; margin: 0 auto; }
            .status { padding: 20px; border-radius: 10px; margin: 20px 0; }
            .success { background-color: rgba(29, 185, 84, 0.2); border: 2px solid #1db954; }
            .error { background-color: rgba(231, 76, 60, 0.2); border: 2px solid #e74c3c; }
            .loading { background-color: rgba(52, 152, 219, 0.2); border: 2px solid #3498db; }
            .spinner { border: 4px solid #f3f3f3; border-top: 4px solid #1db954; border-radius: 50%; width: 40px; height: 40px; animation: spin 2s linear infinite; margin: 20px auto; }
            @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
        </style>
    </head>
    <body>
        <div class="container">
            <h1>Spotify Connection</h1>
            <div id="status" class="status loading">
                <div class="spinner"></div>
                <p>Processing your Spotify connection...</p>
            </div>
        </div>
        <script src="/spotify-callback.js"></script>
    </body>
    </html>
    `;
    res.send(html);
  } catch (error) {
    console.error('Callback page error:', error);
    res.status(500).send('Internal server error');
  }
});

// @route   POST /api/spotify/sync
// @desc    Sync Spotify data from client
// @access  Private
router.post('/sync', auth, async (req, res) => {
  try {
    const { accessToken } = req.body;
    const userId = req.user.id;

    console.log('Syncing Spotify data for user:', userId);

    // Prefer provided token; if missing, fallback to stored token
    const userForToken = await User.findById(userId).select('spotifyData');
    if (!userForToken) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    const tokenToUse = accessToken || (userForToken.spotifyData && userForToken.spotifyData.accessToken);
    if (!tokenToUse) {
      return res.status(400).json({ success: false, message: 'Access token is missing. Connect Spotify first.' });
    }

    let topArtists, topTracks, recentlyPlayed;
    try {
      topArtists = await fetchSpotifyTopArtists(tokenToUse, 'medium_term', 20);
      topTracks = await fetchSpotifyTopTracks(tokenToUse, 'medium_term', 20);
      recentlyPlayed = await fetchSpotifyRecentlyPlayed(tokenToUse, 20);
    } catch (spotifyError) {
      console.error('Error fetching Spotify data (sync):', spotifyError.response?.data || spotifyError.message);
      const status = spotifyError.response?.status;
      return res.status(status === 401 || status === 403 ? 400 : 500).json({
        success: false,
        message: 'Failed to fetch Spotify data: ' + (spotifyError.response?.data?.error?.message || spotifyError.message)
      });
    }

    const allGenres = new Set();
    (topArtists || []).forEach(a => {
      if (Array.isArray(a.genres)) {
        a.genres.forEach(g => allGenres.add(g));
      }
    });
    const topGenres = Array.from(allGenres).slice(0, 10);

    const user = await User.findById(userId).select('spotifyData');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const existing = user.spotifyData && typeof user.spotifyData === 'object' ? user.spotifyData : {};
    const updatedSpotifyData = {
      ...existing,
      accessToken: tokenToUse,
      topArtists,
      topTracks,
      recentlyPlayed,
      topGenres,
      lastUpdated: new Date(),
    };

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: { spotifyData: updatedSpotifyData, spotifyConnected: true } },
      { new: true, select: '-password -refreshTokens' }
    );

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    console.log('Successfully synced Spotify data:', {
      userId,
      topArtistsCount: updatedSpotifyData.topArtists?.length || 0,
      topTracksCount: updatedSpotifyData.topTracks?.length || 0,
      topGenresCount: updatedSpotifyData.topGenres?.length || 0,
      recentlyPlayedCount: updatedSpotifyData.recentlyPlayed?.length || 0,
    });

    res.json({
      success: true,
      message: 'Spotify data synced successfully',
      data: {
        topArtistsCount: updatedSpotifyData.topArtists?.length || 0,
        topTracksCount: updatedSpotifyData.topTracks?.length || 0,
        topGenresCount: updatedSpotifyData.topGenres?.length || 0,
        recentlyPlayedCount: updatedSpotifyData.recentlyPlayed?.length || 0,
      }
    });

  } catch (error) {
    console.error('Spotify sync error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error: ' + error.message
    });
  }
});

// @route   POST /api/spotify/dev-portal/ensure-user
// @desc    Ensure user exists in Spotify Developer Portal (list or create)
// @access  Private
router.post('/dev-portal/ensure-user', auth, async (req, res) => {
  try {
    const { email, name, clientId, clientIds } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    try {
      const poolEnv = (process.env.SPOTIFY_DEV_PORTAL_CLIENT_ID_POOL || '').split(',').map(s => s.trim()).filter(Boolean);
      const pool = Array.isArray(clientIds) ? clientIds.filter(Boolean) : (clientIds && typeof clientIds === 'string' ? clientIds.split(',').map(s => s.trim()).filter(Boolean) : poolEnv);
      if (clientId) devPortal.setClientId(clientId);
      if (pool && pool.length > 0) devPortal.setClientIdPool(pool);

      const found = await devPortal.findUserInPool(email, pool);
      if (found.exists) {
        await User.findByIdAndUpdate(
          req.user.id,
          { $set: { 'spotifyData.clientId': found.clientId, spotifyConnected: true } },
          { new: true }
        );
        return res.json({ success: true, exists: true, clientId: found.clientId });
      }

      const displayName = typeof name === 'string' && name.trim().length > 0 ? name.trim() : email.split('@')[0];
      const result = await devPortal.createUserWithPool({ name: displayName, email, clientIds: pool });
      await User.findByIdAndUpdate(
        req.user.id,
        { $set: { 'spotifyData.clientId': result.clientId, spotifyConnected: true } },
        { new: true }
      );
      return res.json({ success: true, exists: false, created: true, clientId: result.clientId, data: result.data });
    } catch (err) {
      console.error('Spotify Developer Portal error:', err.response?.data || err.message || err);
      return res.status(400).json({ success: false, message: 'Developer Portal request failed' });
    }
  } catch (error) {
    console.error('Ensure Dev Portal user error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

router.post('/token', async (req, res) => {
  try {
    const { access_token, token_type, expires_in } = req.body;

    
    if (!access_token) {
      return res.status(400).json({ success: false, message: 'Access token is required' });
    }

    // Get user info from Spotify API to find the user in our database
    let spotifyUser;
    try {
      const userResponse = await axios.get('https://api.spotify.com/v1/me', {
        headers: {
          'Authorization': `Bearer ${access_token}`
        }
      });
      spotifyUser = userResponse.data;
      console.log('Spotify user info:', { id: spotifyUser.id, email: spotifyUser.email });
    } catch (error) {
      console.error('Error fetching Spotify user info:', error.response?.data || error.message);
      return res.status(400).json({ 
        success: false, 
        message: 'Invalid access token or failed to fetch user info' 
      });
    }

    // Find user in our database by Spotify email
    const user = await User.findOne({ email: spotifyUser.email });
    if (!user) {
      return res.status(404).json({ 
        success: false, 
        message: 'User not found. Please make sure you are logged in with the same email.' 
      });
    }

    const userId = user._id;
    console.log('Processing Spotify token for user:', userId);
    
    // Fetch user's Spotify music data
    let topArtists, topTracks, recentlyPlayed;
    
    try {
      // Fetch top artists (medium term - last 6 months)
      topArtists = await fetchSpotifyTopArtists(access_token, 'medium_term', 20);
      console.log(`Fetched ${topArtists.length} top artists`);
      
      // Fetch top tracks (medium term - last 6 months)
      topTracks = await fetchSpotifyTopTracks(access_token, 'medium_term', 20);
      console.log(`Fetched ${topTracks.length} top tracks`);
      
      // Fetch recently played tracks
      recentlyPlayed = await fetchSpotifyRecentlyPlayed(access_token, 20);
      console.log(`Fetched ${recentlyPlayed.length} recently played tracks`);
      
    } catch (spotifyError) {
      console.error('Error fetching Spotify data:', spotifyError.response?.data || spotifyError.message);
      return res.status(400).json({ 
        success: false, 
        message: 'Failed to fetch Spotify data: ' + (spotifyError.response?.data?.error?.message || spotifyError.message)
      });
    }

    // Update user's Spotify data in MongoDB (ensure spotifyData is an object)
    const userForUpdate = await User.findById(userId).select('spotifyData');
    if (!userForUpdate) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const existingData = userForUpdate.spotifyData && typeof userForUpdate.spotifyData === 'object' ? userForUpdate.spotifyData : {};
    const mergedSpotifyData = {
      ...existingData,
      accessToken: access_token,
      tokenType: token_type || 'Bearer',
      expiresIn: expires_in,
      connectedAt: new Date(),
      topArtists,
      topTracks,
      recentlyPlayed,
      lastUpdated: new Date(),
    };

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: { spotifyData: mergedSpotifyData, spotifyConnected: true } },
      { new: true, select: '-password -refreshTokens' }
    );

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    console.log('Successfully updated user Spotify data:', {
      userId,
      topArtistsCount: topArtists.length,
      topTracksCount: topTracks.length,
      recentlyPlayedCount: recentlyPlayed.length
    });

    res.json({ 
      success: true, 
      message: 'Spotify connected and music data saved successfully',
      data: {
        topArtistsCount: topArtists.length,
        topTracksCount: topTracks.length,
        recentlyPlayedCount: recentlyPlayed.length
      }
    });

  } catch (error) {
    console.error('Spotify token endpoint error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Internal server error: ' + error.message 
    });
  }
});

// Spotify API helper functions
async function fetchSpotifyTopArtists(accessToken, timeRange = 'medium_term', limit = 20) {
  try {
    const response = await axios.get('https://api.spotify.com/v1/me/top/artists', {
      headers: {
        'Authorization': `Bearer ${accessToken}`
      },
      params: {
        time_range: timeRange, // short_term, medium_term, long_term
        limit: limit
      }
    });
    
    return response.data.items.map(artist => ({
      id: artist.id,
      name: artist.name,
      genres: artist.genres,
      popularity: artist.popularity,
      followers: artist.followers.total,
      images: artist.images,
      external_urls: artist.external_urls
    }));
  } catch (error) {
    console.error('Error fetching top artists:', error.response?.data || error.message);
    throw error;
  }
}

async function fetchSpotifyTopTracks(accessToken, timeRange = 'medium_term', limit = 20) {
  try {
    const response = await axios.get('https://api.spotify.com/v1/me/top/tracks', {
      headers: {
        'Authorization': `Bearer ${accessToken}`
      },
      params: {
        time_range: timeRange, // short_term, medium_term, long_term
        limit: limit
      }
    });
    
    return response.data.items.map(track => ({
      id: track.id,
      name: track.name,
      artists: track.artists.map(artist => ({
        id: artist.id,
        name: artist.name
      })),
      album: {
        id: track.album.id,
        name: track.album.name,
        images: track.album.images
      },
      popularity: track.popularity,
      duration_ms: track.duration_ms,
      explicit: track.explicit,
      external_urls: track.external_urls
    }));
  } catch (error) {
    console.error('Error fetching top tracks:', error.response?.data || error.message);
    throw error;
  }
}

async function fetchSpotifyRecentlyPlayed(accessToken, limit = 20) {
  try {
    const response = await axios.get('https://api.spotify.com/v1/me/player/recently-played', {
      headers: {
        'Authorization': `Bearer ${accessToken}`
      },
      params: {
        limit: limit
      }
    });
    
    return response.data.items.map(item => ({
      track: {
        id: item.track.id,
        name: item.track.name,
        artists: item.track.artists.map(artist => ({
          id: artist.id,
          name: artist.name
        })),
        album: {
          id: item.track.album.id,
          name: item.track.album.name,
          images: item.track.album.images
        },
        popularity: item.track.popularity,
        duration_ms: item.track.duration_ms,
        explicit: item.track.explicit,
        external_urls: item.track.external_urls
      },
      played_at: item.played_at,
      context: item.context
    }));
  } catch (error) {
    console.error('Error fetching recently played:', error.response?.data || error.message);
    throw error;
  }
}

module.exports = router;
