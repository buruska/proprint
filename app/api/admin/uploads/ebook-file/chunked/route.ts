import { randomUUID } from "node:crypto";
import path from "node:path";
import { Readable } from "node:stream";

import mongoose from "mongoose";
import { NextResponse } from "next/server";

import { getAuthenticatedAdminWithPermission } from "@/lib/admin-auth";
import {
  type UploadBucketName,
  uploadStreamToStorage,
} from "@/lib/gridfs-storage";
import { connectToDatabase } from "@/lib/mongodb";
import {
  buildManagedEbookUrl,
  type ManagedEbookFormat,
} from "@/lib/upload-url";

export const runtime = "nodejs";

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const CHUNK_SIZE = 3 * 1024 * 1024;
const UPLOAD_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const UPLOAD_SESSIONS_COLLECTION = "ebookuploadsessions";
const UPLOAD_PARTS_COLLECTION = "ebookuploadparts";

const FORMAT_CONFIG: Record<ManagedEbookFormat, {
  bucketName: UploadBucketName;
  extensions: string[];
  contentType: string;
  label: string;
}> = {
  pdf: {
    bucketName: "ebook-pdf",
    extensions: ["pdf"],
    contentType: "application/pdf",
    label: "PDF",
  },
  epub: {
    bucketName: "ebook-epub",
    extensions: ["epub"],
    contentType: "application/epub+zip",
    label: "EPUB",
  },
  mobi: {
    bucketName: "ebook-mobi",
    extensions: ["mobi", "opf"],
    contentType: "application/x-mobipocket-ebook",
    label: "MOBI/OPF",
  },
};

type UploadSession = Record<string, unknown> & {
  _id: string;
  adminId: string;
  format: ManagedEbookFormat;
  originalName: string;
  totalSize: number;
  totalChunks: number;
  createdAt: Date;
  expiresAt: Date;
};

type UploadPart = Record<string, unknown> & {
  uploadId: string;
  chunkIndex: number;
  size: number;
  data: unknown;
  expiresAt: Date;
};

type UploadRequest = {
  uploadId?: unknown;
  format?: unknown;
  fileName?: unknown;
  totalSize?: unknown;
};

function isManagedEbookFormat(value: unknown): value is ManagedEbookFormat {
  return typeof value === "string" && Object.hasOwn(FORMAT_CONFIG, value);
}

function isValidUploadId(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function getDatabase() {
  const database = mongoose.connection.db;

  if (!database) {
    throw new Error("A MongoDB kapcsolat nem érhető el.");
  }

  return database;
}

let indexPromise: Promise<void> | null = null;

async function ensureUploadIndexes() {
  if (!indexPromise) {
    const database = getDatabase();
    indexPromise = Promise.all([
      database.collection(UPLOAD_SESSIONS_COLLECTION).createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 },
      ),
      database.collection(UPLOAD_PARTS_COLLECTION).createIndex(
        { uploadId: 1, chunkIndex: 1 },
        { unique: true },
      ),
      database.collection(UPLOAD_PARTS_COLLECTION).createIndex(
        { expiresAt: 1 },
        { expireAfterSeconds: 0 },
      ),
    ]).then(() => undefined).catch((error) => {
      indexPromise = null;
      throw error;
    });
  }

  await indexPromise;
}

async function getAuthorizedAdmin() {
  const access = await getAuthenticatedAdminWithPermission("ebooks");

  if (access.status === "unauthenticated") {
    return {
      response: NextResponse.json(
        { message: "A művelethez be kell jelentkezned." },
        { status: 401 },
      ),
      adminId: "",
    };
  }

  if (access.status === "forbidden") {
    return {
      response: NextResponse.json(
        { message: "Nincs jogosultságod az e-könyvek kezeléséhez." },
        { status: 403 },
      ),
      adminId: "",
    };
  }

  return {
    response: null,
    adminId: String(access.admin._id),
  };
}

async function findOwnedSession(uploadId: string, adminId: string) {
  const database = getDatabase();
  const sessions = database.collection<UploadSession>(UPLOAD_SESSIONS_COLLECTION);
  const session = await sessions.findOne({ _id: uploadId, adminId });

  if (!session || session.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  return session;
}

function toChunkBuffer(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value)) {
    return value;
  }

  if (value instanceof Uint8Array) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }

  if (value && typeof value === "object") {
    const binary = value as {
      _bsontype?: string;
      buffer?: Uint8Array;
      position?: number;
      value?: (asRaw?: boolean) => Uint8Array | string;
    };

    if (binary._bsontype === "Binary") {
      if (typeof binary.value === "function") {
        const bytes = binary.value(true);
        return typeof bytes === "string" ? Buffer.from(bytes, "binary") : Buffer.from(bytes);
      }

      if (binary.buffer instanceof Uint8Array) {
        const length = typeof binary.position === "number"
          ? binary.position
          : binary.buffer.byteLength;
        return Buffer.from(
          binary.buffer.buffer,
          binary.buffer.byteOffset,
          Math.min(length, binary.buffer.byteLength),
        );
      }
    }
  }

  return null;
}

