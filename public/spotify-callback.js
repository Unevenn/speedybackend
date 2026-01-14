(function() {
    function getAllParams() {
        const params = {};
        
        // Parse query parameters (?param=value)
        const searchParams = new URLSearchParams(window.location.search);
        for (const [key, value] of searchParams) {
            params[key] = value;
        }
        
        // Parse fragment parameters (#param=value)
        const fragmentParams = new URLSearchParams(window.location.hash.substring(1));
        for (const [key, value] of fragmentParams) {
            params[key] = value;
        }
        
        return params;
    }
    
    function processSpotifyCallback() {
        const statusDiv = document.getElementById('status');
        const params = getAllParams();
        const frontendUrl = window.FRONTEND_URL || 'https://speedylive.app';
        
        console.log('All params:', params);
        console.log('URL:', window.location.href);
        
        if (params.access_token) {
            console.log('Access token found, sending to backend');
            
            fetch('/api/spotify/token', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    access_token: params.access_token,
                    token_type: params.token_type,
                    expires_in: params.expires_in
                })
            })
            .then(function(response) { return response.json(); })
            .then(function(data) {
                console.log('Backend response:', data);
                if (data.success) {
                    statusDiv.innerHTML = '<h3>🎵 Spotify Connected Successfully!</h3>' +
                        '<div style="margin: 20px 0; padding: 15px; background: #f0f8ff; border-radius: 8px; border-left: 4px solid #1db954;">' +
                            '<h4>📊 Your Music Data Retrieved:</h4>' +
                            '<ul style="list-style: none; padding: 0; margin: 10px 0;">' +
                                '<li>🎤 <strong>Top Artists:</strong> ' + data.data.topArtistsCount + ' artists</li>' +
                                '<li>🎵 <strong>Top Tracks:</strong> ' + data.data.topTracksCount + ' tracks</li>' +
                                '<li>🕒 <strong>Recently Played:</strong> ' + data.data.recentlyPlayedCount + ' tracks</li>' +
                            '</ul>' +
                            '<p style="margin: 10px 0; color: #666; font-size: 14px;">This data will help us find better matches based on your music taste!</p>' +
                        '</div>' +
                        '<p>Redirecting to your profile...</p>';
                    setTimeout(function() {
                        window.location.href = frontendUrl + '/profile?spotify_connected=true';
                    }, 3000);
                } else {
                    statusDiv.className = 'status error';
                    statusDiv.innerHTML = '<h3>❌ Failed to Connect Spotify</h3>' +
                        '<p>' + data.message + '</p>' +
                        '<p>Redirecting back to profile...</p>';
                 
                }
            })
            .catch(function(error) {
                console.error('Error:', error);
                statusDiv.className = 'status error';
                statusDiv.textContent = 'Connection failed. Please try again.';
            });
        } else {
            statusDiv.className = 'status error';
            statusDiv.textContent = 'No access token received from Spotify.';
        }
    }
    
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', processSpotifyCallback);
    } else {
        processSpotifyCallback();
    }
})();