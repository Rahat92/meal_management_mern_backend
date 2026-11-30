const mongoose = require("mongoose");
const MealMonthModel = require("../models/v2/mealMonthModel");
const MealDayModel = require("../models/v2/mealDayModel");
const BorderMealModel = require("../models/v2/borderMealModel");
const ShoppingModel = require("../models/v2/shoppingModel");
const ProductAllotmentModel = require("../models/v2/productAllotmentModel");

const WARNING_THRESHOLD = 80; // % of a category budget before it's flagged "warning"

/**
 * How a Shopping line's cost is calculated.
 *
 * true  -> cost = unitPrice × leading number in productCount ("2 kg" -> 2, "1.5" -> 1.5,
 *          no number -> 1)
 * false -> cost = unitPrice (use this if unitPrice already stores the line total)
 */
const QUANTITY_MULTIPLIES_PRICE = true;

class BudgetError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

const quantityExpr = {
    $let: {
        vars: {
            m: {
                $regexFind: {
                    input: { $toString: { $ifNull: ["$productCount", ""] } },
                    regex: "^\\s*(\\d+(?:\\.\\d+)?)"
                }
            }
        },
        in: {
            $cond: [
                { $eq: ["$$m", null] },
                1,
                { $toDouble: { $arrayElemAt: ["$$m.captures", 0] } }
            ]
        }
    }
};

const lineTotalExpr = QUANTITY_MULTIPLIES_PRICE
    ? { $multiply: [{ $ifNull: ["$unitPrice", 0] }, quantityExpr] }
    : { $ifNull: ["$unitPrice", 0] };

const round2 = (n) => Math.round(n * 100) / 100;

function assertObjectId(id, label) {
    if (!mongoose.isValidObjectId(id)) throw new BudgetError(400, `Invalid ${label}`);
}

function validateAmount(amount) {
    const n = Number(amount);
    if (amount === undefined || amount === null || amount === "" || !Number.isFinite(n) || n < 0) {
        throw new BudgetError(400, "estimatedAmount must be a number >= 0");
    }
    return n;
}

async function assertCategoriesExist(categoryIds) {
    const ProductCategory = mongoose.model("ProductCategory");
    const unique = [...new Set(categoryIds.map(String))];
    const found = await ProductCategory.countDocuments({ _id: { $in: unique } });
    if (found !== unique.length) throw new BudgetError(404, "One or more categories not found");
}

/**
 * Loads a MealMonth and checks the caller is its manager.
 * requireOpen: block changes once the month is closed.
 */
async function getOwnedMealMonth(mealMonthId, managerId, { requireOpen = false } = {}) {
    assertObjectId(mealMonthId, "meal month id");
    const mealMonth = await MealMonthModel.findById(mealMonthId).lean();
    if (!mealMonth) throw new BudgetError(404, "Meal month not found");
    if (String(mealMonth.mealManager) !== String(managerId)) {
        throw new BudgetError(403, "You are not the manager of this meal month");
    }
    if (requireOpen && mealMonth.status === "closed") {
        throw new BudgetError(409, "This meal month is closed; its budget can no longer be changed");
    }
    return mealMonth;
}

async function listAllotments(mealMonthId) {
    return ProductAllotmentModel.find({ mealMonth: mealMonthId })
        .populate("category", "name")
        .sort({ createdAt: 1 })
        .lean();
}

