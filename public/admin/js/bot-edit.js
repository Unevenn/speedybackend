/**
 * Bot Edit Page JavaScript
 * Handles bot editing functionality with modern ES6+ features
 */

class BotEditManager {
    constructor() {
        this.botId = null;
        this.originalData = null;
        this.hasUnsavedChanges = false;
        this.uploadedImages = [];
        this.deletedImages = [];
        
        this.init();
    }

    /**
     * Initialize the bot edit manager
     */
    init() {
        this.getBotIdFromURL();
        
        // Only continue if we have a valid bot ID
        if (!this.botId) {
            return;
        }
        
        this.bindEvents();
        this.loadBotData();
        this.setupFormValidation();
        this.setupImageUpload();
        this.setupUnsavedChangesWarning();
    }

    /**
     * Extract bot ID from URL parameters
     */
    getBotIdFromURL() {
        const urlParams = new URLSearchParams(window.location.search);
        this.botId = urlParams.get('id');
        
        if (!this.botId) {
            // Directly redirect without showing error modal
            console.warn('Bot ID bulunamadı. Bot listesine yönlendiriliyor...');
            window.location.href = 'bots.html';
            return;
        }
    }

    /**
     * Bind event listeners
     */
    bindEvents() {
        // Form submission
        const botEditForm = document.getElementById('botEditForm');
        if (botEditForm) {
            botEditForm.addEventListener('submit', this.handleFormSubmit.bind(this));
        }

        // Save button
        const saveBtn = document.getElementById('saveBtn');
        if (saveBtn) {
            saveBtn.addEventListener('click', this.handleSave.bind(this));
        }

        // Cancel button
        const cancelBtn = document.getElementById('cancelBtn');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', this.handleCancel.bind(this));
        }

        // Reset button
        const resetBtn = document.getElementById('resetBtn');
        if (resetBtn) {
            resetBtn.addEventListener('click', this.handleReset.bind(this));
        }

        // Delete button
        const deleteBtn = document.getElementById('deleteBtn');
        if (deleteBtn) {
            deleteBtn.addEventListener('click', this.handleDelete.bind(this));
        }

        // Retry button
        const retryBtn = document.getElementById('retryBtn');
        if (retryBtn) {
            retryBtn.addEventListener('click', this.loadBotData.bind(this));
        }

        // Modal close buttons
        document.addEventListener('click', (e) => {
            if (e.target.classList.contains('modal-close') || 
                e.target.dataset.action === 'close-modal') {
                this.closeModals();
            }
        });

        // Confirmation modal buttons
        const confirmYes = document.getElementById('confirmYes');
        const confirmNo = document.getElementById('confirmNo');
        
        if (confirmYes) {
            confirmYes.addEventListener('click', this.handleConfirmYes.bind(this));
        }
        
        if (confirmNo) {
            confirmNo.addEventListener('click', this.handleConfirmNo.bind(this));
        }

        // Form change detection
        if (botEditForm) {
            botEditForm.addEventListener('input', this.handleFormChange.bind(this));
            botEditForm.addEventListener('change', this.handleFormChange.bind(this));
        }

        // Image upload
        const imageInput = document.getElementById('profileImages');
        if (imageInput) {
            imageInput.addEventListener('change', this.handleImageUpload.bind(this));
        }

