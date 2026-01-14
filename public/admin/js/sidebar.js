class SidebarManager {
    constructor() {
        this.sidebar = null;
        this.isCollapsed = false;
        this.init();
    }

    init() {
        this.loadSidebar();
    }

    async loadSidebar() {
        try {
            const response = await fetch('/admin/components/sidebar.html');
            const sidebarHTML = await response.text();
            
            // Find the sidebar placeholder or create one
            let sidebarContainer = document.getElementById('sidebarContainer');
            if (!sidebarContainer) {
                // If no container exists, insert after header
                const header = document.querySelector('.admin-header');
                sidebarContainer = document.createElement('div');
                sidebarContainer.id = 'sidebarContainer';
                header.insertAdjacentElement('afterend', sidebarContainer);
            }
            
            sidebarContainer.innerHTML = sidebarHTML;
            this.sidebar = document.getElementById('adminSidebar');
            this.bindEvents();
            
            // Set active page
            this.setActivePage();
            
        } catch (error) {
            console.error('Failed to load sidebar:', error);
        }
    }

    bindEvents() {
        const toggleBtn = document.getElementById('sidebarToggle');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => {
                this.toggleSidebar();
            });
        }

        // Handle window resize
        window.addEventListener('resize', () => {
            if (window.innerWidth <= 768 && !this.isCollapsed) {
                this.collapseSidebar();
            } else if (window.innerWidth > 768 && this.isCollapsed) {
                this.expandSidebar();
            }
        });
    }

    toggleSidebar() {
        if (this.isCollapsed) {
            this.expandSidebar();
        } else {
            this.collapseSidebar();
        }
    }

    collapseSidebar() {
        if (this.sidebar) {
            this.sidebar.classList.add('collapsed');
            this.isCollapsed = true;
            
            // Update main content margin
            const mainContent = document.querySelector('.admin-main');
            if (mainContent) {
                mainContent.classList.add('sidebar-collapsed');
            }
            
            // Save state
            localStorage.setItem('sidebarCollapsed', 'true');
        }
    }

    expandSidebar() {
        if (this.sidebar) {
            this.sidebar.classList.remove('collapsed');
            this.isCollapsed = false;
            
            // Update main content margin
            const mainContent = document.querySelector('.admin-main');
            if (mainContent) {
                mainContent.classList.remove('sidebar-collapsed');
            }
            
            // Save state
            localStorage.setItem('sidebarCollapsed', 'false');
        }
    }

    setActivePage() {
        const currentPage = window.location.pathname.split('/').pop();
        const navLinks = document.querySelectorAll('.nav-link');
        
        navLinks.forEach(link => {
            link.classList.remove('active');
            const href = link.getAttribute('href');
            if (href === currentPage) {
                link.classList.add('active');
            }
        });
    }

    // Restore sidebar state from localStorage
    restoreState() {
        const savedState = localStorage.getItem('sidebarCollapsed');
        if (savedState === 'true') {
            this.collapseSidebar();
        }
    }
}

// Initialize sidebar when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    window.sidebarManager = new SidebarManager();
    
    // Restore state after a short delay to ensure sidebar is loaded
    setTimeout(() => {
        window.sidebarManager.restoreState();
    }, 100);
});

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
    module.exports = SidebarManager;
}