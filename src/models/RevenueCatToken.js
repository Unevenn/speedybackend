const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");

const revenueCatTokenSchema = new mongoose.Schema(
    {
        _id: {
            type: String,
            default: () => uuidv4().replace(/\-/g, ""),
        },
        email: {
            type: String,
            required: true,
            unique: true
        },
        authentication_token: {
            type: String,
            required: true,
        },
        authentication_token_expiration: {
            type: Date,
            required: true,
        },
        distinct_id: {
            type: String,
            required: true,
        },
        password_is_exposed: {
            type: Boolean,
            default: false,
        },
        show_onboarding: {
            type: Boolean,
            default: false,
        },
        is_active: {
            type: Boolean,
            default: true,
        }
    },
    {
        timestamps: true,
        collection: "revenuecat_tokens",
    }
);

// Static method to save or update token
revenueCatTokenSchema.statics.saveToken = async function (tokenData) {
    try {
        const existingToken = await this.findOne({ email: tokenData.email });
        
        if (existingToken) {
            // Update existing token
            existingToken.authentication_token = tokenData.authentication_token;
            existingToken.authentication_token_expiration = new Date(tokenData.authentication_token_expiration);
            existingToken.distinct_id = tokenData.distinct_id;
            existingToken.password_is_exposed = tokenData.password_is_exposed;
            existingToken.show_onboarding = tokenData.show_onboarding;
            existingToken.is_active = true;
            
            return await existingToken.save();
        } else {
            // Create new token
            return await this.create({
                email: tokenData.email,
                authentication_token: tokenData.authentication_token,
                authentication_token_expiration: new Date(tokenData.authentication_token_expiration),
                distinct_id: tokenData.distinct_id,
                password_is_exposed: tokenData.password_is_exposed,
                show_onboarding: tokenData.show_onboarding,
                is_active: true
            });
        }
    } catch (error) {
        throw new Error(`Error saving RevenueCat token: ${error.message}`);
    }
};

// Static method to get active token
revenueCatTokenSchema.statics.getActiveToken = async function () {
    try {
        const token = await this.findOne({ 
            is_active: true,
            authentication_token_expiration: { $gt: new Date() }
        }).sort({ updatedAt: -1 });
        
        return token;
    } catch (error) {
        throw new Error(`Error getting active RevenueCat token: ${error.message}`);
    }
};

// Static method to check if token is expired
revenueCatTokenSchema.statics.isTokenExpired = async function (email) {
    try {
        const token = await this.findOne({ email, is_active: true });
        
        if (!token) {
            return true;
        }
        
        return new Date() > token.authentication_token_expiration;
    } catch (error) {
        throw new Error(`Error checking token expiration: ${error.message}`);
    }
};

module.exports = mongoose.model("RevenueCatToken", revenueCatTokenSchema);