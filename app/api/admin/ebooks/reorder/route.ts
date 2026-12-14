import { revalidatePath } from "next/cache";
import mongoose from "mongoose";
import { NextResponse } from "next/server";

import { getAuthenticatedAdminWithPermission } from "@/lib/admin-auth";
import { connectToDatabase } from "@/lib/mongodb";
import { EbookModel } from "@/lib/models/ebook";

type ReorderPayload = {
  ebookIds?: unknown;
};

export async function POST(request: Request) {
  const access = await getAuthenticatedAdminWithPermission("ebooks");

  if (access.status === "unauthenticated") {
    return NextResponse.json(
      { message: "A művelethez be kell jelentkezned." },
      { status: 401 },
    );
  }

  if (access.status === "forbidden") {
    return NextResponse.json(
      { message: "Nincs jogosultságod az e-könyvek kezeléséhez." },
      { status: 403 },
    );
  }

  const payload = (await request.json().catch(() => null)) as ReorderPayload | null;
  const ebookIds = payload?.ebookIds;

  if (
    !Array.isArray(ebookIds) ||
    !ebookIds.every((id: unknown) =>
      typeof id === "string" && mongoose.Types.ObjectId.isValid(id),
    ) ||
    new Set(ebookIds).size !== ebookIds.length
  ) {
    return NextResponse.json(
      { message: "A publikált e-könyvek sorrendje érvénytelen." },
      { status: 400 },
    );
  }

  const requestedEbookIds = ebookIds as string[];

  await connectToDatabase();

  const publishedEbooks = await EbookModel.find({ status: "published" })
    .select("_id")
    .lean();
  const currentIds = new Set(publishedEbooks.map((ebook) => ebook._id.toString()));
  const requestedIds = new Set(requestedEbookIds);

  if (
    currentIds.size !== requestedIds.size ||
    [...currentIds].some((id) => !requestedIds.has(id))
  ) {
    return NextResponse.json(
      { message: "A publikált e-könyvek listája időközben megváltozott. Frissítsd az oldalt." },
      { status: 409 },
    );
  }

  if (requestedEbookIds.length > 0) {
    await EbookModel.bulkWrite(
      requestedEbookIds.map((id, sortOrder) => ({
        updateOne: {
          filter: { _id: id, status: "published" },
          update: { $set: { sortOrder } },
        },
      })),
    );
  }

  revalidatePath("/admin/ebooks");
  revalidatePath("/books");

  return NextResponse.json({ message: "A publikált e-könyvek sorrendje mentve lett." });
}
