const { default: mongoose } = require('mongoose');
const Meal = require('../../models/mealCountModel');
const ProductCategory = require('../../models/productCategoryModel');
const MealsModel = require('../../models/mealModel');
exports.getProductCategories = async (req, res) => {
  try {
    const categories = await ProductCategory.find()
      .populate('productTags')
      .lean({ virtuals: false });

    // Build the tree in memory: all levels, no extra queries
    const map = new Map(
      categories.map(c => [String(c._id), { ...c, children: [] }])
    );
    const tree = [];

    for (const category of map.values()) {
      if (category.parentId) {
        map.get(String(category.parentId))?.children.push(category);
      } else {
        tree.push(category);
      }
    }

    res.status(200).json(tree);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching product categories', error: error.message });
  }
};

exports.getAProductCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const productCategory = await ProductCategory.findById(id)
      .populate('productTags', 'pa')
      .populate({
        path: 'children',
        populate: { path: 'productTags' }
      });

    if (!productCategory) {
      return res.status(404).json({ message: 'Product category not found' });
    }
    res.status(200).json(productCategory);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching product category', error: error.message });
  }
};

exports.createProductCategory = async (req, res) => {
  try {
    console.log(req.body)
    const { name, bnName } = req.body;
    console.log(name, bnName)
    const newCategory = new ProductCategory({ name, bnName });
    await newCategory.save();
    res.status(201).json(newCategory);
  } catch (error) {
    res.status(500).json({ message: 'Error creating product category', error });
  }
};

exports.updateProductCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const updatedCategory = await ProductCategory.findByIdAndUpdate(id, req.body, { new: true });
    if (!updatedCategory) {
      return res.status(404).json({ message: 'Product category not found' });
    }
    res.status(200).json(updatedCategory);
  } catch (error) {
    res.status(500).json({ message: 'Error updating product category', error });
  }
};

exports.deleteProductCategory = async (req, res) => {
  try {
    const { id } = req.params;
    const deletedCategory = await ProductCategory.findByIdAndDelete(id);
    if (!deletedCategory) {
      return res.status(404).json({ message: 'Product category not found' });
    }
    res.status(200).json({ message: 'Product category deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Error deleting product category', error });
  }
};
// exports.getExtraShoppingWithCategory = async (req, res) => {
//   try {
//     const managerId = new mongoose.Types.ObjectId(req.params.managerId);

//     const data = await Meal.aggregate([

//       // 1️⃣ Filter early
//       {
//         $match: { mealManager: managerId }
//       },

//       // 2️⃣ Unwind nested arrays
//       { $unwind: "$extraShoppingComments" },
//       { $unwind: "$extraShoppingComments.comment" },

//       // 3️⃣ Lookup Category
//       {
//         $lookup: {
//           from: "productcategories",
//           localField: "extraShoppingComments.comment.category",
//           foreignField: "_id",
//           as: "categoryInfo"
//         }
//       },
//       { $unwind: { path: "$categoryInfo", preserveNullAndEmptyArrays: true } },

//       // 4️⃣ Lookup Tags (array)
//       {
//         $lookup: {
//           from: "productstags",
//           localField: "extraShoppingComments.comment.tags",
//           foreignField: "_id",
//           as: "tagInfo"
//         }
//       },

//       // 5️⃣ Lookup User
//       {
//         $lookup: {
//           from: "users",
//           localField: "extraShoppingComments.user",
//           foreignField: "_id",
//           as: "userInfo"
//         }
//       },
//       { $unwind: { path: "$userInfo", preserveNullAndEmptyArrays: true } },

//       // 6️⃣ Final Projection
//       {
//         $project: {
//           _id: 0,
//           mealDate: "$date",
//           month: 1,
//           year: 1,

//           productName: "$extraShoppingComments.comment.productName",
//           productCount: "$extraShoppingComments.comment.productCount",
//           unitPrice: "$extraShoppingComments.comment.unitPrice",

