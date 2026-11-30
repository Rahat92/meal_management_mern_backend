const express = require("express");
const router = express.Router();
const budget = require("../../controllers/v2/budgetController");
const { protect } = require("../../controllers/v1/authController");

// router.use(protect);

router.get("/:mealMonthId", budget.getBudget);
router.put("/:mealMonthId", budget.setBudget);
router.get("/:mealMonthId/summary", budget.getSummary);
router.post("/:mealMonthId/copy-from/:sourceMealMonthId", budget.copyBudget);
router.put("/:mealMonthId/categories/:categoryId", budget.upsertCategoryBudget);
router.delete("/:mealMonthId/categories/:categoryId", budget.removeCategoryBudget);

module.exports = router;

// In app.js / server.js:
//   app.use("/api/budgets", require("./routes/budgetRoutes"));
