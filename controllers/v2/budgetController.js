const budgetService = require("../../services/budgetService");

// Wraps async handlers and turns BudgetError into a proper HTTP response
const handle = (fn) => async (req, res, next) => {
    try {
        await fn(req, res);
    } catch (err) {
        if (err instanceof budgetService.BudgetError) {
            return res.status(err.status).json({ success: false, message: err.message });
        }
        if (err?.code === 11000) {
            return res.status(409).json({ success: false, message: "Budget for this category already exists" });
        }
        next(err);
    }
};

// const managerId = (req) => req.user._id;
const managerId = (req) => '69577d7fc8fcddb5e936a78e';

// GET /api/budgets/:mealMonthId
exports.getBudget = handle(async (req, res) => {
    const mealMonth = await budgetService.getOwnedMealMonth(req.params.mealMonthId, managerId(req));
    const items = await budgetService.listAllotments(mealMonth._id);
    const total = items.reduce((s, a) => s + a.estimatedAmount, 0);
    res.json({ success: true, data: { mealMonth: mealMonth._id, total, items } });
});

// PUT /api/budgets/:mealMonthId   body: { items: [{ category, estimatedAmount, note }] }
exports.setBudget = handle(async (req, res) => {
    const mealMonth = await budgetService.getOwnedMealMonth(req.params.mealMonthId, managerId(req), { requireOpen: true });
    const items = await budgetService.setAllotments(mealMonth, req.body.items);
    res.json({ success: true, data: items });
});

// PUT /api/budgets/:mealMonthId/categories/:categoryId   body: { estimatedAmount, note }
exports.upsertCategoryBudget = handle(async (req, res) => {
    const mealMonth = await budgetService.getOwnedMealMonth(req.params.mealMonthId, managerId(req), { requireOpen: true });
    const item = await budgetService.upsertAllotment(mealMonth, req.params.categoryId, req.body);
    res.json({ success: true, data: item });
});

// DELETE /api/budgets/:mealMonthId/categories/:categoryId
exports.removeCategoryBudget = handle(async (req, res) => {
    const mealMonth = await budgetService.getOwnedMealMonth(req.params.mealMonthId, managerId(req), { requireOpen: true });
    await budgetService.removeAllotment(mealMonth._id, req.params.categoryId);
    res.json({ success: true, message: "Category budget removed" });
});

// POST /api/budgets/:mealMonthId/copy-from/:sourceMealMonthId?overwrite=true
exports.copyBudget = handle(async (req, res) => {
    const mealMonth = await budgetService.getOwnedMealMonth(req.params.mealMonthId, managerId(req), { requireOpen: true });
    const items = await budgetService.copyAllotments(
        mealMonth,
        req.params.sourceMealMonthId,
        managerId(req),
        { overwrite: req.query.overwrite === "true" }
    );
    res.status(201).json({ success: true, data: items });
});

// GET /api/budgets/:mealMonthId/summary
exports.getSummary = handle(async (req, res) => {
    const mealMonth = await budgetService.getOwnedMealMonth(req.params.mealMonthId, managerId(req));
    const summary = await budgetService.getSummary(mealMonth);
    res.json({ success: true, data: summary });
});