        // Keyboard shortcuts
        document.addEventListener('keydown', this.handleKeyboardShortcuts.bind(this));
    }

    /**
     * Load bot data from API
     */
    async loadBotData() {
        try {
            this.showLoading();
            
            const response = await fetch(`/api/admin/bots/${this.botId}`, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                    'Content-Type': 'application/json'
                }
            });

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            const data = await response.json();
            
            if (data.status === 'success') {
                this.originalData = data.data.bot;
                this.populateForm(data.data.bot);
                this.updatePageTitle(data.data.bot.name);
                this.showForm();
            } else {
                throw new Error(data.message || 'Bot verisi alınamadı');
            }
        } catch (error) {
            console.error('Bot verisi yüklenirken hata:', error);
            this.showError(error.message || 'Bot verisi yüklenirken bir hata oluştu.');
        }
    }

    /**
     * Populate form with bot data
     */
    populateForm(bot) {
        const form = document.getElementById('botEditForm');
        if (!form) return;

        // Basic information
        this.setFieldValue('name', bot.name);
        this.setFieldValue('email', bot.email);
        this.setFieldValue('age', bot.age);
        this.setFieldValue('gender', bot.gender);
        this.setFieldValue('height', bot.height);
        this.setFieldValue('zodiacSign', bot.zodiacSign);
        this.setFieldValue('city', bot.city);
        this.setFieldValue('interests', Array.isArray(bot.interests) ? bot.interests.join(', ') : bot.interests);

        // Settings
        this.setCheckboxValue('isActive', bot.isActive);
        this.setCheckboxValue('isVerified', bot.isVerified);
        this.setCheckboxValue('isPremium', bot.isPremium);

        // Advanced settings
        this.setFieldValue('credit', bot.credit);
        this.setFieldValue('boosts', bot.boosts);
        this.setFieldValue('preferredGender', bot.preferredGender);

        // Profile images
        this.displayCurrentImages(bot.profileImages);
    }

    /**
     * Set form field value
     */
    setFieldValue(fieldName, value) {
        const field = document.getElementById(fieldName);
        if (field && value !== undefined && value !== null) {
            field.value = value;
        }
    }

    /**
     * Set checkbox value
     */
    setCheckboxValue(fieldName, value) {
        const field = document.getElementById(fieldName);
        if (field) {
            field.checked = Boolean(value);
        }
    }

    /**
     * Display current profile images
     */
    displayCurrentImages(images) {
        const container = document.getElementById('currentImages');
        if (!container) return;

        container.innerHTML = '';

        // If no images, show message
        if (!images || !Array.isArray(images) || images.length === 0) {
            container.innerHTML = '<div class="no-images-message">Henüz profil fotoğrafı yüklenmemiş</div>';
            return;
        }

        images.forEach((image, index) => {
            const imageItem = document.createElement('div');
            imageItem.className = 'image-item';
            
            const imageUrl = image.url || image;
            
            imageItem.innerHTML = `
                <img src="${imageUrl}" alt="Profil fotoğrafı ${index + 1}" loading="lazy">
                <button type="button" class="image-remove" data-image-id="${image.id || index}" aria-label="Fotoğrafı sil">
                    ×
                </button>
            `;

            // Add image error handling
            const img = imageItem.querySelector('img');
            img.addEventListener('error', () => {
                imageItem.className = 'image-item error';
                imageItem.innerHTML = `
                    <div class="image-error-content">
                        <div class="image-error-icon">⚠️</div>
                        <div>Fotoğraf yüklenemedi</div>
                        <div style="font-size: 0.6rem; margin-top: 0.25rem;">Bozuk veya erişilemeyen dosya</div>
                    </div>
                    <button type="button" class="image-remove" data-image-id="${image.id || index}" aria-label="Fotoğrafı sil">
                        ×
                    </button>
                `;
                
                // Re-add remove event listener for error state
                const removeBtn = imageItem.querySelector('.image-remove');
                removeBtn.addEventListener('click', () => this.removeImage(image.id || index));
            });

            // Add remove event listener
            const removeBtn = imageItem.querySelector('.image-remove');
            removeBtn.addEventListener('click', () => this.removeImage(image.id || index));

            container.appendChild(imageItem);
        });
    }

    /**
     * Remove image from current images
     */
    removeImage(imageId) {
        this.showConfirmation(
            'Bu fotoğrafı silmek istediğinizden emin misiniz?',
            () => {
                this.deletedImages.push(imageId);
                const imageItem = document.querySelector(`[data-image-id="${imageId}"]`).closest('.image-item');
                if (imageItem) {
                    imageItem.remove();
                }
                this.markAsChanged();
            }
        );
    }

    /**
     * Handle image upload
     */
    handleImageUpload(event) {
        const files = Array.from(event.target.files);
        const maxFiles = 5;
        const maxSize = 5 * 1024 * 1024; // 5MB
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];

        // Validate files
        for (const file of files) {
            if (!allowedTypes.includes(file.type)) {
                this.showError(`Geçersiz dosya türü: ${file.name}. Sadece JPG, PNG ve WebP dosyaları kabul edilir.`);
                return;
            }
            
            if (file.size > maxSize) {
                this.showError(`Dosya çok büyük: ${file.name}. Maksimum 5MB olmalıdır.`);
                return;
            }
        }

        // Check total file count
        const currentImageCount = document.querySelectorAll('#currentImages .image-item').length;
        if (currentImageCount + files.length > maxFiles) {
            this.showError(`Maksimum ${maxFiles} fotoğraf yükleyebilirsiniz.`);
            return;
        }

        // Process files
        files.forEach(file => {
            this.uploadedImages.push(file);
            this.previewImage(file);
        });

        this.markAsChanged();
        event.target.value = ''; // Reset input
    }

    /**
     * Preview uploaded image
     */
    previewImage(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            const container = document.getElementById('currentImages');
            const imageItem = document.createElement('div');
            imageItem.className = 'image-item';
            imageItem.innerHTML = `
                <img src="${e.target.result}" alt="Yeni fotoğraf" loading="lazy">
                <button type="button" class="image-remove" data-file-name="${file.name}" aria-label="Fotoğrafı sil">
                    ×
                </button>
            `;

            // Add remove event listener
            const removeBtn = imageItem.querySelector('.image-remove');
            removeBtn.addEventListener('click', () => this.removeUploadedImage(file.name));

            container.appendChild(imageItem);
        };
        reader.readAsDataURL(file);
    }

    /**
     * Remove uploaded image
     */
    removeUploadedImage(fileName) {
        this.uploadedImages = this.uploadedImages.filter(file => file.name !== fileName);
        const imageItem = document.querySelector(`[data-file-name="${fileName}"]`).closest('.image-item');
        if (imageItem) {
            imageItem.remove();
        }
        this.markAsChanged();
    }

    /**
     * Setup form validation
     */
    setupFormValidation() {
        const form = document.getElementById('botEditForm');
        if (!form) return;

        // Real-time validation
        const inputs = form.querySelectorAll('input, select, textarea');
        inputs.forEach(input => {
            input.addEventListener('blur', () => this.validateField(input));
            input.addEventListener('input', () => this.clearFieldError(input));
        });
    }

    /**
     * Validate individual field
     */
    validateField(field) {
        const value = field.value.trim();
        const fieldName = field.name;
        let isValid = true;
        let errorMessage = '';

        // Clear previous error
        this.clearFieldError(field);

        // Required field validation
        if (field.hasAttribute('required') && !value) {
            isValid = false;
            errorMessage = 'Bu alan zorunludur.';
        }

        // Specific field validations
        switch (fieldName) {
            case 'name':
                if (value && (value.length < 2 || value.length > 50)) {
                    isValid = false;
                    errorMessage = 'İsim 2-50 karakter arasında olmalıdır.';
                }
                break;

            case 'email':
                if (value && !this.isValidEmail(value)) {
                    isValid = false;
                    errorMessage = 'Geçerli bir e-posta adresi girin.';
                }
                break;

            case 'age':
                const age = parseInt(value);
                if (value && (isNaN(age) || age < 18 || age > 100)) {
                    isValid = false;
                    errorMessage = 'Yaş 18-100 arasında olmalıdır.';
                }
                break;

            case 'height':
                const height = parseInt(value);
                if (value && (isNaN(height) || height < 100 || height > 250)) {
                    isValid = false;
                    errorMessage = 'Boy 100-250 cm arasında olmalıdır.';
                }
                break;
        }

        if (!isValid) {
            this.showFieldError(field, errorMessage);
        }

        return isValid;
    }

    /**
     * Validate email format
     */
    isValidEmail(email) {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return emailRegex.test(email);
    }

    /**
     * Show field error
     */
    showFieldError(field, message) {
        field.classList.add('error');
        const errorElement = document.getElementById(`${field.name}-error`);
        if (errorElement) {
            errorElement.textContent = message;
            errorElement.classList.add('show');
        }
    }

    /**
     * Clear field error
     */
    clearFieldError(field) {
        field.classList.remove('error');
        const errorElement = document.getElementById(`${field.name}-error`);
        if (errorElement) {
            errorElement.textContent = '';
            errorElement.classList.remove('show');
        }
    }

    /**
     * Validate entire form
     */
    validateForm() {
        const form = document.getElementById('botEditForm');
        if (!form) return false;

        const inputs = form.querySelectorAll('input[required], select[required], textarea[required]');
        let isValid = true;

        inputs.forEach(input => {
            if (!this.validateField(input)) {
                isValid = false;
            }
        });

        return isValid;
    }

    /**
     * Handle form submission
     */
    async handleFormSubmit(event) {
        event.preventDefault();
        await this.handleSave();
    }

    /**
     * Handle save action
     */
    async handleSave() {
        if (!this.validateForm()) {
            this.showError('Lütfen tüm zorunlu alanları doğru şekilde doldurun.');
            return;
        }

        try {
            const saveBtn = document.getElementById('saveBtn');
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.innerHTML = '<span class="btn-icon">⏳</span> Kaydediliyor...';
            }

            const formData = this.getFormData();
            
            console.log('=== BOT UPDATE DEBUG START ===');
            console.log('Bot ID:', this.botId);
            console.log('Form data before sending:', formData);
            
            // Upload new images first if any
            if (this.uploadedImages.length > 0) {
                const imageUrls = await this.uploadImages();
                formData.newImages = imageUrls;
                console.log('Added new images:', this.uploadedImages.length, 'files, URLs:', imageUrls);
            }

            // Add deleted images
            if (this.deletedImages.length > 0) {
                formData.deletedImages = this.deletedImages;
                console.log('Added deleted images:', this.deletedImages.length, 'items:', this.deletedImages);
            }
            
            console.log('Final form data to send:', JSON.stringify(formData, null, 2));

            const response = await fetch(`/api/admin/bots/${this.botId}`, {
                method: 'PUT',
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(formData)
            });

            console.log('API Response Status:', response.status);
            console.log('API Response Headers:', response.headers);
            
            const data = await response.json();
            console.log('API Response Body:', data);

            if (!response.ok) {
                console.error('API Error Details:', data);
                
                // Handle validation errors specifically
                if (response.status === 400 && data.status === 'error' && data.errors && Array.isArray(data.errors)) {
                    const validationMessages = data.errors.map(err => 
                        `${this.getFieldDisplayName(err.field)}: ${err.message}`
                    ).join('\n');
                    
                    throw new Error(`Doğrulama hataları:\n${validationMessages}`);
                }
                
                throw new Error(`HTTP ${response.status}: ${data.message || data.error || response.statusText}`);
            }

            if (data.status === 'success') {
                this.hasUnsavedChanges = false;
                this.originalData = { ...this.originalData, ...formData };
                this.uploadedImages = [];
                this.deletedImages = [];
                this.showSuccess('Bot başarıyla güncellendi!');
                
                // Update save button state
                if (saveBtn) {
                    saveBtn.disabled = true;
                    saveBtn.innerHTML = '<span class="btn-icon">💾</span> Değişiklikleri Kaydet';
                }
            } else {
                throw new Error(data.message || 'Bot güncellenirken bir hata oluştu.');
            }
        } catch (error) {
            console.error('=== BOT UPDATE ERROR ===');
            console.error('Error object:', error);
            console.error('Error message:', error.message);
            console.error('Error stack:', error.stack);
            
            let errorMessage = 'Bot kaydedilirken hata oluştu.';
            
            if (error.message) {
                if (error.message.includes('Failed to fetch')) {
                    errorMessage = 'Sunucuya bağlanılamadı. Lütfen internet bağlantınızı kontrol edin.';
                } else if (error.message.includes('401')) {
                    errorMessage = 'Oturum süreniz dolmuş. Lütfen tekrar giriş yapın.';
                } else if (error.message.includes('400')) {
                    errorMessage = 'Gönderilen veriler geçersiz. Lütfen form alanlarını kontrol edin.';
                } else if (error.message.includes('500')) {
                    errorMessage = 'Sunucu hatası oluştu. Lütfen daha sonra tekrar deneyin.';
                } else {
                    errorMessage = `Bot kaydedilirken hata: ${error.message}`;
                }
            }
            
            this.showError(errorMessage);
        } finally {
            const saveBtn = document.getElementById('saveBtn');
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.innerHTML = '<span class="btn-icon">💾</span> Değişiklikleri Kaydet';
            }
        }
    }

    /**
     * Get field display name for error messages
     */
    getFieldDisplayName(fieldName) {
        const fieldNames = {
            'name': 'İsim',
            'email': 'E-posta',
            'age': 'Yaş',
            'gender': 'Cinsiyet',
            'height': 'Boy',
            'weight': 'Kilo',
            'location': 'Konum',
            'bio': 'Biyografi',
            'interests': 'İlgi Alanları',
            'occupation': 'Meslek',
            'education': 'Eğitim',
            'relationshipGoals': 'İlişki Hedefleri'
        };
        
        return fieldNames[fieldName] || fieldName;
    }

    /**
     * Get form data
     */
    getFormData() {
        const form = document.getElementById('botEditForm');
        if (!form) return {};

        const formData = new FormData(form);
        const data = {};

        // Convert FormData to object
        for (const [key, value] of formData.entries()) {
            if (key === 'interests') {
                // Convert comma-separated interests to array
                data[key] = value.split(',').map(item => item.trim()).filter(item => item);
            } else if (key === 'age' || key === 'height' || key === 'credit' || key === 'boosts') {
                // Convert to number
                data[key] = value ? parseInt(value) : null;
            } else {
                data[key] = value;
            }
        }

        // Handle checkboxes
        const checkboxes = form.querySelectorAll('input[type="checkbox"]');
        checkboxes.forEach(checkbox => {
            data[checkbox.name] = checkbox.checked;
        });

        return data;
    }

    /**
     * Upload images
     */
    async uploadImages() {
        const formData = new FormData();
        this.uploadedImages.forEach((file, index) => {
            formData.append('images', file);
        });

        const response = await fetch('/api/admin/upload/profile-images', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('adminToken')}`
            },
            body: formData
        });

        const data = await response.json();
        
        if (!data.success) {
            throw new Error(data.message || 'Fotoğraflar yüklenirken hata oluştu.');
        }

        return data.imageUrls;
    }

    /**
     * Handle cancel action
     */
    handleCancel() {
        if (this.hasUnsavedChanges) {
            this.showConfirmation(
                'Kaydedilmemiş değişiklikleriniz var. Çıkmak istediğinizden emin misiniz?',
                () => {
                    window.location.href = 'bots.html';
                }
            );
        } else {
            window.location.href = 'bots.html';
        }
    }

    /**
     * Handle reset action
     */
    handleReset() {
        this.showConfirmation(
            'Tüm değişiklikleri sıfırlamak istediğinizden emin misiniz?',
            () => {
                this.populateForm(this.originalData);
                this.uploadedImages = [];
                this.deletedImages = [];
                this.hasUnsavedChanges = false;
                this.updateSaveButtonState();
                this.showSuccess('Form sıfırlandı.');
            }
        );
    }

    /**
     * Handle delete action
     */
    handleDelete() {
        this.showConfirmation(
            'Bu bot kalıcı olarak silinecek. Bu işlem geri alınamaz. Devam etmek istediğinizden emin misiniz?',
            async () => {
                try {
                    const response = await fetch(`/api/admin/bots/${this.botId}`, {
                        method: 'DELETE',
                        headers: {
                            'Authorization': `Bearer ${localStorage.getItem('adminToken')}`,
                            'Content-Type': 'application/json'
                        }
                    });

                    const data = await response.json();

                    if (data.status === 'success') {
                        this.showSuccess('Bot başarıyla silindi. Bot listesine yönlendiriliyorsunuz...');
                        setTimeout(() => {
                            window.location.href = 'bots.html';
                        }, 2000);
                    } else {
                        throw new Error(data.message || 'Bot silinirken bir hata oluştu.');
                    }
                } catch (error) {
                    console.error('Bot silinirken hata:', error);
                    this.showError(error.message || 'Bot silinirken bir hata oluştu.');
                }
            }
        );
    }

    /**
     * Handle form changes
     */
    handleFormChange() {
        this.markAsChanged();
    }

    /**
     * Mark form as changed
     */
    markAsChanged() {
        this.hasUnsavedChanges = true;
        this.updateSaveButtonState();
    }

    /**
     * Update save button state
     */
    updateSaveButtonState() {
        const saveBtn = document.getElementById('saveBtn');
        if (saveBtn) {
            saveBtn.disabled = !this.hasUnsavedChanges;
        }
    }

    /**
     * Setup unsaved changes warning
     */
    setupUnsavedChangesWarning() {
        window.addEventListener('beforeunload', (event) => {
            if (this.hasUnsavedChanges) {
                event.preventDefault();
                event.returnValue = 'Kaydedilmemiş değişiklikleriniz var. Sayfadan çıkmak istediğinizden emin misiniz?';
                return event.returnValue;
            }
        });
    }

    /**
     * Handle keyboard shortcuts
     */
    handleKeyboardShortcuts(event) {
        // Ctrl+S or Cmd+S to save
        if ((event.ctrlKey || event.metaKey) && event.key === 's') {
            event.preventDefault();
            if (!document.getElementById('saveBtn').disabled) {
                this.handleSave();
            }
        }

        // Escape to close modals
        if (event.key === 'Escape') {
            this.closeModals();
        }
    }

    /**
     * Setup image upload functionality with drag and drop
     */
    setupImageUpload() {
        const dropZone = document.getElementById('dropZone');
        const fileInput = document.getElementById('profileImages');
        
        if (!dropZone || !fileInput) return;

        // Drag and drop event handlers
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.add('drag-over');
        });

        dropZone.addEventListener('dragenter', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.add('drag-over');
        });

        dropZone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            e.stopPropagation();
            // Only remove class if leaving the drop zone entirely
            if (!dropZone.contains(e.relatedTarget)) {
                dropZone.classList.remove('drag-over');
            }
        });

        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.remove('drag-over');
            
            const files = Array.from(e.dataTransfer.files);
            this.handleFileSelection(files, fileInput);
        });

        // Click to select files
        dropZone.addEventListener('click', (e) => {
            if (e.target.tagName !== 'LABEL') {
                fileInput.click();
            }
        });

        // File input change handler
        fileInput.addEventListener('change', (e) => {
            const files = Array.from(e.target.files);
            this.handleFileSelection(files, fileInput);
        });
    }

    /**
     * Handle file selection with validation
     */
    handleFileSelection(files, fileInput) {
        const validFiles = [];
        const errors = [];
        const maxFiles = 5;
        const maxSize = 5 * 1024 * 1024; // 5MB
        const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

        // Check file count
        if (files.length > maxFiles) {
            errors.push(`Maksimum ${maxFiles} dosya seçebilirsiniz.`);
            files = files.slice(0, maxFiles);
        }

        // Validate each file
        files.forEach((file, index) => {
            // Check file type
            if (!allowedTypes.includes(file.type)) {
                errors.push(`${file.name}: Desteklenmeyen dosya formatı. Sadece JPG, PNG ve WebP dosyaları kabul edilir.`);
                return;
            }

            // Check file size
            if (file.size > maxSize) {
                errors.push(`${file.name}: Dosya boyutu çok büyük. Maksimum 5MB olmalıdır.`);
                return;
            }

            validFiles.push(file);
        });

        // Show errors if any
        if (errors.length > 0) {
            this.showFileErrors(errors);
        }

        // Update file input with valid files
        if (validFiles.length > 0) {
            const dt = new DataTransfer();
            validFiles.forEach(file => dt.items.add(file));
            fileInput.files = dt.files;
            
            // Trigger change event for existing handlers
            fileInput.dispatchEvent(new Event('change', { bubbles: true }));
            
            // Show success message
            this.showFileSuccess(`${validFiles.length} dosya başarıyla seçildi.`);
        }
    }

    /**
     * Show file validation errors
     */
    showFileErrors(errors) {
        const errorContainer = document.getElementById('image-help');
        if (errorContainer) {
            errorContainer.innerHTML = `
                <div class="file-errors">
                    ${errors.map(error => `<div class="file-error">⚠️ ${error}</div>`).join('')}
                </div>
            `;
            errorContainer.className = 'form-help error';
            
            // Reset after 5 seconds
            setTimeout(() => {
                errorContainer.innerHTML = 'Sürükle-bırak veya dosya seçerek fotoğraf yükleyin';
                errorContainer.className = 'form-help';
            }, 5000);
        }
    }

    /**
     * Show file selection success
     */
    showFileSuccess(message) {
        const helpContainer = document.getElementById('image-help');
        if (helpContainer) {
            helpContainer.innerHTML = `<div class="file-success">✅ ${message}</div>`;
            helpContainer.className = 'form-help success';
            
            // Reset after 3 seconds
            setTimeout(() => {
                helpContainer.innerHTML = 'Sürükle-bırak veya dosya seçerek fotoğraf yükleyin';
                helpContainer.className = 'form-help';
            }, 3000);
        }
    }

    /**
     * Update page title
     */
    updatePageTitle(botName) {
        const pageTitle = document.getElementById('pageTitle');
        if (pageTitle) {
            pageTitle.textContent = `${botName} - Bot Düzenleme`;
        }
        document.title = `${botName} - Bot Düzenleme - Admin Panel`;
    }

    /**
     * Show loading state
     */
    showLoading() {
        document.getElementById('loadingState').style.display = 'block';
        document.getElementById('errorState').style.display = 'none';
        document.getElementById('botEditForm').style.display = 'none';
    }

    /**
     * Show error state
     */
    showError(message) {
        document.getElementById('loadingState').style.display = 'none';
        document.getElementById('errorState').style.display = 'block';
        document.getElementById('botEditForm').style.display = 'none';
        
        const errorMessage = document.getElementById('errorMessage');
        if (errorMessage) {
            errorMessage.textContent = message;
        }
    }

    /**
     * Show form
     */
    showForm() {
        document.getElementById('loadingState').style.display = 'none';
        document.getElementById('errorState').style.display = 'none';
        document.getElementById('botEditForm').style.display = 'block';
    }

    /**
     * Show success modal
     */
    showSuccess(message) {
        const modal = document.getElementById('successModal');
        const messageElement = document.getElementById('successMessage');
        
        if (modal && messageElement) {
            messageElement.textContent = message;
            modal.classList.add('show');
            modal.setAttribute('aria-hidden', 'false');
            
            // Auto close after 3 seconds
            setTimeout(() => {
                this.closeModals();
            }, 3000);
        }
    }

    /**
     * Show confirmation modal
     */
    showConfirmation(message, onConfirm) {
        const modal = document.getElementById('confirmModal');
        const messageElement = document.getElementById('confirmMessage');
        
        if (modal && messageElement) {
            messageElement.textContent = message;
            modal.classList.add('show');
            modal.setAttribute('aria-hidden', 'false');
            
            this.pendingConfirmAction = onConfirm;
        }
    }

    /**
     * Handle confirmation yes
     */
    handleConfirmYes() {
        if (this.pendingConfirmAction) {
            this.pendingConfirmAction();
            this.pendingConfirmAction = null;
        }
        this.closeModals();
    }

    /**
     * Handle confirmation no
     */
    handleConfirmNo() {
        this.pendingConfirmAction = null;
        this.closeModals();
    }

    /**
     * Close all modals
     */
    closeModals() {
        const modals = document.querySelectorAll('.modal');
        modals.forEach(modal => {
            modal.classList.remove('show');
            modal.setAttribute('aria-hidden', 'true');
        });
    }
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new BotEditManager();
});

// Export for potential external use
if (typeof module !== 'undefined' && module.exports) {
    module.exports = BotEditManager;
}