export async function POST(request: Request) {
  const { response, adminId } = await getAuthorizedAdmin();

  if (response) {
    return response;
  }

  const payload = (await request.json().catch(() => null)) as UploadRequest | null;

  if (
    !payload ||
    !isManagedEbookFormat(payload.format) ||
    typeof payload.fileName !== "string" ||
    !payload.fileName.trim() ||
    typeof payload.totalSize !== "number" ||
    !Number.isInteger(payload.totalSize) ||
    payload.totalSize < 1
  ) {
    return NextResponse.json(
      { message: "A feltöltés adatai érvénytelenek." },
      { status: 400 },
    );
  }

  if (payload.totalSize > MAX_FILE_SIZE) {
    return NextResponse.json(
      { message: "Az e-könyv fájl legfeljebb 50 MB méretű lehet." },
      { status: 400 },
    );
  }

  const extension = path.extname(payload.fileName).toLowerCase().replace(/^\./, "");
  const format = payload.format;

  if (extension && !FORMAT_CONFIG[format].extensions.includes(extension)) {
    return NextResponse.json(
      { message: `Csak ${FORMAT_CONFIG[format].label} formátumú fájl tölthető fel ebbe a mezőbe.` },
      { status: 400 },
    );
  }

  await connectToDatabase();
  await ensureUploadIndexes();

  const uploadId = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + UPLOAD_SESSION_TTL_MS);
  const totalChunks = Math.ceil(payload.totalSize / CHUNK_SIZE);

  await getDatabase().collection<UploadSession>(UPLOAD_SESSIONS_COLLECTION).insertOne({
    _id: uploadId,
    adminId,
    format,
    originalName: payload.fileName.slice(0, 255),
    totalSize: payload.totalSize,
    totalChunks,
    createdAt: now,
    expiresAt,
  });

  return NextResponse.json({ uploadId, chunkSize: CHUNK_SIZE, totalChunks });
}

export async function PUT(request: Request) {
  const { response, adminId } = await getAuthorizedAdmin();

  if (response) {
    return response;
  }

  const formData = await request.formData().catch(() => null);
  const uploadId = formData?.get("uploadId");
  const chunkIndexValue = formData?.get("chunkIndex");
  const file = formData?.get("file");

  if (
    !isValidUploadId(uploadId) ||
    typeof chunkIndexValue !== "string" ||
    !/^\d+$/.test(chunkIndexValue) ||
    !(file instanceof File)
  ) {
    return NextResponse.json(
      { message: "A feltöltési rész adatai érvénytelenek." },
      { status: 400 },
    );
  }

  await connectToDatabase();
  await ensureUploadIndexes();

  const session = await findOwnedSession(uploadId, adminId);
  const chunkIndex = Number(chunkIndexValue);

  if (!session || chunkIndex >= session.totalChunks) {
    return NextResponse.json(
      { message: "A feltöltési munkamenet lejárt vagy nem található." },
      { status: 404 },
    );
  }

  const expectedSize = Math.min(
    CHUNK_SIZE,
    session.totalSize - chunkIndex * CHUNK_SIZE,
  );

  if (file.size !== expectedSize) {
    return NextResponse.json(
      { message: "A feltöltött fájlrész mérete nem megfelelő." },
      { status: 400 },
    );
  }

  const part: UploadPart = {
    uploadId,
    chunkIndex,
    size: file.size,
    data: Buffer.from(await file.arrayBuffer()),
    expiresAt: session.expiresAt,
  };

  await getDatabase()
    .collection<UploadPart>(UPLOAD_PARTS_COLLECTION)
    .updateOne(
      { uploadId, chunkIndex },
      { $set: part },
      { upsert: true },
    );

  return NextResponse.json({ received: true, chunkIndex });
}

