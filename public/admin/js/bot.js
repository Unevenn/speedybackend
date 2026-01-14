class BotAPI {
    constructor() {
        this.serverBaseURL = window.location.origin;
        this.apiBaseURL = `${this.serverBaseURL}/api/admin/bots`;
    }

    getServerBaseURL() {
        return this.serverBaseURL;
    }

    async getBots(params = {}) {
        const queryString = new URLSearchParams(params).toString();
        const url = queryString ? `${this.apiBaseURL}?${queryString}` : this.apiBaseURL;
        
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    }

    async getBotStats(params = {}) {
        const queryString = new URLSearchParams(params).toString();
        const url = queryString ? `${this.apiBaseURL}/statistics?${queryString}` : `${this.apiBaseURL}/statistics`;
        
        const response = await fetch(url, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    }

    async getBotById(id) {
        const response = await fetch(`${this.apiBaseURL}/${id}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    }

    async toggleBotStatus(id) {
        const response = await fetch(`${this.apiBaseURL}/${id}/toggle-status`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    }

    async verifyBot(id) {
        const response = await fetch(`${this.apiBaseURL}/${id}/verify`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                'Content-Type': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    }

    async deleteBot(id, reason, deleteData = false) {
        const response = await fetch(`${this.apiBaseURL}/${id}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ reason, deleteData })
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    }

    async updateBot(id, data) {
        const response = await fetch(`${this.apiBaseURL}/${id}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    }

    async createBot(data) {
        const response = await fetch(this.apiBaseURL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    }
}

class BotManager {
    constructor() {
        this.api = new BotAPI();
        this.auth = new AdminAuth();
        this.currentPage = 1;
        this.currentLimit = 10;
        this.currentSearch = '';
        this.currentStatus = '';
        this.totalBots = 0;
        
        // Initialize bot modal
        if (typeof BotModal !== 'undefined') {
            window.botModal = new BotModal(this.api);
        }
        
        this.init();
    }

    async init() {
        // Check authentication
        const isAuthenticated = await this.auth.checkAuth();
        if (!isAuthenticated) {
            window.location.href = '/admin/login.html';
            return;
        }

        // Bind events
        this.auth.bindLogoutButtons();
        this.bindEvents();
        
        // Load initial data
        await this.loadBots();
        await this.loadBotStats();
    }

    bindEvents() {
        // Search input
        const searchInput = document.getElementById('searchInput');
        let searchTimeout;
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                this.currentSearch = e.target.value;
                this.currentPage = 1;
                this.loadBots();
            }, 500);
        });

        // Status filter
        document.getElementById('statusFilter').addEventListener('change', (e) => {
            this.currentStatus = e.target.value;
            this.currentPage = 1;
            this.loadBots();
        });

        // Limit select
        document.getElementById('limitSelect').addEventListener('change', (e) => {
            this.currentLimit = parseInt(e.target.value);
            this.currentPage = 1;
            this.loadBots();
        });

        // Refresh button
        document.getElementById('refreshBtn').addEventListener('click', () => {
            this.loadBots();
            this.loadBotStats();
        });

        // Create bot button
        document.getElementById('createBotBtn').addEventListener('click', () => {
            this.showCreateBotModal();
        });

        // Create bot form submit
        document.getElementById('createBotForm').addEventListener('submit', (e) => {
            e.preventDefault();
            this.createBot();
        });

        // Pagination
        document.getElementById('prevBtn').addEventListener('click', () => {
            if (this.currentPage > 1) {
                this.currentPage--;
                this.loadBots();
            }
        });

        document.getElementById('nextBtn').addEventListener('click', () => {
            const totalPages = Math.ceil(this.totalBots / this.currentLimit);
            if (this.currentPage < totalPages) {
                this.currentPage++;
                this.loadBots();
            }
        });

        // Bot actions
        document.addEventListener('click', (e) => {
            const action = e.target.getAttribute('data-action');
            const botId = e.target.getAttribute('data-user-id') || e.target.getAttribute('data-bot-id');
            
            switch (action) {
                case 'view-user':
                case 'view-bot':
                    this.showBotModal(botId);
                    break;
                case 'edit-bot':
                    window.location.href = `bot-edit.html?id=${botId}`;
                    break;
                case 'toggle-status':
                    this.toggleBotStatus(botId);
                    break;
                case 'verify-user':
                case 'verify-bot':
                    this.verifyBot(botId);
                    break;
                case 'delete-user':
                case 'delete-bot':
                    this.deleteBot(botId);
                    break;
                case 'go-to-page':
                    const page = parseInt(e.target.getAttribute('data-page'));
                    this.goToPage(page);
                    break;
                case 'close-modal':
                    this.closeBotModal();
                    break;
                case 'close-create-modal':
                    this.closeCreateBotModal();
                    break;
            }
        });
    }

    async loadBots() {
        try {
            this.showLoading(true);
            
            const params = {
                page: this.currentPage,
                limit: this.currentLimit
            };

            if (this.currentSearch) params.search = this.currentSearch;
            if (this.currentStatus) params.status = this.currentStatus;

            const response = await this.api.getBots(params);
            
            if (response.status === 'success') {
                this.totalBots = response.total;
                this.renderBots(response.bots || response.users);
                this.renderPagination(response.page, response.pages, response.total);
            }
        } catch (error) {
            console.error('Failed to load bots:', error);
            this.showMessage('Failed to load bots', 'error');
        } finally {
            this.showLoading(false);
        }
    }

    async loadBotStats() {
        try {
            const response = await this.api.getBotStats();
            const stats = response.data;
            
            document.getElementById('totalUsersCount').textContent = stats.totalBots || stats.totalUsers || '0';
            document.getElementById('maleUsersCount').textContent = stats.maleBots || stats.maleUsers || '0';
            document.getElementById('femaleUsersCount').textContent = stats.femaleBots || stats.femaleUsers || '0';
        } catch (error) {
            console.error('Failed to load bot stats:', error);
        }
    }

    renderBots(bots) {
        const tbody = document.getElementById('usersTableBody');
        const baseURL = this.api.getServerBaseURL();
        
        if (!bots || bots.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="no-data">No bots found</td></tr>';
            return;
        }

        const html = bots.map(bot => `
            <tr>
                <td>
                    <div class="user-info">
                        <div class="user-avatar">
                            ${bot.profileImages && bot.profileImages.length > 0 ? 
                                `<img src="${baseURL}${bot.profileImages[0]}" alt="${bot.name}" class="avatar-img" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"><div class="avatar-placeholder" style="display:none;">${bot.name ? bot.name.charAt(0).toUpperCase() : 'B'}</div>` : 
                                bot.profilePicture ? 
                                `<img src="${baseURL}${bot.profilePicture}" alt="${bot.name}" class="avatar-img" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"><div class="avatar-placeholder" style="display:none;">${bot.name ? bot.name.charAt(0).toUpperCase() : 'B'}</div>` : 
                                `<div class="avatar-placeholder">${bot.name ? bot.name.charAt(0).toUpperCase() : 'B'}</div>`
                            }
                        </div>
                        <div class="user-details">
                            <div class="user-name">${bot.name || 'N/A'} <span class="bot-badge">🤖</span></div>
                            <div class="user-id">#${bot._id.slice(-6)}</div>
                        </div>
                    </div>
                </td>
                <td>${bot.email || 'N/A'}</td>
                <td>${bot.age || 'N/A'}</td>
                <td>
                    <span class="gender-badge ${bot.gender ? bot.gender.toLowerCase() : 'unknown'}">
                        ${bot.gender || 'N/A'}
                    </span>
                </td>
                <td>
                    <span class="status-badge ${bot.isActive ? 'active' : 'inactive'}">
                        ${bot.isActive ? 'Active' : 'Inactive'}
                    </span>
                </td>
                <td>
                    <span class="verification-badge ${bot.isVerified ? 'verified' : 'unverified'}">
                        ${bot.isVerified ? '✓ Verified' : '✗ Unverified'}
                    </span>
                </td>
                <td>${this.formatDate(bot.createdAt)}</td>
                <td>
                    <div class="action-buttons">
                        <button class="btn btn-sm btn-outline" data-action="view-bot" data-bot-id="${bot._id}" title="View Details">
                            👁️
                        </button>
                        <button class="btn btn-sm btn-primary" data-action="edit-bot" data-bot-id="${bot._id}" title="Edit Bot">
                            ✏️
                        </button>
                        <button class="btn btn-sm ${bot.isActive ? 'btn-warning' : 'btn-success'}" 
                                data-action="toggle-status" data-bot-id="${bot._id}" data-is-active="${bot.isActive}" 
                                title="${bot.isActive ? 'Deactivate' : 'Activate'}">
                            ${bot.isActive ? '🔒' : '🔓'}
                        </button>
                        ${!bot.isVerified ? 
                            `<button class="btn btn-sm btn-info" data-action="verify-bot" data-bot-id="${bot._id}" title="Verify Bot">✓</button>` : 
                            ''
                        }
                        <button class="btn btn-sm btn-danger" data-action="delete-bot" data-bot-id="${bot._id}" title="Delete Bot">
                            🗑️
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');

        tbody.innerHTML = html;
    }

    renderPagination(currentPage, totalPages, totalBots) {
        const start = (currentPage - 1) * this.currentLimit + 1;
        const end = Math.min(currentPage * this.currentLimit, totalBots);
        
        document.getElementById('paginationInfo').textContent = 
            `Showing ${start}-${end} of ${totalBots} bots`;

        // Update pagination buttons
        document.getElementById('prevBtn').disabled = currentPage <= 1;
        document.getElementById('nextBtn').disabled = currentPage >= totalPages;

        // Render page numbers
        const pageNumbers = document.getElementById('pageNumbers');
        let pagesHtml = '';
        
        const startPage = Math.max(1, currentPage - 2);
        const endPage = Math.min(totalPages, currentPage + 2);

        for (let i = startPage; i <= endPage; i++) {
            pagesHtml += `
                <button class="page-btn ${i === currentPage ? 'active' : ''}" 
                        data-action="go-to-page" data-page="${i}">
                    ${i}
                </button>
            `;
        }

        pageNumbers.innerHTML = pagesHtml;
    }

    goToPage(page) {
        this.currentPage = page;
        this.loadBots();
    }

    async showBotModal(botId) {
        if (window.botModal) {
            await window.botModal.show(botId);
        } else {
            console.error('Bot modal not initialized');
            this.showMessage('Bot modal not available', 'error');
        }
    }

    // renderBotModal method removed - now handled by BotModal class

    closeBotModal() {
        if (window.botModal) {
            window.botModal.close();
        } else {
            document.getElementById('userModal').style.display = 'none';
        }
    }

    showCreateBotModal() {
        document.getElementById('createBotModal').style.display = 'flex';
        // Reset form
        document.getElementById('createBotForm').reset();
    }

    closeCreateBotModal() {
        document.getElementById('createBotModal').style.display = 'none';
        document.getElementById('createBotForm').reset();
    }

    async createBot() {
        try {
            const form = document.getElementById('createBotForm');
            const formData = new FormData(form);
            
            // Convert form data to object
            const botData = {};
            for (let [key, value] of formData.entries()) {
                if (key === 'interests' && value) {
                    // Split interests by comma and trim whitespace
                    botData[key] = value.split(',').map(interest => interest.trim()).filter(interest => interest);
                } else if (key === 'age' || key === 'height') {
                    // Convert to number
                    botData[key] = value ? parseInt(value) : undefined;
                } else if (key !== 'profileImages') {
                    botData[key] = value || undefined;
                }
            }

            // Handle profile images upload
            const profileImages = formData.getAll('profileImages');
            if (profileImages.length > 0 && profileImages[0].size > 0) {
                // Upload images first
                const uploadedImages = await this.uploadProfileImages(profileImages);
                botData.profileImages = uploadedImages;
            }

            // Create bot
            const response = await this.api.createBot(botData);
            
            if (response.status === 'success') {
                this.showMessage('Bot başarıyla oluşturuldu', 'success');
                this.closeCreateBotModal();
                this.loadBots();
                this.loadBotStats();
            }
        } catch (error) {
            console.error('Failed to create bot:', error);
            this.showMessage('Bot oluşturulurken hata oluştu: ' + (error.message || 'Bilinmeyen hata'), 'error');
        }
    }

    async uploadProfileImages(images) {
        try {
            const uploadedPaths = [];
            
            for (const image of images) {
                if (image.size === 0) continue;
                
                const formData = new FormData();
                formData.append('image', image);
                formData.append('type', 'profile');
                
                const response = await fetch(`${this.api.getServerBaseURL()}/api/upload`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
                    },
                    body: formData
                });
                
                if (!response.ok) {
                    throw new Error(`Upload failed: ${response.status}`);
                }
                
                const result = await response.json();
                if (result.status === 'success' && result.data.filePath) {
                    uploadedPaths.push(result.data.filePath);
                }
            }
            
            return uploadedPaths;
        } catch (error) {
            console.error('Failed to upload images:', error);
            throw new Error('Fotoğraf yükleme başarısız');
        }
    }

    async toggleBotStatus(botId) {
        try {
            const response = await this.api.toggleBotStatus(botId);
            if (response.status === 'success') {
                this.showMessage('Bot status updated successfully', 'success');
                this.loadBots();
            }
        } catch (error) {
            console.error('Failed to toggle bot status:', error);
            this.showMessage('Failed to update bot status', 'error');
        }
    }

    async verifyBot(botId) {
        try {
            const response = await this.api.verifyBot(botId);
            if (response.status === 'success') {
                this.showMessage('Bot verified successfully', 'success');
                this.loadBots();
            }
        } catch (error) {
            console.error('Failed to verify bot:', error);
            this.showMessage('Failed to verify bot', 'error');
        }
    }

    async deleteBot(botId) {
        const reason = prompt('Please provide a reason for deleting this bot:');
        if (!reason) return;
        
        const deleteData = confirm('Do you want to permanently delete all bot data? (Click Cancel for soft delete)');
        
        try {
            const response = await this.api.deleteBot(botId, reason, deleteData);
            if (response.status === 'success') {
                this.showMessage('Bot deleted successfully', 'success');
                this.loadBots();
                this.loadBotStats();
            }
        } catch (error) {
            console.error('Failed to delete bot:', error);
            this.showMessage('Failed to delete bot', 'error');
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
        // Create and show message
        const messageEl = document.createElement('div');
        messageEl.className = `alert alert-${type}`;
        messageEl.textContent = message;
        document.body.appendChild(messageEl);

        setTimeout(() => {
            messageEl.remove();
        }, 5000);
    }
}

// Carousel functions moved to BotModal class

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { BotAPI, BotManager };
}