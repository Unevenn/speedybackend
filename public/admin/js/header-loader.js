// Header Component Loader
function loadHeaderComponent() {
    const headerContainer = document.getElementById('header-component');
    if (!headerContainer) return;

    fetch('/admin/components/header.html')
        .then(response => response.text())
        .then(html => {
            headerContainer.innerHTML = html;
            
            // Initialize header functionality after loading
            initializeHeader();
        })
        .catch(error => {
            console.error('Error loading header component:', error);
        });
}

// Initialize header functionality
function initializeHeader() {
    // Set admin name from localStorage or session
    const adminName = localStorage.getItem('adminName') || 'Admin';
    const adminNameElement = document.getElementById('adminName');
    if (adminNameElement) {
        adminNameElement.textContent = adminName;
    }

    // Logout functionality
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', function() {
            // Clear authentication data
            localStorage.removeItem('token');
            localStorage.removeItem('adminName');
            sessionStorage.clear();
            
            // Redirect to login
            window.location.href = '/admin/login.html';
        });
    }
}

// Load header when DOM is ready
document.addEventListener('DOMContentLoaded', loadHeaderComponent);