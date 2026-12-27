const mongoose = require('mongoose');

const productCategorySchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    bnName: {
        type: String,
        trim: true,
        unique: true,
        sparse: true,                 // skip documents without bnName
        set: v => v || undefined      // don't store empty strings
    },
    parentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ProductCategory',
        default: null,                // null = top-level category
        index: true
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
}, {
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
});

productCategorySchema.virtual('productTags', {
    ref: 'ProductsTag',
    localField: '_id',
    foreignField: 'category'
});
productCategorySchema.virtual('children', {
    ref: 'ProductCategory',
    localField: '_id',
    foreignField: 'parentId'
});
const ProductCategory = mongoose.model('ProductCategory', productCategorySchema);

module.exports = ProductCategory;