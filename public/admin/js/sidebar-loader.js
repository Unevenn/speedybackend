// Sidebar Component Loader
document.addEventListener('DOMContentLoaded', function() {
    const sidebarContainer = document.getElementById('sidebar-component');
    
    if (sidebarContainer) {
        fetch('/admin/components/sidebar.html')
            .then(response => {
                if (!response.ok) {
                    throw new Error('Sidebar component yüklenemedi');
                }
                return response.text();
            })
            .then(html => {
                sidebarContainer.innerHTML = html;
                
                // Sidebar yüklendikten sonra aktif sayfa işaretlemesi
                markActivePage();
                
                // Sidebar toggle işlevselliği
                initSidebarToggle();
            })
            .catch(error => {
                console.error('Sidebar yükleme hatası:', error);
                sidebarContainer.innerHTML = '<div class="error">Sidebar yüklenemedi</div>';
            });
    }
});

// Aktif sayfa işaretleme fonksiyonu
function markActivePage() {
    const currentPath = window.location.pathname;
    const sidebarLinks = document.querySelectorAll('.sidebar-nav a');
    
    sidebarLinks.forEach(link => {
        const linkPath = new URL(link.href).pathname;
        if (currentPath === linkPath || currentPath.endsWith(linkPath.split('/').pop())) {
            link.classList.add('active');
            link.parentElement.classList.add('active');
        }
    });
}

// Sidebar toggle işlevselliği
function initSidebarToggle() {
    const toggleBtn = document.querySelector('.sidebar-toggle');
    const sidebar = document.querySelector('.sidebar');
    
    if (toggleBtn && sidebar) {
        toggleBtn.addEventListener('click', function() {
            sidebar.classList.toggle('collapsed');
            document.body.classList.toggle('sidebar-collapsed');
        });
    }
}