//           // Category (single object)
//           category: {
//             categoryId: "$categoryInfo._id",
//             categoryName: "$categoryInfo.name"
//           },

//           // 🔥 Tag Breakdown
//           tags: {
//             $cond: {
//               if: { $gt: [{ $size: "$tagInfo" }, 0] },
//               then: {
//                 $map: {
//                   input: "$tagInfo",
//                   as: "tag",
//                   in: {
//                     tagId: "$$tag._id",
//                     tagName: "$$tag.name"
//                   }
//                 }
//               },
//               else: []
//             }
//           },

//           user: {
//             userId: "$userInfo._id",
//             userName: "$userInfo.name"
//           },

//           commentCreatedAt: "$extraShoppingComments.createdAt"
//         }
//       }

//     ]);

//     res.status(200).json({
//       success: true,
//       total: data.length,
//       data
//     });

//   } catch (error) {
//     res.status(500).json({
//       success: false,
//       message: error.message
//     });
//   }
// };

exports.getExtraShoppingWithCategory = async (req, res) => {
  try {
    const managerId = new mongoose.Types.ObjectId(req.params.managerId);

    const data = await MealsModel.aggregate([

      // 1️⃣ Filter early
      {
        $match: {
          mealManager: managerId,
          deleted: false
        }
      },

      // 2️⃣ Unwind borders first
      { $unwind: "$borders" },

      // 3️⃣ Unwind extraShoppingComments object
      { $unwind: "$borders.extraShoppingComments.comment" },

      // 4️⃣ Lookup Category
      {
        $lookup: {
          from: "productcategories",
          localField: "borders.extraShoppingComments.comment.category",
          foreignField: "_id",
          as: "categoryInfo"
        }
      },
      { $unwind: { path: "$categoryInfo", preserveNullAndEmptyArrays: true } },

      // 5️⃣ Lookup Tags
      {
        $lookup: {
          from: "productstags",
          localField: "borders.extraShoppingComments.comment.tags",
          foreignField: "_id",
          as: "tagInfo"
        }
      },

      // 6️⃣ Lookup User (from borders.user)
      {
        $lookup: {
          from: "users",
          localField: "borders.user",
          foreignField: "_id",
          as: "userInfo"
        }
      },
      { $unwind: { path: "$userInfo", preserveNullAndEmptyArrays: true } },

      // 7️⃣ Final Projection
      {
        $project: {
          _id: 0,
          mealDate: "$date",
          month: 1,
          year: 1,

          productName:
            "$borders.extraShoppingComments.comment.productName",
          productCount:
            "$borders.extraShoppingComments.comment.productCount",
          unitPrice:
            "$borders.extraShoppingComments.comment.unitPrice",

          category: {
            categoryId: "$categoryInfo._id",
            categoryName: "$categoryInfo.name"
          },

          tags: {
            $map: {
              input: { $ifNull: ["$tagInfo", []] },
              as: "tag",
              in: {
                tagId: "$$tag._id",
                tagName: "$$tag.name"
              }
            }
          },

          user: {
            userId: "$userInfo._id",
            userName: "$userInfo.name"
          },

          commentCreatedAt:
            "$borders.extraShoppingComments.comment.createdAt"
        }
      }

    ]);

    res.status(200).json({
      success: true,
      total: data.length,
      data
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};

// exports.getMarketingWithCategory = async (req, res) => {
//   try {
//     const data = await Meal.aggregate([

//       // Break extraShoppingComments array
//       { $unwind: "$shoppingComments" },

//       // Break comment array
//       { $unwind: "$shoppingComments.comment" },
//       {
//         $lookup: {
//           from: "productcategories", // mongoose lowercase + plural
//           localField: "shoppingComments.comment.category",
//           foreignField: "_id",
//           as: "categoryInfo"
//         }
//       },
//       { $unwind: { path: "$shoppingComments.comment.tags", preserveNullAndEmptyArrays: true } },
//       // Join ProductCategory
//       {
//         $lookup: {
//           from: "productcategories",
//           localField: "shoppingComments.comment.tags",
//           foreignField: "_id",
//           as: "tagInfo"
//         }
//       },

//       { $unwind: { path: "$tagInfo", preserveNullAndEmptyArrays: true } },
//       { $unwind: { path: "$categoryInfo", preserveNullAndEmptyArrays: true } },

//       // Join User (optional but recommended)
//       {
//         $lookup: {
//           from: "users",
//           localField: "shoppingComments.user",
//           foreignField: "_id",
//           as: "userInfo"
//         }
//       },

//       { $unwind: { path: "$userInfo", preserveNullAndEmptyArrays: true } },
//       // filter with managerId
//       {
//         $match: {
//           "mealManager": mongoose.Types.ObjectId(req.params.managerId)
//         }
//       },
//       // Final Output Shape
//       {
//         $project: {
//           _id: 0,
//           mealDate: "$date",
//           month: 1,
//           year: 1,

//           productName: "$shoppingComments.comment.productName",
//           productCount: "$shoppingComments.comment.productCount",
//           unitPrice: "$shoppingComments.comment.unitPrice",

//           categoryId: "$categoryInfo._id",
//           categoryName: "$categoryInfo.name",
//           tagId: "$tagInfo._id",
//           tagName: "$tagInfo.name",
//           userId: "$userInfo._id",
//           userName: "$userInfo.name",

//           commentCreatedAt: "$shoppingComments.createdAt"
//         }
//       }

//     ]);

//     res.status(200).json({
//       success: true,
//       total: data.length,
//       data
//     });

//   } catch (error) {
//     res.status(500).json({
//       success: false,
//       message: error.message
//     });
//   }
// };

exports.getMarketingWithCategory = async (req, res) => {
  try {
    const managerId = new mongoose.Types.ObjectId(req.params.managerId);

    const data = await MealsModel.aggregate([

      // 1️⃣ Filter early
      {
        $match: {
          mealManager: managerId,
          deleted: false
        }
      },

      // 2️⃣ Unwind borders first
      { $unwind: "$borders" },

      // 3️⃣ Unwind shopping comments
      { $unwind: "$borders.shoppingComments.comment" },

      // 4️⃣ Lookup Category
      {
        $lookup: {
          from: "productcategories",
          localField: "borders.shoppingComments.comment.category",
          foreignField: "_id",
          as: "categoryInfo"
        }
      },
      { $unwind: { path: "$categoryInfo", preserveNullAndEmptyArrays: true } },

      // 5️⃣ Lookup Tags
      {
        $lookup: {
          from: "productstags",
          localField: "borders.shoppingComments.comment.tags",
          foreignField: "_id",
          as: "tagInfo"
        }
      },

      // 6️⃣ Lookup User (from borders.user)
      {
        $lookup: {
          from: "users",
          localField: "borders.user",
          foreignField: "_id",
          as: "userInfo"
        }
      },
      { $unwind: { path: "$userInfo", preserveNullAndEmptyArrays: true } },

      // 7️⃣ Final Projection
      {
        $project: {
          _id: 0,
          mealDate: "$date",
          month: 1,
          year: 1,

          productName:
            "$borders.shoppingComments.comment.productName",
          productCount:
            "$borders.shoppingComments.comment.productCount",
          unitPrice:
            "$borders.shoppingComments.comment.unitPrice",

          category: {
            categoryId: "$categoryInfo._id",
            categoryName: "$categoryInfo.name"
          },

          tags: {
            $map: {
              input: { $ifNull: ["$tagInfo", []] },
              as: "tag",
              in: {
                tagId: "$$tag._id",
                tagName: "$$tag.name"
              }
            }
          },

          user: {
            userId: "$userInfo._id",
            userName: "$userInfo.name"
          },

          commentCreatedAt:
            "$borders.shoppingComments.comment.createdAt"
        }
      }

    ]);

    res.status(200).json({
      success: true,
      total: data.length,
      data
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
};