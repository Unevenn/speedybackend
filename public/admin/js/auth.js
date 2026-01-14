/**
 * Authentication Module
 * Handles login, logout, and route protection
 */

class AdminAuth {
    constructor() {
        this.init();
    }

    init() {
        // Check authentication on page load
        this.checkAuth();
        
        // Bind login form if exists
        this.bindLoginForm();
        
        // Bind logout buttons if exists
        this.bindLogoutButtons();
        
        // Initialize dashboard if on dashboard page
        if (window.location.pathname.includes('dashboard.html')) {
            this.initDashboard();
            this.initSidebarTabs();
        }
    }

    /**
     * Check if user is authenticated and redirect if necessary
     */
    async checkAuth() {
        const currentPage = window.location.pathname;
        const isLoginPage = currentPage.includes('login.html');
        
        if (isLoginPage) {
            // If already authenticated, redirect to users page
            if (adminAPI.isAuthenticated()) {
                try {
                    await adminAPI.validateToken();
                    window.location.href = '/admin/users.html';
                    return true;
                } catch (error) {
                    // Token invalid, clear and stay on login
                    adminAPI.clearToken();
                    return false;
                }
            }
            return false;
        }
        
        // For all other admin pages, require authentication
        if (!adminAPI.isAuthenticated()) {
            window.location.href = '/admin/login.html';
            return false;
        }
        
        // Validate token
        try {
            await adminAPI.validateToken();
            this.updateNavigation();
            return true;
        } catch (error) {
            console.error('Token validation failed:', error);
            window.location.href = '/admin/login.html';
            return false;
        }
    }

