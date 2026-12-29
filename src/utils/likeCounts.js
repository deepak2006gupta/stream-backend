import { Like } from "../models/like.model.js";

// Attach counts to a page of documents with one aggregation query.
const withLikeCounts = async (targetModel, documents) => {
  if (!documents.length) return [];

  const items = documents.map((document) => document.toObject?.() || document);
  const counts = await Like.aggregate([
    { $match: { targetModel, targetId: { $in: items.map((item) => item._id) } } },
    { $group: { _id: "$targetId", count: { $sum: 1 } } },
  ]);
  const countById = new Map(counts.map(({ _id, count }) => [_id.toString(), count]));

  return items.map((item) => ({ ...item, likeCount: countById.get(item._id.toString()) || 0 }));
};

export { withLikeCounts };