export async function PATCH(request: Request) {
  const { response, adminId } = await getAuthorizedAdmin();

  if (response) {
    return response;
  }

  const payload = (await request.json().catch(() => null)) as UploadRequest | null;

  if (!payload || !isValidUploadId(payload.uploadId)) {
    return NextResponse.json(
      { message: "A feltöltési munkamenet érvénytelen." },
      { status: 400 },
    );
  }

  await connectToDatabase();
  await ensureUploadIndexes();

  const session = await findOwnedSession(payload.uploadId, adminId);

  if (!session) {
    return NextResponse.json(
      { message: "A feltöltési munkamenet lejárt vagy nem található." },
      { status: 404 },
    );
  }

  const database = getDatabase();
  const parts = database.collection<UploadPart>(UPLOAD_PARTS_COLLECTION);
  const summary = await parts.aggregate<{
    count: number;
    totalSize: number;
    minimumIndex: number;
    maximumIndex: number;
  }>([
    { $match: { uploadId: session._id } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        totalSize: { $sum: "$size" },
        minimumIndex: { $min: "$chunkIndex" },
        maximumIndex: { $max: "$chunkIndex" },
      },
    },
  ]).next();

  if (
    !summary ||
    summary.count !== session.totalChunks ||
    summary.totalSize !== session.totalSize ||
    summary.minimumIndex !== 0 ||
    summary.maximumIndex !== session.totalChunks - 1
  ) {
    return NextResponse.json(
      { message: "A feltöltés nem teljes. Próbáld meg újra a fájl feltöltését." },
      { status: 400 },
    );
  }

  const config = FORMAT_CONFIG[session.format];
  const originalExtension = path.extname(session.originalName).toLowerCase().replace(/^\./, "");
  const extension = config.extensions.includes(originalExtension)
    ? originalExtension
    : config.extensions[0];
  const fileName = `${Date.now()}-${randomUUID()}.${extension}`;
  const contentType = session.format === "mobi" && extension === "opf"
    ? "application/oebps-package+xml"
    : config.contentType;
  const uploadSessionId = session._id;
  const expectedChunkCount = session.totalChunks;

  async function* readChunks() {
    const cursor = parts.find({ uploadId: uploadSessionId }).sort({ chunkIndex: 1 });
    let expectedIndex = 0;

    for await (const part of cursor) {
      const chunk = toChunkBuffer(part.data);

      if (
        part.chunkIndex !== expectedIndex ||
        !chunk ||
        chunk.byteLength !== part.size
      ) {
        throw new Error("A feltöltött fájlrészek hiányosak vagy sérültek.");
      }

      expectedIndex += 1;
      yield chunk;
    }

    if (expectedIndex !== expectedChunkCount) {
      throw new Error("A feltöltött fájlrészek hiányosak vagy sérültek.");
    }
  }

  let fileId: string;

  try {
    fileId = await uploadStreamToStorage({
      bucketName: config.bucketName,
      stream: Readable.from(readChunks()),
      filename: fileName,
      contentType,
      metadata: {
        originalName: session.originalName,
        format: session.format,
        kind: "ebook",
      },
    });
  } catch (error) {
    console.error("E-könyv feltöltésének összeállítása sikertelen:", error);
    return NextResponse.json(
      { message: "A fájl összeállítása nem sikerült. Próbáld meg újra a feltöltést." },
      { status: 500 },
    );
  }

  await Promise.all([
    parts.deleteMany({ uploadId: session._id }),
    database.collection<UploadSession>(UPLOAD_SESSIONS_COLLECTION).deleteOne({ _id: session._id }),
  ]).catch(() => undefined);

  return NextResponse.json({
    message: `${config.label} fájl sikeresen feltöltve.`,
    url: buildManagedEbookUrl(session.format, fileId),
  });
}

export async function DELETE(request: Request) {
  const { response, adminId } = await getAuthorizedAdmin();

  if (response) {
    return response;
  }

  const payload = (await request.json().catch(() => null)) as UploadRequest | null;

  if (!payload || !isValidUploadId(payload.uploadId)) {
    return NextResponse.json({ deleted: false });
  }

  await connectToDatabase();
  await ensureUploadIndexes();

  const database = getDatabase();
  const session = await findOwnedSession(payload.uploadId, adminId);

  if (!session) {
    return NextResponse.json({ deleted: false });
  }

  await Promise.all([
    database.collection<UploadPart>(UPLOAD_PARTS_COLLECTION).deleteMany({ uploadId: session._id }),
    database.collection<UploadSession>(UPLOAD_SESSIONS_COLLECTION).deleteOne({ _id: session._id }),
  ]);

  return NextResponse.json({ deleted: true });
}
