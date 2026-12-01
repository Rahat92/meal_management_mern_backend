const mongoose = require("mongoose");

/**
 * One budget line: how much a manager plans to spend on a product
 * category during a specific MealMonth.
 *
 * A month's full budget = all allotments that share the same mealMonth.
 */
const ProductAllotmentSchema = new mongoose.Schema({
    mealMonth: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "MealMonth",
        required: true,
        index: true
    },

    // Denormalized from MealMonth so "all budgets of a manager" stays a cheap query
    mealManager: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true
    },

    category: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "ProductCategory",
        required: true,
        index: true
    },

    estimatedAmount: {
        type: Number,
        required: true,
        min: 0
    },

    note: {
        type: String,
        trim: true,
        maxlength: 500
    }
}, { timestamps: true });

// One budget line per category per month
ProductAllotmentSchema.index({ mealMonth: 1, category: 1 }, { unique: true });

module.exports = mongoose.model("ProductAllotment", ProductAllotmentSchema);