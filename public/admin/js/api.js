/**
 * API Communication Module
 * Centralized API calls for admin panel
 */

class AdminAPI {
    constructor() {
        this.baseURL = '/api/admin';
        this.serverBaseURL = window.location.origin;
        this.token = localStorage.getItem('adminToken');
    }

    /**
     * Get server base URL for file paths
     */
    getServerBaseURL() {
        return this.serverBaseURL;
    }

    /**
     * Get authorization headers
     */
    getHeaders() {
        const headers = {
            'Content-Type': 'application/json'
        };
        
        if (this.token) {
            headers['Authorization'] = `Bearer ${this.token}`;
        }
        
        return headers;
    }

    /**
     * Handle API response
     */
    async handleResponse(response) {
        const data = await response.json();
        
        if (!response.ok) {
            if (response.status === 401) {
                // Token expired or invalid
                this.clearToken();
                window.location.href = '/admin/login.html';
                throw new Error('Authentication required');
            }
            throw new Error(data.message || 'API request failed');
        }
        
        return data;
    }

    /**
     * Set authentication token
     */
    setToken(token) {
        this.token = token;
        localStorage.setItem('adminToken', token);
    }

    /**
     * Clear authentication token
     */
    clearToken() {
        this.token = null;
        localStorage.removeItem('adminToken');
        localStorage.removeItem('adminData');
    }

    /**
     * Check if user is authenticated
     */
    isAuthenticated() {
        return !!this.token;
    }

    // Authentication API calls
    async login(email, password) {
        const response = await fetch(`${this.baseURL}/auth/login`, {
            method: 'POST',
            headers: this.getHeaders(),
            body: JSON.stringify({ email, password })
        });
        
        const data = await this.handleResponse(response);
        
        if (data.success && data.data.token) {
            this.setToken(data.data.token);
            localStorage.setItem('adminData', JSON.stringify(data.data.admin));
        }
        
        return data;
    }

    async validateToken() {
        if (!this.token) {
            throw new Error('No token available');
        }
        
        const response = await fetch(`${this.baseURL}/auth/profile`, {
            headers: this.getHeaders()
        });
        
        return await this.handleResponse(response);
    }

    // User Management API calls
    async getUsers(params = {}) {
        const queryString = new URLSearchParams(params).toString();
        const url = `${this.baseURL}/users${queryString ? '?' + queryString : ''}`;
        
        const response = await fetch(url, {
            headers: this.getHeaders()
        });
        
        return await this.handleResponse(response);
    }

    async getUser(userId) {
        const response = await fetch(`${this.baseURL}/users/${userId}`, {
            headers: this.getHeaders()
        });
        
        return await this.handleResponse(response);
    }

    async updateUser(userId, userData) {
        const response = await fetch(`${this.baseURL}/users/${userId}`, {
            method: 'PUT',
            headers: this.getHeaders(),
            body: JSON.stringify(userData)
        });
        
        return await this.handleResponse(response);
    }

    async toggleUserStatus(userId) {
        const response = await fetch(`${this.baseURL}/users/${userId}/toggle-status`, {
            method: 'PATCH',
            headers: this.getHeaders()
        });
        
        return await this.handleResponse(response);
    }

    async deleteUser(userId, reason = 'Admin deletion') {
        const response = await fetch(`${this.baseURL}/users/${userId}`, {
            method: 'DELETE',
            headers: this.getHeaders(),
            body: JSON.stringify({ reason })
        });
        
        return await this.handleResponse(response);
    }

    // Dashboard and Analytics API calls
    async getDashboardStats() {
        const response = await fetch(`${this.baseURL}/auth/dashboard-stats`, {
            headers: this.getHeaders()
        });
        
        return await this.handleResponse(response);
    }

    async getRecentActivity() {
        const response = await fetch(`${this.baseURL}/auth/recent-activity`, {
            headers: this.getHeaders()
        });
        
        return await this.handleResponse(response);
    }

    async getAnalytics(period = '30d') {
        const response = await fetch(`${this.baseURL}/analytics?period=${period}`, {
            headers: this.getHeaders()
        });
        
        return await this.handleResponse(response);
    }

    async getReports(params = {}) {
        const queryString = new URLSearchParams(params).toString();
        const url = `${this.baseURL}/reports${queryString ? '?' + queryString : ''}`;
        
        const response = await fetch(url, {
            headers: this.getHeaders()
        });
        
        return await this.handleResponse(response);
    }

    /**
     * Get admins
     */
    async getAdmins() {
        const response = await fetch(`${this.baseURL}/admin/admins`, {
            headers: this.getHeaders()
        });
        return this.handleResponse(response);
    }

    /**
     * Get bots
     */
    async getBots() {
        const response = await fetch(`${this.baseURL}/admin/bots`, {
            headers: this.getHeaders()
        });
        return this.handleResponse(response);
    }

    /**
     * Create admin
     */
    async createAdmin(adminData) {
        const response = await fetch(`${this.baseURL}/admin/admins`, {
            method: 'POST',
            headers: this.getHeaders(),
            body: JSON.stringify(adminData)
        });
        return this.handleResponse(response);
    }

    /**
     * Update admin
     */
    async updateAdmin(adminId, adminData) {
        const response = await fetch(`${this.baseURL}/admin/admins/${adminId}`, {
            method: 'PUT',
            headers: this.getHeaders(),
            body: JSON.stringify(adminData)
        });
        return this.handleResponse(response);
    }

    /**
     * Delete admin
     */
    async deleteAdmin(adminId) {
        const response = await fetch(`${this.baseURL}/admin/admins/${adminId}`, {
            method: 'DELETE',
            headers: this.getHeaders()
        });
        return this.handleResponse(response);
    }

    /**
     * Create bot
     */
    async createBot(botData) {
        const response = await fetch(`${this.baseURL}/admin/bots`, {
            method: 'POST',
            headers: this.getHeaders(),
            body: JSON.stringify(botData)
        });
        return this.handleResponse(response);
    }

    /**
     * Update bot
     */
    async updateBot(botId, botData) {
        const response = await fetch(`${this.baseURL}/admin/bots/${botId}`, {
            method: 'PUT',
            headers: this.getHeaders(),
            body: JSON.stringify(botData)
        });
        return this.handleResponse(response);
    }

    /**
     * Toggle bot status
     */
    async toggleBot(botId) {
        const response = await fetch(`${this.baseURL}/admin/bots/${botId}/toggle`, {
            method: 'POST',
            headers: this.getHeaders()
        });
        return this.handleResponse(response);
    }

    /**
     * Get user statistics
     */
    async getUserStats() {
        const response = await fetch(`${this.baseURL}/users/statistics`, {
            headers: this.getHeaders()
        });
        return this.handleResponse(response);
    }
}

// Create global API instance
window.adminAPI = new AdminAPI();

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AdminAPI;
}