async function upsertAllotment(mealMonth, categoryId, { estimatedAmount, note }) {
    assertObjectId(categoryId, "category id");
    const amount = validateAmount(estimatedAmount);
    await assertCategoriesExist([categoryId]);

    return ProductAllotmentModel.findOneAndUpdate(
        { mealMonth: mealMonth._id, category: categoryId },
        { $set: { estimatedAmount: amount, note, mealManager: mealMonth.mealManager } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    ).populate("category", "name");
}

/**
 * Replaces the whole month's budget with `items`.
 * Categories not in `items` are removed.
 * items: [{ category, estimatedAmount, note }]
 */
async function setAllotments(mealMonth, items) {
    if (!Array.isArray(items)) throw new BudgetError(400, "Body must contain an `items` array");

    const seen = new Set();
    const clean = items.map((item, i) => {
        assertObjectId(item?.category, `category id at items[${i}]`);
        const key = String(item.category);
        if (seen.has(key)) throw new BudgetError(400, `Duplicate category at items[${i}]`);
        seen.add(key);
        return { category: item.category, estimatedAmount: validateAmount(item.estimatedAmount), note: item.note };
    });

    if (clean.length) {
        await assertCategoriesExist(clean.map((c) => c.category));
        await ProductAllotmentModel.bulkWrite(clean.map((c) => ({
            updateOne: {
                filter: { mealMonth: mealMonth._id, category: c.category },
                update: { $set: { estimatedAmount: c.estimatedAmount, note: c.note, mealManager: mealMonth.mealManager } },
                upsert: true
            }
        })));
    }

    await ProductAllotmentModel.deleteMany({
        mealMonth: mealMonth._id,
        category: { $nin: clean.map((c) => c.category) }
    });

    return listAllotments(mealMonth._id);
}

async function removeAllotment(mealMonthId, categoryId) {
    assertObjectId(categoryId, "category id");
    const deleted = await ProductAllotmentModel.findOneAndDelete({ mealMonth: mealMonthId, category: categoryId });
    if (!deleted) throw new BudgetError(404, "No budget set for this category in this month");
    return deleted;
}

/**
 * Copies another month's budget (e.g. last month) into this one.
 * Refuses if this month already has a budget unless overwrite = true.
 */
async function copyAllotments(targetMonth, sourceMealMonthId, managerId, { overwrite = false } = {}) {
    const source = await getOwnedMealMonth(sourceMealMonthId, managerId);
    if (String(source._id) === String(targetMonth._id)) {
        throw new BudgetError(400, "Source and target month are the same");
    }

    const sourceItems = await ProductAllotmentModel.find({ mealMonth: source._id }).lean();
    if (!sourceItems.length) throw new BudgetError(404, "The source month has no budget to copy");

    const existing = await ProductAllotmentModel.countDocuments({ mealMonth: targetMonth._id });
    if (existing && !overwrite) {
        throw new BudgetError(409, "This month already has a budget. Pass overwrite=true to replace it");
    }

    return setAllotments(targetMonth, sourceItems.map((a) => ({
        category: a.category,
        estimatedAmount: a.estimatedAmount,
        note: a.note
    })));
}

/** Total spent per category for a month, from non-deleted Shopping entries. */
async function getSpendingByCategory(mealMonthId) {
    const dayIds = await MealDayModel.find({ mealMonth: mealMonthId }).distinct("_id");
    if (!dayIds.length) return [];

    const borderMealIds = await BorderMealModel.find({ mealDay: { $in: dayIds } }).distinct("_id");
    if (!borderMealIds.length) return [];

    return ShoppingModel.aggregate([
        { $match: { borderMeal: { $in: borderMealIds }, deleted: { $ne: true } } },
        { $addFields: { lineTotal: lineTotalExpr } },
        {
            $group: {
                _id: "$category",
                spent: { $sum: "$lineTotal" },
                regular: { $sum: { $cond: [{ $eq: ["$type", "regular"] }, "$lineTotal", 0] } },
                extra: { $sum: { $cond: [{ $eq: ["$type", "extra"] }, "$lineTotal", 0] } },
                itemCount: { $sum: 1 }
            }
        }
    ]);
}

function categoryStatus(budget, spent) {
    if (budget === null) return spent > 0 ? "unbudgeted" : "ok";
    if (spent > budget) return "over";
    if (budget > 0 && (spent / budget) * 100 >= WARNING_THRESHOLD) return "warning";
    return "ok";
}

/** Days in the month and how many have passed, using server time. month is 1–12. */
function monthPace(year, month) {
    const daysInMonth = new Date(year, month, 0).getDate();
    const now = new Date();
    const cur = now.getFullYear() * 12 + now.getMonth();
    const target = year * 12 + (month - 1);
    let daysElapsed;
    if (cur > target) daysElapsed = daysInMonth;
    else if (cur < target) daysElapsed = 0;
    else daysElapsed = now.getDate();
    return { daysInMonth, daysElapsed };
}

/** Budget vs actual for a month: per category, totals, and a month-end projection. */
async function getSummary(mealMonth) {
    const [allotments, spending] = await Promise.all([
        ProductAllotmentModel.find({ mealMonth: mealMonth._id }).lean(),
        getSpendingByCategory(mealMonth._id)
    ]);

    const budgetMap = new Map(allotments.map((a) => [String(a.category), a]));
    const spendMap = new Map(spending.map((s) => [String(s._id), s])); // null category -> "null"

    const categoryIds = [...new Set([...budgetMap.keys(), ...spendMap.keys()])].filter((id) => id !== "null");
    const categories = await mongoose.model("ProductCategory")
        .find({ _id: { $in: categoryIds } })
        .select("name")
        .lean();
    const nameMap = new Map(categories.map((c) => [String(c._id), c.name]));

    const rows = [...categoryIds, ...(spendMap.has("null") ? ["null"] : [])].map((id) => {
        const allot = budgetMap.get(id);
        const spend = spendMap.get(id);
        const budget = allot ? allot.estimatedAmount : null;
        const spent = round2(spend?.spent || 0);
        return {
            category: id === "null" ? null : { _id: id, name: nameMap.get(id) ?? null },
            budget,
            spent,
            regular: round2(spend?.regular || 0),
            extra: round2(spend?.extra || 0),
            itemCount: spend?.itemCount || 0,
            remaining: budget === null ? null : round2(budget - spent),
            percentUsed: budget ? round2((spent / budget) * 100) : null,
            status: categoryStatus(budget, spent),
            note: allot?.note
        };
    });

    rows.sort((a, b) => (b.percentUsed ?? -1) - (a.percentUsed ?? -1) || b.spent - a.spent);

    const totalBudget = round2(rows.reduce((s, r) => s + (r.budget ?? 0), 0));
    const totalSpent = round2(rows.reduce((s, r) => s + r.spent, 0));
    const unbudgetedSpent = round2(rows.filter((r) => r.budget === null).reduce((s, r) => s + r.spent, 0));

    const { daysInMonth, daysElapsed } = monthPace(mealMonth.year, mealMonth.month);
    const projectedSpent = daysElapsed ? round2((totalSpent / daysElapsed) * daysInMonth) : null;

    return {
        mealMonth: {
            _id: mealMonth._id,
            year: mealMonth.year,
            month: mealMonth.month,
            status: mealMonth.status
        },
        totals: {
            budget: totalBudget,
            spent: totalSpent,
            remaining: round2(totalBudget - totalSpent),
            percentUsed: totalBudget ? round2((totalSpent / totalBudget) * 100) : null,
            unbudgetedSpent,
            overBudgetCategories: rows.filter((r) => r.status === "over").length
        },
        pace: {
            daysInMonth,
            daysElapsed,
            projectedSpent,
            projectedOverBudget: projectedSpent !== null && totalBudget > 0 ? projectedSpent > totalBudget : null
        },
        categories: rows
    };
}

module.exports = {
    BudgetError,
    getOwnedMealMonth,
    listAllotments,
    upsertAllotment,
    setAllotments,
    removeAllotment,
    copyAllotments,
    getSummary
};
