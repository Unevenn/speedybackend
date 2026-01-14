const mongoose = require('mongoose');

// Mesaj şeması - Mixed type olarak değiştirildi

const scenarioSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true,
        maxlength: 100,
        unique: true
    },
    type: {
        type: String,
        required: true
    },
    locale: {
        type: String,
        required: true
    },
    active: {
        type: Boolean,
        default: true
    },
    messages: {
        type: mongoose.Schema.Types.Mixed,
        default: []
    },
    minutes: {
        type: Number,
        default: 0,
        min: 0
    },
    premiumOnly: {
        type: Boolean,
        default: false
    },
    userIds: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    }],
    completedByUsers: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    }],
    createdAt: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

// Mesajları order'a göre sıralama
scenarioSchema.pre('save', function (next) {
    if (this.messages && this.messages.length > 0) {
        this.messages.sort((a, b) => a.order - b.order);
    }
    next();
});

// Index'ler
scenarioSchema.index({ createdAt: -1 });
scenarioSchema.index({ minutes: 1 });
scenarioSchema.index({ premiumOnly: 1 });
scenarioSchema.index({ userIds: 1 });
scenarioSchema.index({ completedByUsers: 1 });
scenarioSchema.index({ type: 1 });
scenarioSchema.index({ locale: 1 });
scenarioSchema.index({ active: 1 });
scenarioSchema.index({ type: 1, locale: 1 });
scenarioSchema.index({ type: 1, locale: 1, completedByUsers: 1 });

module.exports = mongoose.model('Scenario', scenarioSchema);