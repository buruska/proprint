import "server-only";

import { connectToDatabase } from "@/lib/mongodb";
import { HandmadeEventModel } from "@/lib/models/handmade-event";

export type HandmadeEventListItem = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  coordinates: string;
  address: string;
  description: string;
  imageUrl: string;
  website: string;
};

export function computeHandmadeEventExpiresAt(endDate: Date) {
  const expiresAt = new Date(endDate);
  expiresAt.setUTCDate(expiresAt.getUTCDate() + 1);
  return expiresAt;
}

export async function cleanupExpiredHandmadeEvents() {
  await connectToDatabase();

  const now = new Date();
  const startOfTodayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  await HandmadeEventModel.deleteMany({
    $or: [
      { expiresAt: { $lte: now } },
      {
        expiresAt: { $exists: false },
        endDate: { $lt: startOfTodayUtc },
      },
    ],
  });
}

export function serializeHandmadeEvent(event: {
  _id: { toString(): string } | string;
  name?: string;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  startTime?: string;
  endTime?: string;
  coordinates?: string;
  address?: string;
  description?: string;
  imageUrl?: string;
  website?: string;
}): HandmadeEventListItem {
  return {
    id: typeof event._id === "string" ? event._id : event._id.toString(),
    name: event.name?.trim() || "Névtelen rendezvény",
    startDate: event.startDate
      ? new Date(event.startDate).toISOString().slice(0, 10)
      : "",
    endDate: event.endDate ? new Date(event.endDate).toISOString().slice(0, 10) : "",
    startTime: event.startTime?.trim() || "",
    endTime: event.endTime?.trim() || "",
    coordinates: event.coordinates?.trim() || "",
    address: event.address?.trim() || "",
    description: event.description?.trim() || "",
    imageUrl: event.imageUrl?.trim() || "",
    website: event.website?.trim() || "",
  };
}

function sortHandmadeEvents(items: HandmadeEventListItem[]) {
  return [...items].sort((left, right) => {
    const startDateComparison = left.startDate.localeCompare(right.startDate, "hu-HU");

    if (startDateComparison !== 0) {
      return startDateComparison;
    }

    const endDateComparison = left.endDate.localeCompare(right.endDate, "hu-HU");

    if (endDateComparison !== 0) {
      return endDateComparison;
    }

    return left.name.localeCompare(right.name, "hu-HU", {
      sensitivity: "base",
    });
  });
}

export async function getHandmadeEvents(): Promise<HandmadeEventListItem[]> {
  await cleanupExpiredHandmadeEvents();

  const now = new Date();
  const startOfTodayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  const events = await HandmadeEventModel.find({
    $or: [
      { expiresAt: { $gt: now } },
      {
        expiresAt: { $exists: false },
        endDate: { $gte: startOfTodayUtc },
      },
    ],
  }).lean();

  return sortHandmadeEvents(events.map((event) => serializeHandmadeEvent(event)));
}