    /**
     * Bind login form submission
     */
    bindLoginForm() {
        const loginForm = document.getElementById('loginForm');
        if (!loginForm) return;
        
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await this.handleLogin(e);
        });
    }

    /**
     * Handle login form submission
     */
    async handleLogin(e) {
        const form = e.target;
        const email = form.email.value.trim();
        const password = form.password.value;
        const submitBtn = form.querySelector('button[type="submit"]');
        
        // Clear previous messages
        this.clearMessages();
        
        // Validate inputs
        if (!email || !password) {
            this.showMessage('Please fill in all fields', 'error');
            return;
        }
        
        // Show loading state
        this.setLoadingState(submitBtn, true);
        
        try {
            const response = await adminAPI.login(email, password);
            
            if (response.success) {
                this.showMessage('Login successful! Redirecting...', 'success');
                
                // Redirect after short delay
                setTimeout(() => {
                    window.location.href = '/admin/users.html';
                }, 1000);
            } else {
                this.showMessage(response.message || 'Login failed', 'error');
            }
        } catch (error) {
            console.error('Login error:', error);
            this.showMessage(error.message || 'Login failed. Please try again.', 'error');
        } finally {
            this.setLoadingState(submitBtn, false);
        }
    }

    /**
     * Bind logout buttons
     */
    bindLogoutButtons() {
        const logoutBtns = document.querySelectorAll('[data-action="logout"], .logout-btn');
        logoutBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                this.logout();
            });
        });
    }

    /**
     * Logout user
     */
    logout() {
        adminAPI.clearToken();
        window.location.href = '/admin/login.html';
    }

    /**
     * Initialize sidebar tabs
     */
    initSidebarTabs() {
        const tabButtons = document.querySelectorAll('.nav-item');
        const tabContents = document.querySelectorAll('.tab-content');
        
        // Set default active tab
        this.setActiveTab('users');
        
        tabButtons.forEach(button => {
            button.addEventListener('click', (e) => {
                e.preventDefault();
                const tabId = button.getAttribute('data-tab');
                this.setActiveTab(tabId);
            });
        });
    }

    /**
     * Set active tab
     */
    setActiveTab(tabId) {
        // Remove active class from all tabs and contents
        document.querySelectorAll('.nav-item').forEach(item => {
            item.classList.remove('active');
        });
        document.querySelectorAll('.tab-content').forEach(content => {
            content.classList.remove('active');
        });
        
        // Add active class to selected tab and content
        const activeTab = document.querySelector(`[data-tab="${tabId}"]`);
        const activeContent = document.getElementById(`${tabId}-content`);
        
        if (activeTab) activeTab.classList.add('active');
        if (activeContent) activeContent.classList.add('active');
        
        // Load content based on tab
        this.loadTabContent(tabId);
    }

    /**
     * Load tab content
     */
    async loadTabContent(tabId) {
        const contentDiv = document.getElementById(`${tabId}-content`);
        if (!contentDiv) return;
        
        try {
            switch(tabId) {
                case 'users':
                    await this.loadUsersContent(contentDiv);
                    break;
                case 'admins':
                    await this.loadAdminsContent(contentDiv);
                    break;
                case 'bots':
                    await this.loadBotsContent(contentDiv);
                    break;
            }
        } catch (error) {
            console.error(`Error loading ${tabId} content:`, error);
            contentDiv.innerHTML = `<p class="error-message">Error loading ${tabId} data</p>`;
        }
    }

    /**
     * Load users content
     */
    async loadUsersContent(container) {
        container.innerHTML = '<div class="loading">Loading users...</div>';
        
        try {
            const users = await adminAPI.getUsers();
            container.innerHTML = `
                <div class="content-header">
                    <h3>User Management</h3>
                    <button class="btn btn-primary" onclick="window.location.href='users.html'">Manage Users</button>
                </div>
                <div class="users-grid">
                    ${users.slice(0, 6).map(user => `
                        <div class="user-card">
                            <div class="user-avatar">
                                <span>${user.username.charAt(0).toUpperCase()}</span>
                            </div>
                            <div class="user-info">
                                <h4>${user.username}</h4>
                                <p>${user.email}</p>
                                <span class="user-status ${user.isActive ? 'active' : 'inactive'}">
                                    ${user.isActive ? 'Active' : 'Inactive'}
                                </span>
                            </div>
                        </div>
                    `).join('')}
                </div>
                <div class="content-footer">
                    <p>Showing ${Math.min(6, users.length)} of ${users.length} users</p>
                </div>
            `;
        } catch (error) {
            container.innerHTML = '<p class="error-message">Error loading users</p>';
        }
    }

    /**
     * Load admins content
     */
    async loadAdminsContent(container) {
        container.innerHTML = '<div class="loading">Loading admins...</div>';
        
        try {
            const admins = await adminAPI.getAdmins();
            container.innerHTML = `
                <div class="content-header">
                    <h3>Admin Management</h3>
                    <button class="btn btn-primary" onclick="this.showAddAdminModal()">Add Admin</button>
                </div>
                <div class="admins-list">
                    ${admins.map(admin => `
                        <div class="admin-item">
                            <div class="admin-avatar">
                                <span>${admin.username.charAt(0).toUpperCase()}</span>
                            </div>
                            <div class="admin-info">
                                <h4>${admin.username}</h4>
                                <p>${admin.email}</p>
                                <span class="admin-role">${admin.role || 'Admin'}</span>
                            </div>
                            <div class="admin-actions">
                                <button class="btn btn-sm btn-outline" onclick="this.editAdmin('${admin.id}')">Edit</button>
                                <button class="btn btn-sm btn-danger" onclick="this.deleteAdmin('${admin.id}')">Delete</button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        } catch (error) {
            container.innerHTML = '<p class="error-message">Error loading admins</p>';
        }
    }

    /**
     * Load bots content
     */
    async loadBotsContent(container) {
        container.innerHTML = '<div class="loading">Loading bots...</div>';
        
        try {
            const bots = await adminAPI.getBots();
            container.innerHTML = `
                <div class="content-header">
                    <h3>Bot Management</h3>
                    <button class="btn btn-primary" onclick="this.showAddBotModal()">Add Bot</button>
                </div>
                <div class="bots-grid">
                    ${bots.map(bot => `
                        <div class="bot-card">
                            <div class="bot-status ${bot.isActive ? 'online' : 'offline'}">
                                <span class="status-indicator"></span>
                                ${bot.isActive ? 'Online' : 'Offline'}
                            </div>
                            <div class="bot-info">
                                <h4>${bot.name}</h4>
                                <p>${bot.description || 'No description'}</p>
                                <div class="bot-stats">
                                    <span>Messages: ${bot.messageCount || 0}</span>
                                    <span>Uptime: ${bot.uptime || '0h'}</span>
                                </div>
                            </div>
                            <div class="bot-actions">
                                <button class="btn btn-sm ${bot.isActive ? 'btn-danger' : 'btn-success'}" 
                                        onclick="this.toggleBot('${bot.id}')">
                                    ${bot.isActive ? 'Stop' : 'Start'}
                                </button>
                                <button class="btn btn-sm btn-outline" onclick="this.editBot('${bot.id}')">Edit</button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        } catch (error) {
            container.innerHTML = '<p class="error-message">Error loading bots</p>';
        }
    }

    /**
     * Initialize dashboard
     */
    async initDashboard() {
        try {
            const stats = await adminAPI.getDashboardStats();
            const activities = await adminAPI.getRecentActivities();
            
            // Update stats
            this.updateDashboardStats(stats);
            
            // Update activities
            this.updateRecentActivities(activities);
        } catch (error) {
            console.error('Error initializing dashboard:', error);
        }
    }

    /**
     * Update dashboard stats
     */
    updateDashboardStats(stats) {
        const elements = {
            'total-users': stats.totalUsers || 0,
            'active-users': stats.activeUsers || 0,
            'total-bots': stats.totalBots || 0,
            'system-uptime': stats.systemUptime || '0h'
        };
        
        Object.entries(elements).forEach(([id, value]) => {
            const element = document.getElementById(id);
            if (element) element.textContent = value;
        });
    }

    /**
     * Update recent activities
     */
    updateRecentActivities(activities) {
        const container = document.getElementById('recent-activities');
        if (!container) return;
        
        container.innerHTML = activities.map(activity => `
            <div class="activity-item">
                <div class="activity-icon">📝</div>
                <div class="activity-content">
                    <p>${activity.description}</p>
                    <span class="activity-time">${activity.timestamp}</span>
                </div>
            </div>
        `).join('');
    }

    /**
     * Update navigation based on authentication state
     */
    updateNavigation() {
        const adminData = JSON.parse(localStorage.getItem('adminData') || '{}');
        
        // Update admin name if element exists
        const adminNameEl = document.querySelector('.admin-name');
        if (adminNameEl && adminData.name) {
            adminNameEl.textContent = adminData.name;
        }
        
        // Update admin email if element exists
        const adminEmailEl = document.querySelector('.admin-email');
        if (adminEmailEl && adminData.email) {
            adminEmailEl.textContent = adminData.email;
        }
        
        // Highlight current page in navigation
        this.highlightCurrentPage();
    }

    /**
     * Highlight current page in navigation
     */
    highlightCurrentPage() {
        const currentPage = window.location.pathname;
        const navLinks = document.querySelectorAll('.nav a');
        
        navLinks.forEach(link => {
            link.classList.remove('active');
            if (link.getAttribute('href') && currentPage.includes(link.getAttribute('href'))) {
                link.classList.add('active');
            }
        });
    }

    /**
     * Show loading state on button
     */
    setLoadingState(button, isLoading) {
        if (isLoading) {
            button.disabled = true;
            button.innerHTML = '<span class="loading"></span> Logging in...';
        } else {
            button.disabled = false;
            button.innerHTML = 'Login';
        }
    }

    /**
     * Show message to user
     */
    showMessage(message, type = 'info') {
        // Remove existing messages
        this.clearMessages();
        
        const messageEl = document.createElement('div');
        messageEl.className = `alert alert-${type}`;
        messageEl.textContent = message;
        
        // Find container to insert message
        const container = document.querySelector('.login-card') || 
                         document.querySelector('.card') || 
                         document.querySelector('.container');
        
        if (container) {
            container.insertBefore(messageEl, container.firstChild);
            
            // Auto-remove success messages
            if (type === 'success') {
                setTimeout(() => {
                    messageEl.remove();
                }, 3000);
            }
        }
    }

    /**
     * Clear all messages
     */
    clearMessages() {
        const messages = document.querySelectorAll('.alert');
        messages.forEach(msg => msg.remove());
    }

    /**
     * Get current admin data
     */
    getCurrentAdmin() {
        return JSON.parse(localStorage.getItem('adminData') || '{}');
    }

    /**
     * Check if admin has specific permission
     */
    hasPermission(permission) {
        const adminData = this.getCurrentAdmin();
        return adminData.permissions && adminData.permissions.includes(permission);
    }
}

// Initialize authentication when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    window.adminAuth = new AdminAuth();
});

// Export for module usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AdminAuth;
}