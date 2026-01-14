/**
 * Bot Modal Manager - Professional bot details modal with comprehensive information display
 * Handles bot profile viewing, statistics, and detailed information presentation
 */

class BotModal {
    constructor(api) {
        this.api = api;
        this.currentSlide = 0;
        this.init();
    }

    init() {
        this.bindEvents();
    }

    bindEvents() {
        // Close modal events
        const closeBtn = document.querySelector('.close-modal');
        const modal = document.getElementById('userModal');
        
        if (closeBtn) {
            closeBtn.addEventListener('click', () => this.close());
        }
        
        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) {
                    this.close();
                }
            });
        }

        // Escape key to close modal
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && modal && modal.style.display === 'flex') {
                this.close();
            }
        });
    }

    /**
     * Show bot modal with comprehensive bot information
     * @param {string} botId - The bot ID to display
     */
    async show(botId) {
        try {
            this.showLoading(true);
            const response = await this.api.getBotById(botId);
            
            if (response.status === 'success') {
                const bot = response.data.bot || response.data.user;
                await this.render(bot);
                document.getElementById('userModal').style.display = 'flex';
                document.body.style.overflow = 'hidden'; // Prevent background scrolling
            } else {
                throw new Error(response.message || 'Failed to load bot details');
            }
        } catch (error) {
            console.error('Failed to load bot details:', error);
            this.showMessage('Failed to load bot details: ' + error.message, 'error');
        } finally {
            this.showLoading(false);
        }
    }

    /**
     * Render comprehensive bot modal with all available information
     * @param {Object} bot - Bot data object
     */
    async render(bot) {
        const baseURL = this.api.getServerBaseURL();
        const modalBody = document.getElementById('userModalBody');
        
        // Generate profile images carousel
        const profileImagesHtml = this.generateProfileCarousel(bot, baseURL);
        
        // Generate comprehensive bot information
        const botInfoHtml = this.generateBotInfo(bot);
        
        // Generate statistics and activity data
        const statsHtml = await this.generateBotStats(bot);
        
        // Generate action buttons
        const actionsHtml = this.generateActionButtons(bot);
        
        // Update modal header
        const modalHeader = document.querySelector('#userModal .modal-header h3');
        if (modalHeader) {
            modalHeader.innerHTML = `
                <div class="bot-profile-section">
                    ${profileImagesHtml}
                    <div class="bot-header-info">
                        <h2 class="bot-name">
                            ${this.escapeHtml(bot.name || 'Unknown Bot')} 
                            <span class="bot-badge">🤖 BOT</span>
                        </h2>
                        <p class="bot-email">${this.escapeHtml(bot.email || 'No email')}</p>
                        <p class="bot-id">ID: <code>${bot._id}</code></p>
                        <div class="bot-status-badges">
                            <span class="status-badge ${bot.isActive ? 'active' : 'inactive'}">
                                ${bot.isActive ? '🟢 Active' : '🔴 Inactive'}
                            </span>
                            <span class="verification-badge ${bot.isVerified ? 'verified' : 'unverified'}">
                                ${bot.isVerified ? '✅ Verified' : '❌ Unverified'}
                            </span>
                            ${bot.other ? '<span class="bot-type-badge">🤖 Bot Account</span>' : ''}
                        </div>
                    </div>
                </div>
                ${actionsHtml}
            `;
        }

        modalBody.innerHTML = `
            <!-- Content Tabs -->
            <div class="bot-modal-tabs">
                <button class="tab-btn active" data-tab="info">📋 Information</button>
                <button class="tab-btn" data-tab="stats">📊 Statistics</button>
                <button class="tab-btn" data-tab="activity">🕒 Activity</button>
                <button class="tab-btn" data-tab="settings">⚙️ Settings</button>
            </div>

            <!-- Tab Content -->
            <div class="bot-modal-content">
                <div class="tab-content active" id="info-tab">
                    ${botInfoHtml}
                </div>
                <div class="tab-content" id="stats-tab">
                    ${statsHtml}
                </div>
                <div class="tab-content" id="activity-tab">
                    ${this.generateActivityTab(bot)}
                </div>
                <div class="tab-content" id="settings-tab">
                    ${this.generateSettingsTab(bot)}
                </div>
            </div>
        `;
        
        // Initialize tab functionality
        this.initializeTabs();
        
        // Initialize carousel if multiple images
        if (bot.profileImages && bot.profileImages.length > 1) {
            this.initializeCarousel();
        }
    }

    /**
     * Generate profile images carousel
     */
    generateProfileCarousel(bot, baseURL) {
        let profileImagesHtml = '';
        
        if (bot.profileImages && bot.profileImages.length > 0) {
            const carouselSlides = bot.profileImages.map((image, index) => `
                <div class="carousel-slide ${index === 0 ? 'active' : ''}">
                    <img src="${baseURL}${image}" alt="Profile ${index + 1}" class="carousel-image" 
                         onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                    <div class="carousel-default-icon" style="display:none;">
                        <span class="default-user-icon">🤖</span>
                    </div>
                </div>
            `).join('');
            
            const indicators = bot.profileImages.map((_, index) => `
                <button class="indicator ${index === 0 ? 'active' : ''}" onclick="botModal.goToSlide(${index})"></button>
            `).join('');
            
            profileImagesHtml = `
                <div class="profile-carousel-container">
                    <div class="profile-carousel">
                        ${carouselSlides}
                        ${bot.profileImages.length > 1 ? `
                            <button class="carousel-btn carousel-prev" onclick="botModal.prevSlide()">❮</button>
                            <button class="carousel-btn carousel-next" onclick="botModal.nextSlide()">❯</button>
                            <div class="carousel-indicators">
                                ${indicators}
                            </div>
                        ` : ''}
                    </div>
                </div>
            `;
        } else if (bot.profilePicture) {
            profileImagesHtml = `
                <div class="profile-carousel-container">
                    <div class="profile-carousel">
                        <div class="carousel-slide active">
                            <img src="${baseURL}${bot.profilePicture}" alt="Profile" class="carousel-image" 
                                 onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                            <div class="carousel-default-icon" style="display:none;">
                                <span class="default-user-icon">🤖</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        } else {
            profileImagesHtml = `
                <div class="profile-carousel-container">
                    <div class="profile-carousel">
                        <div class="carousel-slide active">
                            <div class="carousel-default-icon">
                                <span class="default-user-icon">🤖</span>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }
        
        return profileImagesHtml;
    }

    /**
     * Generate comprehensive bot information
     */
    generateBotInfo(bot) {
        return `
            <div class="info-sections">
                <!-- Basic Information -->
                <div class="info-section">
                    <h3>👤 Basic Information</h3>
                    <div class="info-grid">
                        <div class="info-item">
                            <label>Full Name:</label>
                            <span>${this.escapeHtml(bot.name || 'N/A')}</span>
                        </div>
                        <div class="info-item">
                            <label>Email:</label>
                            <span>${this.escapeHtml(bot.email || 'N/A')}</span>
                        </div>
                        <div class="info-item">
                            <label>Age:</label>
                            <span>${bot.age || 'N/A'}</span>
                        </div>
                        <div class="info-item">
                            <label>Gender:</label>
                            <span class="gender-badge ${bot.gender ? bot.gender.toLowerCase() : 'unknown'}">
                                ${bot.gender || 'N/A'}
                            </span>
                        </div>
                        <div class="info-item">
                            <label>Location:</label>
                            <span>${this.escapeHtml(bot.location || 'N/A')}</span>
                        </div>
                        <div class="info-item">
                            <label>Bio:</label>
                            <span class="bio-text">${this.escapeHtml(bot.bio || 'No bio available')}</span>
                        </div>
                    </div>
                </div>

                <!-- Account Information -->
                <div class="info-section">
                    <h3>🔐 Account Information</h3>
                    <div class="info-grid">
                        <div class="info-item">
                            <label>Account Type:</label>
                            <span class="account-type-badge">
                                ${bot.other ? '🤖 Bot Account' : '👤 User Account'}
                            </span>
                        </div>
                        <div class="info-item">
                            <label>Status:</label>
                            <span class="status-badge ${bot.isActive ? 'active' : 'inactive'}">
                                ${bot.isActive ? '🟢 Active' : '🔴 Inactive'}
                            </span>
                        </div>
                        <div class="info-item">
                            <label>Verification:</label>
                            <span class="verification-badge ${bot.isVerified ? 'verified' : 'unverified'}">
                                ${bot.isVerified ? '✅ Verified' : '❌ Unverified'}
                            </span>
                        </div>
                        <div class="info-item">
                            <label>Created:</label>
                            <span>${this.formatDate(bot.createdAt)}</span>
                        </div>
                        <div class="info-item">
                            <label>Last Updated:</label>
                            <span>${this.formatDate(bot.updatedAt)}</span>
                        </div>
                        <div class="info-item">
                            <label>Last Active:</label>
                            <span>${this.formatDate(bot.lastActiveAt)}</span>
                        </div>
                    </div>
                </div>

                <!-- Profile Details -->
                <div class="info-section">
                    <h3>📝 Profile Details</h3>
                    <div class="info-grid">
                        <div class="info-item">
                            <label>Interests:</label>
                            <span>${bot.interests ? bot.interests.join(', ') : 'N/A'}</span>
                        </div>
                        <div class="info-item">
                            <label>Languages:</label>
                            <span>${bot.languages ? bot.languages.join(', ') : 'N/A'}</span>
                        </div>
                        <div class="info-item">
                            <label>Occupation:</label>
                            <span>${this.escapeHtml(bot.occupation || 'N/A')}</span>
                        </div>
                        <div class="info-item">
                            <label>Education:</label>
                            <span>${this.escapeHtml(bot.education || 'N/A')}</span>
                        </div>
                        <div class="info-item">
                            <label>Relationship Status:</label>
                            <span>${this.escapeHtml(bot.relationshipStatus || 'N/A')}</span>
                        </div>
                        <div class="info-item">
                            <label>Profile Images:</label>
                            <span>${bot.profileImages ? bot.profileImages.length : 0} images</span>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    /**
     * Generate bot statistics
     */
    async generateBotStats(bot) {
        return `
            <div class="stats-sections">
                <div class="stats-grid">
                    <div class="stat-card">
                        <div class="stat-icon">📊</div>
                        <div class="stat-content">
                            <h4>Profile Completion</h4>
                            <div class="stat-value">${this.calculateProfileCompletion(bot)}%</div>
                            <div class="progress-bar">
                                <div class="progress-fill" style="width: ${this.calculateProfileCompletion(bot)}%"></div>
                            </div>
                        </div>
                    </div>
                    
                    <div class="stat-card">
                        <div class="stat-icon">🖼️</div>
                        <div class="stat-content">
                            <h4>Profile Images</h4>
                            <div class="stat-value">${bot.profileImages ? bot.profileImages.length : 0}</div>
                            <div class="stat-description">Total images uploaded</div>
                        </div>
                    </div>
                    
                    <div class="stat-card">
                        <div class="stat-icon">⏱️</div>
                        <div class="stat-content">
                            <h4>Account Age</h4>
                            <div class="stat-value">${this.calculateAccountAge(bot.createdAt)}</div>
                            <div class="stat-description">Days since creation</div>
                        </div>
                    </div>
                    
                    <div class="stat-card">
                        <div class="stat-icon">🔄</div>
                        <div class="stat-content">
                            <h4>Last Activity</h4>
                            <div class="stat-value">${this.getLastActivityStatus(bot.lastActiveAt)}</div>
                            <div class="stat-description">${this.formatDate(bot.lastActiveAt)}</div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    /**
     * Generate activity tab content
     */
    generateActivityTab(bot) {
        return `
            <div class="activity-sections">
                <div class="activity-timeline">
                    <h3>📅 Activity Timeline</h3>
                    <div class="timeline">
                        <div class="timeline-item">
                            <div class="timeline-marker created"></div>
                            <div class="timeline-content">
                                <h4>Account Created</h4>
                                <p>${this.formatDate(bot.createdAt)}</p>
                                <span class="timeline-type">System Event</span>
                            </div>
                        </div>
                        
                        ${bot.updatedAt && bot.updatedAt !== bot.createdAt ? `
                        <div class="timeline-item">
                            <div class="timeline-marker updated"></div>
                            <div class="timeline-content">
                                <h4>Profile Updated</h4>
                                <p>${this.formatDate(bot.updatedAt)}</p>
                                <span class="timeline-type">Profile Event</span>
                            </div>
                        </div>
                        ` : ''}
                        
                        ${bot.lastActiveAt ? `
                        <div class="timeline-item">
                            <div class="timeline-marker active"></div>
                            <div class="timeline-content">
                                <h4>Last Activity</h4>
                                <p>${this.formatDate(bot.lastActiveAt)}</p>
                                <span class="timeline-type">Activity Event</span>
                            </div>
                        </div>
                        ` : ''}
                        
                        ${bot.isVerified ? `
                        <div class="timeline-item">
                            <div class="timeline-marker verified"></div>
                            <div class="timeline-content">
                                <h4>Account Verified</h4>
                                <p>Account has been verified</p>
                                <span class="timeline-type">Verification Event</span>
                            </div>
                        </div>
                        ` : ''}
                    </div>
                </div>
            </div>
        `;
    }

    /**
     * Generate settings tab content
     */
    generateSettingsTab(bot) {
        return `
            <div class="settings-sections">
                <div class="settings-grid">
                    <div class="setting-group">
                        <h3>🔐 Account Settings</h3>
                        <div class="setting-item">
                            <label>Account Status:</label>
                            <div class="setting-control">
                                <button class="btn ${bot.isActive ? 'btn-danger' : 'btn-success'}" 
                                        onclick="botManager.toggleBotStatus('${bot._id}')">
                                    ${bot.isActive ? '🔴 Deactivate' : '🟢 Activate'}
                                </button>
                            </div>
                        </div>
                        
                        <div class="setting-item">
                            <label>Verification Status:</label>
                            <div class="setting-control">
                                <button class="btn ${bot.isVerified ? 'btn-secondary' : 'btn-primary'}" 
                                        onclick="botManager.verifyBot('${bot._id}')" 
                                        ${bot.isVerified ? 'disabled' : ''}>
                                    ${bot.isVerified ? '✅ Already Verified' : '✅ Verify Account'}
                                </button>
                            </div>
                        </div>
                    </div>
                    
                    <div class="setting-group">
                        <h3>⚠️ Danger Zone</h3>
                        <div class="setting-item">
                            <label>Delete Account:</label>
                            <div class="setting-control">
                                <button class="btn btn-danger" onclick="botManager.deleteBot('${bot._id}')">
                                    🗑️ Delete Bot
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    /**
     * Generate action buttons
     */
    generateActionButtons(bot) {
        return `
            <div class="bot-actions">
                <button class="btn btn-primary" onclick="botManager.toggleBotStatus('${bot._id}')">
                    ${bot.isActive ? '🔴 Deactivate' : '🟢 Activate'}
                </button>
                <button class="btn btn-secondary" onclick="botManager.verifyBot('${bot._id}')" ${bot.isVerified ? 'disabled' : ''}>
                    ${bot.isVerified ? '✅ Verified' : '✅ Verify'}
                </button>
                <button class="btn btn-danger" onclick="botManager.deleteBot('${bot._id}')">
                    🗑️ Delete
                </button>
            </div>
        `;
    }

    /**
     * Initialize tab functionality
     */
    initializeTabs() {
        const tabBtns = document.querySelectorAll('.tab-btn');
        const tabContents = document.querySelectorAll('.tab-content');
        
        tabBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const tabName = btn.dataset.tab;
                
                // Remove active class from all tabs and contents
                tabBtns.forEach(b => b.classList.remove('active'));
                tabContents.forEach(c => c.classList.remove('active'));
                
                // Add active class to clicked tab and corresponding content
                btn.classList.add('active');
                document.getElementById(`${tabName}-tab`).classList.add('active');
            });
        });
    }

    /**
     * Initialize carousel functionality
     */
    initializeCarousel() {
        this.currentSlide = 0;
    }

    /**
     * Navigate to next slide
     */
    nextSlide() {
        const slides = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.indicator');
        
        if (slides.length === 0) return;
        
        slides[this.currentSlide].classList.remove('active');
        indicators[this.currentSlide].classList.remove('active');
        
        this.currentSlide = (this.currentSlide + 1) % slides.length;
        
        slides[this.currentSlide].classList.add('active');
        indicators[this.currentSlide].classList.add('active');
    }

    /**
     * Navigate to previous slide
     */
    prevSlide() {
        const slides = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.indicator');
        
        if (slides.length === 0) return;
        
        slides[this.currentSlide].classList.remove('active');
        indicators[this.currentSlide].classList.remove('active');
        
        this.currentSlide = (this.currentSlide - 1 + slides.length) % slides.length;
        
        slides[this.currentSlide].classList.add('active');
        indicators[this.currentSlide].classList.add('active');
    }

    /**
     * Navigate to specific slide
     */
    goToSlide(index) {
        const slides = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.indicator');
        
        if (slides.length === 0 || index < 0 || index >= slides.length) return;
        
        slides[this.currentSlide].classList.remove('active');
        indicators[this.currentSlide].classList.remove('active');
        
        this.currentSlide = index;
        
        slides[this.currentSlide].classList.add('active');
        indicators[this.currentSlide].classList.add('active');
    }

    /**
     * Close modal
     */
    close() {
        document.getElementById('userModal').style.display = 'none';
        document.body.style.overflow = 'auto'; // Restore background scrolling
    }

    /**
     * Calculate profile completion percentage
     */
    calculateProfileCompletion(bot) {
        const fields = ['name', 'email', 'age', 'gender', 'bio', 'location'];
        const completed = fields.filter(field => bot[field] && bot[field] !== '').length;
        const imageBonus = (bot.profileImages && bot.profileImages.length > 0) ? 1 : 0;
        return Math.round(((completed + imageBonus) / (fields.length + 1)) * 100);
    }

    /**
     * Calculate account age in days
     */
    calculateAccountAge(createdAt) {
        if (!createdAt) return 'N/A';
        const created = new Date(createdAt);
        const now = new Date();
        const diffTime = Math.abs(now - created);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return diffDays;
    }

    /**
     * Get last activity status
     */
    getLastActivityStatus(lastActiveAt) {
        if (!lastActiveAt) return 'Never';
        
        const lastActive = new Date(lastActiveAt);
        const now = new Date();
        const diffTime = Math.abs(now - lastActive);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        
        if (diffDays === 0) return 'Today';
        if (diffDays === 1) return 'Yesterday';
        if (diffDays < 7) return `${diffDays} days ago`;
        if (diffDays < 30) return `${Math.ceil(diffDays / 7)} weeks ago`;
        return `${Math.ceil(diffDays / 30)} months ago`;
    }

    /**
     * Format date string
     */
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

    /**
     * Escape HTML to prevent XSS
     */
    escapeHtml(text) {
        if (!text) return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    /**
     * Show loading state
     */
    showLoading(show) {
        const spinner = document.getElementById('loadingSpinner');
        if (spinner) {
            spinner.style.display = show ? 'flex' : 'none';
        }
    }

    /**
     * Show message to user
     */
    showMessage(message, type = 'info') {
        // This should be implemented based on your existing message system
        console.log(`${type.toUpperCase()}: ${message}`);
    }
}

// Global instance for easy access
let botModal = null;

// Initialize when DOM is ready
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        // Will be initialized when BotManager is created
    });
}

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
    module.exports = BotModal;
}