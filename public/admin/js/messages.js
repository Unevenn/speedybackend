class MessagesManager {
    constructor() {
        this.currentPage = 1;
        this.pageSize = 25;
        this.totalPages = 0;
        this.totalMatches = 0;
        this.currentFilters = {
            status: 'matched',
            search: '',
            sortBy: 'recent'
        };
        this.matches = [];
        this.isLoading = false;
    }

    init() {
        this.initializeElements();
        this.attachEventListeners();
        this.loadMatches();
        this.loadStats();
    }

    initializeElements() {
        // Filter elements
        this.searchInput = document.getElementById('searchInput');
        this.searchBtn = document.getElementById('searchBtn');
        this.statusFilter = document.getElementById('statusFilter');
        this.sortBySelect = document.getElementById('sortBy');
        this.refreshBtn = document.getElementById('refreshBtn');
        this.pageSizeSelect = document.getElementById('pageSizeSelect');

        // Table elements
        this.messagesTable = document.getElementById('messagesTable');
        this.messagesTableBody = document.getElementById('messagesTableBody');
        this.loadingSpinner = document.getElementById('loadingSpinner');

        // Pagination elements
        this.paginationInfo = document.getElementById('paginationInfo');
        this.prevPageBtn = document.getElementById('prevPageBtn');
        this.nextPageBtn = document.getElementById('nextPageBtn');
        this.pageNumbers = document.getElementById('pageNumbers');

        // Modal elements
        this.matchModal = document.getElementById('matchModal');
        this.matchModalBody = document.getElementById('matchModalBody');
        this.closeMatchModal = document.getElementById('closeMatchModal');
        this.closeModalBtn = document.getElementById('closeModalBtn');

        // Stats elements
        this.totalMatchesCount = document.getElementById('totalMatchesCount');
        this.activeMatchesCount = document.getElementById('activeMatchesCount');
        this.expiringSoonCount = document.getElementById('expiringSoonCount');
        this.avgMessagesCount = document.getElementById('avgMessagesCount');

        // Export button
        this.exportBtn = document.getElementById('exportBtn');
    }

    attachEventListeners() {
        // Search functionality
        this.searchBtn.addEventListener('click', () => this.handleSearch());
        this.searchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                this.handleSearch();
            }
        });

        // Filter changes
        this.statusFilter.addEventListener('change', () => this.handleFilterChange());
        this.sortBySelect.addEventListener('change', () => this.handleFilterChange());
        this.pageSizeSelect.addEventListener('change', () => this.handlePageSizeChange());

        // Refresh button
        this.refreshBtn.addEventListener('click', () => this.refreshData());

        // Pagination
        this.prevPageBtn.addEventListener('click', () => this.goToPage(this.currentPage - 1));
        this.nextPageBtn.addEventListener('click', () => this.goToPage(this.currentPage + 1));

        // Modal close events
        this.closeMatchModal.addEventListener('click', () => this.closeModal());
        this.closeModalBtn.addEventListener('click', () => this.closeModal());
        this.matchModal.addEventListener('click', (e) => {
            if (e.target === this.matchModal) {
                this.closeModal();
            }
        });

        // Export functionality
        this.exportBtn.addEventListener('click', () => this.exportMatches());
    }

    async loadMatches() {
        if (this.isLoading) return;
        
        this.isLoading = true;
        this.showLoading(true);

        try {
            const params = new URLSearchParams({
                page: this.currentPage,
                limit: this.pageSize,
                status: this.currentFilters.status,
                search: this.currentFilters.search,
                sortBy: this.currentFilters.sortBy
            });

            const response = await fetch(`/api/admin/matches?${params}`, {
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
                }
            });

            if (!response.ok) {
                throw new Error('Failed to load matches');
            }

            const data = await response.json();
            this.matches = data.data.matches;
            this.totalMatches = data.data.total;
            this.totalPages = data.data.totalPages;

            this.renderMatches();
            this.updatePagination();

        } catch (error) {
            console.error('Error loading matches:', error);
            this.showError('Failed to load matches. Please try again.');
        } finally {
            this.isLoading = false;
            this.showLoading(false);
        }
    }

    async loadStats() {
        try {
            const response = await fetch('/api/admin/matches/stats', {
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
                }
            });

            if (!response.ok) {
                throw new Error('Failed to load stats');
            }

            const response_data = await response.json();
            const stats = response_data.data;
            
            // Update stat cards
            document.getElementById('totalMatchesCount').textContent = stats.totalMatches || 0;
            document.getElementById('finishedMatchesCount').textContent = stats.finishedMatches || 0;
            document.getElementById('expiredMatchesCount').textContent = stats.expiredMatches || 0;
        } catch (error) {
            console.error('Error loading stats:', error);
            this.showError('Failed to load statistics');
        }
    }

    renderMatches() {
        if (!this.matches || this.matches.length === 0) {
            this.messagesTableBody.innerHTML = `
                <tr>
                    <td colspan="8" class="text-center" style="padding: 2rem; color: #6c757d;">
                        <div style="font-size: 1.2rem; margin-bottom: 0.5rem;">📭</div>
                        <div>No matches found</div>
                    </td>
                </tr>
            `;
            return;
        }

        this.messagesTableBody.innerHTML = this.matches.map(match => this.renderMatchRow(match)).join('');
        
        // Attach event listeners to action buttons
        this.attachRowEventListeners();
    }

    renderMatchRow(match) {
        const senderInfo = match.senderId || {};
        const receiverInfo = match.receiverId || {};
        const matchScore = match.matchScore || 0;
        const lastMessage = match.lastMessage || {};
        const matchedAt = match.matchedAt ? new Date(match.matchedAt).toLocaleDateString() : '-';
        const chatExpiresAt = match.chatLifetime ? new Date(match.chatLifetime).toLocaleDateString() : '-';
        
        return `
            <tr data-match-id="${match._id}">
                <td>
                    <div class="match-id">
                        <span style="font-family: monospace; font-size: 0.75rem; color: #6c757d;">
                            ${match._id.slice(-8)}
                        </span>
                    </div>
                </td>
                <td>
                    <div class="participants-container">
                        <div class="participant">
                            ${this.generateAvatarHtml(senderInfo)}
                            <span class="participant-name">${senderInfo.name || 'Unknown'}</span>
                        </div>
                        <div class="participant">
                            ${this.generateAvatarHtml(receiverInfo)}
                            <span class="participant-name">${receiverInfo.name || 'Unknown'}</span>
                        </div>
                    </div>
                </td>
                <td>
                    <div class="match-score">
                        <span class="score-value">${matchScore}%</span>
                        <div class="score-bar">
                            <div class="score-fill" style="width: ${matchScore}%"></div>
                        </div>
                    </div>
                </td>
                <td>
                    <span class="status-badge ${match.status}">${match.status}</span>
                </td>
                <td>
                    <div class="last-message">
                        ${lastMessage.content ? `
                            <div class="message-content">${this.truncateText(lastMessage.content, 50)}</div>
                            <div class="message-time">${this.formatRelativeTime(lastMessage.sentAt)}</div>
                        ` : '<span style="color: #6c757d;">No messages yet</span>'}
                    </div>
                </td>
                <td>
                    <div class="date-display">
                        <span class="date-primary">${matchedAt}</span>
                        <span class="date-secondary">${this.formatRelativeTime(match.matchedAt)}</span>
                    </div>
                </td>
                <td>
                    <div class="date-display">
                        <span class="date-primary">${chatExpiresAt}</span>
                        ${match.chatLifetime ? `<span class="date-secondary">${this.formatRelativeTime(match.chatLifetime)}</span>` : ''}
                    </div>
                </td>
                <td>
                    <div class="action-buttons">
                        <button class="btn btn-view btn-sm" data-match-id="${match._id}">
                            👁️ View
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }

    attachRowEventListeners() {
        // Add event listeners for View buttons
        const viewButtons = document.querySelectorAll('.btn-view');
        viewButtons.forEach(button => {
            button.addEventListener('click', (e) => {
                const matchId = e.target.getAttribute('data-match-id');
                if (matchId) {
                    this.viewMatch(matchId);
                }
            });
        });
    }

    async viewMatch(matchId) {
        try {
            const response = await fetch(`/api/admin/matches/${matchId}`, {
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
                }
            });

            if (!response.ok) {
                throw new Error('Failed to load match details');
            }

            const match = await response.json();
            this.showMatchModal(match);

        } catch (error) {
            console.error('Error loading match details:', error);
            this.showError('Failed to load match details.');
        }
    }

    showMatchModal(match) {
        // Set current match for participant identification
        this.currentMatch = match.data;
        
        const senderInfo = match.data.senderId || {};
        const receiverInfo = match.data.receiverId || {};
        const matchScore = match.data.matchScore || 0;
        const messageCount = match.data.messageCount || 0;
        
        this.matchModalBody.innerHTML = `
            <div class="match-details-modern">
                <!-- Header Section -->
                <div class="match-header-modern">
                    <div class="match-title-section">
                        <div class="match-icon">
                            <i class="fas fa-heart"></i>
                        </div>
                        <div class="match-title-content">
                            <h3 class="match-title">Match Details</h3>
                            <p class="match-subtitle">Connection established on ${this.formatDateTime(match.data.createdAt)}</p>
                        </div>
                    </div>
                    <button class="close-btn" onclick="messagesManager.closeModal()" aria-label="Close modal">
                        <i class="fas fa-times"></i>
                    </button>
                    <div class="match-stats-grid">
                        <div class="stat-card status-${this.getStatusClass(match.data.status)}">
                            <div class="stat-icon">📊</div>
                            <div class="stat-content">
                                <span class="stat-label">Status</span>
                                <span class="stat-value">${this.formatStatus(match.data.status)}</span>
                            </div>
                        </div>
                        <div class="stat-card score">
                            <div class="stat-icon">⭐</div>
                            <div class="stat-content">
                                <span class="stat-label">Compatibility</span>
                                <span class="stat-value">${matchScore}%</span>
                            </div>
                        </div>
                        <div class="stat-card messages">
                            <div class="stat-icon">💬</div>
                            <div class="stat-content">
                                <span class="stat-label">Messages</span>
                                <span class="stat-value">${messageCount}</span>
                            </div>
                        </div>
                        <div class="stat-card activity">
                            <div class="stat-icon">🕒</div>
                            <div class="stat-content">
                                <span class="stat-label">Last Activity</span>
                                <span class="stat-value">${match.data.lastActivity ? this.formatRelativeTime(match.data.lastActivity) : 'No activity'}</span>
                            </div>
                        </div>
                    </div>
                </div>
                
                <!-- Participants Section -->
                <div class="participants-modern">
                    <div class="section-title">
                        <div class="section-icon">
                            <i class="fas fa-users"></i>
                        </div>
                        <h5>Participants</h5>
                    </div>
                    <div class="participants-grid">
                        <div class="participant-card-modern">
                            <div class="participant-avatar-section">
                                ${this.generateAvatarHtmlLarge(senderInfo)}
                                <div class="participant-status online"></div>
                            </div>
                            <div class="participant-info">
                                <div class="participant-name">${senderInfo.name || 'Unknown User'}</div>
                                <div class="participant-meta">${senderInfo.age ? `${senderInfo.age} years old` : ''}</div>
                            </div>
                        </div>
                        
                        <div class="connection-indicator">
                            <div class="connection-line"></div>
                            <div class="connection-heart">💖</div>
                            <div class="connection-line"></div>
                        </div>
                        
                        <div class="participant-card-modern">
                            <div class="participant-avatar-section">
                                ${this.generateAvatarHtmlLarge(receiverInfo)}
                                <div class="participant-status online"></div>
                            </div>
                            <div class="participant-info">
                                <div class="participant-name">${receiverInfo.name || 'Unknown User'}</div>
                                <div class="participant-meta">${receiverInfo.age ? `${receiverInfo.age} years old` : ''}</div>
                            </div>
                        </div>
                    </div>
                </div>
                
                <!-- Timeline Section -->
                <div class="timeline-modern">
                    <div class="section-title">
                        <div class="section-icon">
                            <i class="fas fa-history"></i>
                        </div>
                        <h5>Relationship Timeline</h5>
                    </div>
                    <div class="timeline-container-modern">
                        <div class="timeline-item-modern">
                            <div class="timeline-marker matched"></div>
                            <div class="timeline-content">
                                <h6 class="timeline-title">Match Created</h6>
                                <p class="timeline-date">${match.data.matchedAt ? this.formatDateTime(match.data.matchedAt) : 'Date unknown'}</p>
                                <p class="timeline-description">Users were successfully matched based on compatibility</p>
                            </div>
                        </div>
                        ${match.data.chatStartedAt ? `
                            <div class="timeline-item-modern">
                                <div class="timeline-marker chat-started"></div>
                                <div class="timeline-content">
                                    <h6 class="timeline-title">Conversation Started</h6>
                                    <p class="timeline-date">${this.formatDateTime(match.data.chatStartedAt)}</p>
                                    <p class="timeline-description">First message was exchanged</p>
                                </div>
                            </div>
                        ` : ''}
                        ${match.data.chatLifetime ? `
                            <div class="timeline-item-modern">
                                <div class="timeline-marker expires"></div>
                                <div class="timeline-content">
                                    <h6 class="timeline-title">Chat Expiration</h6>
                                    <p class="timeline-date">${this.formatDateTime(match.data.chatLifetime)}</p>
                                    <p class="timeline-description">Conversation will expire on this date</p>
                                </div>
                            </div>
                        ` : ''}
                    </div>
                </div>
                
                <!-- Messages Section -->
                <div class="messages-section-modern">
                    <div class="messages-header-modern">
                        <h4 class="section-title">
                            <span class="section-icon">💬</span>
                            Recent Conversation
                        </h4>
                        <div class="messages-actions-modern">
                            <button class="btn-modern btn-primary" data-match-id="${match.data._id}" id="viewAllMessagesBtn">
                                <span class="btn-icon">📱</span>
                                <span class="btn-text">View Full Conversation</span>
                            </button>
                            <button class="btn-modern btn-secondary" onclick="messagesManager.exportChatHistory(match.data.recentMessages || [], match.data)">
                                <span class="btn-icon">📥</span>
                                <span class="btn-text">Export Chat</span>
                            </button>
                        </div>
                    </div>
                    <div class="recent-messages-modern" id="recentMessages">
                        ${this.renderRecentMessages(match.data.recentMessages || [])}
                    </div>
                </div>
                
                ${match.data.commonInterests && match.data.commonInterests.length > 0 ? `
                    <div class="interests-section-modern">
                        <div class="section-title">
                            <div class="section-icon">
                                <i class="fas fa-heart"></i>
                            </div>
                            <h5>Common Interests</h5>
                        </div>
                        <div class="interests-grid">
                            ${match.data.commonInterests.map(interest => `
                                <div class="interest-tag">
                                    <i class="fas fa-hashtag"></i>
                                    <span>${interest}</span>
                                </div>
                            `).join('')}
                            ${(!match.data.commonInterests || match.data.commonInterests.length === 0) ? '<div class="no-interests"><i class="fas fa-info-circle"></i><span>No common interests found</span></div>' : ''}
                        </div>
                    </div>
                ` : ''}
                
                <!-- Action Buttons -->
                <div class="modal-footer-modern">
                    <div class="footer-actions">
                        <button class="action-btn secondary" onclick="messagesManager.closeModal()">
                            <i class="fas fa-times"></i>
                            <span>Close</span>
                        </button>
                        <button class="action-btn danger" onclick="messagesManager.blockMatch('${match.data._id}')">
                            <i class="fas fa-ban"></i>
                            <span>Block Match</span>
                        </button>
                    </div>
                </div>
            </div>
        `;
        
        this.matchModal.style.display = 'block';
        
        // Add event listener for View All Messages button
        const viewAllMessagesBtn = document.getElementById('viewAllMessagesBtn');
        if (viewAllMessagesBtn) {
            viewAllMessagesBtn.addEventListener('click', () => {
                const matchId = viewAllMessagesBtn.getAttribute('data-match-id');
                this.loadAllMessages(matchId);
            });
        }
    }

    async blockMatch(matchId) {
        if (!confirm('Are you sure you want to block this match? This action cannot be undone.')) {
            return;
        }

        try {
            const response = await fetch(`/api/admin/matches/${matchId}/block`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                    'Content-Type': 'application/json'
                }
            });

            if (!response.ok) {
                throw new Error('Failed to block match');
            }

            this.showSuccess('Match blocked successfully.');
            this.loadMatches(); // Reload the matches
            this.loadStats(); // Reload stats

        } catch (error) {
            console.error('Error blocking match:', error);
            this.showError('Failed to block match.');
        }
    }

    getCurrentMatchParticipants() {
        // Return current match participants if available
        return this.currentMatch ? this.currentMatch.participants : [];
    }

    isCurrentUser(userId) {
        // Get the first message's senderId as reference user for alignment
        if (!this.referenceUserId && this.currentMessages && this.currentMessages.length > 0) {
            this.referenceUserId = this.currentMessages[0].senderId?._id;
        }
        
        // Messages from reference user go to the right (sent), others to the left (received)
        return userId === this.referenceUserId;
    }
    
    getStatusClass(status) {
        const statusClasses = {
            'active': 'status-active',
            'matched': 'status-matched',
            'chatting': 'status-chatting',
            'expired': 'status-expired',
            'blocked': 'status-blocked'
        };
        return statusClasses[status] || 'status-default';
    }
    
    formatStatus(status) {
        const statusLabels = {
            'active': 'Active',
            'matched': 'Matched',
            'chatting': 'Chatting',
            'expired': 'Expired',
            'blocked': 'Blocked'
        };
        return statusLabels[status] || status || 'Unknown';
    }
    
    formatDateTime(dateString) {
        if (!dateString) return 'Unknown';
        const date = new Date(dateString);
        const now = new Date();
        const diffTime = Math.abs(now - date);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        
        if (diffDays === 1) {
            return `Yesterday at ${date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
        } else if (diffDays < 7) {
            return `${diffDays} days ago`;
        } else {
            return date.toLocaleDateString('en-US', { 
                year: 'numeric', 
                month: 'short', 
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });
        }
    }
    
    closeModal() {
        if (this.matchModal) {
            this.matchModal.style.display = 'none';
        }
        if (this.messagesModal) {
            this.messagesModal.style.display = 'none';
        }
    }
    
    blockMatch(matchId) {
        if (confirm('Are you sure you want to block this match? This action cannot be undone.')) {
            // Here you would typically make an API call to block the match
            fetch(`/api/admin/matches/${matchId}/block`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                }
            })
            .then(response => response.json())
            .then(data => {
                if (data.success) {
                    this.showNotification('Match has been blocked successfully', 'success');
                    this.closeModal();
                    this.loadMatches(); // Refresh the matches list
                } else {
                    this.showNotification('Failed to block match: ' + (data.message || 'Unknown error'), 'error');
                }
            })
            .catch(error => {
                console.error('Error blocking match:', error);
                this.showNotification('Error blocking match. Please try again.', 'error');
            });
        }
    }
    
    showNotification(message, type = 'info') {
        // Create notification element
        const notification = document.createElement('div');
        notification.className = `notification notification-${type}`;
        notification.innerHTML = `
            <div class="notification-content">
                <span class="notification-icon">${type === 'success' ? '✅' : type === 'error' ? '❌' : 'ℹ️'}</span>
                <span class="notification-message">${message}</span>
                <button class="notification-close" onclick="this.parentElement.parentElement.remove()">×</button>
            </div>
        `;
        
        // Add to page
        document.body.appendChild(notification);
        
        // Auto remove after 5 seconds
        setTimeout(() => {
            if (notification.parentElement) {
                notification.remove();
            }
        }, 5000);
     }
     
     setupMessagesModalEventListeners(modal, messages, match) {
         const closeBtn = modal.querySelector('#closeMessagesModal');
         
         // Close button event listener
         if (closeBtn) {
             closeBtn.addEventListener('click', () => {
                 modal.style.animation = 'modalSlideOut 0.3s ease-in';
                 setTimeout(() => modal.remove(), 300);
             });
         }
         
         // Close on overlay click
         const overlay = modal.querySelector('.messages-modal-overlay');
         if (overlay) {
             overlay.addEventListener('click', (e) => {
                 if (e.target === overlay) {
                     modal.style.animation = 'modalSlideOut 0.3s ease-in';
                     setTimeout(() => modal.remove(), 300);
                 }
             });
         }
         
         // Escape key to close
         const handleEscape = (e) => {
             if (e.key === 'Escape') {
                 modal.style.animation = 'modalSlideOut 0.3s ease-in';
                 setTimeout(() => modal.remove(), 300);
                 document.removeEventListener('keydown', handleEscape);
             }
         };
         document.addEventListener('keydown', handleEscape);
     }
     
     getLastActivityTime(messages) {
         if (!messages || messages.length === 0) {
             return 'No activity';
         }
         
         const lastMessage = messages[messages.length - 1];
         return this.formatDateTime(lastMessage.createdAt || lastMessage.timestamp);
     }
     
     renderEmptyState() {
         return `
             <div class="empty-state">
                 <div class="empty-state-icon">💬</div>
                 <h4 class="empty-state-title">No Messages Yet</h4>
                 <p class="empty-state-description">
                     This conversation hasn't started yet. When users begin chatting, their messages will appear here.
                 </p>
             </div>
         `;
     }
     
     generateAvatarHtml(userInfo, size = 'medium') {
         const sizeClass = `avatar-${size}`;
         
         if (userInfo && userInfo.photos && userInfo.photos.length > 0) {
             return `<img src="${userInfo.photos[0]}" alt="${userInfo.name || 'User'}" class="user-avatar ${sizeClass}">`;
         } else {
             const initial = userInfo && userInfo.name ? userInfo.name.charAt(0).toUpperCase() : '?';
             const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F'];
             const colorIndex = userInfo && userInfo.name ? userInfo.name.length % colors.length : 0;
             const backgroundColor = colors[colorIndex];
             
             return `
                 <div class="user-avatar ${sizeClass} avatar-placeholder" style="background-color: ${backgroundColor}">
                     ${initial}
                 </div>
             `;
         }
     }
     
     exportChatHistory(messages, match) {
         if (!messages || messages.length === 0) {
             this.showNotification('No messages to export', 'info');
             return;
         }
         
         const senderInfo = match.senderId || {};
         const receiverInfo = match.receiverId || {};
         const chatTitle = `${senderInfo.name || 'Unknown'} & ${receiverInfo.name || 'Unknown'}`;
         
         let exportContent = `Chat Export: ${chatTitle}\n`;
         exportContent += `Match ID: ${match._id}\n`;
         exportContent += `Export Date: ${new Date().toLocaleString()}\n`;
         exportContent += `Total Messages: ${messages.length}\n`;
         exportContent += `\n${'='.repeat(50)}\n\n`;
         
         messages.forEach((message, index) => {
             const sender = message.senderId === match.senderId._id ? senderInfo.name : receiverInfo.name;
             const timestamp = new Date(message.createdAt || message.timestamp).toLocaleString();
             
             exportContent += `[${timestamp}] ${sender || 'Unknown'}:\n`;
             exportContent += `${message.content || message.text || 'No content'}\n`;
             
             if (message.attachments && message.attachments.length > 0) {
                 exportContent += `Attachments: ${message.attachments.map(att => att.filename || att.url).join(', ')}\n`;
             }
             
             exportContent += `\n`;
         });
         
         // Create and download file
         const blob = new Blob([exportContent], { type: 'text/plain' });
         const url = window.URL.createObjectURL(blob);
         const a = document.createElement('a');
         a.href = url;
         a.download = `chat-export-${match._id}-${new Date().toISOString().split('T')[0]}.txt`;
         document.body.appendChild(a);
         a.click();
         document.body.removeChild(a);
         window.URL.revokeObjectURL(url);
         
         this.showNotification('Chat history exported successfully', 'success');
     }
 
     renderRecentMessages(messages) {
        if (!messages || messages.length === 0) {
            return '<div class="no-messages">No messages yet</div>';
        }
        
        return messages.map((message, index) => {
            const senderName = message.senderId?.name || 'Unknown';
            const messageTime = new Date(message.createdAt).toLocaleString();
            const isCurrentUser = this.isCurrentUser(message.senderId?._id);
            const isConsecutive = index > 0 && messages[index - 1].senderId?._id === message.senderId?._id;
            
            return `
                <div class="chat-message ${isCurrentUser ? 'sent' : 'received'} ${isConsecutive ? 'consecutive' : ''}">
                    ${!isCurrentUser && !isConsecutive ? `
                        <div class="message-avatar">
                            ${this.generateMessageAvatarHtml(message.senderId || {})}
                        </div>
                    ` : ''}
                    <div class="message-bubble">
                        ${!isConsecutive ? `<div class="message-sender-name">${senderName}</div>` : ''}
                        <div class="message-text">${message.content}</div>
                        <div class="message-meta">
                            <span class="message-time">${this.formatRelativeTime(message.createdAt)}</span>
                            <span class="message-type-badge">${message.messageType}</span>
                            ${isCurrentUser ? `<span class="read-indicator">${message.isRead ? '✓✓' : '✓'}</span>` : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    async loadAllMessages(matchId) {
        try {
            const response = await fetch(`/api/admin/matches/${matchId}/messages?limit=100`, {
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
                }
            });

            if (!response.ok) {
                throw new Error('Failed to load messages');
            }

            const result = await response.json();
            this.showMessagesModal(result.data);

        } catch (error) {
            console.error('Error loading messages:', error);
            this.showError('Failed to load messages.');
        }
    }

    showMessagesModal(data) {
        const { messages, match } = data;
        const senderInfo = match.senderId || {};
        const receiverInfo = match.receiverId || {};
        const messageCount = messages ? messages.length : 0;
        
        // Set current messages for reference user calculation
        this.currentMessages = messages;
        this.referenceUserId = null; // Reset reference user
        
        // Create a new modal for messages
        const messagesModal = document.createElement('div');
        messagesModal.className = 'modal messages-modal-modern';
        messagesModal.innerHTML = `
            <div class="messages-modal-overlay">
                <div class="messages-modal-container">
                    <!-- Header Section -->
                    <div class="messages-modal-header-modern">
                        <div class="chat-header-info">
                            <div class="chat-participants">
                                <div class="participant-avatars">
                                    ${this.generateAvatarHtml(senderInfo, 'small')}
                                    ${this.generateAvatarHtml(receiverInfo, 'small')}
                                </div>
                                <div class="chat-title-section">
                                    <h3 class="chat-title">
                                        ${senderInfo.name || 'Unknown'} & ${receiverInfo.name || 'Unknown'}
                                    </h3>
                                    <p class="chat-subtitle">
                                        <span class="message-count-badge">${messageCount} messages</span>
                                        <span class="last-activity">Last activity: ${this.getLastActivityTime(messages)}</span>
                                    </p>
                                </div>
                            </div>
                            <div class="chat-actions">
                                <button class="action-btn secondary" onclick="messagesManager.exportChatHistory(messages, match)" title="Export Chat">
                                    <span class="btn-icon">📥</span>
                                </button>
                                <button class="action-btn close-btn" id="closeMessagesModal" title="Close">
                                    <span class="btn-icon">✕</span>
                                </button>
                            </div>
                        </div>
                    </div>
                    
                    <!-- Messages Body -->
                    <div class="messages-modal-body-modern">
                        <div class="messages-container-modern" id="messagesContainer">
                            ${messageCount > 0 ? this.renderAllMessages(messages) : this.renderEmptyState()}
                        </div>
                    </div>
                    
                    <!-- Messages Footer -->
                    <div class="messages-modal-footer">
                        <div class="footer-info">
                            <span class="message-stats">
                                <i class="fas fa-chart-line"></i>
                                ${messageCount} total messages
                            </span>
                            <span class="last-update">
                                <i class="fas fa-clock"></i>
                                Updated ${this.formatRelativeTime(new Date())}
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        `;
        
        document.body.appendChild(messagesModal);
        messagesModal.style.display = 'flex';
        
        // Add event listeners
        this.setupMessagesModalEventListeners(messagesModal, messages, match);
        
        // Scroll to bottom of messages with smooth animation
        setTimeout(() => {
            const messagesContainer = messagesModal.querySelector('#messagesContainer');
            if (messagesContainer) {
                messagesContainer.scrollTo({
                    top: messagesContainer.scrollHeight,
                    behavior: 'smooth'
                });
            }
        }, 100);
    }

    renderAllMessages(messages) {
        if (!messages || messages.length === 0) {
            return `
                <div class="no-messages-modern">
                    <div class="no-messages-icon">
                        <i class="fas fa-comment-slash"></i>
                    </div>
                    <div class="no-messages-text">
                        <h4>No messages yet</h4>
                        <p>This conversation hasn't started yet</p>
                    </div>
                </div>
            `;
        }

        return messages.map((message, index) => {
            const senderName = message.senderId?.name || 'Unknown';
            const isCurrentUser = this.isCurrentUser(message.senderId?._id);
            const isConsecutive = index > 0 && messages[index - 1].senderId?._id === message.senderId?._id;
            const isDelivered = message.isDelivered ? 'delivered' : 'pending';
            const isRead = message.isRead ? 'read' : 'unread';
            
            return `
                <div class="chat-message ${isCurrentUser ? 'sent' : 'received'} ${isConsecutive ? 'consecutive' : ''}">
                    ${!isCurrentUser && !isConsecutive ? `
                        <div class="message-avatar">
                            ${this.generateMessageAvatarHtml(message.senderId || {})}
                        </div>
                    ` : ''}
                    <div class="message-bubble">
                        ${!isConsecutive ? `<div class="message-sender-name">${senderName}</div>` : ''}
                        <div class="message-text">${message.content}</div>
                        ${message.attachments && message.attachments.length > 0 ? `
                            <div class="message-attachments">
                                ${message.attachments.map(att => `
                                    <div class="attachment">
                                        <div class="attachment-icon">
                                            <i class="fas fa-${this.getAttachmentIcon(att.type)}"></i>
                                        </div>
                                        <div class="attachment-info">
                                            <span class="attachment-name">${att.filename}</span>
                                            <span class="attachment-type">${att.type}</span>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        ` : ''}
                        ${message.reactions && message.reactions.length > 0 ? `
                            <div class="message-reactions">
                                ${message.reactions.map(reaction => `
                                    <span class="reaction" title="${reaction.emoji}">
                                        ${reaction.emoji}
                                        <span class="reaction-count">${reaction.count || 1}</span>
                                    </span>
                                `).join('')}
                            </div>
                        ` : ''}
                        <div class="message-meta">
                            <span class="message-time">${this.formatRelativeTime(message.createdAt)}</span>
                            ${message.messageType && message.messageType !== 'text' ? `<span class="message-type-badge">${message.messageType}</span>` : ''}
                            ${isCurrentUser ? `
                                <div class="delivery-indicators">
                                    <span class="delivery-status ${isDelivered}" title="${isDelivered}">
                                        <i class="fas fa-${isDelivered === 'delivered' ? 'check' : 'clock'}"></i>
                                    </span>
                                    ${message.isRead ? `
                                        <span class="read-indicator read" title="Read">
                                            <i class="fas fa-check-double"></i>
                                        </span>
                                    ` : ''}
                                </div>
                            ` : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    closeModal() {
        this.matchModal.style.display = 'none';
    }

    handleSearch() {
        this.currentFilters.search = this.searchInput.value.trim();
        this.currentPage = 1;
        this.loadMatches();
    }

    handleFilterChange() {
        this.currentFilters.status = this.statusFilter.value;
        this.currentFilters.sortBy = this.sortBySelect.value;
        this.currentPage = 1;
        this.loadMatches();
    }

    handlePageSizeChange() {
        this.pageSize = parseInt(this.pageSizeSelect.value);
        this.currentPage = 1;
        this.loadMatches();
    }

    refreshData() {
        this.loadMatches();
        this.loadStats();
    }

    goToPage(page) {
        if (page < 1 || page > this.totalPages) return;
        this.currentPage = page;
        this.loadMatches();
    }

    updatePagination() {
        // Update pagination info
        const start = (this.currentPage - 1) * this.pageSize + 1;
        const end = Math.min(this.currentPage * this.pageSize, this.totalMatches);
        this.paginationInfo.textContent = `Showing ${start} - ${end} of ${this.totalMatches} matches`;

        // Update pagination buttons
        this.prevPageBtn.disabled = this.currentPage <= 1;
        this.nextPageBtn.disabled = this.currentPage >= this.totalPages;

        // Generate page numbers
        this.generatePageNumbers();
    }

    generatePageNumbers() {
        const maxVisiblePages = 5;
        let startPage = Math.max(1, this.currentPage - Math.floor(maxVisiblePages / 2));
        let endPage = Math.min(this.totalPages, startPage + maxVisiblePages - 1);

        if (endPage - startPage + 1 < maxVisiblePages) {
            startPage = Math.max(1, endPage - maxVisiblePages + 1);
        }

        let pageNumbersHTML = '';

        for (let i = startPage; i <= endPage; i++) {
            pageNumbersHTML += `
                <button class="page-btn ${i === this.currentPage ? 'active' : ''}" 
                        onclick="messagesManager.goToPage(${i})">
                    ${i}
                </button>
            `;
        }

        this.pageNumbers.innerHTML = pageNumbersHTML;
    }

    updateStats(stats) {
        document.getElementById('totalMatchesCount').textContent = stats.totalMatches || 0;
        document.getElementById('finishedMatchesCount').textContent = stats.finishedMatches || 0;
        document.getElementById('expiredMatchesCount').textContent = stats.expiredMatches || 0;
    }

    async exportMatches() {
        try {
            const params = new URLSearchParams({
                status: this.currentFilters.status,
                search: this.currentFilters.search,
                sortBy: this.currentFilters.sortBy,
                export: 'csv'
            });

            const response = await fetch(`/api/admin/matches/export?${params}`, {
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
                }
            });

            if (!response.ok) {
                throw new Error('Failed to export matches');
            }

            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `matches_${new Date().toISOString().split('T')[0]}.csv`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);

            this.showSuccess('Matches exported successfully.');

        } catch (error) {
            console.error('Error exporting matches:', error);
            this.showError('Failed to export matches.');
        }
    }

    showLoading(show) {
        this.loadingSpinner.style.display = show ? 'flex' : 'none';
        this.messagesTable.style.display = show ? 'none' : 'table';
    }

    showError(message) {
        // You can implement a toast notification system here
        alert(`Error: ${message}`);
    }

    showSuccess(message) {
        // You can implement a toast notification system here
        alert(`Success: ${message}`);
    }

    truncateText(text, maxLength) {
        if (!text) return '';
        return text.length > maxLength ? text.substring(0, maxLength) + '...' : text;
    }

    formatRelativeTime(date) {
        if (!date) return '';
        
        const now = new Date();
        const targetDate = new Date(date);
        const diffInSeconds = Math.floor((now - targetDate) / 1000);
        
        if (diffInSeconds < 60) {
            return 'Just now';
        } else if (diffInSeconds < 3600) {
            const minutes = Math.floor(diffInSeconds / 60);
            return `${minutes} minute${minutes > 1 ? 's' : ''} ago`;
        } else if (diffInSeconds < 86400) {
            const hours = Math.floor(diffInSeconds / 3600);
            return `${hours} hour${hours > 1 ? 's' : ''} ago`;
        } else {
            const days = Math.floor(diffInSeconds / 86400);
            return `${days} day${days > 1 ? 's' : ''} ago`;
        }
    }

    generateAvatarHtml(user) {
        if (user.profilePicture) {
            return `<img src="${user.profilePicture}" alt="${user.name || 'User'}" class="participant-avatar">`;
        }
        
        const initial = (user.name || 'U').charAt(0).toUpperCase();
        const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F'];
        const colorIndex = (user.name || '').length % colors.length;
        const backgroundColor = colors[colorIndex];
        
        return `<div class="avatar-initial" style="background-color: ${backgroundColor}">${initial}</div>`;
    }

    generateAvatarHtmlLarge(user) {
        if (user.profilePicture) {
            return `<img src="${user.profilePicture}" alt="${user.name || 'User'}" class="participant-avatar-large">`;
        }
        
        const initial = (user.name || 'U').charAt(0).toUpperCase();
        const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F'];
        const colorIndex = (user.name || '').length % colors.length;
        const backgroundColor = colors[colorIndex];
        
        return `<div class="avatar-initial-large" style="background-color: ${backgroundColor}">${initial}</div>`;
    }

    generateMessageAvatarHtml(user) {
        if (user.profilePicture) {
            return `<img src="${user.profilePicture}" alt="${user.name || 'User'}" class="sender-avatar">`;
        }
        
        const initial = (user.name || 'U').charAt(0).toUpperCase();
        const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD', '#98D8C8', '#F7DC6F'];
        const colorIndex = (user.name || '').length % colors.length;
        const backgroundColor = colors[colorIndex];
        
        return `<div class="avatar-initial-small" style="background-color: ${backgroundColor}">${initial}</div>`;
    }

    getAttachmentIcon(type) {
        const iconMap = {
            'image': 'image',
            'video': 'video',
            'audio': 'music',
            'document': 'file-alt',
            'pdf': 'file-pdf',
            'text': 'file-text',
            'zip': 'file-archive',
            'default': 'paperclip'
        };
        return iconMap[type?.toLowerCase()] || iconMap.default;
    }
}

// Global instance
let messagesManager;

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', function() {
    messagesManager = new MessagesManager();
    messagesManager.init();
});