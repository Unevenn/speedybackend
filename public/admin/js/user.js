class UserManager {
    constructor() {
        this.api = window.adminAPI;
        this.currentPage = 1;
        this.pageSize = 10;
        this.totalPages = 1;
    }

    init() {
        this.bindEvents();
        this.loadUsers();
    }

    bindEvents() {
        // User action buttons
        document.addEventListener('click', (e) => {
            if (e.target.dataset.action === 'view-user') {
                this.viewUserDetails(e.target.dataset.userId);
            } else if (e.target.dataset.action === 'toggle-status') {
                this.toggleUserStatus(e.target.dataset.userId, e.target.dataset.isActive === 'true');
            } else if (e.target.dataset.action === 'verify-user') {
                this.verifyUser(e.target.dataset.userId);
            } else if (e.target.dataset.action === 'delete-user') {
                this.deleteUser(e.target.dataset.userId);
            }
        });

        // Modal close events
        document.addEventListener('click', (e) => {
            if (e.target.dataset.action === 'close-modal' || e.target.classList.contains('modal')) {
                this.closeUserModal();
            } else if (e.target.dataset.action === 'go-to-page') {
                this.goToPage(parseInt(e.target.dataset.page));
            }
        });

        // Search functionality
        const searchInput = document.getElementById('userSearch');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                this.searchUsers(e.target.value);
            });
        }
    }

    /**
     * View user details in modal
     */
    async viewUserDetails(userId) {
        try {
            this.showLoading(true);
            const response = await this.api.getUser(userId);
            if (response.status === 'success') {
                this.showUserModal(response.data);
            } else {
                this.showMessage('Failed to load user details', 'error');
            }
        } catch (error) {
            console.error('Failed to load user details:', error);
            this.showMessage('Failed to load user details', 'error');
        } finally {
            this.showLoading(false);
        }
    }

    /**
     * Toggle user active status
     */
    async toggleUserStatus(userId, currentStatus) {
        if (!confirm(`Are you sure you want to ${currentStatus ? 'deactivate' : 'activate'} this user?`)) {
            return;
        }

        try {
            this.showLoading(true);
            const response = await this.api.updateUser(userId, { isActive: !currentStatus });
            if (response.status === 'success') {
                this.showMessage('User status updated successfully', 'success');
                this.loadUsers(); // Refresh the list
                // Close modal if open
                const modal = document.getElementById('userModal');
                if (modal && modal.style.display === 'block') {
                    this.closeUserModal();
                }
            }
        } catch (error) {
            console.error('Failed to update user status:', error);
            this.showMessage('Failed to update user status', 'error');
        } finally {
            this.showLoading(false);
        }
    }

    /**
     * Verify user
     */
    async verifyUser(userId) {
        if (!confirm('Are you sure you want to verify this user?')) {
            return;
        }

        try {
            this.showLoading(true);
            const response = await this.api.updateUser(userId, { 
                isVerified: true, 
                verificationDate: new Date() 
            });
            if (response.status === 'success') {
                this.showMessage('User verified successfully', 'success');
                this.loadUsers();
                // Close modal if open
                const modal = document.getElementById('userModal');
                if (modal && modal.style.display === 'block') {
                    this.closeUserModal();
                }
            }
        } catch (error) {
            console.error('Failed to verify user:', error);
            this.showMessage('Failed to verify user', 'error');
        } finally {
            this.showLoading(false);
        }
    }

    /**
     * Delete user
     */
    async deleteUser(userId) {
        const confirmation = prompt('Type "DELETE" to confirm user deletion:');
        if (confirmation !== 'DELETE') {
            if (confirmation !== null) {
                alert('Deletion cancelled. You must type "DELETE" exactly.');
            }
            return;
        }

        try {
            this.showLoading(true);
            const response = await this.api.deleteUser(userId, 'Admin deletion via dashboard');
            if (response.status === 'success') {
                this.showMessage('User deleted successfully', 'success');
                this.loadUsers();
                // Close modal if open
                const modal = document.getElementById('userModal');
                if (modal && modal.style.display === 'block') {
                    this.closeUserModal();
                }
            }
        } catch (error) {
            console.error('Failed to delete user:', error);
            this.showMessage('Failed to delete user', 'error');
        } finally {
            this.showLoading(false);
        }
    }

    /**
     * Load users list
     */
    async loadUsers(page = 1) {
        try {
            this.showLoading(true);
            const response = await this.api.getUsers(page, this.pageSize);
            if (response.status === 'success') {
                const users = response.data?.users || response.users || [];
                const pagination = response.data?.pagination || response.pagination || {};
                this.renderUsers(users);
                this.updatePagination(pagination);
            }
        } catch (error) {
            console.error('Failed to load users:', error);
            this.showMessage('Failed to load users', 'error');
        } finally {
            this.showLoading(false);
        }
    }

    /**
     * Render users in table
     */
    renderUsers(users) {
        const tbody = document.querySelector('#usersTable tbody');
        if (!tbody) return;

        tbody.innerHTML = users.map(user => `
            <tr>
                <td>
                    <div class="user-info">
                        <div class="user-avatar">
                            ${user.profileImages && user.profileImages[0] 
                                ? `<img src="${user.profileImages[0]}" alt="${user.name}" class="avatar-img">` 
                                : `<div class="avatar-placeholder">${(user.name || 'U').charAt(0).toUpperCase()}</div>`
                            }
                        </div>
                        <div class="user-details">
                            <div class="user-name">${user.name || 'N/A'}</div>
                            <div class="user-email">${user.email || 'N/A'}</div>
                        </div>
                    </div>
                </td>
                <td>${user.age || 'N/A'}</td>
                <td>
                    <span class="gender-badge ${user.gender?.toLowerCase() || ''}">
                        ${user.gender || 'N/A'}
                    </span>
                </td>
                <td>
                    <span class="status-badge ${user.isActive ? 'active' : 'inactive'}">
                        ${user.isActive ? 'Active' : 'Inactive'}
                    </span>
                </td>
                <td>
                    <span class="verification-badge ${user.isVerified ? 'verified' : 'unverified'}">
                        ${user.isVerified ? '✓ Verified' : '✗ Unverified'}
                    </span>
                </td>
                <td>${this.formatDate(user.createdAt)}</td>
                <td>
                    <div class="action-buttons">
                        <button class="btn btn-sm btn-primary" data-action="view-user" data-user-id="${user._id}">
                            👁️ View
                        </button>
                        <button class="btn btn-sm ${user.isActive ? 'btn-warning' : 'btn-success'}" 
                                data-action="toggle-status" data-user-id="${user._id}" data-is-active="${user.isActive}">
                            ${user.isActive ? '🔒 Deactivate' : '🔓 Activate'}
                        </button>
                        ${!user.isVerified ? `
                        <button class="btn btn-sm btn-info" data-action="verify-user" data-user-id="${user._id}">
                            ✓ Verify
                        </button>
                        ` : ''}
                        <button class="btn btn-sm btn-danger" data-action="delete-user" data-user-id="${user._id}">
                            🗑️ Delete
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');
    }

    /**
     * Update pagination
     */
    updatePagination(pagination) {
        this.currentPage = pagination.currentPage;
        this.totalPages = pagination.totalPages;
        
        const paginationEl = document.getElementById('pagination');
        if (!paginationEl) return;

        let paginationHTML = '';
        
        // Previous button
        if (this.currentPage > 1) {
            paginationHTML += `<button class="btn btn-sm btn-secondary" onclick="userManager.loadUsers(${this.currentPage - 1})">Previous</button>`;
        }
        
        // Page numbers
        for (let i = Math.max(1, this.currentPage - 2); i <= Math.min(this.totalPages, this.currentPage + 2); i++) {
            paginationHTML += `<button class="btn btn-sm ${i === this.currentPage ? 'btn-primary' : 'btn-outline-primary'}" onclick="userManager.loadUsers(${i})">${i}</button>`;
        }
        
        // Next button
        if (this.currentPage < this.totalPages) {
            paginationHTML += `<button class="btn btn-sm btn-secondary" onclick="userManager.loadUsers(${this.currentPage + 1})">Next</button>`;
        }
        
        paginationEl.innerHTML = paginationHTML;
    }

    /**
     * Search users
     */
    async searchUsers(query) {
        try {
            this.showLoading(true);
            const response = await this.api.searchUsers(query);
            if (response.status === 'success') {
                this.renderUsers(response.data);
            }
        } catch (error) {
            console.error('Failed to search users:', error);
            this.showMessage('Failed to search users', 'error');
        } finally {
            this.showLoading(false);
        }
    }

    /**
     * Go to specific page
     */
    async goToPage(page) {
        this.currentPage = page;
        await this.loadUsers(page);
    }

    /**
     * Load user statistics
     */
    async loadUserStats() {
        try {
            const response = await this.api.getUserStats();
            if (response.status === 'success') {
                const stats = response.data;
                
                // Update statistics display
                const totalUsersEl = document.getElementById('totalUsersCount');
                const maleUsersEl = document.getElementById('maleUsersCount');
                const femaleUsersEl = document.getElementById('femaleUsersCount');
                
                if (totalUsersEl) totalUsersEl.textContent = stats.totalUsers || 0;
                if (maleUsersEl) maleUsersEl.textContent = stats.maleUsers || 0;
                if (femaleUsersEl) femaleUsersEl.textContent = stats.femaleUsers || 0;
            }
        } catch (error) {
            console.error('Failed to load user stats:', error);
        }
    }

    showUserModal(user, stats) {
        const modal = document.getElementById('userModal');
        const modalBody = document.getElementById('userModalBody');
        
        // Profile images section
        const baseURL = this.api.getServerBaseURL();
        console.log(baseURL)
        const profileImagesHtml = user.profileImages && user.profileImages.length > 0 ? `
            <div class="user-detail-section">
                <h4>Profile Images (${user.profileImages.length})</h4>
                <div class="profile-carousel-container">
                    <div class="profile-carousel">
                        ${user.profileImages.map((img, index) => `
                            <div class="carousel-slide ${index === 0 ? 'active' : ''}" data-slide="${index}">
                                <img src="${baseURL}${img}" alt="Profile ${index + 1}" class="carousel-image" onclick="this.classList.toggle('enlarged')" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                                <div class="carousel-default-icon" style="display:none;">
                                    <i class="fas fa-user" style="font-size: 48px; color: #ccc;"></i>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                    ${user.profileImages.length > 1 ? `
                        <button class="carousel-btn carousel-prev" onclick="userManager.prevSlide()">&lt;</button>
                        <button class="carousel-btn carousel-next" onclick="userManager.nextSlide()">&gt;</button>
                        <div class="carousel-indicators">
                            ${user.profileImages.map((_, index) => `
                                <span class="indicator ${index === 0 ? 'active' : ''}" data-slide="${index}" onclick="userManager.goToSlide(${index})"></span>
                            `).join('')}
                        </div>
                    ` : ''}
                </div>
            </div>
        ` : '';

        // Interests section
        const interestsHtml = user.interests && user.interests.length > 0 ? `
            <div class="user-detail-section">
                <h4>Interests</h4>
                <div class="interests-tags">
                    ${user.interests.map(interest => `<span class="interest-tag">${interest}</span>`).join('')}
                </div>
            </div>
        ` : '';

        // Spotify section
        const spotifyHtml = user.spotifyConnected && user.spotifyData ? `
            <div class="user-detail-section">
                <h4>Spotify Data</h4>
                <div class="detail-row">
                    <span class="detail-label">Connected:</span>
                    <span class="detail-value">✓ Yes</span>
                </div>
                ${user.spotifyData.profile?.displayName ? `
                <div class="detail-row">
                    <span class="detail-label">Display Name:</span>
                    <span class="detail-value">${user.spotifyData.profile.displayName}</span>
                </div>
                ` : ''}
                ${user.spotifyData.profile?.followers ? `
                <div class="detail-row">
                    <span class="detail-label">Followers:</span>
                    <span class="detail-value">${user.spotifyData.profile.followers}</span>
                </div>
                ` : ''}
                ${user.spotifyData.topGenres && user.spotifyData.topGenres.length > 0 ? `
                <div class="detail-row">
                    <span class="detail-label">Top Genres:</span>
                    <span class="detail-value">${user.spotifyData.topGenres.slice(0, 5).join(', ')}</span>
                </div>
                ` : ''}
                ${user.spotifyData.topArtists && user.spotifyData.topArtists.length > 0 ? `
                <div class="detail-row">
                    <span class="detail-label">Top Artists:</span>
                    <span class="detail-value">${user.spotifyData.topArtists.slice(0, 3).map(artist => artist.name).join(', ')}</span>
                </div>
                ` : ''}
            </div>
        ` : user.spotifyConnected === false ? `
            <div class="user-detail-section">
                <h4>Spotify Data</h4>
                <div class="detail-row">
                    <span class="detail-label">Connected:</span>
                    <span class="detail-value">✗ No</span>
                </div>
            </div>
        ` : '';
        
        modalBody.innerHTML = `
            <div class="user-detail-grid">
                ${profileImagesHtml}
                
                <div class="user-detail-section">
                    <h4>Personal Information</h4>
                    <div class="detail-row">
                        <span class="detail-label">User ID:</span>
                        <span class="detail-value">#${user._id}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Name:</span>
                        <span class="detail-value">${user.name || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Email:</span>
                        <span class="detail-value">${user.email || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Age:</span>
                        <span class="detail-value">${user.age || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Birth Date:</span>
                        <span class="detail-value">${user.birthDate ? this.formatDate(user.birthDate) : 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Gender:</span>
                        <span class="detail-value">${user.gender || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Preferred Gender:</span>
                        <span class="detail-value">${user.preferredGender || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Height:</span>
                        <span class="detail-value">${user.height ? user.height + ' cm' : 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Zodiac Sign:</span>
                        <span class="detail-value">${user.zodiacSign || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Device ID:</span>
                        <span class="detail-value">${user.deviceId || 'N/A'}</span>
                    </div>
                </div>
                
                <div class="user-detail-section">
                    <h4>Account Status</h4>
                    <div class="detail-row">
                        <span class="detail-label">Status:</span>
                        <span class="detail-value">
                            <span class="status-badge ${user.isActive ? 'active' : 'inactive'}">
                                ${user.isActive ? 'Active' : 'Inactive'}
                            </span>
                        </span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Online:</span>
                        <span class="detail-value">
                            <span class="status-badge ${user.isOnline ? 'active' : 'inactive'}">
                                ${user.isOnline ? 'Online' : 'Offline'}
                            </span>
                        </span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Verified:</span>
                        <span class="detail-value">
                            <span class="verification-badge ${user.isVerified ? 'verified' : 'unverified'}">
                                ${user.isVerified ? '✓ Verified' : '✗ Unverified'}
                            </span>
                        </span>
                    </div>
                    ${user.isVerified && user.verificationDate ? `
                    <div class="detail-row">
                        <span class="detail-label">Verification Date:</span>
                        <span class="detail-value">${this.formatDate(user.verificationDate)}</span>
                    </div>
                    ` : ''}
                    <div class="detail-row">
                        <span class="detail-label">Premium:</span>
                        <span class="detail-value">${user.isPremium ? 'Yes' : 'No'}</span>
                    </div>
                    ${user.isPremium && user.premiumExpiresAt ? `
                    <div class="detail-row">
                        <span class="detail-label">Premium Expires:</span>
                        <span class="detail-value">${this.formatDate(user.premiumExpiresAt)}</span>
                    </div>
                    ` : ''}
                    <div class="detail-row">
                        <span class="detail-label">Profile Complete:</span>
                        <span class="detail-value">${user.profileComplete ? 'Yes' : 'No'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Bot Account:</span>
                        <span class="detail-value">${user.other ? 'Yes' : 'No'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Blocked:</span>
                        <span class="detail-value">${user.isBlocked ? 'Yes' : 'No'}</span>
                    </div>
                    ${user.isBlocked && user.blockedReason ? `
                    <div class="detail-row">
                        <span class="detail-label">Block Reason:</span>
                        <span class="detail-value">${user.blockedReason}</span>
                    </div>
                    ` : ''}
                    <div class="detail-row">
                        <span class="detail-label">Joined:</span>
                        <span class="detail-value">${this.formatDate(user.createdAt)}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Last Active:</span>
                        <span class="detail-value">${user.lastSeen ? this.formatDate(user.lastSeen) : 'Never'}</span>
                    </div>
                </div>
                
                <div class="user-detail-section">
                    <h4>Credits & Boosts</h4>
                    <div class="detail-row">
                        <span class="detail-label">Credits:</span>
                        <span class="detail-value">${user.credit || 0}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Boosts:</span>
                        <span class="detail-value">${user.boosts || 0}</span>
                    </div>
                    ${user.lastBoostUsed ? `
                    <div class="detail-row">
                        <span class="detail-label">Last Boost Used:</span>
                        <span class="detail-value">${this.formatDate(user.lastBoostUsed)}</span>
                    </div>
                    ` : ''}
                </div>
                
                ${stats ? `
                <div class="user-detail-section">
                    <h4>Statistics</h4>
                    <div class="detail-row">
                        <span class="detail-label">Total Matches:</span>
                        <span class="detail-value">${user.stats?.totalMatches || 0}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Total Likes:</span>
                        <span class="detail-value">${user.stats?.totalLikes || 0}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Total Passes:</span>
                        <span class="detail-value">${user.stats?.totalPasses || 0}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Profile Views:</span>
                        <span class="detail-value">${user.stats?.profileViews || 0}</span>
                    </div>
                </div>
                ` : ''}
                
                <div class="user-detail-section">
                    <h4>Location</h4>
                    <div class="detail-row">
                        <span class="detail-label">City:</span>
                        <span class="detail-value">${user.city || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Country:</span>
                        <span class="detail-value">${user.country || 'N/A'}</span>
                    </div>
                    ${user.location?.coordinates ? `
                    <div class="detail-row">
                        <span class="detail-label">Coordinates:</span>
                        <span class="detail-value">${user.location.coordinates[1]}, ${user.location.coordinates[0]}</span>
                    </div>
                    ` : ''}
                </div>
                
                ${interestsHtml}
                
                <div class="user-detail-section">
                    <h4>Preferences</h4>
                    <div class="detail-row">
                        <span class="detail-label">Purpose:</span>
                        <span class="detail-value">${user.preferences?.purpose || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Meeting Place:</span>
                        <span class="detail-value">${user.preferences?.meetingPlace || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Outdoor Activity:</span>
                        <span class="detail-value">${user.preferences?.outdoorActivity || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Indoor Activity:</span>
                        <span class="detail-value">${user.preferences?.indoorActivity || 'N/A'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Preferences Complete:</span>
                        <span class="detail-value">${user.preferences?.preferencesCompleted ? 'Yes' : 'No'}</span>
                    </div>
                </div>
                
                <div class="user-detail-section">
                    <h4>Privacy Settings</h4>
                    <div class="detail-row">
                        <span class="detail-label">Show Age:</span>
                        <span class="detail-value">${user.privacy?.showAge !== false ? 'Yes' : 'No'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Show Distance:</span>
                        <span class="detail-value">${user.privacy?.showDistance !== false ? 'Yes' : 'No'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Show Online Status:</span>
                        <span class="detail-value">${user.privacy?.showOnlineStatus !== false ? 'Yes' : 'No'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Discoverable:</span>
                        <span class="detail-value">${user.privacy?.discoverable !== false ? 'Yes' : 'No'}</span>
                    </div>
                </div>
                
                <div class="user-detail-section">
                    <h4>Notification Settings</h4>
                    <div class="detail-row">
                        <span class="detail-label">Push Notifications:</span>
                        <span class="detail-value">${user.preferences?.pushNotifications !== false ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Email Notifications:</span>
                        <span class="detail-value">${user.preferences?.emailNotifications !== false ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">New Matches:</span>
                        <span class="detail-value">${user.notificationSettings?.newMatches !== false ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">New Messages:</span>
                        <span class="detail-value">${user.notificationSettings?.newMessages !== false ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Marketing:</span>
                        <span class="detail-value">${user.notificationSettings?.marketing ? 'Enabled' : 'Disabled'}</span>
                    </div>
                </div>
                
                ${spotifyHtml}
                
                <div class="user-detail-section">
                    <h4>Social Login</h4>
                    <div class="detail-row">
                        <span class="detail-label">Google ID:</span>
                        <span class="detail-value">${user.googleId ? 'Connected' : 'Not Connected'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Apple ID:</span>
                        <span class="detail-value">${user.appleId ? 'Connected' : 'Not Connected'}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Spotify ID:</span>
                        <span class="detail-value">${user.spotifyId ? 'Connected' : 'Not Connected'}</span>
                    </div>
                </div>
                
                <div class="user-detail-section">
                    <h4>Admin Actions</h4>
                    <div class="admin-actions">
                        <button class="btn btn-sm ${user.isActive ? 'btn-warning' : 'btn-success'}" 
                                onclick="toggleUserStatus('${user._id}', ${user.isActive})">
                            ${user.isActive ? '🔒 Deactivate' : '🔓 Activate'}
                        </button>
                        ${!user.isVerified ? `
                        <button class="btn btn-sm btn-info" onclick="verifyUser('${user._id}')">
                            ✓ Verify User
                        </button>
                        ` : ''}
                        <button class="btn btn-sm btn-secondary" onclick="exportUserData('${user._id}')">
                            📥 Export Data
                        </button>
                        <button class="btn btn-sm btn-primary" onclick="sendNotificationToUser('${user._id}')">
                            📧 Send Notification
                        </button>
                        <button class="btn btn-sm btn-danger" onclick="deleteUser('${user._id}')">
                            🗑️ Delete User
                        </button>
                    </div>
                </div>
            </div>
        `;
        
        modal.style.display = 'block';
    }

    closeUserModal() {
        const modal = document.getElementById('userModal');
        if (modal) {
            modal.style.display = 'none';
        }
    }

    // Carousel methods
    nextSlide() {
        const slides = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.carousel-indicators .indicator');
        const activeSlide = document.querySelector('.carousel-slide.active');
        const activeIndicator = document.querySelector('.carousel-indicators .indicator.active');
        
        if (activeSlide && slides.length > 1) {
            const currentIndex = parseInt(activeSlide.dataset.slide);
            const nextIndex = (currentIndex + 1) % slides.length;
            
            activeSlide.classList.remove('active');
            activeIndicator.classList.remove('active');
            
            slides[nextIndex].classList.add('active');
            indicators[nextIndex].classList.add('active');
        }
    }

    prevSlide() {
        const slides = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.carousel-indicators .indicator');
        const activeSlide = document.querySelector('.carousel-slide.active');
        const activeIndicator = document.querySelector('.carousel-indicators .indicator.active');
        
        if (activeSlide && slides.length > 1) {
            const currentIndex = parseInt(activeSlide.dataset.slide);
            const prevIndex = currentIndex === 0 ? slides.length - 1 : currentIndex - 1;
            
            activeSlide.classList.remove('active');
            activeIndicator.classList.remove('active');
            
            slides[prevIndex].classList.add('active');
            indicators[prevIndex].classList.add('active');
        }
    }

    goToSlide(index) {
        const slides = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.carousel-indicators .indicator');
        const activeSlide = document.querySelector('.carousel-slide.active');
        const activeIndicator = document.querySelector('.carousel-indicators .indicator.active');
        
        if (activeSlide && slides[index]) {
            activeSlide.classList.remove('active');
            activeIndicator.classList.remove('active');
            
            slides[index].classList.add('active');
            indicators[index].classList.add('active');
        }
    }

    formatDate(dateString) {
        if (!dateString) return 'N/A';
        const date = new Date(dateString);
        return date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    showLoading(show) {
        const spinner = document.getElementById('loadingSpinner');
        if (spinner) {
            spinner.style.display = show ? 'flex' : 'none';
        }
    }

    showMessage(message, type = 'info') {
        // Create message element
        const messageEl = document.createElement('div');
        messageEl.className = `alert alert-${type}`;
        messageEl.textContent = message;
        messageEl.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            z-index: 10000;
            padding: 15px;
            border-radius: 5px;
            color: white;
            font-weight: bold;
            background-color: ${type === 'success' ? '#28a745' : type === 'error' ? '#dc3545' : '#007bff'};
        `;
        
        // Add to page
        document.body.appendChild(messageEl);
        
        // Auto remove after 5 seconds
        setTimeout(() => {
            if (messageEl.parentNode) {
                messageEl.remove();
            }
        }, 5000);
    }
}

// Global functions for admin actions (for onclick handlers)
function toggleUserStatus(userId, currentStatus) {
    if (window.userManager) {
        window.userManager.toggleUserStatus(userId, currentStatus);
    }
}

function verifyUser(userId) {
    if (window.userManager) {
        window.userManager.verifyUser(userId);
    }
}

function deleteUser(userId) {
    if (window.userManager) {
        window.userManager.deleteUser(userId);
    }
}

function exportUserData(userId) {
    if (confirm('Export user data as JSON file?')) {
        window.adminAPI.getUser(userId)
            .then(response => {
                if (response.status === 'success') {
                    const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' });
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `user_${userId}_data.json`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    window.URL.revokeObjectURL(url);
                } else {
                    alert('Failed to export user data: ' + response.message);
                }
            })
            .catch(error => {
                console.error('Error exporting user data:', error);
                alert('Error exporting user data');
            });
    }
}

function sendNotificationToUser(userId) {
    const message = prompt('Enter notification message:');
    if (message && message.trim()) {
        // This would need to be implemented in the API
        alert('Notification feature not yet implemented');
    }
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    window.userManager = new UserManager();
    window.userManager.init();
    window.userManager.loadUserStats();
});

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
    module.exports = UserManager;
}