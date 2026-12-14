import { EbookModel } from "@/lib/models/ebook";

export async function preparePublishedListForNewTopBook() {
  const publishedEbooks = await EbookModel.find({ status: "published" })
    .sort({ sortOrder: 1, createdAt: -1, title: 1, _id: 1 })
    .select("_id")
    .lean();

  if (publishedEbooks.length > 0) {
    await EbookModel.bulkWrite(
      publishedEbooks.map((ebook, index) => ({
        updateOne: {
          filter: { _id: ebook._id, status: "published" },
          update: { $set: { sortOrder: index + 1 } },
        },
      })),
    );
  }

  return 0;
}
